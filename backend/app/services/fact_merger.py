"""跨源事实冲突检测与 Diff 合并裁决服务。"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import FactConflict, FactItem
from app.schemas.fact import ConflictCandidateView, FactConflictRead


def _extract_display_value(fact: FactItem, field_name: str) -> str:
    """从事实卡片中提取用于冲突并排对比的简洁文本。"""
    content = fact.content_json or {}
    if field_name in content and content[field_name] not in (None, ""):
        return str(content[field_name])
    if "value" in content and content["value"] not in (None, ""):
        return str(content["value"])
    if "detail" in content and content["detail"] not in (None, ""):
        return str(content["detail"])
    return fact.title


def detect_or_record_conflict(
    db: Session,
    *,
    canonical_key: str,
    field_name: str,
    facts: list[FactItem],
) -> FactConflict | None:
    """检查一组相同 canonical_key 的事实卡片是否存在字段取值差异并创建冲突记录。"""
    if not canonical_key or len(facts) < 2:
        return None
    values = {_extract_display_value(f, field_name).strip() for f in facts}
    if len(values) <= 1:
        return None

    existing = (
        db.query(FactConflict)
        .filter(
            FactConflict.canonical_key == canonical_key,
            FactConflict.field_name == field_name,
            FactConflict.status == "open",
        )
        .first()
    )
    diff_summary: list[dict[str, Any]] = [
        {
            "fact_id": f.id,
            "value": _extract_display_value(f, field_name),
            "source_type": f.source_type,
            "source_ref": f.source_ref,
        }
        for f in facts
    ]
    if existing:
        existing.candidate_fact_ids_json = [f.id for f in facts]
        existing.diff_summary_json = diff_summary
        for f in facts:
            f.conflict_group_id = existing.id
        db.flush()
        return existing

    conflict_id = f"conflict_{uuid.uuid4().hex[:10]}"
    conflict = FactConflict(
        id=conflict_id,
        canonical_key=canonical_key,
        field_name=field_name,
        candidate_fact_ids_json=[f.id for f in facts],
        diff_summary_json=diff_summary,
        status="open",
    )
    db.add(conflict)
    for f in facts:
        f.conflict_group_id = conflict_id
    db.flush()
    return conflict


def build_conflict_read(db: Session, conflict: FactConflict) -> FactConflictRead:
    """装配含候选卡片详情的冲突视图对象。"""
    ids = list(conflict.candidate_fact_ids_json or [])
    facts_map: dict[str, FactItem] = {}
    if ids:
        rows = db.query(FactItem).filter(FactItem.id.in_(ids)).all()
        facts_map = {r.id: r for r in rows}

    candidates: list[ConflictCandidateView] = []
    for fid in ids:
        fact = facts_map.get(fid)
        if not fact:
            continue
        candidates.append(
            ConflictCandidateView(
                fact_id=fact.id,
                title=fact.title,
                value=_extract_display_value(fact, conflict.field_name),
                source_type=fact.source_type,  # type: ignore[arg-type]
                source_ref=fact.source_ref,
                source_excerpt=fact.source_excerpt,
                confidence=fact.confidence,
                verification_status=fact.verification_status,  # type: ignore[arg-type]
            )
        )

    return FactConflictRead(
        id=conflict.id,
        canonical_key=conflict.canonical_key,
        field_name=conflict.field_name,
        candidate_fact_ids_json=ids,
        diff_summary_json=list(conflict.diff_summary_json or []),
        status=conflict.status,  # type: ignore[arg-type]
        resolved_fact_id=conflict.resolved_fact_id,
        created_at=conflict.created_at,
        resolved_at=conflict.resolved_at,
        candidates=candidates,
    )


def resolve_conflict(db: Session, conflict: FactConflict, resolved_fact_id: str) -> FactConflict:
    """裁决冲突：将采信卡片标记为 verified，其余候选标记为 ignored，保留历史审计记录。"""
    candidate_ids = list(conflict.candidate_fact_ids_json or [])
    if resolved_fact_id not in candidate_ids:
        raise ValueError("所选采信版本不在当前冲突候选列表中")

    candidates = db.query(FactItem).filter(FactItem.id.in_(candidate_ids)).all()
    for fact in candidates:
        if fact.id == resolved_fact_id:
            fact.verification_status = "verified"
            fact.has_unconfirmed_metrics = False
        else:
            fact.verification_status = "ignored"

    conflict.status = "resolved"
    conflict.resolved_fact_id = resolved_fact_id
    conflict.resolved_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(conflict)
    return conflict
