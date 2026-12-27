"""本地个人文件夹多模态识别管道（SHA256 增量去重 + PDF/DOCX/MD/图片五类分流）。"""

from __future__ import annotations

import hashlib
import io
import mimetypes
import re
import shutil
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from app.config import config
from app.db.models import FactItem, IngestedAsset
from app.db.session import SessionLocal
from app.schemas.ingestion import AssetCategory
from app.services.fact_merger import detect_or_record_conflict
from app.services.git_scanner import normalize_local_path
from app.services.llm_client import LlmClient

DOC_EXTS = {".pdf", ".docx", ".md", ".markdown", ".txt"}
IMG_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
SUPPORTED_EXTS = DOC_EXTS | IMG_EXTS

_IGNORED_SCAN_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build"}

_GPA_RE = re.compile(r"GPA[:：\s]*(\d\.\d{1,2})\s*(?:/\s*(\d\.?\d?))?", re.IGNORECASE)
_RANK_RE = re.compile(r"(?:排名|Rank)[:：\s]*(\d+\s*/\s*\d+|前\s*\d+%)", re.IGNORECASE)
_AWARD_RE = re.compile(
    r"([^，。；\n]{2,36}(?:大赛|竞赛|挑战杯|蓝桥杯|建模|程序设计|创新赛|黑客松)[^，。；\n]{0,20}(?:特等奖|一等奖|二等奖|三等奖|金奖|银奖|铜奖))"
)
_DATE_RE = re.compile(r"(20\d{2}[./年-]\d{1,2}(?:月)?(?:\s*[-~至—]\s*(?:20\d{2}[./年-]\d{1,2}(?:月)?|至今|现在))?)")
_METRIC_RE = re.compile(
    r"((?:QPS|TPS|P99|P95|TTFT|延迟|吞吐|召回率|准确率|内存|成本|FPS)[^，。；\n]{0,16}?\d+(?:\.\d+)?\s*(?:%|ms|s|x|倍|QPS|FPS|MB|GB)?)",
    re.IGNORECASE,
)


def compute_sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _detect_face_box(rgb_img: Image.Image) -> tuple[int, int, int, int] | None:
    """使用 OpenCV Haar 级联在内存 numpy 数组上检测最大人脸（避开 Windows 中文路径问题）。"""
    try:
        import cv2
        import numpy as np

        cascade_path = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
        if not cascade_path.is_file():
            return None
        classifier = cv2.CascadeClassifier(str(cascade_path))
        arr = np.array(rgb_img)
        gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
        faces = classifier.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(48, 48))
        if len(faces) == 0:
            return None
        # 选择面积最大的人脸框
        best = max(faces, key=lambda box: int(box[2]) * int(box[3]))
        return int(best[0]), int(best[1]), int(best[2]), int(best[3])
    except Exception:
        return None


