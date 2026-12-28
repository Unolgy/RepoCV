"""Git 仓库三源盘点分档（Stage 1）与上下文预算精准读码器（Stage 2）。"""

from __future__ import annotations

import json
import os
import re
import subprocess
import uuid
from collections import Counter
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import config
from app.db.models import GitRepository
from app.schemas.ingestion import GitProvider, GitRepoTier
from app.services.llm_client import load_setting_dict, resolve_gh_cli_token

_IGNORED_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    ".nuxt",
    "target",
    "vendor",
    ".pytest_cache",
    ".mypy_cache",
    "coverage",
    ".idea",
    ".vscode",
    "out",
}

_LANG_BY_EXT: dict[str, str] = {
    ".py": "Python",
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".go": "Go",
    ".java": "Java",
    ".rs": "Rust",
    ".cpp": "C++",
    ".c": "C",
    ".h": "C/C++",
    ".cs": "C#",
    ".vue": "Vue",
    ".sql": "SQL",
    ".sh": "Shell",
    ".kt": "Kotlin",
    ".swift": "Swift",
}

_MANIFEST_NAMES = {
    "package.json",
    "pyproject.toml",
    "requirements.txt",
    "pom.xml",
    "build.gradle",
    "go.mod",
    "cargo.toml",
    "dockerfile",
    "docker-compose.yml",
    "docker-compose.yaml",
}

_SKIP_NAME_RE = re.compile(
    r"(?:^|[-_/])(leetcode|homework|exercise|practice|tutorial|playground|hello[-_]?world|demo|test[-_]?repo|coursework|assignments?)(?:$|[-_/])",
    re.IGNORECASE,
)

_HIGH_VALUE_DIR_HINTS = ("src", "app", "server", "core", "services", "api", "cmd", "pkg", "internal", "backend", "engine")


def normalize_local_path(raw: str) -> Path:
    """兼容 Windows（D:\\...）与 WSL（/mnt/d/...）路径输入。"""
    text = (raw or "").strip().strip('"').strip("'")
    if os.name == "nt":
        m = re.match(r"^/mnt/([a-zA-Z])/(.*)$", text)
        if m:
            drive = m.group(1).upper()
            rest = m.group(2).replace("/", "\\")
            return Path(f"{drive}:\\{rest}")
    else:
        m = re.match(r"^([a-zA-Z]):[\\/](.*)$", text)
        if m:
            drive = m.group(1).lower()
            rest = m.group(2).replace("\\", "/")
            return Path(f"/mnt/{drive}/{rest}")
    return Path(text).expanduser()


def classify_repo_tier(
    *,
    name: str,
    is_fork: bool,
    loc_estimate: int,
    has_manifest: bool,
    readme_excerpt: str,
    file_count: int = 1,
) -> tuple[GitRepoTier, str]:
    """根据 Fork 状态、代码规模、工程清单与命名模式自动划分 S / A / skip。"""
    if is_fork:
        return "skip", "Fork 仓库，默认建议略过以突出原创主导项目"
    if loc_estimate < 80 or file_count == 0:
        return "skip", "代码量过少或近似空仓，缺乏可提炼的工程证据"
    if _SKIP_NAME_RE.search(name) and loc_estimate < 800:
        return "skip", "命名符合练习/课程/演示特征且代码体量较小"
    if (has_manifest and loc_estimate >= 600) or (loc_estimate >= 1500 and len(readme_excerpt) >= 40):
        return "S", f"原创工程项目（约 {loc_estimate} 行代码，含工程清单与说明文档）"
    if loc_estimate >= 1500:
        return "S", f"原创高体量代码库（约 {loc_estimate} 行代码）"
    return "A", f"具备实质代码实现（约 {loc_estimate} 行），可作为辅助项目补充"


