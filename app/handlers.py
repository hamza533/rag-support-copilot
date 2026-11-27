"""Job handlers: ingestion, lead webhooks and the retention purge."""

from __future__ import annotations

import logging
import uuid

import httpx
from sqlalchemy import text

from app.config import get_settings
from app.db import session_scope
from app.ingest import SourceChangedError, ingest_source
from app.jobs import JobContext, PermanentJobError, handler
from app.models import Lead
from app.retry import RETRYABLE_STATUS

log = logging.getLogger(__name__)


@handler("ingest")
@handler("recrawl")
@handler("upload")
async def handle_ingest(ctx: JobContext) -> None:
    if ctx.source_id is None:
        raise PermanentJobError("ingest job without a source")
    # A file re-uploaded while this job runs would otherwise never be indexed: the one
    # active job per source is this one. Start over with the new file (bounded).
    for _ in range(3):
        try:
            await ingest_source(ctx.source_id, ctx)
            return
        except SourceChangedError:
            log.info("source_changed_reindexing", extra={"source_id": str(ctx.source_id)})
    raise RuntimeError("the source kept changing during ingestion")


@handler("webhook")
async def handle_lead_webhook(ctx: JobContext) -> None:
    """POST the lead to LEAD_WEBHOOK_URL. The receiver gets the same `Idempotency-Key`
    on every retry, so it can ignore duplicates (we may retry after a timeout that
    actually succeeded)."""
    s = get_settings()
    lead_id = uuid.UUID(ctx.payload["lead_id"])
    async with session_scope() as session:
        lead = await session.get(Lead, lead_id)
        if lead is None:
            return  # purged or deleted: nothing to deliver
        lead.webhook_attempts += 1
        lead.webhook_status = "pending"
        body = {
            "id": str(lead.id),
            "name": lead.name,
            "email": lead.email,
            "question": lead.question,
            "conversation_id": str(lead.conversation_id) if lead.conversation_id else None,
            "created_at": lead.created_at.isoformat(),
        }
    url = s.lead_webhook_url
    if not url:
        async with session_scope() as session:
            await session.execute(
                text("UPDATE leads SET webhook_status = 'not_configured' WHERE id = :id"),
                {"id": lead_id},
            )
        return
    last_attempt = ctx.attempt >= int(ctx.payload.get("max_attempts", s.job_max_attempts))
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.post(
                url,
                json=body,
                headers={
                    "Idempotency-Key": f"lead-{lead_id}",
                    "User-Agent": "rag-support-copilot",
                },
            )
        if r.status_code >= 400:
            if r.status_code not in RETRYABLE_STATUS:
                raise PermanentJobError(f"webhook rejected the lead: HTTP {r.status_code}")
            r.raise_for_status()
    except Exception as exc:
        final = last_attempt or isinstance(exc, PermanentJobError)
        async with session_scope() as session:
            await session.execute(
                text("UPDATE leads SET webhook_status = :st WHERE id = :id"),
                {"id": lead_id, "st": "failed" if final else "pending"},
            )
        raise
    async with session_scope() as session:
        await session.execute(
            text("UPDATE leads SET webhook_status = 'delivered' WHERE id = :id"), {"id": lead_id}
        )


@handler("purge")
async def handle_purge(ctx: JobContext) -> None:
    """Retention: delete old conversations, leads, finished jobs and expired auth data."""
    s = get_settings()
    statements = [
        (
            "conversations",
            "DELETE FROM conversations WHERE created_at < now() - make_interval(days => :conv)",
        ),
        ("leads", "DELETE FROM leads WHERE created_at < now() - make_interval(days => :leads)"),
        (
            "jobs",
            "DELETE FROM jobs WHERE status IN ('succeeded', 'failed') AND finished_at < "
            "now() - make_interval(days => :jobs)",
        ),
        ("sessions", "DELETE FROM sessions WHERE expires_at < now()"),
        (
            "rate_counters",
            "DELETE FROM rate_counters WHERE window_start < now() - interval '2 days'",
        ),
        (
            "uploads",
            "DELETE FROM uploads u WHERE NOT EXISTS "
            "(SELECT 1 FROM sources s WHERE s.upload_id = u.id) "
            "AND u.created_at < now() - interval '1 day'",
        ),
    ]
    params = {
        "conv": s.retention_conversations_days,
        "leads": s.retention_leads_days,
        "jobs": s.retention_jobs_days,
    }
    counts: dict[str, int] = {}
    async with session_scope() as session:
        for name, sql in statements:
            used = {k: v for k, v in params.items() if f":{k}" in sql}
            result = await session.execute(text(sql), used)
            counts[name] = int(getattr(result, "rowcount", 0) or 0)
    log.info("retention_purge", extra={"deleted": counts})
