"""API: chat over SSE with citations, I don't know, leads + webhook, auth, demo mode."""

from __future__ import annotations

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from app import handlers
from app.auth import hash_password
from app.db import session_scope
from app.jobs import enqueue
from app.models import Job, Lead, Message, Source, User
from tests.integration.conftest import add_markdown_source, parse_sse, run_jobs

ORIGIN = {"Origin": "http://allowed.test"}
DOC = """# Rate limits

## Plans

The Pro plan allows 500 requests per minute per API key. Exceeding it returns error
code RL-429 with a Retry-After header.
"""


async def seed_doc() -> None:
    await add_markdown_source(DOC, "https://docs.test/rate-limits/")
    await run_jobs()


async def ask(client: httpx.AsyncClient, message: str, **extra: Any) -> list[tuple[str, Any]]:
    r = await client.post("/api/chat", json={"message": message, **extra}, headers=ORIGIN)
    assert r.status_code == 200, r.text
    return parse_sse(r.text)


async def test_answer_streams_with_citations_from_stored_data(client: httpx.AsyncClient) -> None:
    await seed_doc()
    events = await ask(client, "How many requests per minute does the Pro plan allow?")
    names = [e for e, _ in events]
    assert names[0] == "meta" and "token" in names and names[-1] == "done"
    done = events[-1][1]
    assert done["idk"] is False
    assert done["citations"], done
    cite = done["citations"][0]
    assert cite["url"] == "https://docs.test/rate-limits/"  # from the database, not the model
    assert f"[{cite['number']}]" in done["text"]
    assert done["usage"]["tokens_out"] > 0


async def test_unanswerable_question_gets_idk_and_lead_form(client: httpx.AsyncClient) -> None:
    await seed_doc()
    events = await ask(client, "What is the best sourdough hydration?")
    done = events[-1][1]
    assert done["idk"] is True and done["lead_form"] is True and done["citations"] == []
    assert "don't know" in done["text"]


async def test_conversation_continues_and_feedback(client: httpx.AsyncClient) -> None:
    await seed_doc()
    first = await ask(client, "Pro plan requests per minute?")
    cid = first[0][1]["conversation_id"]
    second = await ask(client, "And the error code?", conversation_id=cid)
    assert second[0][1]["conversation_id"] == cid
    mid = second[-1][1]["message_id"]
    r = await client.post(
        "/api/feedback",
        headers=ORIGIN,
        json={"conversation_id": cid, "message_id": mid, "value": -1},
    )
    assert r.status_code == 200
    r = await client.post(
        "/api/feedback",
        headers=ORIGIN,
        json={
            "conversation_id": "00000000-0000-0000-0000-000000000000",
            "message_id": mid,
            "value": 1,
        },
    )
    assert r.status_code == 404


async def test_question_is_stored_before_its_answer(client: httpx.AsyncClient) -> None:
    # Both rows are written in one transaction; with server-side now() they tied and the
    # transcript (and the history sent to the model) could show the answer first.
    await seed_doc()
    first = await ask(client, "Pro plan requests per minute?")
    cid = first[0][1]["conversation_id"]
    await ask(client, "And the error code?", conversation_id=cid)
    async with session_scope() as session:
        rows = (
            await session.scalars(
                select(Message)
                .where(Message.conversation_id == uuid.UUID(cid))
                .order_by(Message.created_at)
            )
        ).all()
    assert [m.role for m in rows] == ["user", "assistant", "user", "assistant"]
    times = [m.created_at for m in rows]
    assert times == sorted(times) and len(set(times)) == len(times)


async def test_origin_allow_list(client: httpx.AsyncClient) -> None:
    r = await client.post(
        "/api/chat", json={"message": "hi"}, headers={"Origin": "https://evil.test"}
    )
    assert r.status_code == 403


async def test_per_ip_rate_limit_applies_without_origin(
    client: httpx.AsyncClient, settings: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "rate_limit_per_ip", 2)
    codes = [
        (await client.post("/api/chat", json={"message": "hello there"})).status_code
        for _ in range(3)
    ]
    assert codes == [200, 200, 429]


