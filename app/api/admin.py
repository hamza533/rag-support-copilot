"""Admin API: auth, sources, jobs, conversations, leads, users, usage stats."""

from __future__ import annotations

import hashlib
import re
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app import ratelimit
from app.auth import (
    Admin,
    AuthContext,
    Editor,
    authenticate,
    block_in_demo,
    current_auth,
    end_session,
    hash_password,
    start_session,
)
from app.config import get_settings
from app.crawl import BlockedURLError, assert_public_url
from app.db import get_session
from app.jobs import enqueue
from app.models import Conversation, Job, Lead, Message, Source, Upload, User
from app.parse import UnsupportedFileError, sniff_kind
from app.urlnorm import InvalidURLError, normalize_url

router = APIRouter(prefix="/api")
DB = Annotated[AsyncSession, Depends(get_session)]
NoDemo = Depends(block_in_demo)


def user_out(u: User) -> dict[str, Any]:
    return {
        "id": str(u.id),
        "email": u.email,
        "role": u.role,
        "is_active": u.is_active,
        "last_login_at": u.last_login_at,
        "created_at": u.created_at,
    }


# --------------------------------------------------------------------------- auth


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


@router.post("/auth/login")
async def login(body: LoginIn, request: Request, response: Response, session: DB) -> dict[str, Any]:
    s = get_settings()
    ip = ratelimit.client_ip(request)
    email_key = hashlib.sha256(str(body.email).lower().encode()).hexdigest()[:16]
    ok_ip = await ratelimit.hit(f"login:ip:{ip}", 900, s.login_attempts_per_15m * 4)
    ok_email = await ratelimit.hit(f"login:email:{email_key}", 900, s.login_attempts_per_15m)
    if not (ok_ip and ok_email):
        raise HTTPException(429, "Too many sign-in attempts. Try again in 15 minutes.")
    user = await authenticate(session, str(body.email), body.password)
    if user is None:
        raise HTTPException(401, "Wrong email or password.")
    csrf = await start_session(session, user, response)
    return {"user": user_out(user), "csrf_token": csrf, "demo_mode": s.demo_mode}


def _demo_viewer_enabled() -> bool:
    s = get_settings()
    return s.demo_mode and bool(s.demo_viewer_email)


def is_demo_viewer(user: User) -> bool:
    return _demo_viewer_enabled() and user.email.lower() == get_settings().demo_viewer_email.lower()


@router.get("/auth/demo")
async def demo_available() -> dict[str, bool]:
    """Whether the login page offers "Explore the demo" (public demo only)."""
    return {"available": _demo_viewer_enabled()}


@router.post("/auth/demo-login")
async def demo_login(request: Request, response: Response, session: DB) -> dict[str, Any]:
    """Sign in as the read-only demo viewer. Public demo only; never an admin account."""
    s = get_settings()
    if not _demo_viewer_enabled():
        raise HTTPException(404, "Not found")
    ip = ratelimit.client_ip(request)
    # Behind the admin UI's server-side proxy every visitor shares the proxy's IP, so this
    # limit is generous: it only stops runaway loops (the account is read-only).
    if not await ratelimit.hit(f"login:demo:{ip}", 900, s.login_attempts_per_15m * 40):
        raise HTTPException(429, "Too many sign-in attempts. Try again in 15 minutes.")
    user = await session.scalar(
        select(User).where(func.lower(User.email) == s.demo_viewer_email.lower())
    )
    if user is None or not user.is_active or user.role != "editor":
        raise HTTPException(503, "The demo account isn't set up yet.")
    csrf = await start_session(session, user, response)
    return {"user": user_out(user), "csrf_token": csrf, "demo_mode": s.demo_mode}


@router.post("/auth/logout")
async def logout(
    request: Request,
    response: Response,
    session: DB,
    _auth: Annotated[AuthContext, Depends(current_auth)],
) -> dict[str, bool]:
    await end_session(session, request, response)
    return {"ok": True}


@router.get("/auth/me")
async def me(auth: Annotated[AuthContext, Depends(current_auth)]) -> dict[str, Any]:
    s = get_settings()
    return {
        "user": user_out(auth.user),
        "csrf_token": auth.session.csrf_token,
        "demo_mode": s.demo_mode,
        "product_name": s.product_name,
    }