def crop_id_photo_smart(img: Image.Image) -> tuple[Image.Image, bool]:
    """裁剪标准 1 寸证件照（350×490，比例 25:35）；优先按人脸居中并留出头顶空间。"""
    rgb = ImageOps.exif_transpose(img).convert("RGB")
    w, h = rgb.size
    target_ratio = 25.0 / 35.0
    face = _detect_face_box(rgb)

    if face is not None:
        fx, fy, fw, fh = face
        cx = fx + fw / 2.0
        cy = fy + fh * 0.45
        crop_h = min(float(h), max(fh * 2.8, w / target_ratio if w / h < target_ratio else h * 0.9))
        crop_w = crop_h * target_ratio
        if crop_w > w:
            crop_w = float(w)
            crop_h = crop_w / target_ratio
        left = max(0.0, min(w - crop_w, cx - crop_w / 2.0))
        top = max(0.0, min(h - crop_h, cy - crop_h * 0.42))
        cropped = rgb.crop((int(left), int(top), int(left + crop_w), int(top + crop_h)))
        return cropped.resize((350, 490), Image.Resampling.LANCZOS), True

    # 回退：智能上偏居中裁剪
    cur_ratio = w / float(h)
    if cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = max(0, (w - new_w) // 2)
        box = (left, 0, left + new_w, h)
    else:
        new_h = int(round(w / target_ratio))
        top = max(0, int((h - new_h) * 0.3))
        box = (0, top, w, min(h, top + new_h))
    return rgb.crop(box).resize((350, 490), Image.Resampling.LANCZOS), False


def _heuristic_classify_image(file_name: str, rgb_img: Image.Image) -> tuple[AssetCategory, bool]:
    """无视觉 VLM 时的确定性五类图片分类器（文件名语义 + 宽高比 + 人脸检测）。"""
    low = file_name.lower()
    if any(k in low for k in ("证件照", "一寸", "寸照", "头像", "id_photo", "idphoto", "portrait", "headshot", "photo")):
        return "id_photo", True
    if any(k in low for k in ("成绩单", "绩点", "transcript", "gpa", "score_sheet")):
        return "transcript", False
    if any(k in low for k in ("证书", "获奖", "奖状", "荣誉", "certificate", "cert", "award", "diploma")):
        return "certificate", False
    if any(k in low for k in ("压测", "架构", "界面", "截图", "grafana", "benchmark", "screenshot", "arch", "ui", "demo")):
        return "project_screenshot", False

    # 无明显文件名线索时结合比例与人脸检测
    w, h = rgb_img.size
    ratio = w / float(max(1, h))
    if 0.6 <= ratio <= 0.92:
        if _detect_face_box(rgb_img) is not None:
            return "id_photo", True
    return "other", False


def _decode_text_bytes(raw: bytes) -> str:
    for enc in ("utf-8", "utf-8-sig", "gb18030"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="ignore")


def _extract_pdf(raw: bytes) -> tuple[AssetCategory, str, list[bytes]]:
    """通过 PyMuPDF 判断文本型或扫描型 PDF；扫描型额外渲染前 2 页 PNG 供 VLM 解析。"""
    try:
        import pymupdf
    except ImportError:
        import fitz as pymupdf  # type: ignore

    doc = pymupdf.open(stream=raw, filetype="pdf")
    try:
        texts = [page.get_text("text").strip() for page in doc]
        joined = "\n".join(t for t in texts if t).strip()
        min_expected = 35 * max(1, min(len(doc), 3))
        if len(joined) >= min_expected:
            return "pdf_text", joined, []
        page_pngs: list[bytes] = []
        for page in doc[:2]:
            pix = page.get_pixmap(dpi=150)
            page_pngs.append(pix.tobytes("png"))
        return "pdf_scanned", joined, page_pngs
    finally:
        doc.close()


def _extract_docx(raw: bytes) -> str:
    """提取 DOCX 正文段落与表格单元格文字。"""
    doc = DocxDocument(io.BytesIO(raw))
    chunks: list[str] = []
    for para in doc.paragraphs:
        txt = para.text.strip()
        if txt:
            chunks.append(txt)
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                chunks.append(" | ".join(cells))
    return "\n".join(chunks)


def _record_fact_and_check_conflict(
    db: Session,
    *,
    fact: FactItem,
    conflict_field: str = "value",
    emit: Callable[..., None] | None = None,
) -> tuple[FactItem, str | None]:
    """写入事实卡片，并在同 canonical_key 存在不同取值时记录冲突（永不静默覆盖）。"""
    db.add(fact)
    db.flush()
    conflict_id: str | None = None

    if fact.canonical_key:
        siblings = (
            db.query(FactItem)
            .filter(
                FactItem.canonical_key == fact.canonical_key,
                FactItem.verification_status != "ignored",
            )
            .all()
        )
        if len(siblings) >= 2:
            conflict = detect_or_record_conflict(
                db,
                canonical_key=fact.canonical_key,
                field_name=conflict_field,
                facts=siblings,
            )
            if conflict:
                conflict_id = conflict.id
                if emit:
                    emit(
                        "conflict_detected",
                        {
                            "conflict_id": conflict.id,
                            "canonical_key": fact.canonical_key,
                            "field_name": conflict_field,
                        },
                    )
    return fact, conflict_id


def _extract_facts_from_text(
    db: Session,
    *,
    asset: IngestedAsset,
    text: str,
    source_type: str,
    emit: Callable[..., None] | None = None,
) -> list[str]:
    """从提取出的文本中结构化抽取 GPA、竞赛奖项、关键指标等原子事实卡片。"""
    created_ids: list[str] = []
    if not text.strip():
        return created_ids

    # 1. GPA 与成绩单信息
    gpa_match = _GPA_RE.search(text)
    if gpa_match:
        score = gpa_match.group(1)
        scale = gpa_match.group(2) or "4.0"
        val_str = f"{score} / {scale}"
        rank_m = _RANK_RE.search(text)
        if rank_m:
            val_str = f"{val_str}（{rank_m.group(1)}）"
        gpa_fact = FactItem(
            id=f"fact_gpa_{uuid.uuid4().hex[:8]}",
            fact_type="education",
            canonical_key="edu.primary.gpa",
            title=f"GPA {val_str}（{asset.file_name}）",
            content_json={"value": val_str, "gpa": score, "scale": scale},
            source_type=source_type,
            source_ref=asset.file_name,
            source_excerpt=text[max(0, gpa_match.start() - 24) : gpa_match.end() + 40].replace("\n", " "),
            confidence=0.92 if asset.asset_category == "transcript" else 0.8,
            verification_status="pending",
            asset_id=asset.id,
        )
        f, _ = _record_fact_and_check_conflict(db, fact=gpa_fact, conflict_field="value", emit=emit)
        created_ids.append(f.id)

    # 2. 竞赛与奖项
    seen_awards: set[str] = set()
    for match in _AWARD_RE.finditer(text):
        title = match.group(1).strip()
        if title in seen_awards or len(seen_awards) >= 5:
            continue
        seen_awards.add(title)
        date_m = _DATE_RE.search(text[max(0, match.start() - 16) : match.end() + 24])
        aw_fact = FactItem(
            id=f"fact_aw_{uuid.uuid4().hex[:8]}",
            fact_type="award",
            canonical_key=f"award.{re.sub(r'[^a-zA-Z0-9\u4e00-\u9fff]+', '', title)[:28]}",
            title=title,
            content_json={"date_range": date_m.group(1) if date_m else "", "detail": ""},
            source_type=source_type,
            source_ref=asset.file_name,
            source_excerpt=match.group(0),
            confidence=0.88,
            verification_status="pending",
            asset_id=asset.id,
        )
        f, _ = _record_fact_and_check_conflict(db, fact=aw_fact, conflict_field="title", emit=emit)
        created_ids.append(f.id)

    # 3. 量化指标摘录
    seen_metrics: set[str] = set()
    for match in _METRIC_RE.finditer(text):
        snip = match.group(1).strip()
        if len(snip) < 5 or snip in seen_metrics or len(seen_metrics) >= 3:
            continue
        seen_metrics.add(snip)
        m_fact = FactItem(
            id=f"fact_mt_{uuid.uuid4().hex[:8]}",
            fact_type="metric",
            canonical_key="",
            title=snip[:80],
            content_json={"value": snip},
            source_type=source_type,
            source_ref=asset.file_name,
            source_excerpt=snip,
            confidence=0.78,
            verification_status="pending",
            asset_id=asset.id,
        )
        db.add(m_fact)
        db.flush()
        created_ids.append(m_fact.id)

    # 若正则未命中特定实体，仍保底写入 1 条文档摘要事实供人工确认
    if not created_ids:
        summary_fact = FactItem(
            id=f"fact_doc_{uuid.uuid4().hex[:8]}",
            fact_type="experience" if "实习" in text else "project",
            canonical_key="",
            title=f"档案提取：{Path(asset.file_name).stem[:60]}",
            content_json={"summary": text[:240]},
            source_type=source_type,
            source_ref=asset.file_name,
            source_excerpt=text[:260].replace("\n", " "),
            confidence=0.7,
            verification_status="pending",
            asset_id=asset.id,
        )
        db.add(summary_fact)
        db.flush()
        created_ids.append(summary_fact.id)

    return created_ids


def _process_single_file(
    *,
    file_name: str,
    file_path_label: str,
    raw: bytes,
    force_rescan: bool,
    emit: Callable[..., None],
) -> dict[str, Any]:
    """处理单个文件（计算 SHA256 → 增量去重 → 多模态分流 → 事实抽取 → 冲突检测）。"""
    sha = compute_sha256_bytes(raw)
    ext = Path(file_name).suffix.lower()
    mime = mimetypes.guess_type(file_name)[0] or "application/octet-stream"

    pending_events: list[tuple[str, dict[str, Any]]] = []

    def _queue_emit(ev_type: str, payload: dict[str, Any]) -> None:
        pending_events.append((ev_type, payload))

    with SessionLocal() as db:
        existing = db.query(IngestedAsset).filter(IngestedAsset.sha256 == sha).first()
        if existing and existing.parse_status == "done" and not force_rescan:
            cached_id = existing.id
            cached_cat = existing.asset_category
            need_skip = True
        else:
            need_skip = False

    if need_skip:
        emit(
            "file_skipped_cached",
            {
                "asset_id": cached_id,
                "file_name": file_name,
                "sha256": sha[:12],
                "category": cached_cat,
                "message": f"文件内容未变化，已跳过：{file_name}",
            },
        )
        return {"status": "cached", "asset_id": cached_id, "facts_created": 0}

    emit("file_hashed", {"file_name": file_name, "sha256": sha[:12], "size_bytes": len(raw)})

    with SessionLocal() as db:
        existing = db.query(IngestedAsset).filter(IngestedAsset.sha256 == sha).first()

        asset_id = existing.id if existing else f"asset_{uuid.uuid4().hex[:10]}"
        stored_path = config.vault_files_dir / f"{asset_id}{ext}"
        stored_path.write_bytes(raw)

        category: AssetCategory = "other"
        extracted_text = ""
        vlm_data: dict[str, Any] = {}
        cropped_path_str: str | None = None
        source_type = "manual"
        created_fact_ids: list[str] = []

        llm = LlmClient(db)

        if ext == ".pdf":
            category, extracted_text, scan_pngs = _extract_pdf(raw)
            source_type = "pdf_resume"
            if category == "pdf_scanned" and scan_pngs:
                vlm_texts: list[str] = []
                for png in scan_pngs:
                    parsed = llm.vision_json(
                        "你是高精度 OCR 与档案信息提取器。输出 JSON：{\"text\":\"完整文字\",\"category\":\"transcript|certificate|resume|other\",\"summary\":\"一句话摘要\"}。",
                        "识别此扫描 PDF 页面中的全部文字与关键成绩/奖项/经历信息。",
                        png,
                        mime_type="image/png",
                    )
                    if parsed and parsed.get("text"):
                        vlm_texts.append(str(parsed["text"]))
                        vlm_data = parsed
                if vlm_texts:
                    extracted_text = "\n".join(vlm_texts)
                elif not extracted_text:
                    extracted_text = f"扫描版 PDF（{file_name}）：请先在设置中配置图片识别模型后再重新扫描。"
            _queue_emit("file_classified", {"file_name": file_name, "asset_id": asset_id, "category": category})

        elif ext == ".docx":
            category = "docx"
            source_type = "docx_resume"
            extracted_text = _extract_docx(raw)
            _queue_emit("file_classified", {"file_name": file_name, "asset_id": asset_id, "category": category})

        elif ext in (".md", ".markdown", ".txt"):
            category = "markdown"
            source_type = "manual"
            extracted_text = _decode_text_bytes(raw)
            _queue_emit("file_classified", {"file_name": file_name, "asset_id": asset_id, "category": category})

        elif ext in IMG_EXTS:
            img = Image.open(io.BytesIO(raw))
            rgb = ImageOps.exif_transpose(img).convert("RGB")
            parsed_vlm = None
            if llm.is_vision_configured():
                parsed_vlm = llm.vision_json(
                    "你是个人求职档案多模态分类与抽取专家。请先将图片分类为 id_photo/certificate/transcript/project_screenshot/other 之一，"
                    "再按类别抽取字段并输出严格 JSON：{\"category\":\"...\",\"title\":\"...\",\"text\":\"关键文字/指标\",\"value\":\"GPA或获奖等级等核心值\",\"date_range\":\"时间\"}。",
                    f"文件名：{file_name}。请分类并抽取可用于简历的真实事实信息。",
                    raw,
                    mime_type=mime,
                )

            if parsed_vlm and parsed_vlm.get("category") in (
                "id_photo",
                "certificate",
                "transcript",
                "project_screenshot",
                "other",
            ):
                category = parsed_vlm["category"]
                vlm_data = parsed_vlm
                extracted_text = str(parsed_vlm.get("text") or parsed_vlm.get("title") or "")
            else:
                category, _ = _heuristic_classify_image(file_name, rgb)
                vlm_data = {"classifier": "heuristic_local", "width": rgb.size[0], "height": rgb.size[1]}

            _queue_emit("file_classified", {"file_name": file_name, "asset_id": asset_id, "category": category})

            if category == "id_photo":
                source_type = "id_photo"
                cropped_img, face_hit = crop_id_photo_smart(rgb)
                crop_path = config.vault_files_dir / f"{asset_id}_1inch.jpg"
                cropped_img.save(crop_path, format="JPEG", quality=92)
                cropped_path_str = str(crop_path)
                vlm_data.update({"width": 350, "height": 490, "face_detected": face_hit, "ratio": "25:35"})
                extracted_text = f"1 寸证件照（{'已检测人脸居中裁剪' if face_hit else '智能上偏居中裁剪'}，350×490）"
                _queue_emit(
                    "photo_cropped",
                    {
                        "asset_id": asset_id,
                        "file_name": file_name,
                        "face_detected": face_hit,
                        "cropped_url": f"/api/v1/assets/{asset_id}/file?variant=cropped",
                    },
                )
            elif category == "certificate":
                source_type = "cert_image"
            elif category == "transcript":
                source_type = "transcript_image"
            elif category == "project_screenshot":
                source_type = "project_screenshot"
            else:
                source_type = "manual"

        # 落盘/更新资产记录
        now = datetime.now(timezone.utc)
        if existing:
            existing.file_path = file_path_label
            existing.file_name = file_name
            existing.mime_type = mime
            existing.file_size = len(raw)
            existing.asset_category = category
            existing.stored_path = str(stored_path)
            existing.cropped_path = cropped_path_str
            existing.extracted_text = extracted_text
            existing.vlm_json = vlm_data
            existing.parse_status = "done"
            existing.scanned_at = now
            asset = existing
        else:
            asset = IngestedAsset(
                id=asset_id,
                file_path=file_path_label,
                file_name=file_name,
                sha256=sha,
                mime_type=mime,
                file_size=len(raw),
                asset_category=category,
                stored_path=str(stored_path),
                cropped_path=cropped_path_str,
                extracted_text=extracted_text,
                vlm_json=vlm_data,
                parse_status="done",
                scanned_at=now,
            )
            db.add(asset)
        db.flush()

        # 按类别写入结构化 FactItem
        if category == "id_photo":
            fact = FactItem(
                id=f"fact_photo_{uuid.uuid4().hex[:8]}",
                fact_type="id_photo",
                canonical_key="profile.id_photo",
                title=f"1 寸证件照（{file_name}）",
                content_json={"asset_id": asset.id, "ratio": "25:35"},
                source_type="id_photo",
                source_ref=file_name,
                source_excerpt=extracted_text,
                confidence=0.98,
                verification_status="verified",
                asset_id=asset.id,
            )
            db.add(fact)
            db.flush()
            created_fact_ids.append(fact.id)
        elif category == "certificate":
            title = str(vlm_data.get("title") or Path(file_name).stem)
            val = str(vlm_data.get("value") or "")
            fact = FactItem(
                id=f"fact_cert_{uuid.uuid4().hex[:8]}",
                fact_type="award",
                canonical_key=f"award.{re.sub(r'[^a-zA-Z0-9\u4e00-\u9fff]+', '', title)[:28]}",
                title=title,
                content_json={"detail": val, "date_range": str(vlm_data.get("date_range") or "")},
                source_type="cert_image",
                source_ref=file_name,
                source_excerpt=extracted_text or f"来源证书图片：{file_name}（可补充竞赛全称与等级）",
                confidence=0.9 if vlm_data.get("value") else 0.72,
                verification_status="pending",
                asset_id=asset.id,
            )
            f, _ = _record_fact_and_check_conflict(db, fact=fact, conflict_field="title", emit=_queue_emit)
            created_fact_ids.append(f.id)
        elif category == "transcript":
            val = str(vlm_data.get("value") or "")
            if not val and extracted_text:
                m = _GPA_RE.search(extracted_text)
                if m:
                    val = f"{m.group(1)} / {m.group(2) or '4.0'}"
            title = f"成绩单记录：{val}" if val else f"成绩单待核对：{Path(file_name).stem}"
            fact = FactItem(
                id=f"fact_tr_{uuid.uuid4().hex[:8]}",
                fact_type="education",
                canonical_key="edu.primary.gpa" if val else "",
                title=title,
                content_json={"value": val or "【待确认】", "detail": extracted_text[:180]},
                source_type="transcript_image",
                source_ref=file_name,
                source_excerpt=extracted_text or f"来源成绩单图片：{file_name}，配置视觉模型或手动补充 GPA。",
                confidence=0.93 if val else 0.65,
                verification_status="pending",
                has_unconfirmed_metrics=not bool(val),
                asset_id=asset.id,
            )
            f, _ = _record_fact_and_check_conflict(db, fact=fact, conflict_field="value", emit=_queue_emit)
            created_fact_ids.append(f.id)
        elif category == "project_screenshot":
            fact = FactItem(
                id=f"fact_ss_{uuid.uuid4().hex[:8]}",
                fact_type="metric",
                canonical_key="",
                title=str(vlm_data.get("title") or f"项目截图：{Path(file_name).stem}"),
                content_json={"value": str(vlm_data.get("value") or extracted_text[:120] or "待补充实测指标")},
                source_type="project_screenshot",
                source_ref=file_name,
                source_excerpt=extracted_text or f"项目界面/压测截图（{file_name}），可在导入面板中关联至对应项目。",
                confidence=0.84 if vlm_data.get("value") else 0.68,
                verification_status="pending",
                asset_id=asset.id,
            )
            db.add(fact)
            db.flush()
            created_fact_ids.append(fact.id)
        elif category in ("pdf_text", "pdf_scanned", "docx", "markdown"):
            created_fact_ids.extend(
                _extract_facts_from_text(
                    db,
                    asset=asset,
                    text=extracted_text,
                    source_type=source_type,
                    emit=_queue_emit,
                )
            )

        db.commit()

    # 事务提交后再广播全部排队事件，彻底避免 SQLite 嵌套写锁
    for ev_type, ev_payload in pending_events:
        emit(ev_type, ev_payload)

    emit(
        "fact_created",
        {
            "asset_id": asset_id,
            "file_name": file_name,
            "category": category,
            "fact_ids": created_fact_ids,
            "facts_created": len(created_fact_ids),
        },
    )
    return {"status": "parsed", "asset_id": asset_id, "facts_created": len(created_fact_ids)}


def execute_folder_scan_batch(
    file_entries: list[tuple[str, str, bytes]],
    *,
    force_rescan: bool,
    emit: Callable[..., None],
) -> dict[str, Any]:
    """批量执行多模态文件解析，实时推送逐文件进度。"""
    total = len(file_entries)
    parsed_count = 0
    cached_count = 0
    facts_total = 0
    failed_count = 0

    emit(
        "stage",
        {"stage": "folder_scan_start", "message": f"共发现 {total} 个文件，开始识别..."},
        progress_current=0,
        progress_total=total,
    )

    for idx, (fname, fpath_label, raw) in enumerate(file_entries, start=1):
        try:
            res = _process_single_file(
                file_name=fname,
                file_path_label=fpath_label,
                raw=raw,
                force_rescan=force_rescan,
                emit=emit,
            )
            if res["status"] == "cached":
                cached_count += 1
            else:
                parsed_count += 1
            facts_total += int(res["facts_created"])
        except Exception as exc:
            failed_count += 1
            emit("warning", {"file_name": fname, "message": f"解析 {fname} 失败：{exc}"})
        emit(
            "file_progress",
            {"file_name": fname, "index": idx, "total": total},
            progress_current=idx,
            progress_total=total,
        )

    return {
        "files_total": total,
        "parsed_count": parsed_count,
        "cached_skipped": cached_count,
        "failed_count": failed_count,
        "facts_created": facts_total,
    }


def collect_files_from_path(folder_path: str, *, recursive: bool = True) -> list[tuple[str, str, bytes]]:
    """递归收集本地目录中受支持的文档与图片文件（若配置白名单则强制校验根目录）。"""
    root = normalize_local_path(folder_path)
    if not root.exists() or not root.is_dir():
        raise FileNotFoundError(f"文件夹不存在：{root}")

    if config.allowed_scan_roots:
        resolved_root = root.resolve()
        if not any(resolved_root.is_relative_to(allowed) for allowed in config.allowed_scan_roots):
            raise PermissionError("该目录不在允许扫描的白名单路径内")

    entries: list[tuple[str, str, bytes]] = []
    if recursive:
        for cur, dirs, files in __import__("os").walk(root):
            dirs[:] = [d for d in dirs if d not in _IGNORED_SCAN_DIRS]
            for fname in sorted(files):
                fpath = Path(cur) / fname
                if fpath.suffix.lower() in SUPPORTED_EXTS and fpath.stat().st_size <= 25 * 1024 * 1024:
                    entries.append((fname, str(fpath), fpath.read_bytes()))
    else:
        for fpath in sorted(root.iterdir()):
            if fpath.is_file() and fpath.suffix.lower() in SUPPORTED_EXTS and fpath.stat().st_size <= 25 * 1024 * 1024:
                entries.append((fpath.name, str(fpath), fpath.read_bytes()))
    return entries


def remove_asset_files(asset: IngestedAsset) -> None:
    """清理资产对应的本地磁盘副本（忽略不存在错误）。"""
    for p in (asset.stored_path, asset.cropped_path):
        if p:
            target = Path(p)
            if target.is_file():
                try:
                    target.unlink()
                except OSError:
                    pass
    _ = shutil
