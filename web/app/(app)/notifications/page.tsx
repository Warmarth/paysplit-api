"use client";
import { Bell } from "lucide-react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { dateTime } from "@/lib/format";
import { Button, Card, cx, Empty, ErrorState, PageHeader, Skeleton } from "@/components/ui";

type N = { id: string; type: string; title: string; body: string; read_at: string | null; created_at: string };

export default function Notifications() {
  const { data, error, mutate } = useApi<{ items: N[] }>("/notifications?limit=100");
  const unread = data?.items.filter((n) => !n.read_at).length || 0;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Notifications" subtitle={unread ? `${unread} unread` : "You're all caught up"}
        action={unread ? <Button variant="secondary" onClick={async () => { await api("/notifications/read-all", { method: "POST" }); mutate(); }}>Mark all as read</Button> : undefined} />
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-60" />
        : data.items.length === 0 ? <Empty icon={<Bell className="h-6 w-6" />} title="No notifications yet" body="We'll let you know when salary arrives, splits complete or anything needs your attention." />
        : <Card className="p-0"><ul className="divide-y divide-line">{data.items.map((n) => (
          <li key={n.id} className={cx("flex gap-3 px-5 py-4", !n.read_at && "bg-brand-50/50")}>
            <span aria-hidden className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-brand-500")} />
            <div className="min-w-0 flex-1"><p className="font-medium">{!n.read_at && <span className="sr-only">Unread: </span>}{n.title}</p><p className="text-sm text-muted">{n.body}</p><p className="mt-1 text-xs text-muted">{dateTime(n.created_at)}</p></div>
            {!n.read_at && <Button variant="ghost" size="sm" onClick={async () => { await api(`/notifications/${n.id}/read`, { method: "POST" }); mutate(); }}>Mark read</Button>}
          </li>))}</ul></Card>}
    </div>
  );
}