async def test_demo_daily_cap(
    client: httpx.AsyncClient, settings: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    await seed_doc()
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "demo_daily_answers", 1)
    await ask(client, "Pro plan limit?")
    events = await ask(client, "Pro plan limit again?")
    assert events[-1][0] == "limit"
    assert "Demo limit reached" in events[-1][1]["message"]


async def test_lead_stored_and_webhook_retried_idempotently(
    client: httpx.AsyncClient, settings: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "lead_webhook_url", "https://hooks.test/lead")
    seen: list[httpx.Request] = []

    def respond(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(503 if len(seen) == 1 else 200)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        handlers.httpx,
        "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(respond), **kw),
    )
    r = await client.post(
        "/api/leads",
        headers=ORIGIN,
        json={"name": "Ada", "email": "ada@example.com", "question": "Do you support SSO?"},
    )
    assert r.status_code == 201
    await run_jobs()  # first attempt: 503 -> retry scheduled
    async with session_scope() as s:
        lead = (await s.scalars(select(Lead))).one()
        assert lead.webhook_status == "pending" and lead.webhook_attempts == 1
        await s.execute(Job.__table__.update().values(run_after=Job.created_at))
    await run_jobs()
    async with session_scope() as s:
        lead = (await s.scalars(select(Lead))).one()
    assert lead.webhook_status == "delivered" and lead.webhook_attempts == 2
    keys = {req.headers["Idempotency-Key"] for req in seen}
    assert keys == {f"lead-{lead.id}"} and len(seen) == 2


async def test_lead_honeypot_and_validation(client: httpx.AsyncClient) -> None:
    r = await client.post(
        "/api/leads",
        headers=ORIGIN,
        json={
            "name": "Bot",
            "email": "bot@example.com",
            "question": "x",
            "website": "spam.example",
        },
    )
    assert r.status_code == 201
    r = await client.post(
        "/api/leads", headers=ORIGIN, json={"name": "A", "email": "not-an-email", "question": "x"}
    )
    assert r.status_code == 422
    async with session_scope() as s:
        assert (await s.scalars(select(Lead))).all() == []


# --------------------------------------------------------------------------- admin


async def login(client: httpx.AsyncClient, role: str = "admin") -> str:
    email = f"{role}@example.com"
    async with session_scope() as s:
        s.add(
            User(
                email=email,
                password_hash=hash_password("correct-horse-battery"),
                role=role,
                is_active=True,
            )
        )
    r = await client.post(
        "/api/auth/login", json={"email": email, "password": "correct-horse-battery"}
    )
    assert r.status_code == 200, r.text
    assert "httponly" in r.headers["set-cookie"].lower()
    return str(r.json()["csrf_token"])


