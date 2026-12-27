"""异步扫描任务生命周期与线程安全 SSE 事件总线（支持历史回放与断线续传）。"""

from __future__ import annotations

import json
import queue
import threading
import uuid
from collections.abc import Callable, Iterator
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import ScanJob
from app.db.session import SessionLocal
from app.logging_config import get_logger
from app.schemas.ingestion import ScanJobRead

logger = get_logger("job_runner")
_LOCK = threading.Lock()
_SUBSCRIBERS: dict[str, list[queue.Queue[dict[str, Any] | None]]] = {}
_MAX_RETAINED_JOBS = 50


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _format_sse(event_type: str, data: dict[str, Any]) -> str:
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event_type}\ndata: {payload}\n\n"


def _prune_old_jobs(db: Session, max_keep: int = _MAX_RETAINED_JOBS) -> None:
    """自动清理超限的已完成/失败扫描任务，防止 SQLite 体积无限增长。"""
    stale_ids = [
        row[0]
        for row in db.query(ScanJob.id)
        .filter(ScanJob.status.in_(("completed", "failed", "cancelled")))
        .order_by(ScanJob.created_at.desc())
        .offset(max_keep)
        .all()
    ]
    if stale_ids:
        db.query(ScanJob).filter(ScanJob.id.in_(stale_ids)).delete(synchronize_session=False)


def create_job(db: Session, job_type: str, progress_total: int = 0) -> ScanJob:
    """创建并持久化一条新扫描任务。"""
    job = ScanJob(
        id=f"job_{uuid.uuid4().hex[:10]}",
        job_type=job_type,
        status="pending",
        progress_current=0,
        progress_total=progress_total,
        events_json=[],
    )
    db.add(job)
    _prune_old_jobs(db)
    db.commit()
    db.refresh(job)
    return job


def to_job_read(job: ScanJob) -> ScanJobRead:
    return ScanJobRead(
        id=job.id,
        job_type=job.job_type,
        status=job.status,  # type: ignore[arg-type]
        progress_current=job.progress_current,
        progress_total=job.progress_total,
        events=list(job.events_json or []),
        created_at=job.created_at,
        finished_at=job.finished_at,
    )


def emit_event(
    job_id: str,
    event_type: str,
    payload: dict[str, Any],
    *,
    progress_current: int | None = None,
    progress_total: int | None = None,
) -> None:
    """持久化事件至 SQLite 并实时广播给全部 SSE 订阅队列。"""
    envelope: dict[str, Any] = {
        "event": event_type,
        "timestamp": _utcnow().isoformat(),
        **payload,
    }
    with SessionLocal() as db:
        job = db.get(ScanJob, job_id)
        if job:
            if job.status == "pending":
                job.status = "running"
            if progress_current is not None:
                job.progress_current = progress_current
            if progress_total is not None:
                job.progress_total = progress_total
            events = list(job.events_json or [])
            events.append(envelope)
            job.events_json = events
            db.commit()

    with _LOCK:
        queues = list(_SUBSCRIBERS.get(job_id, []))
    for q in queues:
        q.put(envelope)


def finish_job(
    job_id: str,
    *,
    status: str = "completed",
    summary: dict[str, Any] | None = None,
    error_message: str = "",
) -> None:
    """标记任务完成或失败，广播终结事件并关闭订阅流。"""
    event_type = "done" if status == "completed" else "error"
    payload = dict(summary or {})
    if error_message:
        payload["message"] = error_message
    envelope: dict[str, Any] = {
        "event": event_type,
        "status": status,
        "timestamp": _utcnow().isoformat(),
        **payload,
    }
    with SessionLocal() as db:
        job = db.get(ScanJob, job_id)
        if job:
            job.status = status
            job.finished_at = _utcnow()
            if status == "completed" and job.progress_total > 0:
                job.progress_current = job.progress_total
            events = list(job.events_json or [])
            events.append(envelope)
            job.events_json = events
            db.commit()

    with _LOCK:
        queues = _SUBSCRIBERS.pop(job_id, [])
    for q in queues:
        q.put(envelope)
        q.put(None)


def run_in_background(job_id: str, worker_fn: Callable[[Callable[..., None]], dict[str, Any] | None]) -> None:
    """在独立守护线程中运行任务，捕获未处理异常并可靠发出终结事件。"""

    def _emit(
        event_type: str,
        payload: dict[str, Any],
        *,
        progress_current: int | None = None,
        progress_total: int | None = None,
    ) -> None:
        emit_event(
            job_id,
            event_type,
            payload,
            progress_current=progress_current,
            progress_total=progress_total,
        )

    def _runner() -> None:
        try:
            with SessionLocal() as db:
                job = db.get(ScanJob, job_id)
                if job:
                    job.status = "running"
                    db.commit()
            summary = worker_fn(_emit)
            finish_job(job_id, status="completed", summary=summary or {})
        except Exception as exc:
            logger.exception("后台任务 %s 执行失败：%s", job_id, exc)
            finish_job(job_id, status="failed", error_message=str(exc))

    thread = threading.Thread(target=_runner, name=f"repocv-{job_id}", daemon=True)
    thread.start()


def iter_sse_events(job_id: str, heartbeat_seconds: float = 12.0) -> Iterator[str]:
    """先回放已持久化事件，再持续推送增量事件直至 done/error。"""
    sub_queue: queue.Queue[dict[str, Any] | None] = queue.Queue()

    with _LOCK:
        with SessionLocal() as db:
            job = db.get(ScanJob, job_id)
            if not job:
                yield _format_sse("error", {"message": f"任务不存在: {job_id}"})
                return
            history = list(job.events_json or [])
            already_finished = job.status in ("completed", "failed", "cancelled")

        if not already_finished:
            _SUBSCRIBERS.setdefault(job_id, []).append(sub_queue)

    seen_count = len(history)
    for ev in history:
        ev_type = str(ev.get("event", "message"))
        yield _format_sse(ev_type, ev)
        if ev_type in ("done", "error"):
            with _LOCK:
                lst = _SUBSCRIBERS.get(job_id)
                if lst and sub_queue in lst:
                    lst.remove(sub_queue)
            return

    if already_finished:
        yield _format_sse("done", {"status": "completed"})
        return

    try:
        while True:
            try:
                item = sub_queue.get(timeout=heartbeat_seconds)
            except queue.Empty:
                yield ": keepalive\n\n"
                continue
            if item is None:
                break
            seen_count += 1
            ev_type = str(item.get("event", "message"))
            yield _format_sse(ev_type, item)
            if ev_type in ("done", "error"):
                break
    finally:
        with _LOCK:
            lst = _SUBSCRIBERS.get(job_id)
            if lst and sub_queue in lst:
                lst.remove(sub_queue)
