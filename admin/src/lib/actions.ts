"use client";

import { toast } from "sonner";

import { errorMessage } from "./api";

/**
 * Runs a mutation and reports the outcome in a toast. API errors (including the demo-mode
 * 403 and validation 422s) show the server's `detail`. Returns true on success.
 */
export async function runAction(
  action: () => Promise<unknown>,
  opts: { success?: string; onError?: (err: unknown) => void } = {},
): Promise<boolean> {
  try {
    await action();
    if (opts.success) toast.success(opts.success);
    return true;
  } catch (err) {
    opts.onError?.(err);
    toast.error(errorMessage(err));
    return false;
  }
}