async def test_auth_csrf_and_roles(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/admin/sources")).status_code == 401
    csrf = await login(client, "editor")
    assert (await client.get("/api/admin/sources")).status_code == 200
    r = await client.post("/api/admin/sources/url", json={"url": "https://x.test/"})
    assert r.status_code == 403  # no CSRF header
    r = await client.post(
        "/api/admin/sources/url", json={"url": "https://x.test/"}, headers={"X-CSRF-Token": csrf}
    )
    assert r.status_code == 201
    assert (await client.get("/api/admin/users")).status_code == 403  # editors can't


async def test_password_reset_revokes_the_users_other_sessions(client: httpx.AsyncClient) -> None:
    from app.main import app

    csrf = await login(client)  # admin
    transport = httpx.ASGITransport(app=app, client=("10.0.0.2", 1234))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as other:
        await login(other, "editor")
        assert (await other.get("/api/admin/sources")).status_code == 200
        users = (await client.get("/api/admin/users")).json()
        editor = next(u for u in users if u["email"] == "editor@example.com")
        r = await client.patch(
            f"/api/admin/users/{editor['id']}",
            json={"password": "a-brand-new-passphrase"},
            headers={"X-CSRF-Token": csrf},
        )
        assert r.status_code == 200
        assert (await other.get("/api/admin/sources")).status_code == 401  # locked out
    assert (await client.get("/api/admin/sources")).status_code == 200  # admin keeps theirs


async def test_retry_refuses_when_the_source_already_has_an_active_job(
    client: httpx.AsyncClient,
) -> None:
    csrf = await login(client)
    async with session_scope() as s:
        src = Source(
            type="url",
            uri="https://docs.test/a",
            title="a",
            max_pages=1,
            active_version=0,
            chunk_count=0,
        )
        s.add(src)
        await s.flush()
        failed = await enqueue(s, "ingest", source_id=src.id)
        failed.status = "failed"
        await s.flush()
        await enqueue(s, "recrawl", source_id=src.id)  # the admin re-crawled meanwhile
        failed_id = failed.id
    r = await client.post(f"/api/admin/jobs/{failed_id}/retry", headers={"X-CSRF-Token": csrf})
    assert r.status_code == 409, r.text


async def test_private_url_source_is_rejected(client: httpx.AsyncClient) -> None:
    csrf = await login(client)
    r = await client.post(
        "/api/admin/sources/url",
        json={"url": "http://169.254.169.254/latest/meta-data/"},
        headers={"X-CSRF-Token": csrf},
    )
    assert r.status_code == 422 and "non-public" in r.text


async def test_login_rate_limited(client: httpx.AsyncClient) -> None:
    codes = [
        (
            await client.post(
                "/api/auth/login", json={"email": "nobody@example.com", "password": "wrong"}
            )
        ).status_code
        for _ in range(7)
    ]
    assert codes[:5] == [401] * 5 and codes[-1] == 429


async def test_duplicate_urls_differing_by_tracking_params_stored_once(
    client: httpx.AsyncClient,
) -> None:
    csrf = await login(client)
    h = {"X-CSRF-Token": csrf}
    for url in (
        "https://Docs.test/guide/?utm_source=mail",
        "https://docs.test/guide#intro",
        "https://docs.test/guide/?gclid=1&fbclid=2",
    ):
        r = await client.post("/api/admin/sources/url", json={"url": url}, headers=h)
        assert r.status_code == 201
    async with session_scope() as s:
        uris = (await s.scalars(select(Source.uri))).all()
    assert uris == ["https://docs.test/guide"]


async def test_upload_checks_real_file_type(client: httpx.AsyncClient) -> None:
    csrf = await login(client)
    h = {"X-CSRF-Token": csrf}
    r = await client.post(
        "/api/admin/sources/upload",
        headers=h,
        files={"file": ("evil.pdf", b"\x89PNG\r\n\x1a\n\x00\x00", "application/pdf")},
    )
    assert r.status_code == 415
    r = await client.post(
        "/api/admin/sources/upload",
        headers=h,
        files={"file": ("faq.md", DOC.encode(), "text/markdown")},
    )
    assert r.status_code == 201
    await run_jobs()
    sources = (await client.get("/api/admin/sources")).json()
    assert sources[0]["chunk_count"] >= 1 and sources[0]["latest_job"]["status"] == "succeeded"
    sid = sources[0]["id"]
    assert (await client.delete(f"/api/admin/sources/{sid}", headers=h)).status_code == 200
    assert (await client.get("/api/admin/sources")).json() == []


async def test_demo_mode_blocks_admin_changes(
    client: httpx.AsyncClient, settings: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    csrf = await login(client)
    monkeypatch.setattr(settings, "demo_mode", True)
    r = await client.post(
        "/api/admin/sources/url", json={"url": "https://x.test/"}, headers={"X-CSRF-Token": csrf}
    )
    assert r.status_code == 403 and "demo" in r.json()["detail"].lower()
    assert (await client.get("/api/admin/stats")).status_code == 200


async def test_demo_viewer_login_is_read_only_and_masks_leads(
    client: httpx.AsyncClient, settings: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    # off unless DEMO_MODE and DEMO_VIEWER_EMAIL are both set
    assert (await client.get("/api/auth/demo")).json() == {"available": False}
    assert (await client.post("/api/auth/demo-login")).status_code == 404
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "demo_viewer_email", "Demo@Example.com")
    assert (await client.get("/api/auth/demo")).json() == {"available": True}
    # configured but no such account yet
    assert (await client.post("/api/auth/demo-login")).status_code == 503
    async with session_scope() as s:
        s.add(User(email="demo@example.com", password_hash="x", role="admin", is_active=True))
    # never signs anyone in as an admin
    assert (await client.post("/api/auth/demo-login")).status_code == 503
    async with session_scope() as s:
        await s.execute(User.__table__.update().values(role="editor"))
    r = await client.post(
        "/api/leads",
        headers=ORIGIN,
        json={"name": "Ada Lovelace", "email": "ada@example.com", "question": "Do you ship?"},
    )
    assert r.status_code == 201
    r = await client.post("/api/auth/demo-login")
    assert r.status_code == 200 and r.json()["user"]["role"] == "editor"
    csrf = r.json()["csrf_token"]
    lead = (await client.get("/api/admin/leads")).json()[0]
    assert lead["name"] == "A. L." and lead["email"] == "a•••@example.com"
    assert lead["question"] == "Do you ship?"
    assert (await client.get("/api/admin/users")).status_code == 403
    r = await client.post(
        "/api/admin/sources/url", json={"url": "https://x.test/"}, headers={"X-CSRF-Token": csrf}
    )
    assert r.status_code == 403


async def test_health_and_ready(client: httpx.AsyncClient) -> None:
    assert (await client.get("/health")).json() == {"status": "ok"}
    r = await client.get("/ready")
    assert r.status_code == 200 and r.json()["database"] == "ok"
    assert r.headers["x-content-type-options"] == "nosniff"


# --------------------------------------------------------------------------- design endpoints


async def test_settings_eval_and_unanswered(client: httpx.AsyncClient) -> None:
    await seed_doc()
    for _ in range(2):
        await ask(client, "What is the best sourdough hydration?")
    await ask(client, "How many requests per minute does the Pro plan allow?")
    csrf = await login(client)

    s = (await client.get("/api/admin/settings")).json()
    assert s["allowed_origins"] == ["http://allowed.test"]
    assert s["api_base"] == "http://test" and s["lead_webhook_configured"] is False
    assert "gemini_api_key" not in s and "session_secret" not in s

    ev = (await client.get("/api/admin/eval")).json()
    assert "available" in ev

    gaps = (await client.get("/api/admin/unanswered")).json()
    assert len(gaps) == 1 and gaps[0]["count"] == 2
    assert gaps[0]["question"] == "What is the best sourdough hydration?"

    r = await client.post("/api/admin/settings/test-webhook", headers={"X-CSRF-Token": csrf})
    assert r.status_code == 409  # no LEAD_WEBHOOK_URL configured


async def test_citations_carry_a_snippet(client: httpx.AsyncClient) -> None:
    await seed_doc()
    events = await ask(client, "How many requests per minute does the Pro plan allow?")
    cite = events[-1][1]["citations"][0]
    assert cite["snippet"] and len(cite["snippet"]) <= 161 and "#" not in cite["snippet"]


async def test_retry_lead_webhook(
    client: httpx.AsyncClient, settings: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = await client.post(
        "/api/leads",
        headers=ORIGIN,
        json={"name": "Ada", "email": "ada@example.com", "question": "SSO?"},
    )
    lead_id = r.json()["id"]
    csrf = await login(client)
    h = {"X-CSRF-Token": csrf}
    assert (
        await client.post(f"/api/admin/leads/{lead_id}/retry-webhook", headers=h)
    ).status_code == 409
    monkeypatch.setattr(settings, "lead_webhook_url", "https://hooks.test/lead")
    r = await client.post(f"/api/admin/leads/{lead_id}/retry-webhook", headers=h)
    assert r.status_code == 200
    async with session_scope() as s:
        jobs = (await s.scalars(select(Job).where(Job.kind == "webhook"))).all()
    assert len(jobs) == 1
