/** Response shapes of the admin API (app/api/admin.py). Timestamps are ISO 8601 strings. */

export type Role = "admin" | "editor";

export interface User {
  id: string;
  email: string;
  role: Role;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface LoginResponse {
  user: User;
  csrf_token: string;
  demo_mode: boolean;
}

export interface Me extends LoginResponse {
  product_name: string;
}

export type JobStatus = "queued" | "running" | "succeeded" | "failed";
export type JobKind = "ingest" | "recrawl" | "upload" | "webhook" | "purge" | (string & {});

export interface Job {
  id: string;
  source_id: string | null;
  kind: JobKind;
  status: JobStatus;
  progress: number; // 0..100
  progress_note: string | null;
  error: string | null;
  attempts: number;
  max_attempts: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  run_after: string | null;
}

export interface JobRow extends Job {
  source_title: string | null;
  source_uri: string | null;
}

export type SourceType = "pdf" | "docx" | "md" | "url" | (string & {});

export interface Source {
  id: string;
  type: SourceType;
  uri: string;
  title: string;
  chunk_count: number;
  active_version: number;
  ingested_at: string | null;
  created_at: string;
  max_pages: number | null;
  latest_job: Job | null;
}

export interface SourceMutation {
  source: Source;
  job: Job;
  created: boolean;
}

export interface DailyPoint {
  day: string; // YYYY-MM-DD (UTC)
  answers: number;
  idk: number;
}

export interface Stats {
  days: number;
  conversations: number;
  answers: number;
  idk_rate: number; // 0..1
  ttft_p50_ms: number | null;
  ttft_p95_ms: number | null;
  total_p95_ms: number | null;
  tokens_per_answer: number;
  estimated_paid_cost_usd: number;
  thumbs_up: number;
  thumbs_down: number;
  sources: number;
  chunks: number;
  leads: number;
  active_jobs: number;
  failed_jobs: number;
  daily: DailyPoint[];
}

export interface ConversationSummary {
  id: string;
  origin: string | null;
  created_at: string;
  last_at: string | null;
  messages: number;
  any_idk: boolean;
  ups: number;
  downs: number;
  first_question: string | null;
}

export interface Citation {
  number: number;
  chunk_id: string;
  source_id?: string;
  title?: string;
  url?: string | null;
  url_or_page?: string;
  heading_path?: string;
  /** Short excerpt of the cited chunk (<= 160 chars), when the API provides it. */
  snippet?: string | null;
}

export interface RetrievalHit {
  chunk_id: string;
  cosine?: number;
  rrf?: number;
  rerank?: number | null;
}

export interface RetrievalScores {
  best?: number;
  mode?: string;
  reranked?: boolean;
  hits?: RetrievalHit[];
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations: Citation[] | null;
  idk: boolean | null;
  feedback: number | null;
  ttft_ms: number | null;
  total_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
  retrieval_scores: RetrievalScores | null;
  created_at: string;
}

export interface ConversationDetail {
  id: string;
  origin: string | null;
  created_at: string;
  messages: Message[];
}

export type WebhookStatus = "pending" | "delivered" | "failed" | "not_configured" | (string & {});

export interface Lead {
  id: string;
  name: string;
  email: string;
  question: string;
  conversation_id: string | null;
  created_at: string;
  webhook_status: WebhookStatus;
  webhook_attempts: number;
}

export interface UserCreate {
  email: string;
  password: string;
  role: Role;
}

export interface UserPatch {
  role?: Role;
  is_active?: boolean;
  password?: string;
}

// ------------------------------------------------------------------ settings, eval, gaps

/** GET /api/admin/settings: environment-managed configuration (read-only). */
export interface Settings {
  product_name: string;
  api_base: string;
  allowed_origins: string[];
  admin_origin: string;
  idk_threshold: number;
  retrieval_top_k: number;
  retrieval_mode: string;
  reranker: string | boolean;
  llm_model: string;
  embedding_model: string;
  embedding_dim: number;
  demo_mode: boolean;
  demo_daily_answers: number;
  demo_answers_used: number;
  rate_limit_per_ip: number;
  crawl_max_pages: number;
  worker_mode: string;
  max_upload_mb: number;
  lead_webhook_configured: boolean;
}

export interface WebhookTestResult {
  ok: boolean;
  status_code: number | null;
  error: string | null;
}

/** GET /api/admin/eval. `available: false` until `make eval` has produced results. */
export type EvalResponse = { available: false } | ({ available: true } & Record<string, unknown>);

/** GET /api/admin/unanswered */
export interface UnansweredQuestion {
  question: string;
  count: number;
  best_score: number | null;
  last_seen: string;
  conversation_id: string | null;
}
