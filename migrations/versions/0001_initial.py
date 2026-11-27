"""Initial schema: sources, chunks (pgvector + tsvector), jobs, chat, leads, auth.

Revision ID: 0001
Revises:
Create Date: 2026-11-19
"""

from collections.abc import Sequence

from alembic import op

from app.config import get_settings
from app.models import TSV_EXPRESSION

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    dim = get_settings().embedding_dim
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")

    op.execute(
        """
        CREATE TABLE uploads (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            filename text NOT NULL,
            kind varchar(8) NOT NULL,
            size_bytes integer NOT NULL,
            data bytea NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        """
        CREATE TABLE sources (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            type varchar(8) NOT NULL CHECK (type IN ('pdf', 'docx', 'md', 'url')),
            uri text NOT NULL UNIQUE,
            title text NOT NULL DEFAULT '',
            content_hash varchar(64),
            active_version integer NOT NULL DEFAULT 0,
            chunk_count integer NOT NULL DEFAULT 0,
            max_pages integer,
            upload_id uuid REFERENCES uploads(id) ON DELETE SET NULL,
            ingested_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        f"""
        CREATE TABLE chunks (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            source_id uuid NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
            version integer NOT NULL,
            ordinal integer NOT NULL DEFAULT 0,
            title text NOT NULL DEFAULT '',
            text text NOT NULL,
            text_hash varchar(64) NOT NULL,
            heading_path text NOT NULL DEFAULT '',
            page_or_url text NOT NULL DEFAULT '',
            token_count integer NOT NULL DEFAULT 0,
            embedding vector({dim}) NOT NULL,
            tsv tsvector GENERATED ALWAYS AS ({TSV_EXPRESSION}) STORED
        )
        """
    )
    op.execute("CREATE INDEX ix_chunks_source_version ON chunks (source_id, version)")
    op.execute(
        "CREATE INDEX ix_chunks_embedding ON chunks USING hnsw (embedding vector_cosine_ops)"
    )
    op.execute("CREATE INDEX ix_chunks_tsv ON chunks USING gin (tsv)")

    op.execute(
        """
        CREATE TABLE jobs (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            source_id uuid REFERENCES sources(id) ON DELETE CASCADE,
            kind varchar(16) NOT NULL,
            status varchar(16) NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
            progress integer NOT NULL DEFAULT 0,
            progress_note text NOT NULL DEFAULT '',
            error text,
            payload jsonb NOT NULL DEFAULT '{}'::jsonb,
            idempotency_key text UNIQUE,
            attempts integer NOT NULL DEFAULT 0,
            max_attempts integer NOT NULL DEFAULT 5,
            run_after timestamptz NOT NULL DEFAULT now(),
            locked_by text,
            lease_expires_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            started_at timestamptz,
            finished_at timestamptz
        )
        """
    )
    # Claim query: queued jobs that are due, or running jobs whose lease expired.
    op.execute("CREATE INDEX ix_jobs_claim ON jobs (status, run_after)")
    op.execute("CREATE INDEX ix_jobs_source ON jobs (source_id, created_at DESC)")
    # At most one queued/running job per source: duplicate re-crawl clicks are no-ops.
    op.execute(
        "CREATE UNIQUE INDEX ux_jobs_one_active_per_source ON jobs (source_id) "
        "WHERE status IN ('queued', 'running') AND source_id IS NOT NULL"
    )

    op.execute(
        """
        CREATE TABLE conversations (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            origin text NOT NULL DEFAULT '',
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX ix_conversations_created ON conversations (created_at)")
    op.execute(
        """
        CREATE TABLE messages (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
            role varchar(16) NOT NULL CHECK (role IN ('user', 'assistant')),
            text text NOT NULL,
            citations jsonb NOT NULL DEFAULT '[]'::jsonb,
            retrieval_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
            idk boolean NOT NULL DEFAULT false,
            ttft_ms integer,
            total_ms integer,
            tokens_in integer,
            tokens_out integer,
            cost_usd double precision,
            feedback integer CHECK (feedback IN (-1, 1)),
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX ix_messages_conversation ON messages (conversation_id, created_at)")
    op.execute("CREATE INDEX ix_messages_created ON messages (created_at) WHERE role = 'assistant'")
    op.execute(
        """
        CREATE TABLE leads (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            name text NOT NULL,
            email text NOT NULL,
            question text NOT NULL,
            conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
            webhook_status varchar(16) NOT NULL DEFAULT 'not_configured',
            webhook_attempts integer NOT NULL DEFAULT 0,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX ix_leads_created ON leads (created_at)")

    op.execute(
        """
        CREATE TABLE users (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            email text NOT NULL UNIQUE,
            password_hash text NOT NULL,
            role varchar(16) NOT NULL CHECK (role IN ('admin', 'editor')),
            is_active boolean NOT NULL DEFAULT true,
            last_login_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        """
        CREATE TABLE sessions (
            token_hash varchar(64) PRIMARY KEY,
            user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            csrf_token varchar(64) NOT NULL,
            expires_at timestamptz NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX ix_sessions_user ON sessions (user_id)")
    op.execute(
        """
        CREATE TABLE rate_counters (
            key text NOT NULL,
            window_start timestamptz NOT NULL,
            count bigint NOT NULL DEFAULT 0,
            PRIMARY KEY (key, window_start)
        )
        """
    )


def downgrade() -> None:
    for table in (
        "rate_counters",
        "sessions",
        "users",
        "leads",
        "messages",
        "conversations",
        "jobs",
        "chunks",
        "sources",
        "uploads",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table} CASCADE")
