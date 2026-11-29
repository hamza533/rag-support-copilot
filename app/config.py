"""Typed settings, read from environment variables (see .env.example)."""

from functools import lru_cache
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # LLM + embeddings
    llm_provider: Literal["gemini", "fake"] = "gemini"
    gemini_api_key: str = ""
    llm_model: str = "gemini-3.1-flash-lite"
    embedding_model: str = "gemini-embedding-001"
    embedding_dim: int = 768
    llm_timeout_s: float = 30.0
    embed_batch_size: int = 50
    # Paid-tier prices (USD per 1M tokens) used for the production cost estimate.
    price_input_per_m: float = 0.25
    price_output_per_m: float = 1.50

    # Database
    database_url: str = "postgresql+asyncpg://rag:rag@localhost:5432/rag"

    # Retrieval / answering
    reranker: Literal["on", "off"] = "off"
    reranker_model: str = "BAAI/bge-reranker-base"
    retrieval_top_k: int = 8
    retrieval_candidates: int = 30
    retrieval_mode: Literal["vector", "hybrid"] = "hybrid"
    idk_threshold: float = 0.30
    history_turns: int = 6
    product_name: str = "FastAPI"

    # Chunking
    chunk_tokens: int = 400
    chunk_overlap_tokens: int = 60

    # Crawling / uploads
    crawl_max_pages: int = 200
    crawl_timeout_s: float = 15.0
    crawl_max_bytes: int = 10_000_000  # per response; larger pages are skipped
    # Allow crawling loopback/private/link-local addresses (intranet docs). Off: SSRF guard.
    crawl_allow_private: bool = False
    crawl_user_agent: str = "RagSupportCopilotBot/0.1 (+https://github.com/)"
    max_upload_mb: int = 20

    # Web / security
    allowed_origins: str = "http://localhost:3000,http://localhost:8000"
    admin_origin: str = "http://localhost:3000"
    session_secret: str = "change-me"  # noqa: S105 - placeholder; startup warns if unchanged
    session_ttl_hours: int = 12
    cookie_secure: bool = True
    # How many reverse proxies append to X-Forwarded-For in front of the API (0 = trust none).
    # The client IP is the entry that many places from the right, so clients can't spoof it.
    forwarded_hops: int = 0
    rate_limit_per_ip: int = 20  # chat requests per IP per minute
    login_attempts_per_15m: int = 5
    lead_webhook_url: str = ""
    sentry_dsn: str = ""
    log_level: str = "INFO"

    # Jobs
    worker_mode: Literal["embedded", "separate", "off"] = "embedded"
    job_lease_s: int = 60
    job_max_attempts: int = 5
    job_poll_s: float = 1.0
    shutdown_grace_s: float = 20.0

    # Retention (days)
    retention_conversations_days: int = 90
    retention_leads_days: int = 365
    retention_jobs_days: int = 30

    # Demo mode
    demo_mode: bool = False
    demo_daily_answers: int = 50
    # Editor account visitors can open without a password ("Explore the demo" on the login
    # page). Only used when DEMO_MODE is on; lead names and emails are masked for it.
    demo_viewer_email: str = ""

    @field_validator("embedding_dim")
    @classmethod
    def _dim(cls, v: int) -> int:
        if not 64 <= v <= 3072:
            raise ValueError("EMBEDDING_DIM must be between 64 and 3072")
        return v

    @property
    def allowed_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def cors_origins(self) -> list[str]:
        origins = set(self.allowed_origin_list)
        if self.admin_origin:
            origins.add(self.admin_origin.rstrip("/"))
        return sorted(origins)

    @property
    def uses_default_secret(self) -> bool:
        return self.session_secret in ("", "change-me")


@lru_cache
def get_settings() -> Settings:
    return Settings()
