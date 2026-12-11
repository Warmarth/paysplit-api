"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/hooks";
import { dateTime, naira } from "@/lib/format";
import { Badge, Card, Empty, ErrorState, Input, PageHeader, Pager, Select, Skeleton } from "@/components/ui";

type T = { id: string; reference: string; status: string; amount_minor: number; is_test: boolean; provider_ref: string; created_at: string; user_id: string; email: string; first_name: string; last_name: string; split_status: string | null };

export default function AdminTxns() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<{ items: T[]; total: number; limit: number }>(`/admin/transactions?page=${page}&q=${encodeURIComponent(q)}${status ? `&status=${status}` : ""}`);
  return (
    <>
      <PageHeader title="Salary transactions" subtitle="Every salary payment received across the platform." />
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="w-72"><span className="sr-only">Search</span><Input type="search" placeholder="Reference or user email" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} /></label>
        <label><span className="sr-only">Status</span><Select value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}><option value="">All statuses</option>{["SUCCESS", "PENDING", "FAILED", "REVERSED"].map((s) => <option key={s}>{s}</option>)}</Select></label>
      </div>
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-60" /> : data.items.length === 0 ? <Empty title="No salary transactions" /> : (
        <Card><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">Salary transactions</caption>
          <thead><tr className="border-b border-line text-left text-xs uppercase text-muted"><th scope="col" className="py-2 font-medium">Date</th><th scope="col" className="py-2 font-medium">User</th><th scope="col" className="py-2 font-medium">Reference</th><th scope="col" className="py-2 font-medium">Status</th><th scope="col" className="py-2 font-medium">Split</th><th scope="col" className="py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody>{data.items.map((t) => (
            <tr key={t.id} className="border-b border-line/70 last:border-0">
              <td className="py-3 text-muted">{dateTime(t.created_at)}</td>
              <td className="py-3"><Link href={`/admin/users/${t.user_id}`} className="hover:underline">{t.first_name} {t.last_name}</Link><p className="text-xs text-muted">{t.email}</p></td>
              <td className="py-3 font-mono text-xs">{t.reference}{t.is_test && <span className="ml-1 rounded bg-slate-100 px-1 font-sans text-[10px]">TEST</span>}<p className="text-muted">{t.provider_ref}</p></td>
              <td className="py-3"><Badge status={t.status} /></td><td className="py-3">{t.split_status ? <Badge status={t.split_status} /> : <span className="text-xs text-muted">Not split</span>}</td>
              <td className="py-3 text-right font-semibold">{naira(t.amount_minor)}</td>
            </tr>))}</tbody></table></div>
          <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} /></Card>)}
    </>
  );
}
