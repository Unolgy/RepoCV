# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller --onedir 打包规范：输出无控制台黑框的 repocv-backend Sidecar。"""

import os
import sys
from pathlib import Path
from PyInstaller.utils.hooks import collect_submodules

block_cipher = None

# Conda Windows 环境下把 Library\bin 加入 PATH，确保 PyInstaller 正确解析 libjpeg / mkl_rt.2 等 DLL
CONDA_LIB_BIN = Path(sys.prefix) / "Library" / "bin"
if CONDA_LIB_BIN.is_dir():
    os.environ["PATH"] = f"{CONDA_LIB_BIN}{os.pathsep}{os.environ.get('PATH', '')}"

BACKEND_DIR = Path(SPECPATH).resolve()
ROOT_DIR = BACKEND_DIR.parent
SHARED_TEMPLATES_DIR = ROOT_DIR / "shared" / "templates"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"

binaries = []
if CONDA_LIB_BIN.is_dir():
    for dll_name in (
        "libjpeg.dll",
        "libpng16.dll",
        "libtiff.dll",
        "libwebp.dll",
        "libwebpdemux.dll",
        "libwebpmux.dll",
        "openjp2.dll",
        "lcms2.dll",
        "freetype.dll",
        "zlib.dll",
        "libiomp5md.dll",
        "mkl_rt.2.dll",
    ):
        cand = CONDA_LIB_BIN / dll_name
        if cand.is_file():
            binaries.append((str(cand), "."))

datas = []
if SHARED_TEMPLATES_DIR.is_dir():
    datas.append((str(SHARED_TEMPLATES_DIR), "shared/templates"))
if FRONTEND_DIST_DIR.is_dir():
    datas.append((str(FRONTEND_DIST_DIR), "frontend/dist"))

hiddenimports = [
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "multipart",
    "python_multipart",
    "sqlalchemy.dialects.sqlite",
    "pydantic",
    "cv2",
    "PIL",
    "PIL.Image",
    "fitz",
    "pymupdf",
    "docx",
    "cryptography",
    "cryptography.fernet",
    "httpx",
    "anyio._backends._asyncio",
    *[m for m in collect_submodules("app") if not m.startswith("app.mcp_server")],
]

excludes = [
    "app.mcp_server",
    "mcp",
    "torch",
    "torchvision",
    "torchaudio",
    "scipy",
    "matplotlib",
    "pandas",
    "sklearn",
    "scikit-learn",
    "skimage",
    "transformers",
    "datasets",
    "tokenizers",
    "bitsandbytes",
    "ml_dtypes",
    "langchain",
    "langchain_core",
    "langchain_community",
    "langchain_classic",
    "langchain_text_splitters",
    "langgraph",
    "langsmith",
    "sentry_sdk",
    "plotly",
    "altair",
    "narwhals",
    "moviepy",
    "imageio",
    "imageio_ffmpeg",
    "pygame",
    "av",
    "librosa",
    "soundfile",
    "nbformat",
    "nbconvert",
    "fsspec",
    "grpc",
    "cloudpickle",
    "IPython",
    "jupyter",
    "notebook",
    "ipykernel",
    "ipywidgets",
    "traitlets",
    "debugpy",
    "pydevd",
    "jedi",
    "parso",
    "prompt_toolkit",
    "tkinter",
    "playwright",
    "pytest",
    "selenium",
    "gradio",
    "streamlit",
    "tensorflow",
    "keras",
    "onnxruntime",
    "numba",
    "llvmlite",
    "sympy",
    "bokeh",
    "dask",
    "pyarrow",
    "zmq",
    "PyQt5",
    "PyQt6",
    "PySide6",
    "qtpy",
    "win32com",
    "pythoncom",
    "pywintypes",
    "cv2.typing",
    "lxml.html.clean",
]

a = Analysis(
    ["desktop_sidecar.py"],
    pathex=[str(BACKEND_DIR)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="repocv-backend",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="repocv-backend",
)
