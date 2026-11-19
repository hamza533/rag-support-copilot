"""Test configuration. Integration tests (tests/integration) need a real Postgres with
pgvector at DATABASE_URL; they are skipped when it isn't reachable."""

import os

os.environ["LLM_PROVIDER"] = "fake"
os.environ.setdefault("COOKIE_SECURE", "false")
os.environ.setdefault("SESSION_SECRET", "test-secret-0123456789")
os.environ.setdefault("WORKER_MODE", "off")
os.environ.setdefault("ALLOWED_ORIGINS", "http://allowed.test")
os.environ.setdefault("ADMIN_ORIGIN", "http://admin.test")
os.environ.setdefault("IDK_THRESHOLD", "0.2")
os.environ.setdefault("RATE_LIMIT_PER_IP", "1000")
os.environ.setdefault("JOB_LEASE_S", "2")
