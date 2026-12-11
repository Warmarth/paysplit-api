"use client";
import Link from "next/link";
import { useApi } from "@/lib/hooks";
import { dateTime, naira } from "@/lib/format";
import { Badge, Card, Empty, ErrorState, LinkButton, PageHeader, Skeleton } from "@/components/ui";

type P = { id: string; amount_minor: number; reference: string; status: string; created_at: string; user: { first_name: string; last_name: string; email: string }; admin: string; execution: { status: string } | null };

export default function Payins() {
  const { data, error, mutate } = useApi<{ items: P[] }>("/admin/payins", { refreshInterval: 10000 });
  return (
    <>
      <PageHeader title="Test pay-ins" subtitle="Salary payments started by admins through Paystack test checkout." action={<LinkButton href="/admin" variant="secondary">Start from a user</LinkButton>} />
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-60" /> : data.items.length === 0 ? <Empty title="No admin test runs yet" body="Pick a verified user with a salary account and start a pay-in." /> : (
        <Card className="p-0"><ul className="divide-y divide-line">{data.items.map((p) => (
          <li key={p.id}><Link href={`/admin/payins/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-canvas">
            <span><span className="font-medium">{naira(p.amount_minor)} → {p.user.first_name} {p.user.last_name}</span><span className="block text-xs text-muted">{dateTime(p.created_at)} · by {p.admin} · {p.reference}</span></span>
            <span className="flex items-center gap-2"><Badge status={p.status} />{p.execution && <Badge status={p.execution.status} />}</span>
          </Link></li>))}</ul></Card>)}
    </>
  );
}
