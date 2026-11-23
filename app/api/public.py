"""Public endpoints used by the embeddable widget, plus health checks."""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select, text

from app import ratelimit
from app.answer import AnswerResult, answer
from app.config import get_settings
from app.db import session_scope
from app.jobs import enqueue
from app.llm import ChatTurn
from app.models import Conversation, Lead, Message

log = logging.getLogger(__name__)
router = APIRouter()

WIDGET_JS = Path(__file__).resolve().parent.parent / "static" / "widget.js"
DEMO_LIMIT_MESSAGE = "Demo limit reached — try again tomorrow."


# --------------------------------------------------------------------------- guards


def check_origin(request: Request) -> str:
    """Browser-side origin allow-list. NOT authentication: non-browser clients can send any
    Origin header (or none), which is why the per-IP rate limit below always applies."""
    origin = (request.headers.get("origin") or "").rstrip("/")
    if origin and origin not in get_settings().allowed_origin_list:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "origin not allowed")
    return origin


async def per_ip_limit(request: Request) -> None:
    ip = ratelimit.client_ip(request)
    if not await ratelimit.hit(f"ip:{ip}:public", 60, get_settings().rate_limit_per_ip):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many requests. Please wait a minute and try again.",
        )


Origin = Annotated[str, Depends(check_origin)]


# --------------------------------------------------------------------------- health


@router.get("/health", include_in_schema=False)
async def health() -> dict[str, str]:
    """Liveness: the process is up. No dependencies checked (used for Render wake-up)."""
    return {"status": "ok"}


@router.get("/ready", include_in_schema=False)
async def ready() -> JSONResponse:
    """Readiness: the database is reachable and migrated."""
    try:
        async with session_scope() as session:
            await session.execute(text("SELECT 1 FROM alembic_version LIMIT 1"))
            await session.execute(text("SELECT 1 FROM pg_extension WHERE extname = 'vector'"))
    except Exception as exc:
        log.warning("not_ready", extra={"error": type(exc).__name__})
        return JSONResponse({"status": "unavailable", "database": "down"}, status_code=503)
    return JSONResponse({"status": "ready", "database": "ok"})


@router.get("/widget.js", include_in_schema=False)
async def widget_js() -> FileResponse:
    if not WIDGET_JS.exists():
        raise HTTPException(404, "widget not built: run `make widget`")
    return FileResponse(
        WIDGET_JS,
        media_type="application/javascript",
        headers={
            "Cache-Control": "public, max-age=300",
            "Cross-Origin-Resource-Policy": "cross-origin",
        },
    )


# --------------------------------------------------------------------------- config


@router.get("/api/public/config")
async def public_config(_origin: Origin, bot_id: str = "default") -> dict[str, Any]:
    s = get_settings()
    out: dict[str, Any] = {
        "bot_id": bot_id,
        "product_name": s.product_name,
        "greeting": f"Hi! Ask me anything about {s.product_name}. "
        "I answer from the official docs and link my sources.",
        "demo_mode": s.demo_mode,
    }
    if s.demo_mode:
        out["demo_answers_used"] = await ratelimit.peek("demo:daily_answers", 86400)
        out["demo_daily_answers"] = s.demo_daily_answers
    return out


# --------------------------------------------------------------------------- chat


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    conversation_id: uuid.UUID | None = None
    bot_id: str = Field(default="default", max_length=64)

    @field_validator("message")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("message is empty")
        return v


def sse(event: str, data: dict[str, Any]) -> bytes:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode()


async def _load_history(conversation_id: uuid.UUID) -> list[ChatTurn]:
    turns = get_settings().history_turns
    async with session_scope() as session:
        rows = (
            await session.scalars(
                select(Message)
                .where(Message.conversation_id == conversation_id)
                # Tie-break so an answer never sorts before its question.
                .order_by(Message.created_at.desc(), Message.role.asc())
                .limit(turns)
            )
        ).all()
    return [ChatTurn("user" if m.role == "user" else "assistant", m.text) for m in reversed(rows)]


def done_payload(r: AnswerResult, message_id: uuid.UUID) -> dict[str, Any]:
    return {
        "message_id": str(message_id),
        "text": r.text,
        "idk": r.idk,
        "lead_form": r.idk,
        "citations": [c.as_dict() for c in r.citations],
        "usage": {
            "tokens_in": r.tokens_in,
            "tokens_out": r.tokens_out,
            "estimated_paid_cost_usd": r.cost_usd,
        },
        "timing": {"ttft_ms": r.ttft_ms, "total_ms": r.total_ms},
    }


