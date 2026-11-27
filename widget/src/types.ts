/** Shapes of the public API payloads (see app/api/public.py). */

export interface Citation {
  number: number;
  chunk_id: string;
  source_id: string;
  title: string;
  url: string | null;
  url_or_page: string;
  heading_path: string;
  /** Start of the cited chunk (may be absent on older servers). */
  snippet?: string;
}

export interface DonePayload {
  message_id: string;
  text: string;
  idk: boolean;
  lead_form: boolean;
  citations: Citation[];
  usage?: { tokens_in: number; tokens_out: number; estimated_paid_cost_usd: number };
  timing?: { ttft_ms: number | null; total_ms: number };
}

export interface PublicConfig {
  bot_id: string;
  product_name: string;
  greeting: string;
  demo_mode: boolean;
  demo_answers_used?: number;
  demo_daily_answers?: number;
}