# --------------------------------------------------------------------------- sources


def source_out(src: Source, job: Job | None = None) -> dict[str, Any]:
    return {
        "id": str(src.id),
        "type": src.type,
        "uri": src.uri,
        "title": src.title,
        "chunk_count": src.chunk_count,
        "active_version": src.active_version,
        "ingested_at": src.ingested_at,
        "created_at": src.created_at,
        "max_pages": src.max_pages,
        "latest_job": job_out(job) if job else None,
    }


def job_out(j: Job) -> dict[str, Any]:
    return {
        "id": str(j.id),
        "source_id": str(j.source_id) if j.source_id else None,
        "kind": j.kind,
        "status": j.status,
        "progress": j.progress,
        "progress_note": j.progress_note,
        "error": j.error,
        "attempts": j.attempts,
        "max_attempts": j.max_attempts,
        "created_at": j.created_at,
        "started_at": j.started_at,
        "finished_at": j.finished_at,
        "run_after": j.run_after,
    }


@router.get("/admin/sources")
async def list_sources(_auth: Editor, session: DB) -> list[dict[str, Any]]:
    sources = (await session.scalars(select(Source).order_by(Source.created_at.desc()))).all()
    latest: dict[uuid.UUID, Job] = {}
    if sources:
        jobs = (
            await session.scalars(
                # latest job per source only (DISTINCT ON), not the whole job history
                select(Job)
                .where(Job.source_id.in_([x.id for x in sources]))
                .distinct(Job.source_id)
                .order_by(Job.source_id, Job.created_at.desc())
            )
        ).all()
        for j in jobs:
            if j.source_id is not None:
                latest.setdefault(j.source_id, j)
    return [source_out(x, latest.get(x.id)) for x in sources]


class UrlSourceIn(BaseModel):
    url: str = Field(min_length=4, max_length=2000)
    max_pages: int | None = Field(default=None, ge=1, le=10000)


@router.post("/admin/sources/url", status_code=201, dependencies=[NoDemo])
async def add_url_source(body: UrlSourceIn, _auth: Editor, session: DB) -> dict[str, Any]:
    s = get_settings()
    try:
        uri = normalize_url(body.url)
        await assert_public_url(uri)
    except (InvalidURLError, BlockedURLError) as exc:
        raise HTTPException(422, str(exc)) from exc
    max_pages = min(body.max_pages or s.crawl_max_pages, s.crawl_max_pages)
    src = await session.scalar(select(Source).where(Source.uri == uri))
    created = src is None
    if src is None:
        src = Source(
            type="url", uri=uri, title=uri, max_pages=max_pages, active_version=0, chunk_count=0
        )
        session.add(src)
        await session.flush()
    else:
        src.max_pages = max_pages
    job = await enqueue(session, "ingest" if created else "recrawl", source_id=src.id)
    return {"source": source_out(src, job), "job": job_out(job), "created": created}


SAFE_NAME = re.compile(r"[^A-Za-z0-9._ -]+")


@router.post("/admin/sources/upload", status_code=201, dependencies=[NoDemo])
async def upload_source(
    _auth: Editor,
    session: DB,
    file: Annotated[UploadFile, File()],
    canonical_url: Annotated[str | None, Form()] = None,
) -> dict[str, Any]:
    s = get_settings()
    limit = s.max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"File is larger than {s.max_upload_mb} MB.")
    if not data:
        raise HTTPException(422, "File is empty.")
    filename = SAFE_NAME.sub("_", (file.filename or "upload").split("/")[-1].split("\\")[-1])
    filename = filename[:150] or "upload"
    try:
        kind = sniff_kind(data, filename)  # real type from magic bytes, not the extension
    except UnsupportedFileError as exc:
        raise HTTPException(415, str(exc)) from exc
    if canonical_url:
        try:
            uri = normalize_url(canonical_url)
        except InvalidURLError as exc:
            raise HTTPException(422, f"canonical_url: {exc}") from exc
    else:
        uri = f"upload://{filename}"
    upload = Upload(filename=filename, kind=kind, size_bytes=len(data), data=data)
    session.add(upload)
    await session.flush()
    src = await session.scalar(select(Source).where(Source.uri == uri))
    created = src is None
    if src is None:
        src = Source(
            type=kind, uri=uri, title=filename, active_version=0, chunk_count=0, upload_id=upload.id
        )
        session.add(src)
        await session.flush()
    else:
        # The old file is not deleted here: a running ingest job may still be reading it.
        # The retention purge removes uploads no source references any more, and an ingest
        # that sees the file change mid-run starts over with the new one (app/ingest.py).
        src.upload_id, src.type = upload.id, kind
        await session.flush()
    job = await enqueue(session, "upload", source_id=src.id)
    return {"source": source_out(src, job), "job": job_out(job), "created": created}