def _read_git_meta_local(repo_dir: Path) -> tuple[str, str, str]:
    """读取本地仓库的 (默认分支, 最新 commit SHA, origin URL)。"""
    branch = "main"
    sha = ""
    remote_url = ""
    _no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
    try:
        res = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--abbrev-ref", "HEAD"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=_no_window,
        )
        if res.returncode == 0 and res.stdout.strip():
            branch = res.stdout.strip()
        res_sha = subprocess.run(
            ["git", "-C", str(repo_dir), "rev-parse", "--short", "HEAD"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=_no_window,
        )
        if res_sha.returncode == 0:
            sha = res_sha.stdout.strip()
        res_url = subprocess.run(
            ["git", "-C", str(repo_dir), "config", "--get", "remote.origin.url"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=_no_window,
        )
        if res_url.returncode == 0:
            remote_url = res_url.stdout.strip()
    except Exception:
        # Fallback: 直接读 .git/HEAD
        head_file = repo_dir / ".git" / "HEAD"
        if head_file.is_file():
            head = head_file.read_text(encoding="utf-8", errors="ignore").strip()
            if head.startswith("ref:"):
                branch = head.split("/")[-1]
            else:
                sha = head[:7]
    return branch, sha, remote_url


def _scan_local_repo_stats(repo_dir: Path) -> dict[str, Any]:
    """轻量统计本地仓库语言分布、估算代码行数、工程清单与 README 首段。"""
    lang_counter: Counter[str] = Counter()
    loc_estimate = 0
    file_count = 0
    has_manifest = False

    for root, dirs, files in os.walk(repo_dir):
        dirs[:] = [d for d in dirs if d not in _IGNORED_DIRS and not d.startswith(".git")]
        for fname in files:
            low = fname.lower()
            if low in _MANIFEST_NAMES:
                has_manifest = True
            ext = Path(fname).suffix.lower()
            lang = _LANG_BY_EXT.get(ext)
            if not lang or low.endswith((".min.js", ".min.css", ".lock")):
                continue
            fpath = Path(root) / fname
            file_count += 1
            try:
                if fpath.stat().st_size > 256 * 1024:
                    continue
                lines = fpath.read_text(encoding="utf-8", errors="ignore").splitlines()
                non_empty = sum(1 for ln in lines if ln.strip())
                lang_counter[lang] += non_empty
                loc_estimate += non_empty
            except OSError:
                continue
            if file_count >= 500:
                break
        if file_count >= 500:
            break

    total_lang_lines = sum(lang_counter.values()) or 1
    languages_pct = {
        lang: round(lines * 100.0 / total_lang_lines, 1)
        for lang, lines in lang_counter.most_common(5)
    }

    readme_excerpt = ""
    for candidate in ("README.md", "readme.md", "README.zh-CN.md", "README.txt"):
        rpath = repo_dir / candidate
        if rpath.is_file():
            readme_excerpt = rpath.read_text(encoding="utf-8", errors="ignore").strip()[:600]
            break

    return {
        "languages": languages_pct,
        "loc_estimate": loc_estimate,
        "file_count": file_count,
        "has_manifest": has_manifest,
        "readme_excerpt": readme_excerpt,
    }


def _discover_local_git_dirs(root_path: Path) -> list[Path]:
    """支持传入单个 Git 仓库目录或包含多个子仓库的父目录（深度 ≤ 2）。"""
    resolved = root_path.resolve()
    if config.allowed_scan_roots and not any(
        resolved.is_relative_to(allowed) for allowed in config.allowed_scan_roots
    ):
        raise PermissionError("当前目录不在允许扫描的白名单内（REPOCV_ALLOWED_SCAN_ROOTS）")
    if not resolved.exists() or not resolved.is_dir():
        raise FileNotFoundError(f"本地目录不存在：{root_path}")
    if (resolved / ".git").exists():
        return [resolved]

    found: list[Path] = []
    for child in sorted(resolved.iterdir()):
        if not child.is_dir() or child.name in _IGNORED_DIRS:
            continue
        if (child / ".git").exists():
            found.append(child)
            continue
        # 再往下一层探测
        try:
            for grand in sorted(child.iterdir()):
                if grand.is_dir() and grand.name not in _IGNORED_DIRS and (grand / ".git").exists():
                    found.append(grand)
        except PermissionError:
            continue
    return found


def _upsert_repo(db: Session, payload: dict[str, Any]) -> GitRepository:
    existing = (
        db.query(GitRepository)
        .filter(
            GitRepository.provider == payload["provider"],
            GitRepository.full_name == payload["full_name"],
        )
        .first()
    )
    now = datetime.now(timezone.utc)
    if existing:
        for key in (
            "local_path",
            "remote_url",
            "is_private",
            "is_fork",
            "is_empty",
            "default_branch",
            "last_commit_sha",
            "languages_json",
            "loc_estimate",
            "readme_excerpt",
            "tier",
            "tier_reason",
        ):
            setattr(existing, key, payload[key])
        existing.last_scanned_at = now
        return existing

    repo = GitRepository(
        id=f"repo_{uuid.uuid4().hex[:10]}",
        provider=payload["provider"],
        full_name=payload["full_name"],
        local_path=payload["local_path"],
        remote_url=payload["remote_url"],
        is_private=payload["is_private"],
        is_fork=payload["is_fork"],
        is_empty=payload["is_empty"],
        default_branch=payload["default_branch"],
        last_commit_sha=payload["last_commit_sha"],
        languages_json=payload["languages_json"],
        loc_estimate=payload["loc_estimate"],
        readme_excerpt=payload["readme_excerpt"],
        tier=payload["tier"],
        tier_reason=payload["tier_reason"],
        selected_for_deep_read=(payload["tier"] == "S"),
        deep_read_status="idle",
        evidence_json={},
        token_budget_used=0,
        last_scanned_at=now,
    )
    db.add(repo)
    return repo


def run_git_inventory(
    db: Session,
    *,
    provider: GitProvider,
    target: str,
    include_private: bool = True,
    use_gh_cli: bool = False,
) -> list[GitRepository]:
    """执行 Stage 1 全量盘点与 S/A/skip 分档。"""
    results: list[GitRepository] = []

    if provider == "local":
        root_path = normalize_local_path(target)
        repo_dirs = _discover_local_git_dirs(root_path)
        if not repo_dirs:
            raise ValueError(f"在 {root_path} 下未检测到 Git 仓库（需包含 .git 目录）。")
        for rdir in repo_dirs:
            branch, sha, remote_url = _read_git_meta_local(rdir)
            stats = _scan_local_repo_stats(rdir)
            tier, reason = classify_repo_tier(
                name=rdir.name,
                is_fork=False,
                loc_estimate=stats["loc_estimate"],
                has_manifest=stats["has_manifest"],
                readme_excerpt=stats["readme_excerpt"],
                file_count=stats["file_count"],
            )
            full_name = f"local/{rdir.name}"
            repo = _upsert_repo(
                db,
                {
                    "provider": "local",
                    "full_name": full_name,
                    "local_path": str(rdir),
                    "remote_url": remote_url,
                    "is_private": False,
                    "is_fork": False,
                    "is_empty": stats["loc_estimate"] < 80,
                    "default_branch": branch,
                    "last_commit_sha": sha,
                    "languages_json": stats["languages"],
                    "loc_estimate": stats["loc_estimate"],
                    "readme_excerpt": stats["readme_excerpt"],
                    "tier": tier,
                    "tier_reason": reason,
                },
            )
            results.append(repo)
        db.commit()
        return sort_repos(results)

    if provider == "github":
        cfg = load_setting_dict(db, "git_github")
        token = str(cfg.get("token", "")).strip()
        if not token and (use_gh_cli or cfg.get("use_gh_cli")):
            token = resolve_gh_cli_token()
        headers = {"Accept": "application/vnd.github+json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"

        clean_target = target.strip().strip("/")
        gh_url_m = re.match(r"^https?://(?:www\.)?github\.com/([^/\s]+)/([^/\s#?]+)", clean_target, re.I)
        gh_slug_m = re.match(r"^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$", clean_target)
        single_gh = None
        if gh_url_m:
            single_gh = (gh_url_m.group(1), re.sub(r"\.git$", "", gh_url_m.group(2), flags=re.I))
        elif gh_slug_m:
            single_gh = (gh_slug_m.group(1), re.sub(r"\.git$", "", gh_slug_m.group(2), flags=re.I))

        repos_raw: list[dict[str, Any]] = []
        with httpx.Client(timeout=15.0) as client:
            if single_gh:
                r = client.get(
                    f"https://api.github.com/repos/{single_gh[0]}/{single_gh[1]}",
                    headers=headers,
                )
                if r.status_code == 200:
                    repos_raw = [r.json()]
                else:
                    raise RuntimeError(f"无法读取 GitHub 仓库 {single_gh[0]}/{single_gh[1]}（HTTP {r.status_code}）。")
            if not repos_raw and token and include_private:
                resp = client.get(
                    "https://api.github.com/user/repos",
                    headers=headers,
                    params={"per_page": 100, "sort": "updated", "affiliation": "owner,organization_member"},
                )
                if resp.status_code == 200:
                    all_mine = resp.json()
                    if clean_target:
                        repos_raw = [
                            r for r in all_mine
                            if r.get("owner", {}).get("login", "").lower() == clean_target.lower()
                            or r.get("full_name", "").lower().startswith(f"{clean_target.lower()}/")
                        ] or all_mine
                    else:
                        repos_raw = all_mine
            if not repos_raw:
                # 回退公开用户或组织仓库列表
                for endpoint in (
                    f"https://api.github.com/users/{clean_target}/repos",
                    f"https://api.github.com/orgs/{clean_target}/repos",
                ):
                    r = client.get(endpoint, headers=headers, params={"per_page": 100, "sort": "updated"})
                    if r.status_code == 200:
                        repos_raw = r.json()
                        break
            if not repos_raw:
                raise RuntimeError("未能获取 GitHub 仓库列表，请核对用户名/组织名或 Token 权限。")

            # 轻量拉取前 10 个非 fork 仓 README 首段
            readme_map: dict[str, str] = {}
            fetched = 0
            for item in repos_raw:
                if item.get("fork") or fetched >= 10:
                    continue
                fn = item.get("full_name", "")
                if not fn:
                    continue
                try:
                    rr = client.get(
                        f"https://api.github.com/repos/{fn}/readme",
                        headers={**headers, "Accept": "application/vnd.github.raw"},
                        timeout=6.0,
                    )
                    if rr.status_code == 200:
                        readme_map[fn] = rr.text.strip()[:600]
                        fetched += 1
                except Exception:
                    continue

        for item in repos_raw:
            fn = item.get("full_name", "")
            is_fork = bool(item.get("fork"))
            size_kb = int(item.get("size") or 0)
            loc_est = max(0, size_kb * 18)
            primary_lang = item.get("language") or ""
            readme = readme_map.get(fn) or str(item.get("description") or "")
            tier, reason = classify_repo_tier(
                name=item.get("name", fn),
                is_fork=is_fork,
                loc_estimate=loc_est,
                has_manifest=(size_kb >= 40),
                readme_excerpt=readme,
                file_count=1 if size_kb > 0 else 0,
            )
            repo = _upsert_repo(
                db,
                {
                    "provider": "github",
                    "full_name": fn,
                    "local_path": None,
                    "remote_url": item.get("html_url", ""),
                    "is_private": bool(item.get("private")),
                    "is_fork": is_fork,
                    "is_empty": size_kb == 0,
                    "default_branch": item.get("default_branch", "main"),
                    "last_commit_sha": "",
                    "languages_json": {primary_lang: 100.0} if primary_lang else {},
                    "loc_estimate": loc_est,
                    "readme_excerpt": readme,
                    "tier": tier,
                    "tier_reason": reason,
                },
            )
            if single_gh:
                repo.selected_for_deep_read = True
            results.append(repo)
        db.commit()
        return sort_repos(results)

    # Gitee 盘点（支持单仓 URL 或 owner/repo 直达）
    cfg = load_setting_dict(db, "git_gitee")
    token = str(cfg.get("token", "")).strip()
    clean_target = target.strip().strip("/")
    gt_url_m = re.match(r"^https?://(?:www\.)?gitee\.com/([^/\s]+)/([^/\s#?]+)", clean_target, re.I)
    gt_slug_m = re.match(r"^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$", clean_target)
    single_gt = None
    if gt_url_m:
        single_gt = (gt_url_m.group(1), re.sub(r"\.git$", "", gt_url_m.group(2), flags=re.I))
    elif gt_slug_m:
        single_gt = (gt_slug_m.group(1), re.sub(r"\.git$", "", gt_slug_m.group(2), flags=re.I))

    params: dict[str, Any] = {"per_page": 100, "sort": "updated"}
    if token:
        params["access_token"] = token
    with httpx.Client(timeout=15.0) as client:
        if single_gt:
            resp = client.get(
                f"https://gitee.com/api/v5/repos/{single_gt[0]}/{single_gt[1]}",
                params={"access_token": token} if token else None,
            )
            if resp.status_code != 200:
                raise RuntimeError(
                    f"无法读取 Gitee 仓库 {single_gt[0]}/{single_gt[1]}（HTTP {resp.status_code}）。"
                )
            items = [resp.json()]
        else:
            endpoint = (
                "https://gitee.com/api/v5/user/repos"
                if (token and include_private and not clean_target)
                else f"https://gitee.com/api/v5/users/{clean_target}/repos"
            )
            resp = client.get(endpoint, params=params)
            if resp.status_code != 200:
                raise RuntimeError(f"Gitee API 返回 HTTP {resp.status_code}，请检查用户名或令牌。")
            items = resp.json()

    for item in items:
        fn = item.get("full_name", "")
        is_fork = bool(item.get("fork"))
        lang = item.get("language") or ""
        desc = str(item.get("description") or "")
        loc_est = 900 if not is_fork and desc else 200
        tier, reason = classify_repo_tier(
            name=item.get("name", fn),
            is_fork=is_fork,
            loc_estimate=loc_est,
            has_manifest=bool(lang),
            readme_excerpt=desc,
            file_count=1 if lang else 0,
        )
        repo = _upsert_repo(
            db,
            {
                "provider": "gitee",
                "full_name": fn,
                "local_path": None,
                "remote_url": item.get("html_url", ""),
                "is_private": bool(item.get("private")),
                "is_fork": is_fork,
                "is_empty": not lang and not desc,
                "default_branch": item.get("default_branch", "master"),
                "last_commit_sha": "",
                "languages_json": {lang: 100.0} if lang else {},
                "loc_estimate": loc_est,
                "readme_excerpt": desc,
                "tier": tier,
                "tier_reason": reason,
            },
        )
        if single_gt:
            repo.selected_for_deep_read = True
        results.append(repo)
    db.commit()
    return sort_repos(results)


def sort_repos(repos: list[GitRepository]) -> list[GitRepository]:
    tier_order = {"S": 0, "A": 1, "skip": 2}
    return sorted(repos, key=lambda r: (tier_order.get(r.tier, 9), -(r.loc_estimate or 0), r.full_name))


def _score_source_priority(rel_path: str) -> int:
    low = rel_path.lower().replace("\\", "/")
    name = Path(low).name
    if name in ("readme.md", "readme.zh-cn.md"):
        return 1
    if name in _MANIFEST_NAMES:
        return 2
    if re.search(r"(results?|benchmarks?|metrics?).*\.(json|csv)$", low):
        return 3
    if any(low.startswith(f"{h}/") or f"/{h}/" in low for h in _HIGH_VALUE_DIR_HINTS):
        if Path(low).suffix in _LANG_BY_EXT and not re.search(r"(\.test\.|\.spec\.|migrations/)", low):
            return 4
    if Path(low).suffix in _LANG_BY_EXT:
        return 5
    return 9


def _extract_metrics_from_data(rel_path: str, content: str) -> list[str]:
    """从结果 JSON/CSV 文件中轻量提取可读量化指标片段。"""
    snippets: list[str] = []
    if rel_path.lower().endswith(".json"):
        try:
            obj = json.loads(content)
            if isinstance(obj, dict):
                for k, v in obj.items():
                    if isinstance(v, (int, float)) and not isinstance(v, bool):
                        snippets.append(f"{k}={v}")
                    elif isinstance(v, str) and re.search(r"\d+(?:\.\d+)?(?:%|ms|s|qps|fps)?", v, re.I):
                        snippets.append(f"{k}={v}")
                    if len(snippets) >= 12:
                        break
        except json.JSONDecodeError:
            pass
    elif rel_path.lower().endswith(".csv"):
        lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
        if len(lines) >= 2:
            snippets.append(f"CSV 表头: {lines[0][:120]}")
            snippets.append(f"样例行: {lines[1][:120]}")
    return snippets


def _extract_dependencies(manifests: dict[str, str]) -> list[str]:
    """从依赖清单文件提取真实技术栈名词。"""
    deps: list[str] = []
    for rel, txt in manifests.items():
        low = rel.lower()
        if low.endswith("package.json"):
            try:
                data = json.loads(txt)
                for sec in ("dependencies", "devDependencies"):
                    for name in (data.get(sec) or {}).keys():
                        if name not in deps:
                            deps.append(name)
            except json.JSONDecodeError:
                pass
        elif low.endswith("requirements.txt"):
            for line in txt.splitlines():
                clean = line.split("#")[0].strip()
                if not clean:
                    continue
                pkg = re.split(r"[>=<~!\[ ]", clean)[0].strip()
                if pkg and pkg not in deps:
                    deps.append(pkg)
        elif low.endswith("pyproject.toml"):
            for m in re.finditer(r'"([A-Za-z0-9_.-]+)(?:[>=<~][^"]*)?"', txt):
                pkg = m.group(1)
                if pkg and len(pkg) <= 32 and pkg not in deps:
                    deps.append(pkg)
        elif low.endswith("go.mod"):
            for m in re.finditer(r"^\s*([a-zA-Z0-9._-]+/[a-zA-Z0-9._/-]+)\s+v", txt, re.M):
                pkg = m.group(1).split("/")[-1]
                if pkg not in deps:
                    deps.append(pkg)
    return deps[:20]


def collect_repo_context(
    repo: GitRepository,
    *,
    max_tokens: int = 12000,
    github_token: str = "",
    gitee_token: str = "",
    emit: Callable[..., None] | None = None,
) -> dict[str, Any]:
    """Stage 2：按高价值优先级与字符预算读取仓库核心证据。"""
    char_budget = max_tokens * 3
    used_chars = 0
    tree: list[str] = []
    manifests: dict[str, str] = {}
    code_samples: dict[str, str] = {}
    metric_snippets: list[str] = []
    readme = repo.readme_excerpt or ""

    def _consume(rel_path: str, text: str, max_slice: int) -> str:
        nonlocal used_chars
        remaining = char_budget - used_chars
        if remaining <= 0:
            return ""
        allowed = min(remaining, max_slice)
        chunk = text[:allowed]
        used_chars += len(chunk)
        if emit:
            emit(
                "file_read",
                {
                    "repo_id": repo.id,
                    "repo_name": repo.full_name,
                    "file": rel_path,
                    "chars_read": len(chunk),
                    "token_budget_used": used_chars // 3,
                    "token_budget_max": max_tokens,
                },
            )
        return chunk

    if repo.provider == "local" and repo.local_path:
        rdir = Path(repo.local_path)
        if not rdir.is_dir():
            raise FileNotFoundError(f"本地仓库目录已移动或删除：{rdir}")
        candidates: list[tuple[int, str, Path]] = []
        for root, dirs, files in os.walk(rdir):
            dirs[:] = [d for d in dirs if d not in _IGNORED_DIRS and not d.startswith(".git")]
            for fname in files:
                fpath = Path(root) / fname
                rel = fpath.relative_to(rdir).as_posix()
                if len(tree) < 100:
                    tree.append(rel)
                prio = _score_source_priority(rel)
                if prio <= 5:
                    candidates.append((prio, rel, fpath))

        candidates.sort(key=lambda x: (x[0], len(x[1]), x[1]))
        for prio, rel, fpath in candidates:
            if used_chars >= char_budget:
                break
            try:
                if fpath.stat().st_size > 160 * 1024:
                    continue
                content = fpath.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue

            if prio == 1:
                readme = _consume(rel, content, 4200)
            elif prio == 2:
                manifests[rel] = _consume(rel, content, 2600)
            elif prio == 3:
                chunk = _consume(rel, content, 2200)
                if chunk:
                    metric_snippets.extend(_extract_metrics_from_data(rel, chunk))
            else:
                if len(code_samples) < 8:
                    code_samples[rel] = _consume(rel, content, 2400)
    elif repo.provider == "github":
        headers = {"Accept": "application/vnd.github+json"}
        if github_token:
            headers["Authorization"] = f"Bearer {github_token}"
        with httpx.Client(timeout=12.0) as client:
            tree_resp = client.get(
                f"https://api.github.com/repos/{repo.full_name}/git/trees/{repo.default_branch}?recursive=1",
                headers=headers,
            )
            remote_files: list[str] = []
            if tree_resp.status_code == 200:
                for node in (tree_resp.json().get("tree") or []):
                    if node.get("type") == "blob":
                        p = str(node.get("path", ""))
                        if not any(part in _IGNORED_DIRS for part in p.split("/")):
                            remote_files.append(p)
                            if len(tree) < 100:
                                tree.append(p)
            ranked = sorted(
                ((_score_source_priority(p), p) for p in remote_files if _score_source_priority(p) <= 4),
                key=lambda x: (x[0], len(x[1]), x[1]),
            )
            for prio, rel in ranked[:12]:
                if used_chars >= char_budget:
                    break
                rr = client.get(
                    f"https://raw.githubusercontent.com/{repo.full_name}/{repo.default_branch}/{rel}",
                    headers={"Authorization": f"Bearer {github_token}"} if github_token else {},
                    timeout=8.0,
                )
                if rr.status_code != 200:
                    continue
                if prio == 1:
                    readme = _consume(rel, rr.text, 4200)
                elif prio == 2:
                    manifests[rel] = _consume(rel, rr.text, 2600)
                elif prio == 3:
                    chunk = _consume(rel, rr.text, 2200)
                    metric_snippets.extend(_extract_metrics_from_data(rel, chunk))
                else:
                    code_samples[rel] = _consume(rel, rr.text, 2200)
    else:
        # Gitee 轻量回退：复用已拉取 README 与语言信息
        if gitee_token and emit:
            emit("warning", {"repo_id": repo.id, "message": "Gitee 仓库当前按 README 与元信息精简取证。"})
        used_chars = len(readme)

    deps = _extract_dependencies(manifests)
    return {
        "repo_full_name": repo.full_name,
        "provider": repo.provider,
        "commit_sha": repo.last_commit_sha or repo.default_branch,
        "tree_summary": tree[:80],
        "readme": readme,
        "manifests": manifests,
        "dependencies": deps,
        "code_samples": code_samples,
        "metric_snippets": metric_snippets[:12],
        "token_budget_used": used_chars // 3,
    }
