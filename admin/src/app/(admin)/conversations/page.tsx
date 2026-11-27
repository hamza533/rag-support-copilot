import { MessagesSquare } from "lucide-react";

import { IconChip } from "@/components/status";
import { Card } from "@/components/ui/card";

export default function ConversationsIndexPage() {
  return (
    <Card className="shadow-card flex min-h-80 flex-col items-center justify-center gap-3 rounded-xl p-10 text-center">
      <IconChip icon={MessagesSquare} className="size-11" />
      <p className="font-heading font-medium">Select a conversation</p>
      <p className="text-muted-foreground max-w-sm text-sm">
        The transcript shows every answer with its cited sources, retrieval scores, timing, tokens
        and estimated cost.
      </p>
    </Card>
  );
}
