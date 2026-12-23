"""RepoCV（码历）FastAPI 后端应用入口。"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import applications, career, copilot, facts, folder_ingest, git_ingest, resumes, settings, templates
from app.config import config
from app.db.seed import seed_if_empty
from app.db.session import SessionLocal, init_db


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """启动时自动初始化 SQLite WAL 数据库并灌入幂等演示数据。"""
    config.ensure_dirs()
    init_db()
    with SessionLocal() as db:
        seed_if_empty(db)
    yield


def create_app() -> FastAPI:
    """构建并返回配置完成的 FastAPI 实例。"""
    application = FastAPI(
        title="RepoCV（码历）API",
        version="0.1.0",
        description="用真实代码与个人档案构建高保真简历的本地优先工作台后端服务",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(config.allowed_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-RepoCV-Verify", "Content-Disposition"],
    )

    application.include_router(facts.router)
    application.include_router(resumes.router)
    application.include_router(templates.router)
    application.include_router(settings.router)
    application.include_router(git_ingest.router)
    application.include_router(folder_ingest.router)
    application.include_router(career.router)
    application.include_router(applications.router)
    application.include_router(copilot.router)

    @application.get("/api/v1/health", tags=["system"])
    def health_check() -> dict[str, str]:
        return {"status": "ok", "service": "repocv-backend", "version": "0.1.0"}

    return application


app = create_app()
