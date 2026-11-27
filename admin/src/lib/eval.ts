import type { EvalResponse } from "./types";

export const EVAL_METRICS = [
  { key: "faithfulness", label: "Faithfulness" },
  { key: "answer_relevancy", label: "Answer relevancy" },
  { key: "context_precision", label: "Context precision" },
  { key: "context_recall", label: "Context recall" },
] as const;

/** Scores at or above this count as passing. */
export const EVAL_PASS_THRESHOLD = 0.8;

export interface EvalSummary {
  scores: { key: string; label: string; value: number | null }[];
  passing: boolean;
  runAt: string | null;
  setupLabel: string | null;
  citationValidity: number | null;
  idkAccuracy: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * Normalizes GET /api/admin/eval (eval/results.json from `make eval`): one entry per compared
 * setup under `setups`. Shows the setup that matches the running configuration
 * (`preferred`, e.g. "hybrid" or "hybrid_rerank"), else hybrid, else the first one.
 */
export function summarizeEval(
  res: EvalResponse | undefined,
  preferred?: string,
): EvalSummary | null {
  if (!res || !res.available) return null;
  const root = res as Record<string, unknown>;
  const setups = Array.isArray(root.setups)
    ? root.setups.map(obj).filter((s): s is Record<string, unknown> => !!s)
    : [];
  const pick =
    setups.find((s) => s.setup === preferred) ??
    setups.find((s) => s.setup === "hybrid") ??
    setups[0] ??
    obj(root.metrics) ??
    root;
  const scores = EVAL_METRICS.map((m) => ({ ...m, value: num(pick[m.key]) }));
  if (scores.every((s) => s.value === null)) return null;
  return {
    scores,
    passing: scores.every((s) => s.value === null || (s.value as number) >= EVAL_PASS_THRESHOLD),
    runAt: str(root.generated_at) ?? str(root.run_at) ?? str(root.created_at),
    setupLabel: str(pick.label) ?? str(pick.setup),
    citationValidity: num(pick.citation_validity),
    idkAccuracy: num(pick.idk_accuracy),
  };
}
