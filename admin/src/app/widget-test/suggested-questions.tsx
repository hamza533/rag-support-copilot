"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

const DEFAULT_QUESTIONS = [
  "How do I declare a path parameter with a type?",
  "How do I enable CORS for my frontend?",
  "What is the best sourdough hydration ratio?",
];

/** Override with NEXT_PUBLIC_WIDGET_TEST_QUESTIONS="question one|question two|question three". */
const QUESTIONS = (process.env.NEXT_PUBLIC_WIDGET_TEST_QUESTIONS || "")
  .split("|")
  .map((q) => q.trim())
  .filter(Boolean);

export function SuggestedQuestions() {
  const questions = QUESTIONS.length ? QUESTIONS.slice(0, 3) : DEFAULT_QUESTIONS;
  const [copied, setCopied] = useState<number | null>(null);

  async function copy(i: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i);
      setTimeout(() => setCopied((c) => (c === i ? null : c)), 1500);
    } catch {
      /* clipboard blocked: the text is still visible to copy by hand */
    }
  }

  return (
    <ul className="flex flex-col gap-2" data-testid="suggested-questions">
      {questions.map((q, i) => (
        <li key={q} className="bg-card flex items-center gap-3 rounded-lg border px-4 py-3 text-sm">
          <span className="flex-1">{q}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void copy(i, q)}
            aria-label={`Copy: ${q}`}
          >
            {copied === i ? (
              <Check className="size-4" aria-hidden />
            ) : (
              <Copy className="size-4" aria-hidden />
            )}
            {copied === i ? "Copied" : "Copy"}
          </Button>
        </li>
      ))}
    </ul>
  );
}
