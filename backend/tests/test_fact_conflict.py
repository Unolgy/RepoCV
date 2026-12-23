"""Layer 1 事实档案库 CRUD、批量核验与跨源冲突 Diff 合并测试。"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.db.models import FactItem
from app.services.fact_merger import detect_or_record_conflict


def test_fact_crud_and_batch_verify(client: TestClient) -> None:
    resp = client.post(
        "/api/v1/facts",
        json={
            "fact_type": "metric",
            "canonical_key": "metric.test_qps",
            "title": "订单网关压测达到 6,000 QPS",
            "source_type": "project_screenshot",
            "source_ref": "bench_report.png",
            "source_excerpt": "4 核 8G 环境下稳态 6,000 QPS，P99 42ms。",
            "verification_status": "pending",
        },
    )
    assert resp.status_code == 201
    fid = resp.json()["id"]

    patch_resp = client.patch(f"/api/v1/facts/{fid}", json={"confidence": 0.94})
    assert patch_resp.status_code == 200
    assert patch_resp.json()["confidence"] == 0.94

    batch_resp = client.post(
        "/api/v1/facts/batch-verify",
        json={"fact_ids": [fid], "verification_status": "verified"},
    )
    assert batch_resp.status_code == 200
    assert batch_resp.json()["updated"] == 1

    del_resp = client.delete(f"/api/v1/facts/{fid}")
    assert del_resp.status_code == 204


def test_conflict_detection_and_resolution_preserves_audit(client: TestClient, db_session) -> None:
    # 预置冲突存在且包含两个候选
    conflicts = client.get("/api/v1/facts/conflicts?status=open").json()
    assert len(conflicts) >= 1
    gpa_conflict = next(c for c in conflicts if c["canonical_key"] == "edu.harvard.gpa")
    assert len(gpa_conflict["candidates"]) == 2

    # 额外构造一组新冲突验证裁决事务不会静默删除未采信记录
    f1 = FactItem(
        id="fact_tmp_c1",
        fact_type="education",
        canonical_key="edu.test.end",
        title="毕业时间 A",
        content_json={"value": "2026.06"},
        source_type="transcript_image",
        source_ref="doc_a.png",
        verification_status="pending",
    )
    f2 = FactItem(
        id="fact_tmp_c2",
        fact_type="education",
        canonical_key="edu.test.end",
        title="毕业时间 B",
        content_json={"value": "2026.07"},
        source_type="pdf_resume",
        source_ref="old.pdf",
        verification_status="pending",
    )
    db_session.add_all([f1, f2])
    db_session.flush()
    conflict = detect_or_record_conflict(
        db_session,
        canonical_key="edu.test.end",
        field_name="value",
        facts=[f1, f2],
    )
    db_session.commit()
    assert conflict is not None

    resolve_resp = client.post(
        f"/api/v1/facts/conflicts/{conflict.id}/resolve",
        json={"resolved_fact_id": "fact_tmp_c1"},
    )
    assert resolve_resp.status_code == 200
    assert resolve_resp.json()["status"] == "resolved"
    assert resolve_resp.json()["resolved_fact_id"] == "fact_tmp_c1"

    winner = client.get("/api/v1/facts").json()
    by_id = {f["id"]: f for f in winner}
    assert by_id["fact_tmp_c1"]["verification_status"] == "verified"
    assert by_id["fact_tmp_c2"]["verification_status"] == "ignored"


def test_delete_fact_cleans_orphan_conflict_and_batch_delete(client: TestClient, db_session) -> None:
    f1 = FactItem(
        id="fact_del_1",
        fact_type="metric",
        canonical_key="metric.del_test",
        title="待删资料 1",
        content_json={"value": "100"},
        source_type="manual",
        verification_status="pending",
    )
    f2 = FactItem(
        id="fact_del_2",
        fact_type="metric",
        canonical_key="metric.del_test",
        title="待删资料 2",
        content_json={"value": "200"},
        source_type="manual",
        verification_status="pending",
    )
    f3 = FactItem(
        id="fact_del_3",
        fact_type="project",
        canonical_key="proj.del_test",
        title="批量待删资料 3",
        source_type="manual",
        verification_status="pending",
    )
    db_session.add_all([f1, f2, f3])
    db_session.flush()
    conflict = detect_or_record_conflict(
        db_session,
        canonical_key="metric.del_test",
        field_name="value",
        facts=[f1, f2],
    )
    db_session.commit()
    assert conflict is not None

    # 删除其中一个候选后，剩余候选不足 2 条，冲突应自动清理
    del_resp = client.delete("/api/v1/facts/fact_del_1")
    assert del_resp.status_code == 204
    open_ids = [c["id"] for c in client.get("/api/v1/facts/conflicts?status=all").json()]
    assert conflict.id not in open_ids

    # 批量删除剩余 2 条
    batch_resp = client.post(
        "/api/v1/facts/batch-delete",
        json={"fact_ids": ["fact_del_2", "fact_del_3"]},
    )
    assert batch_resp.status_code == 200
    assert batch_resp.json()["deleted"] == 2
    remaining_ids = {f["id"] for f in client.get("/api/v1/facts").json()}
    assert "fact_del_2" not in remaining_ids
    assert "fact_del_3" not in remaining_ids