@router.post("/admin/sources/{source_id}/recrawl", dependencies=[NoDemo])
async def recrawl(source_id: uuid.UUID, _auth: Editor, session: DB) -> dict[str, Any]:
    src = await session.get(Source, source_id)
    if src is None:
        raise HTTPException(404, "source not found")
    job = await enqueue(session, "recrawl" if src.type == "url" else "upload", source_id=src.id)
    return {"job": job_out(job)}


@router.delete("/admin/sources/{source_id}", dependencies=[NoDemo])
async def delete_source(source_id: uuid.UUID, _auth: Editor, session: DB) -> dict[str, bool]:
    src = await session.get(Source, source_id)
    if src is None:
        raise HTTPException(404, "source not found")
    upload_id = src.upload_id
    await session.delete(src)  # chunks and jobs cascade
    if upload_id:
        await session.execute(delete(Upload).where(Upload.id == upload_id))
    return {"ok": True}


# --------------------------------------------------------------------------- jobs


@router.get("/admin/jobs")
async def list_jobs(
    _auth: Editor, session: DB, limit: int = 50, status: str | None = None
) -> list[dict[str, Any]]:
    q = select(Job, Source.title, Source.uri).outerjoin(Source, Source.id == Job.source_id)
    if status:
        q = q.where(Job.status == status)
    rows = (
        await session.execute(q.order_by(Job.created_at.desc()).limit(max(1, min(limit, 200))))
    ).all()
    return [{**job_out(j), "source_title": title, "source_uri": uri} for j, title, uri in rows]


@router.post("/admin/jobs/{job_id}/retry", dependencies=[NoDemo])
async def retry_job(job_id: uuid.UUID, _auth: Editor, session: DB) -> dict[str, Any]:
    job = await session.get(Job, job_id, with_for_update=True)
    if job is None:
        raise HTTPException(404, "job not found")
    if job.status != "failed":
        raise HTTPException(409, "only failed (dead-letter) jobs can be retried")
    if job.source_id is not None:
        active = await session.scalar(
            select(Job.id).where(
                Job.source_id == job.source_id, Job.status.in_(("queued", "running"))
            )
        )
        if active is not None:
            raise HTTPException(409, "this source already has a queued or running job")
    job.status, job.attempts, job.error = "queued", 0, None
    job.run_after, job.finished_at, job.progress = func.now(), None, 0
    job.progress_note = "re-queued by admin"
    await session.flush()
    await session.refresh(job)
    return job_out(job)


# --------------------------------------------------------------------------- conversations


