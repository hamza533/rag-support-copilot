"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { ErrorAlert } from "@/components/states";
import { StatusChip } from "@/components/status";
import { Transcript } from "@/components/transcript";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { useResource } from "@/lib/use-resource";

export default function ConversationDetailPage() {
  const { api } = useAuth();
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useResource(`conversation:${id}`, (signal) =>
    api.conversation(id, signal),
  );
  const answers = data?.messages.filter((m) => m.role === "assistant") ?? [];
  const idk = answers.filter((m) => m.idk).length;

  return (
    <Card className="shadow-card rounded-xl">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b">
        <div className="flex flex-col gap-1">
          <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit lg:hidden">
            <Link href="/conversations">
              <ArrowLeft className="size-4" aria-hidden />
              All conversations
            </Link>
          </Button>
          <CardTitle className="font-heading text-base">Transcript</CardTitle>
          <CardDescription>
            {data
              ? `Started ${formatDateTime(data.created_at)}${data.origin ? ` on ${data.origin}` : ""} · ${data.messages.length} messages`
              : "Loading…"}
          </CardDescription>
        </div>
        {data && (
          <div className="flex gap-2">
            <StatusChip tone="success">{answers.length - idk} grounded</StatusChip>
            {idk > 0 && <StatusChip tone="danger">{idk} I don&apos;t know</StatusChip>}
          </div>
        )}
      </CardHeader>
      <CardContent className="pt-2">
        {error && <ErrorAlert message={error} onRetry={() => void reload()} />}
        {!data && loading ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="ml-auto h-12 w-1/2" />
            <Skeleton className="h-24 w-3/4" />
          </div>
        ) : data ? (
          <Transcript messages={data.messages} />
        ) : null}
      </CardContent>
    </Card>
  );
}
