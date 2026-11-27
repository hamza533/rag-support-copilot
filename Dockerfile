# API + worker image. Multi-stage: build widget.js with Node, then a slim Python runtime.
# Base images are pinned by tag; Dependabot keeps them current.

FROM node:26.13.1-bookworm-slim AS widget
WORKDIR /widget
COPY widget/package.json widget/package-lock.json ./
# Optional registry mirror for slow or restricted networks (default: registry.npmjs.org).
ARG NPM_REGISTRY=
# Cache mount + retries: a flaky registry connection resumes instead of starting over.
RUN --mount=type=cache,target=/root/.npm \
    for i in 1 2 3; do \
      npm ci --no-audit --no-fund --prefer-offline --fetch-retries=5 --fetch-retry-mintimeout=5000 \
        ${NPM_REGISTRY:+--registry=$NPM_REGISTRY} && break; \
      [ "$i" = 3 ] && exit 1; sleep 10; \
    done
COPY widget/ ./
RUN npm run build -- --outfile=/out/widget.js && npm run size -- /out/widget.js

FROM ghcr.io/astral-sh/uv:0.5.11-python3.12-bookworm-slim AS build
ARG INSTALL_RERANKER=false
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    if [ "$INSTALL_RERANKER" = "true" ]; then EXTRA="--extra reranker"; else EXTRA=""; fi; \
    uv sync --frozen --no-dev --no-install-project $EXTRA
COPY app ./app
COPY eval ./eval
COPY migrations ./migrations
COPY alembic.ini README.md ./
RUN --mount=type=cache,target=/root/.cache/uv \
    if [ "$INSTALL_RERANKER" = "true" ]; then EXTRA="--extra reranker"; else EXTRA=""; fi; \
    uv sync --frozen --no-dev $EXTRA

FROM python:3.12.8-slim-bookworm AS runtime
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PATH="/app/.venv/bin:$PATH" \
    HF_HOME=/app/.cache/huggingface
# The pinned Python tag freezes its Debian point release; pull in Debian security fixes
# (CI's Trivy scan fails on fixable CRITICAL CVEs, e.g. in openssl and gnutls).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*
RUN groupadd --system --gid 10001 app && useradd --system --uid 10001 --gid app --home /app app
WORKDIR /app
COPY --from=build --chown=app:app /app /app
COPY --from=widget --chown=app:app /out/widget.js /app/app/static/widget.js
COPY --chown=app:app sample_data ./sample_data
COPY --chown=app:app docker/entrypoint.sh /entrypoint.sh
RUN chmod 0755 /entrypoint.sh && mkdir -p /app/.cache /app/eval/.cache /app/eval/runs \
    && chown -R app:app /app/.cache /app/eval
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/health',timeout=4)"
ENTRYPOINT ["/entrypoint.sh"]
CMD ["api"]
