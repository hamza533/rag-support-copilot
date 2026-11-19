"use client";

import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/lib/auth";

export const DEMO_DISABLED = "Changes are disabled in the public demo.";

/**
 * A button for a state-changing action. In demo mode it is disabled and explains why
 * (the API refuses the change with 403 anyway).
 */
export function ActionButton({ disabled, ...props }: ComponentProps<typeof Button>) {
  const { readOnly } = useAuth();
  if (!readOnly) return <Button disabled={disabled} {...props} />;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A disabled button gets no pointer events, so the tooltip hangs on a wrapper. */}
        <span tabIndex={0} className="inline-flex">
          <Button {...props} disabled aria-disabled />
        </span>
      </TooltipTrigger>
      <TooltipContent>{DEMO_DISABLED}</TooltipContent>
    </Tooltip>
  );
}
