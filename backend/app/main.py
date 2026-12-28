"""RepoCV（码历）FastAPI 后端应用入口（支持单进程托管构建后的前端静态站点）。"""

from __future__ import annotations

import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import applications, career, copilot, facts, folder_ingest, git_ingest, pilot, resumes, settings, system, templates
from app.config import config
from app.db.seed import seed_if_empty
from app.db.session import SessionLocal, checkpoint_db, init_db
from app.logging_config import get_logger, setup_logging
from app.services.pdf_exporter import close_browser_pool

logger = get_logger("main")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """启动时自动初始化 SQLite WAL 数据库并灌入幂等演示数据；退出时回收常驻浏览器池。"""
    setup_logging()
    config.ensure_dirs()
    init_db()
    with SessionLocal() as db:
        seed_if_empty(db)
    logger.info("RepoCV backend started (data_dir=%s)", config.data_dir)
    try:
        yield
    finally:
        close_browser_pool()
        checkpoint_db()
        logger.info("RepoCV backend shutdown complete")


def create_app() -> FastAPI:
    """构建并返回配置完成的 FastAPI 实例。"""
    application = FastAPI(
        title="RepoCV（码历）API",
        version="0.2.0",
        description="用真实代码与个人档案构建高保真简历的本地优先工作台后端服务",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(config.allowed_origins),
        allow_origin_regex=r"^chrome-extension://[a-z]{32}$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-RepoCV-Verify", "Content-Disposition"],
    )

    @application.middleware("http")
    async def optional_access_token_guard(request: Request, call_next):
        """当环境变量 REPOCV_ACCESS_TOKEN 非空时，对非健康/非 pilot 的 /api/v1/* 启用口令校验。"""
        expected = config.access_token
        path = request.url.path
        if (
            expected
            and request.method != "OPTIONS"
            and path.startswith("/api/v1/")
            and path != "/api/v1/health"
            and not path.startswith("/api/v1/pilot/")
        ):
            auth_header = (request.headers.get("Authorization") or "").strip()
            bearer = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
            provided = bearer or (request.headers.get("X-RepoCV-Access-Token") or "").strip()
            if (
                not provided
                and request.method == "GET"
                and (
                    path.startswith("/api/v1/assets/")
                    or path.startswith("/api/v1/exports/")
                    or path.startswith("/api/v1/ingest/jobs/")
                )
            ):
                provided = (request.query_params.get("access_token") or "").strip()
            if not provided or not secrets.compare_digest(provided, expected):
                return JSONResponse(status_code=401, content={"detail": "缺少或无效的访问口令"})
        return await call_next(request)

    application.include_router(facts.router)
    application.include_router(resumes.router)
    application.include_router(templates.router)
    application.include_router(settings.router)
    application.include_router(system.router)
    application.include_router(git_ingest.router)
    application.include_router(folder_ingest.router)
    application.include_router(career.router)
    application.include_router(applications.router)
    application.include_router(copilot.router)
    application.include_router(pilot.router)

    @application.get("/api/v1/health", tags=["system"])
    def health_check() -> dict[str, str]:
        return {"status": "ok", "service": "repocv-backend", "version": "0.2.0"}

    # 单进程托管构建产物 frontend/dist（如存在则自动启用 SPA 回退）
    dist_dir = (config.project_root / "frontend" / "dist").resolve()
    index_html = dist_dir / "index.html"
    if index_html.is_file():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            application.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

        @application.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/") or full_path in {"docs", "redoc", "openapi.json"}:
                raise HTTPException(status_code=404, detail="Not Found")
            if full_path:
                candidate = (dist_dir / full_path).resolve()
                if candidate.is_relative_to(dist_dir) and candidate.is_file():
                    return FileResponse(str(candidate))
            return FileResponse(str(index_html))

    return application


app = create_app()