@router.get("/admin/conversations")
async def list_conversations(
    _auth: Editor,
    session: DB,
    limit: int = 50,
    feedback: Literal["up", "down", "any"] | None = None,
    idk: bool | None = None,
) -> list[dict[str, Any]]:
    stats = (
        select(
            Message.conversation_id.label("cid"),
            func.count().label("messages"),
            func.max(Message.created_at).label("last_at"),
            func.bool_or(Message.idk).label("any_idk"),
            func.count().filter(Message.feedback > 0).label("ups"),
            func.count().filter(Message.feedback < 0).label("downs"),
        )
        .group_by(Message.conversation_id)
        .subquery()
    )
    first_q = (
        select(Message.conversation_id, Message.text)
        .where(Message.role == "user")
        .distinct(Message.conversation_id)
        .order_by(Message.conversation_id, Message.created_at)
        .subquery()
    )
    q = (
        select(Conversation, stats, first_q.c.text)
        .join(stats, stats.c.cid == Conversation.id)
        .outerjoin(first_q, first_q.c.conversation_id == Conversation.id)
    )
    if feedback == "up":
        q = q.where(stats.c.ups > 0)
    elif feedback == "down":
        q = q.where(stats.c.downs > 0)
    elif feedback == "any":
        q = q.where((stats.c.ups > 0) | (stats.c.downs > 0))
    if idk is not None:
        q = q.where(stats.c.any_idk.is_(idk))
    rows = (
        await session.execute(q.order_by(stats.c.last_at.desc()).limit(max(1, min(limit, 200))))
    ).all()
    return [
        {
            "id": str(r.Conversation.id),
            "origin": r.Conversation.origin,
            "created_at": r.Conversation.created_at,
            "last_at": r.last_at,
            "messages": r.messages,
            "any_idk": bool(r.any_idk),
            "ups": int(r.ups or 0),
            "downs": int(r.downs or 0),
            "first_question": r.text,
        }
        for r in rows
    ]


@router.get("/admin/conversations/{conversation_id}")
async def get_conversation(
    conversation_id: uuid.UUID, _auth: Editor, session: DB
) -> dict[str, Any]:
    conv = await session.get(Conversation, conversation_id)
    if conv is None:
        raise HTTPException(404, "conversation not found")
    msgs = (
        await session.scalars(
            select(Message)
            .where(Message.conversation_id == conv.id)
            .order_by(Message.created_at, Message.role.desc())  # tie: question first
        )
    ).all()
    return {
        "id": str(conv.id),
        "origin": conv.origin,
        "created_at": conv.created_at,
        "messages": [
            {
                "id": str(m.id),
                "role": m.role,
                "text": m.text,
                "citations": m.citations,
                "idk": m.idk,
                "feedback": m.feedback,
                "ttft_ms": m.ttft_ms,
                "total_ms": m.total_ms,
                "tokens_in": m.tokens_in,
                "tokens_out": m.tokens_out,
                "cost_usd": m.cost_usd,
                "retrieval_scores": m.retrieval_scores,
                "created_at": m.created_at,
            }
            for m in msgs
        ],
    }


# --------------------------------------------------------------------------- leads


def mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    return f"{local[:1]}•••@{domain}" if domain else "•••"


def mask_name(name: str | None) -> str | None:
    if not name:
        return name
    return " ".join(f"{part[:1]}." for part in name.split())


@router.get("/admin/leads")
async def list_leads(auth: Editor, session: DB, limit: int = 100) -> list[dict[str, Any]]:
    rows = (
        await session.scalars(
            select(Lead).order_by(Lead.created_at.desc()).limit(max(1, min(limit, 500)))
        )
    ).all()
    # Public demo visitors see the shape of a lead, not someone else's contact details.
    masked = is_demo_viewer(auth.user)
    return [
        {
            "id": str(x.id),
            "name": mask_name(x.name) if masked else x.name,
            "email": mask_email(x.email) if masked else x.email,
            "question": x.question,
            "conversation_id": str(x.conversation_id) if x.conversation_id else None,
            "created_at": x.created_at,
            "webhook_status": x.webhook_status,
            "webhook_attempts": x.webhook_attempts,
        }
        for x in rows
    ]


# --------------------------------------------------------------------------- users


class UserIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=256)
    role: Literal["admin", "editor"] = "editor"


class UserPatch(BaseModel):
    role: Literal["admin", "editor"] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=12, max_length=256)


@router.get("/admin/users")
async def list_users(_auth: Admin, session: DB) -> list[dict[str, Any]]:
    return [user_out(u) for u in (await session.scalars(select(User).order_by(User.email)))]


@router.post("/admin/users", status_code=201, dependencies=[NoDemo])
async def create_user(body: UserIn, _auth: Admin, session: DB) -> dict[str, Any]:
    email = str(body.email).lower()
    if await session.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "a user with this email already exists")
    user = User(
        email=email, password_hash=hash_password(body.password), role=body.role, is_active=True
    )
    session.add(user)
    await session.flush()
    await session.refresh(user)
    return user_out(user)


