"""Admin endpoints behind the dashboard design: settings, eval results, documentation gaps,
webhook test and lead webhook retry."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app import ratelimit
from app.auth import Admin, Editor, block_in_demo
from app.config import get_settings
from app.db import get_session
from app.jobs import enqueue
from app.models import Lead

router = APIRouter(prefix="/api/admin")
DB = Annotated[AsyncSession, Depends(get_session)]
RESULTS = Path(__file__).resolve().parents[2] / "eval" / "results.json"


def api_base(request: Request) -> str:
    """Public base URL of this API, as the browser sees it (respects proxy headers)."""
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    return f"{proto}://{host}".rstrip("/")


@router.get("/settings")
async def settings_view(request: Request, _auth: Editor) -> dict[str, Any]:
    """Read-only: configuration is environment-managed (stateless containers)."""
    s = get_settings()
    used = await ratelimit.peek("demo:daily_answers", 86400) if s.demo_mode else 0
    return {
        "product_name": s.product_name,
        "api_base": api_base(request),
        "allowed_origins": s.allowed_origin_list,
        "admin_origin": s.admin_origin,
        "idk_threshold": s.idk_threshold,
        "retrieval_top_k": s.retrieval_top_k,
        "retrieval_mode": s.retrieval_mode,
        "reranker": s.reranker,
        "llm_model": s.llm_model,
        "embedding_model": s.embedding_model,
        "embedding_dim": s.embedding_dim,
        "demo_mode": s.demo_mode,
        "demo_daily_answers": s.demo_daily_answers,
        "demo_answers_used": used,
        "rate_limit_per_ip": s.rate_limit_per_ip,
        "crawl_max_pages": s.crawl_max_pages,
        "worker_mode": s.worker_mode,
        "max_upload_mb": s.max_upload_mb,
        "lead_webhook_configured": bool(s.lead_webhook_url),
    }


@router.get("/eval")
async def eval_results(_auth: Editor) -> dict[str, Any]:
    """The committed eval/results.json, if `make eval` has produced one."""
    if not RESULTS.exists():
        return {"available": False}
    try:
        data: dict[str, Any] = json.loads(RESULTS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"available": False}
    return {"available": True, **data}


UNANSWERED_SQL = text(
    """
    WITH ordered AS (
        SELECT m.conversation_id, m.role, m.text, m.idk, m.created_at, m.retrieval_scores,
               lag(m.text) OVER w AS prev_text, lag(m.role) OVER w AS prev_role
        FROM messages m
        WHERE m.created_at > now() - make_interval(days => :days)
        WINDOW w AS (PARTITION BY m.conversation_id ORDER BY m.created_at)
    )
    SELECT lower(trim(prev_text)) AS key, min(prev_text) AS question, count(*) AS freq,
           max((retrieval_scores->>'best')::float) AS best_score,
           max(created_at) AS last_seen,
           (array_agg(conversation_id ORDER BY created_at DESC))[1] AS conversation_id
    FROM ordered
    WHERE role = 'assistant' AND idk AND prev_role = 'user'
    GROUP BY 1
    ORDER BY freq DESC, last_seen DESC
    LIMIT :limit
    """
)


@router.get("/unanswered")
async def unanswered(
    _auth: Editor, session: DB, days: int = 7, limit: int = 10
) -> list[dict[str, Any]]:
    """Questions the bot couldn't answer: the documentation gaps to fill first."""
    rows = (
        await session.execute(
            UNANSWERED_SQL,
            {
                "days": max(1, min(days, 90)),
                "limit": max(1, min(limit, 50)),
            },
        )
    ).all()
    return [
        {
            "question": r.question,
            "count": int(r.freq),
            "best_score": None if r.best_score is None else round(float(r.best_score), 3),
            "last_seen": r.last_seen,
            "conversation_id": str(r.conversation_id),
        }
        for r in rows
    ]


@router.post("/settings/test-webhook", dependencies=[Depends(block_in_demo)])
async def test_webhook(_auth: Admin) -> dict[str, Any]:
    """Send a clearly marked test event to LEAD_WEBHOOK_URL."""
    url = get_settings().lead_webhook_url
    if not url:
        raise HTTPException(409, "LEAD_WEBHOOK_URL is not configured")
    event_id = uuid.uuid4()
    body = {
        "id": str(event_id),
        "test": True,
        "name": "Test lead",
        "email": "test@example.com",
        "question": "Webhook test from Support Copilot",
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.post(
                url,
                json=body,
                headers={
                    "Idempotency-Key": f"test-{event_id}",
                    "User-Agent": "rag-support-copilot",
                },
            )
    except httpx.HTTPError as exc:
        return {"ok": False, "status_code": None, "error": type(exc).__name__}
    return {
        "ok": r.is_success,
        "status_code": r.status_code,
        "error": None if r.is_success else f"HTTP {r.status_code}",
    }


@router.post("/leads/{lead_id}/retry-webhook", dependencies=[Depends(block_in_demo)])
async def retry_lead_webhook(lead_id: uuid.UUID, _auth: Editor, session: DB) -> dict[str, Any]:
    s = get_settings()
    if not s.lead_webhook_url:
        raise HTTPException(409, "LEAD_WEBHOOK_URL is not configured")
    lead = await session.get(Lead, lead_id, with_for_update=True)
    if lead is None:
        raise HTTPException(404, "lead not found")
    if lead.webhook_status == "delivered":
        raise HTTPException(409, "already delivered")
    lead.webhook_status = "pending"
    # A new job per manual retry; the receiver still dedupes on Idempotency-Key lead-<id>.
    job = await enqueue(
        session,
        "webhook",
        payload={
            "lead_id": str(lead.id),
            "max_attempts": s.job_max_attempts,
        },
        idempotency_key=f"lead-webhook:{lead.id}:retry:{lead.webhook_attempts}",
    )
    return {"ok": True, "job_id": str(job.id)}
