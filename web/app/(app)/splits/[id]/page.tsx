"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/hooks";
import { dateTime, naira } from "@/lib/format";
import SplitBreakdown from "@/components/SplitBreakdown";
import type { Execution } from "@/components/types";
import { Alert, Badge, Card, ErrorState, PageHeader, Spinner, Stat } from "@/components/ui";

export default function SplitDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: s, error, mutate } = useApi<Execution>(`/splits/${id}`, { refreshInterval: (d) => (d?.status === "PENDING" ? 4000 : 0) });
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!s) return <Spinner />;
  return (
    <>
      <PageHeader title={`${naira(s.salary_minor)} salary split`} subtitle={`${s.trigger === "AUTO" ? "Ran automatically" : "Run manually"} · ${dateTime(s.created_at)}`}
        back={{ href: "/splits", label: "Split history" }} action={<Badge status={s.status} />} />
      {s.status === "PENDING" && <div className="mb-4"><Alert tone="info">Some transfers are waiting for bank confirmation. This page updates automatically.</Alert></div>}
      {s.status === "PARTIALLY_COMPLETED" && <div className="mb-4"><Alert tone="warn">Some rules were skipped or failed. Any money not sent is still in your salary account.</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Salary" value={naira(s.salary_minor)} sub={<Link className="text-brand-700 hover:underline" href={`/transactions/${s.salary_txn_id}`}>View payment</Link>} />
        <Stat label="To wallets" value={naira(s.to_wallets)} />
        <Stat label="To beneficiaries" value={naira(s.to_beneficiaries)} sub="Confirmed transfers" />
        <Stat label="Remaining" value={naira(s.remaining_minor)} sub="Stays in salary account" />
      </div>
      <Card className="mt-4" title="Breakdown">{s.items && <SplitBreakdown items={s.items} />}</Card>
    </>
  );
}
