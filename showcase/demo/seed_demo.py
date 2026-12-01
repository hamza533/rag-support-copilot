"""Seed the Fernway showcase demo (run inside the demo API container).

1. Upload the help-center pages in /tmp/helpcenter as sources and wait until they are indexed.
2. Ask realistic customer questions through the public chat API, with feedback and one lead.

Env: ADMIN_EMAIL, ADMIN_PASSWORD (an admin of this API; uploads need DEMO_MODE off), and optional
SEED_API (default http://localhost:8000), SEED_ORIGIN (a widget origin in ALLOWED_ORIGINS, default
http://localhost:3000) and SEED_CANONICAL (source link per page, default
https://help.fernway.example/{stem}, a reserved .example domain; the live demo uses the deployed
store, e.g. https://<admin>/demo/help/{stem}.html). Fictional store and people; nothing here is
real customer data.
"""

import json
import os
import pathlib
import sys
import time

import httpx

BASE = os.environ.get("SEED_API", "http://localhost:8000")
ORIGIN = {"Origin": os.environ.get("SEED_ORIGIN", "http://localhost:3000")}
CANONICAL = os.environ.get("SEED_CANONICAL", "https://help.fernway.example/{stem}")
DOCS = pathlib.Path("/tmp/helpcenter")

CONVS = [
    (["How long does a refund take?"], 1),
    (["Do you ship to Canada?", "how long does delivery take there?"], 1),
    (["Where is my order?"], 1),
    (["How do I reset my password?"], None),
    (["Can I pay with PayPal?"], 1),
    (["What does the warranty cover on a sofa?"], 1),
    (["Can I exchange a lamp for a different color?"], None),
    (["What are your support hours?"], -1),
    (["Do you offer gift wrapping?"], "lead"),
    (["Is express shipping available to Canada?"], None),
]


def admin_session(c: httpx.Client) -> dict[str, str]:
    r = c.post(
        f"{BASE}/api/auth/login",
        json={"email": os.environ["ADMIN_EMAIL"], "password": os.environ["ADMIN_PASSWORD"]},
    )
    r.raise_for_status()
    return {"X-CSRF-Token": r.json()["csrf_token"]}


def upload_docs(c: httpx.Client, h: dict[str, str]) -> None:
    for md in sorted(DOCS.glob("*.md")):
        r = c.post(
            f"{BASE}/api/admin/sources/upload",
            files={"file": (md.name, md.read_bytes(), "text/markdown")},
            data={"canonical_url": CANONICAL.format(stem=md.stem)},
            headers=h,
        )
        r.raise_for_status()
        print("uploaded", md.name)
    for _ in range(120):
        jobs = c.get(f"{BASE}/api/admin/jobs?limit=50", headers=h).json()
        states = [j["status"] for j in jobs]
        if states and all(s in ("succeeded", "failed") for s in states):
            print("indexed:", {s: states.count(s) for s in set(states)})
            return
        time.sleep(5)
    sys.exit("indexing did not finish")


def ask(c: httpx.Client, msg: str, conv: str | None) -> tuple[str, dict]:
    body = {"message": msg, **({"conversation_id": conv} if conv else {})}
    meta, done, event = None, None, None
    with c.stream("POST", f"{BASE}/api/chat", json=body, headers=ORIGIN, timeout=180) as r:
        r.raise_for_status()
        for line in r.iter_lines():
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data = json.loads(line[5:])
                if event == "meta":
                    meta = data
                elif event == "done":
                    done = data
                elif event == "error":
                    raise RuntimeError(data)
    return meta["conversation_id"], done


def converse(c: httpx.Client) -> None:
    for turns, fb in CONVS:
        conv = None
        for t in turns:
            for _attempt in range(6):
                try:
                    conv, done = ask(c, t, conv if conv else None)
                    break
                except Exception as exc:  # free tier 503s: wait and retry in a new conversation
                    print("retry", type(exc).__name__)
                    conv = None if t == turns[0] else conv
                    time.sleep(30)
            else:
                sys.exit("gave up")
            print("IDK " if done["idk"] else "OK  ", done["timing"]["ttft_ms"], "|", t)
            time.sleep(3)
        if fb in (1, -1):
            c.post(
                f"{BASE}/api/feedback",
                json={"conversation_id": conv, "message_id": done["message_id"], "value": fb},
                headers=ORIGIN,
            ).raise_for_status()
        elif fb == "lead":
            c.post(
                f"{BASE}/api/leads",
                json={
                    "name": "Jordan Lee",
                    "email": "jordan.lee@example.com",
                    "question": turns[-1],
                    "conversation_id": conv,
                },
                headers=ORIGIN,
            ).raise_for_status()
            print("  lead captured")


if __name__ == "__main__":
    with httpx.Client(timeout=60) as client:
        if "--skip-upload" not in sys.argv:
            upload_docs(client, admin_session(client))
        if "--skip-chat" not in sys.argv:
            converse(client)
