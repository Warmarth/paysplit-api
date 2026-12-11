"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/hooks";
import { dateTime, naira, titleCase } from "@/lib/format";
import PayinModal from "@/components/PayinModal";
import { describe } from "@/components/RuleForm";
import SplitBreakdown from "@/components/SplitBreakdown";
import type { Execution } from "@/components/types";
import { Badge, Button, Card, Empty, ErrorState, PageHeader, Spinner } from "@/components/ui";

type D = {
  user: { id: string; email: string; first_name: string; last_name: string; country: string | null; phone: string | null; created_at: string };
  kyc: { overall_status: string; id_type: string | null; id_masked: string | null } | null;
  salary_account: { bank_name: string; account_number: string; account_name: string; balance_minor: number } | null;
  wallets: { id: string; name: string; category: string; balance_minor: number; target_minor: number | null; deleted_at: string | null }[];
  beneficiaries: { id: string; name: string; category: string; bank_name: string; account_number: string; deleted_at: string | null }[];
  rules: { id: string; name: string; method: string; value: number; priority: number; status: string; destination_name: string; destination_type: string; deleted_at: string | null }[];
  salary_transactions: { id: string; reference: string; status: string; amount_minor: number; is_test: boolean; created_at: string }[];
  executions: Execution[];
};

export default function AdminUser() {
  const { id } = useParams<{ id: string }>();
  const { data: d, error, mutate } = useApi<D>(`/admin/users/${id}`);
  const [pay, setPay] = useState(false);
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!d) return <Spinner />;
  const eligible = d.kyc?.overall_status === "APPROVED" && !!d.salary_account;
  return (
    <>
      <PageHeader title={`${d.user.first_name} ${d.user.last_name}`} subtitle={`${d.user.email} · joined ${dateTime(d.user.created_at)}`} back={{ href: "/admin/users", label: "Manage Users" }}
        action={eligible ? <Button onClick={() => setPay(true)}>Test salary pay-in</Button> : <span className="text-sm text-muted">Not eligible for pay-in</span>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Verification"><Badge status={d.kyc?.overall_status || "NOT_STARTED"} />{d.kyc?.id_type && <p className="mt-2 text-sm text-muted">{d.kyc.id_type} {d.kyc.id_masked}</p>}</Card>
        <Card title="Salary account">{d.salary_account ? <><p className="text-sm">{d.salary_account.bank_name} · {d.salary_account.account_number}</p><p className="mt-1 text-xl font-semibold">{naira(d.salary_account.balance_minor)}</p></> : <p className="text-sm text-muted">Not provisioned</p>}</Card>
        <Card title="Profile"><p className="text-sm">{d.user.country || "—"} · {d.user.phone || "No phone"}</p></Card>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Wallets">{d.wallets.length === 0 ? <p className="text-sm text-muted">None</p> : <ul className="divide-y divide-line text-sm">{d.wallets.map((w) => <li key={w.id} className="flex justify-between py-2"><span>{w.name} <span className="text-muted">· {titleCase(w.category)}{w.deleted_at ? " · deleted" : ""}</span></span><span className="font-medium">{naira(w.balance_minor)}</span></li>)}</ul>}</Card>
        <Card title="Beneficiaries">{d.beneficiaries.length === 0 ? <p className="text-sm text-muted">None</p> : <ul className="divide-y divide-line text-sm">{d.beneficiaries.map((b) => <li key={b.id} className="flex justify-between py-2"><span>{b.name} <span className="text-muted">· {titleCase(b.category)}{b.deleted_at ? " · removed" : ""}</span></span><span className="text-muted">{b.bank_name} {b.account_number}</span></li>)}</ul>}</Card>
      </div>
      <Card className="mt-4" title="Split rules">{d.rules.length === 0 ? <p className="text-sm text-muted">None</p> : <ul className="divide-y divide-line text-sm">{d.rules.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{r.priority}. {r.name} → {r.destination_name} <span className="text-muted">({r.destination_type.toLowerCase()})</span></span><span className="flex items-center gap-2">{describe(r)} <Badge status={r.deleted_at ? "DELETED" : r.status} /></span></li>)}</ul>}</Card>
      <Card className="mt-4" title="Salary transactions">{d.salary_transactions.length === 0 ? <Empty title="No salary received" /> : <ul className="divide-y divide-line text-sm">{d.salary_transactions.map((t) => <li key={t.id} className="flex justify-between py-2"><span>{t.reference} <span className="text-muted">· {dateTime(t.created_at)}{t.is_test ? " · test" : ""}</span></span><span className="flex items-center gap-2">{naira(t.amount_minor)} <Badge status={t.status} /></span></li>)}</ul>}</Card>
      <h2 className="mb-3 mt-6 text-lg font-semibold">Split executions</h2>
      {d.executions.length === 0 ? <Empty title="No splits yet" /> : d.executions.map((e) => (
        <Card key={e.id} className="mb-4" title={<span>{naira(e.salary_minor)} · {e.trigger === "AUTO" ? "Automatic" : "Manual"} · {dateTime(e.created_at)}</span>} action={<Badge status={e.status} />}>
          {e.items && <SplitBreakdown items={e.items} linkTxns={false} />}
          <p className="mt-3 text-sm text-muted">Allocated {naira(e.allocated_minor)} · Remaining {naira(e.remaining_minor)}</p>
        </Card>))}
      <PayinModal userId={pay ? id : null} onClose={() => { setPay(false); mutate(); }} />
      <p className="mt-6 text-xs text-muted"><Link href="/admin" className="hover:underline">Back to users</Link></p>
    </>
  );
}
