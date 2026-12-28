"""应用运行时路径与环境配置管理。"""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from pathlib import Path


def _find_resource_root() -> Path:
    """定位只读资源根目录（开发态为项目根，PyInstaller 冻结态为 _MEIPASS）。"""
    env_res = os.environ.get("REPOCV_RESOURCE_DIR", "").strip()
    if env_res:
        return Path(env_res).resolve()
    if getattr(sys, "frozen", False):
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            return Path(meipass).resolve()
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[2]


def _default_data_dir(root: Path) -> Path:
    """定位运行期可写数据目录；冻结桌面态默认放入用户 AppData，避免写入只读安装目录。"""
    if getattr(sys, "frozen", False):
        if os.name == "nt":
            local_app_data = os.environ.get("LOCALAPPDATA", "").strip()
            if local_app_data:
                return Path(local_app_data).resolve() / "RepoCV" / "data"
        return Path.home().resolve() / ".local" / "share" / "RepoCV" / "data"
    return root / "data"


@dataclass(frozen=True)
class AppConfig:
    """全局不可变运行时配置。"""

    project_root: Path
    templates_dir: Path
    data_dir: Path
    db_path: Path
    vault_files_dir: Path
    exports_dir: Path
    secret_key_path: Path
    host: str
    port: int
    allowed_origins: tuple[str, ...]
    browser_path: str
    access_token: str = ""
    allowed_scan_roots: tuple[Path, ...] = ()

    def ensure_dirs(self) -> None:
        """确保运行期数据目录存在。"""
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.vault_files_dir.mkdir(parents=True, exist_ok=True)
        self.exports_dir.mkdir(parents=True, exist_ok=True)


def load_config() -> AppConfig:
    """从环境变量与工程默认目录构建配置。"""
    root = _find_resource_root()
    data_env = os.environ.get("REPOCV_DATA_DIR", "").strip()
    data_dir = Path(data_env).resolve() if data_env else _default_data_dir(root)
    if not data_dir.is_absolute():
        data_dir = (root / data_dir).resolve()

    secret_env = os.environ.get("REPOCV_SECRET_KEY_PATH", "").strip()
    secret_key_path = Path(secret_env).resolve() if secret_env else (data_dir / ".secret_key")

    origins_env = os.environ.get(
        "REPOCV_ALLOWED_ORIGINS",
        "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173,http://localhost:4173",
    )
    allowed_origins = tuple(o.strip() for o in origins_env.split(",") if o.strip())

    scan_roots_env = os.environ.get("REPOCV_ALLOWED_SCAN_ROOTS", "").strip()
    allowed_scan_roots: list[Path] = []
    if scan_roots_env:
        for raw_part in scan_roots_env.replace(";", ",").split(","):
            part = raw_part.strip()
            if part:
                allowed_scan_roots.append(Path(part).expanduser().resolve())

    cfg = AppConfig(
        project_root=root,
        templates_dir=root / "shared" / "templates",
        data_dir=data_dir,
        db_path=data_dir / "repocv.db",
        vault_files_dir=data_dir / "vault_files",
        exports_dir=data_dir / "exports",
        secret_key_path=secret_key_path,
        host=os.environ.get("REPOCV_HOST", "127.0.0.1"),
        port=int(os.environ.get("REPOCV_PORT", "8765")),
        allowed_origins=allowed_origins,
        browser_path=os.environ.get("REPOCV_BROWSER_PATH", "").strip(),
        access_token=os.environ.get("REPOCV_ACCESS_TOKEN", "").strip(),
        allowed_scan_roots=tuple(allowed_scan_roots),
    )
    cfg.ensure_dirs()
    return cfg


config = load_config()