@router.patch("/admin/users/{user_id}", dependencies=[NoDemo])
async def update_user(
    user_id: uuid.UUID, body: UserPatch, auth: Admin, session: DB
) -> dict[str, Any]:
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(404, "user not found")
    if user.id == auth.user.id and (body.role == "editor" or body.is_active is False):
        raise HTTPException(409, "you can't demote or disable your own account")
    if body.role:
        user.role = body.role
    if body.is_active is not None:
        user.is_active = body.is_active
        if not body.is_active:
            await session.execute(text("DELETE FROM sessions WHERE user_id = :u"), {"u": user.id})
    if body.password:
        user.password_hash = hash_password(body.password)
        # A reset must lock out whoever holds an old session (keep the caller's own).
        await session.execute(
            text("DELETE FROM sessions WHERE user_id = :u AND token_hash <> :keep"),
            {"u": user.id, "keep": auth.session.token_hash},
        )
    return user_out(user)


# --------------------------------------------------------------------------- stats


@router.get("/admin/stats")
async def stats(_auth: Editor, session: DB, days: int = 7) -> dict[str, Any]:
    days = max(1, min(days, 90))
    row = (
        await session.execute(
            text(
                """
        SELECT count(*) AS answers,
               count(*) FILTER (WHERE idk) AS idk,
               percentile_disc(0.5) WITHIN GROUP (ORDER BY ttft_ms) AS ttft_p50,
               percentile_disc(0.95) WITHIN GROUP (ORDER BY ttft_ms) AS ttft_p95,
               percentile_disc(0.95) WITHIN GROUP (ORDER BY total_ms) AS total_p95,
               avg(coalesce(tokens_in, 0) + coalesce(tokens_out, 0))
                   FILTER (WHERE NOT idk) AS tokens_avg,
               coalesce(sum(cost_usd), 0) AS cost_usd,
               count(*) FILTER (WHERE feedback = 1) AS ups,
               count(*) FILTER (WHERE feedback = -1) AS downs,
               count(DISTINCT conversation_id) AS conversations
        FROM messages
        WHERE role = 'assistant' AND created_at > now() - make_interval(days => :d)
        """
            ),
            {"d": days},
        )
    ).one()
    counts = (
        await session.execute(
            text(
                """
        SELECT (SELECT count(*) FROM sources) AS sources,
               (SELECT coalesce(sum(chunk_count), 0) FROM sources) AS chunks,
               (SELECT count(*) FROM leads WHERE created_at > now() - make_interval(days => :d))
                   AS leads,
               (SELECT count(*) FROM jobs WHERE status IN ('queued', 'running')) AS active_jobs,
               (SELECT count(*) FROM jobs WHERE status = 'failed') AS failed_jobs
        """
            ),
            {"d": days},
        )
    ).one()
    daily = (
        await session.execute(
            text(
                """
        SELECT date_trunc('day', created_at) AS day, count(*) AS answers,
               count(*) FILTER (WHERE idk) AS idk
        FROM messages WHERE role = 'assistant' AND created_at > now() - make_interval(days => :d)
        GROUP BY 1 ORDER BY 1
        """
            ),
            {"d": days},
        )
    ).all()
    answers = int(row.answers or 0)
    return {
        "days": days,
        "conversations": int(row.conversations or 0),
        "answers": answers,
        "idk_rate": (int(row.idk or 0) / answers) if answers else 0.0,
        "ttft_p50_ms": row.ttft_p50,
        "ttft_p95_ms": row.ttft_p95,
        "total_p95_ms": row.total_p95,
        "tokens_per_answer": round(float(row.tokens_avg or 0), 1),
        "estimated_paid_cost_usd": round(float(row.cost_usd or 0), 4),
        "thumbs_up": int(row.ups or 0),
        "thumbs_down": int(row.downs or 0),
        "sources": int(counts.sources),
        "chunks": int(counts.chunks),
        "leads": int(counts.leads),
        "active_jobs": int(counts.active_jobs),
        "failed_jobs": int(counts.failed_jobs),
        "daily": [
            {
                "day": d.day.date().isoformat() if isinstance(d.day, datetime) else d.day,
                "answers": d.answers,
                "idk": d.idk,
            }
            for d in daily
        ],
    }
