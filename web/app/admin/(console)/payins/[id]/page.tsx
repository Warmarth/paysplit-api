"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/hooks";
import { dateTime, naira } from "@/lib/format";
import { describe } from "@/components/RuleForm";
import SplitBreakdown from "@/components/SplitBreakdown";
import type { Execution } from "@/components/types";
import { Alert, Badge, Card, ErrorState, PageHeader, Spinner, Stat } from "@/components/ui";

type P = { id: string; user_id: string; amount_minor: number; reference: string; status: string; created_at: string; authorization_url: string;
  user: { first_name: string; last_name: string; email: string }; admin: string; execution: Execution | null;
  active_rules: { name: string; method: string; value: number; priority: number; destination_name: string }[] };

export default function PayinDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: p, error, mutate } = useApi<P>(`/admin/payins/${id}`, { refreshInterval: (d) => (!d || d.status === "SUBMITTED" || d.execution?.status === "PENDING" ? 3000 : 0) });
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!p) return <Spinner />;
  const ex = p.execution;
  return (
    <>
      <PageHeader title={`Test pay-in · ${naira(p.amount_minor)}`} subtitle={<>To <Link href={`/admin/users/${p.user_id}`} className="text-brand-700 hover:underline">{p.user.first_name} {p.user.last_name}</Link> · by {p.admin} · {dateTime(p.created_at)}</>}
        back={{ href: "/admin/payins", label: "Test pay-ins" }} action={<Badge status={p.status} />} />
      {p.status === "SUBMITTED" && <div className="mb-4"><Alert tone="info" title="Waiting for Paystack">Nothing has been credited yet. <a className="font-semibold underline" href={p.authorization_url} target="_blank" rel="noopener noreferrer">Complete the test checkout</a>; this page updates when Paystack&apos;s webhook confirms the payment.</Alert></div>}
      {p.status === "FAILED" && <div className="mb-4"><Alert tone="error">Paystack reported a different amount, so nothing was credited.</Alert></div>}
      {p.status === "CONFIRMED" && !ex && <div className="mb-4"><Alert tone="warn">Salary credited, but no split ran (the user had no active rules). They can use Run now later.</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Submitted" value={naira(p.amount_minor)} sub={p.reference} />
        <Stat label="Confirmed" value={p.status === "CONFIRMED" ? naira(p.amount_minor) : "—"} />
        <Stat label="Allocated" value={ex ? naira(ex.allocated_minor) : "—"} />
        <Stat label="Remaining salary" value={ex ? naira(ex.remaining_minor) : "—"} />
      </div>
      <Card className="mt-4" title="Split result" action={ex && <Badge status={ex.status} />}>
        {ex?.items ? <SplitBreakdown items={ex.items} linkTxns={false} /> : (
          <><p className="mb-3 text-sm text-muted">Active rules that will run when the payment is confirmed:</p>
            <ol className="space-y-1 text-sm">{p.active_rules.map((r) => <li key={r.name} className="flex justify-between rounded-lg bg-canvas px-3 py-2"><span>{r.priority}. {r.name} → {r.destination_name}</span><span>{describe(r)}</span></li>)}</ol></>)}
      </Card>
    </>
  );
}