@router.post("/api/chat", dependencies=[Depends(per_ip_limit)])
async def chat(body: ChatIn, origin: Origin) -> StreamingResponse:
    s = get_settings()
    # Explicit times: both rows are written in one transaction, where now() is identical,
    # so ordering by created_at could put the answer before its question.
    asked_at = datetime.now(UTC)
    async with session_scope() as session:
        conv = (
            await session.get(Conversation, body.conversation_id) if body.conversation_id else None
        )
        if conv is None:
            conv = Conversation(origin=origin[:200])
            session.add(conv)
            await session.flush()
        conversation_id = conv.id

    demo_capped = s.demo_mode and not await ratelimit.hit(
        "demo:daily_answers", 86400, s.demo_daily_answers
    )

    async def events() -> AsyncIterator[bytes]:
        yield sse("meta", {"conversation_id": str(conversation_id)})
        if demo_capped:
            yield sse("limit", {"message": DEMO_LIMIT_MESSAGE, "lead_form": True})
            return
        history = await _load_history(conversation_id)
        result: AnswerResult | None = None
        try:
            async for kind, value in answer(body.message, history):
                if kind == "token":
                    yield sse("token", {"text": value})
                else:
                    result = value
        except Exception:
            log.exception("answer_failed", extra={"conversation_id": str(conversation_id)})
            yield sse("error", {"message": "Sorry, something went wrong. Please try again."})
            return
        assert result is not None
        async with session_scope() as session:
            session.add(
                Message(
                    conversation_id=conversation_id,
                    role="user",
                    text=body.message,
                    created_at=asked_at,
                )
            )
            await session.flush()
            msg = Message(
                conversation_id=conversation_id,
                role="assistant",
                text=result.text,
                citations=[c.as_dict() for c in result.citations],
                retrieval_scores=result.retrieval_scores(),
                idk=result.idk,
                ttft_ms=result.ttft_ms,
                total_ms=result.total_ms,
                tokens_in=result.tokens_in,
                tokens_out=result.tokens_out,
                cost_usd=result.cost_usd,
                created_at=datetime.now(UTC),
            )
            session.add(msg)
            await session.flush()
            message_id = msg.id
        log.info(
            "answered",
            extra={
                "conversation_id": str(conversation_id),
                "idk": result.idk,
                "idk_reason": result.idk_reason,
                "citations": len(result.citations),
                "removed_citations": len(result.removed_citations),
                "ttft_ms": result.ttft_ms,
                "total_ms": result.total_ms,
                "tokens_in": result.tokens_in,
                "tokens_out": result.tokens_out,
            },
        )
        yield sse("done", done_payload(result, message_id))

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


# --------------------------------------------------------------------------- feedback


class FeedbackIn(BaseModel):
    conversation_id: uuid.UUID
    message_id: uuid.UUID
    value: Literal[1, -1]


@router.post("/api/feedback", dependencies=[Depends(per_ip_limit)])
async def feedback(body: FeedbackIn, _origin: Origin) -> dict[str, bool]:
    async with session_scope() as session:
        msg = await session.get(Message, body.message_id)
        # The conversation ID acts as a capability: only its holder can rate its messages.
        if msg is None or msg.conversation_id != body.conversation_id or msg.role != "assistant":
            raise HTTPException(404, "message not found")
        msg.feedback = body.value
    return {"ok": True}


# --------------------------------------------------------------------------- leads


class LeadIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    question: str = Field(min_length=1, max_length=2000)
    conversation_id: uuid.UUID | None = None
    website: str = Field(default="", max_length=200)  # honeypot: humans leave it empty


@router.post("/api/leads", status_code=201)
async def create_lead(body: LeadIn, request: Request, _origin: Origin) -> dict[str, Any]:
    ip = ratelimit.client_ip(request)
    if not await ratelimit.hit(f"ip:{ip}:lead", 3600, 10):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many submissions.")
    if body.website:
        return {"ok": True}  # bot filled the hidden field; pretend success, store nothing
    s = get_settings()
    async with session_scope() as session:
        conv_id = body.conversation_id
        if conv_id and await session.get(Conversation, conv_id) is None:
            conv_id = None
        lead = Lead(
            name=body.name.strip(),
            email=str(body.email).lower(),
            question=body.question.strip(),
            conversation_id=conv_id,
            webhook_status="pending" if s.lead_webhook_url else "not_configured",
            webhook_attempts=0,
        )
        session.add(lead)
        await session.flush()
        if s.lead_webhook_url:
            await enqueue(
                session,
                "webhook",
                payload={
                    "lead_id": str(lead.id),
                    "max_attempts": s.job_max_attempts,
                },
                idempotency_key=f"lead-webhook:{lead.id}",
            )
        lead_id = lead.id
    log.info("lead_captured", extra={"lead_id": str(lead_id)})
    return {"ok": True, "id": str(lead_id)}
