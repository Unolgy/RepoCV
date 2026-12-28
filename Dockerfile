# Stage 1: Build React/Vite frontend
FROM node:22-slim AS frontend-builder
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
COPY shared/ /build/shared/
RUN npm run build

# Stage 2: Python backend + Chromium + CJK fonts serving API and SPA in one process
FROM python:3.11-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    REPOCV_HOST=0.0.0.0 \
    REPOCV_PORT=8765 \
    REPOCV_DATA_DIR=/app/data \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN apt-get update && apt-get install -y --no-install-recommends \
    fonts-noto-cjk \
    fonts-liberation \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/pyproject.toml /app/backend/
RUN pip install --no-cache-dir /app/backend && \
    playwright install --with-deps chromium && \
    chmod -R a+rx /ms-playwright

COPY shared/ /app/shared/
COPY backend/ /app/backend/
COPY --from=frontend-builder /build/frontend/dist /app/frontend/dist

RUN groupadd -r repocv && useradd -r -g repocv -d /app -s /sbin/nologin repocv && \
    mkdir -p /app/data && \
    chown -R repocv:repocv /app/data
VOLUME ["/app/data"]
EXPOSE 8765

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8765/api/v1/health || exit 1

USER repocv
WORKDIR /app/backend
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8765"]
