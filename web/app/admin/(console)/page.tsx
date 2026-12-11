"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/hooks";
import { dateOnly, naira } from "@/lib/format";
import PayinModal from "@/components/PayinModal";
import { Badge, Button, Card, Empty, ErrorState, Input, PageHeader, Pager, Skeleton, Stat } from "@/components/ui";

type Overview = { total_users: number; verified_users: number; unverified_users: number; total_salary_minor: number; test_salary_minor: number; executions: number; pending_transactions: number };
type U = { id: string; email: string; first_name: string; last_name: string; country: string | null; created_at: string; kyc_status: string; payin_eligible: boolean; payin_ineligible_reason: string | null };

export default function AdminHome() {
  const { data: o } = useApi<Overview>("/admin/overview", { refreshInterval: 15000 });
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<{ items: U[]; total: number; limit: number }>(`/admin/users?page=${page}&q=${encodeURIComponent(q)}`);
  const [payFor, setPayFor] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Overview" subtitle="Platform activity. Test-mode data." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Registered users" value={o?.total_users ?? "…"} />
        <Stat label="Verified" value={o?.verified_users ?? "…"} />
        <Stat label="Unverified" value={o?.unverified_users ?? "…"} />
        <Stat label="Confirmed salary paid" value={o ? naira(o.total_salary_minor) : "…"} sub={o ? `${naira(o.test_salary_minor)} from test pay-ins · ${o.executions} splits` : undefined} />
      </div>
      <Card className="mt-6" title="Users" action={<label className="w-64"><span className="sr-only">Search users</span><Input type="search" placeholder="Search name or email" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} /></label>}>
        {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-60" /> : data.items.length === 0 ? <Empty title="No users found" /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">Registered users</caption>
            <thead><tr className="border-b border-line text-left text-xs uppercase text-muted"><th scope="col" className="py-2 font-medium">User</th><th scope="col" className="py-2 font-medium">Joined</th><th scope="col" className="py-2 font-medium">Verification</th><th scope="col" className="py-2 text-right font-medium">Test pay-in</th></tr></thead>
            <tbody>{data.items.map((u) => (
              <tr key={u.id} className="border-b border-line/70 last:border-0">
                <td className="py-3"><Link href={`/admin/users/${u.id}`} className="font-medium hover:underline">{u.first_name} {u.last_name}</Link><p className="text-xs text-muted">{u.email}</p></td>
                <td className="py-3 text-muted">{dateOnly(u.created_at)}</td>
                <td className="py-3"><Badge status={u.kyc_status} /></td>
                <td className="py-3 text-right">{u.payin_eligible ? <Button size="sm" onClick={() => setPayFor(u.id)}>Pay salary</Button> : <span className="text-xs text-muted">{u.payin_ineligible_reason}</span>}</td>
              </tr>))}</tbody>
          </table><Pager page={page} total={data.total} limit={data.limit} onPage={setPage} /></div>)}
      </Card>
      <PayinModal userId={payFor} onClose={() => { setPayFor(null); mutate(); }} />
    </>
  );
}
