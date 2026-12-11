"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Download } from "lucide-react";
import { download } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { dateTime, naira, TYPE_LABEL } from "@/lib/format";
import type { Txn } from "@/components/types";
import { Alert, Badge, Button, Card, ErrorState, PageHeader, Spinner } from "@/components/ui";

type Detail = Txn & { next_step: string | null; related: { id: string; reference: string; type: string; status: string; amount_minor: number }[] };

export default function TxnDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: t, error, mutate } = useApi<Detail>(`/transactions/${id}`, { refreshInterval: (d) => (d?.status === "PENDING" ? 5000 : 0) });
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!t) return <Spinner />;
  const rows: [string, React.ReactNode][] = [
    ["Reference", <span key="r" className="font-mono">{t.reference}</span>], ["Type", TYPE_LABEL[t.type] || t.type], ["Status", <Badge key="s" status={t.display_status} />],
    ["Amount", naira(t.amount_minor)], ["Fee", naira(t.fee_minor)], ["Date", dateTime(t.created_at)], ["From", t.source], ["To", t.destination],
  ];
  if (t.rule_name) rows.push(["Split rule", t.rule_id ? <Link key="ru" className="text-brand-700 hover:underline" href={`/rules/${t.rule_id}`}>{t.rule_name}</Link> : t.rule_name]);
  if (t.execution_id) rows.push(["Split", <Link key="ex" className="text-brand-700 hover:underline" href={`/splits/${t.execution_id}`}>View split</Link>]);
  if (t.provider_ref) rows.push(["Provider reference", <span key="p" className="font-mono text-xs">{t.provider_ref}</span>]);
  if (t.is_test) rows.push(["Environment", "Test pay-in (admin)"]);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t.description || TYPE_LABEL[t.type]} subtitle={naira(t.amount_minor)} back={{ href: "/transactions", label: "Transactions" }}
        action={t.receipt_available ? <Button variant="secondary" onClick={() => download(`/transactions/${t.id}/receipt`)}><Download className="h-4 w-4" aria-hidden /> Receipt (PDF)</Button> : undefined} />
      {t.status === "PENDING" && <div className="mb-4"><Alert tone="info">{t.display_status === "RETRYING" ? "We're confirming this transfer with the bank before trying again. You won't be charged twice." : "Waiting for the bank to confirm. This page updates automatically."}</Alert></div>}
      {(t.status === "FAILED" || t.status === "REVERSED") && <div className="mb-4"><Alert tone="error" title="This transfer didn't complete">{t.failure_reason}. {t.next_step}</Alert></div>}
      <Card>
        <dl className="divide-y divide-line text-sm">{rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>))}</dl>
      </Card>
      {t.related.length > 0 && <Card className="mt-4" title="Related">
        <ul className="divide-y divide-line">{t.related.filter((r) => r.id !== t.id).map((r) => (
          <li key={r.id}><Link href={`/transactions/${r.id}`} className="flex justify-between py-3 text-sm"><span>{TYPE_LABEL[r.type]} · {r.reference}</span><span className="flex gap-2">{naira(r.amount_minor)} <Badge status={r.status} /></span></Link></li>))}</ul>
      </Card>}
    </div>
  );
}
