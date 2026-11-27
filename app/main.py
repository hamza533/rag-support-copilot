"""FastAPI application: middleware, routers and the embedded worker."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import __version__, llm
from app.api import admin, insights, public
from app.config import get_settings
from app.db import dispose_engine
from app.jobs import Worker
from app.logging_setup import configure_logging, request_id_var

log = logging.getLogger("app")


def _init_sentry() -> None:
    dsn = get_settings().sentry_dsn
    if not dsn:
        return
    import sentry_sdk

    # send_default_pii=False keeps IPs, cookies and bodies out of error reports.
    sentry_sdk.init(
        dsn=dsn,
        traces_sample_rate=0.0,
        send_default_pii=False,
        release=f"rag-support-copilot@{__version__}",
    )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    s = get_settings()
    configure_logging(s.log_level)
    _init_sentry()
    if s.uses_default_secret and s.cookie_secure:
        log.warning("SESSION_SECRET is the default value; set a random secret in production")
    if s.reranker == "on":
        from app.rerank import warm_up

        await asyncio.to_thread(warm_up)
    worker: Worker | None = None
    task: asyncio.Task[None] | None = None
    if s.worker_mode == "embedded":
        # Free hosts (Render free) have no background workers: run the queue in-process.
        worker = Worker()
        task = asyncio.create_task(worker.run())
    log.info(
        "api_started",
        extra={
            "version": __version__,
            "worker_mode": s.worker_mode,
            "demo_mode": s.demo_mode,
            "llm_provider": s.llm_provider,
        },
    )
    try:
        yield
    finally:
        if worker is not None and task is not None:
            await worker.stop()
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        await llm.aclose()
        await dispose_engine()


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        title="RAG Support Copilot API",
        version=__version__,
        lifespan=lifespan,
        docs_url=None if s.demo_mode else "/docs",
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token", "X-Request-ID"],
        max_age=600,
    )

    @app.middleware("http")
    async def request_context(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        incoming = request.headers.get("x-request-id", "")
        rid = (
            incoming
            if incoming.replace("-", "").isalnum() and len(incoming) <= 64
            else uuid.uuid4().hex
        )
        token = request_id_var.set(rid)
        start = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            log.exception("unhandled_error", extra={"path": request.url.path})
            response = JSONResponse({"detail": "internal error", "request_id": rid}, 500)
        finally:
            request_id_var.reset(token)
        response.headers["X-Request-ID"] = rid
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        if request.url.path != "/docs":
            response.headers.setdefault(
                "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
            )
        if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=63072000; includeSubDomains"
            )
        if request.url.path not in ("/health", "/ready"):
            log.info(
                "request",
                extra={
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "duration_ms": int((time.perf_counter() - start) * 1000),
                    "request_id": rid,
                },
            )
        return response

    app.include_router(public.router)
    app.include_router(admin.router)
    app.include_router(insights.router)
    return app


app = create_app()
