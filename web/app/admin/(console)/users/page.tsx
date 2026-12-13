"use client";
import Link from "next/link";
import { Eye } from "lucide-react";
import { useEffect, useState } from "react";
import { useApi } from "@/lib/hooks";
import { dateOnly } from "@/lib/format";
import PayinModal from "@/components/PayinModal";
import { Badge, Button, Empty, ErrorState, PageHeader, Pager, Panel, SearchBox, Skeleton, TableBlock, tdCls, thCls } from "@/components/ui";

type U = { id: string; email: string; first_name: string; last_name: string; created_at: string; kyc_status: string; payin_eligible: boolean; payin_ineligible_reason: string | null };

export default function ManageUsers() {
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => { const timer = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(timer); }, [q]);
  const { data, error, mutate } = useApi<{ items: U[]; total: number; limit: number }>(`/admin/users?page=${page}&limit=10&q=${encodeURIComponent(dq)}`);
  const [payFor, setPayFor] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Manage Users" action={<div className="flex gap-2"><Link href="/admin/payins" className="rounded-xl border border-line bg-white px-4 py-3 text-sm">Test pay-ins</Link><Link href="/admin/transactions" className="rounded-xl border border-line bg-white px-4 py-3 text-sm">Salary transactions</Link></div>} />
      <Panel>
        <TableBlock title="All Users" tools={<SearchBox value={q} onChange={setQ} label="Search name or email" />}
          footer={data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}>
          {error ? <div className="p-4"><ErrorState error={error} retry={() => mutate()} /></div> : !data ? <Skeleton className="m-4 h-60" /> : data.items.length === 0 ? <div className="p-4"><Empty title="No users found" /></div> : (
            <table className="w-full min-w-[760px]">
              <caption className="sr-only">Registered users</caption>
              <thead><tr className="border-b border-line"><th scope="col" className={thCls}>Employee</th><th scope="col" className={thCls}>Joined</th><th scope="col" className={thCls}>Verification</th><th scope="col" className={thCls}>Test pay-in</th><th scope="col" className={thCls}>Action</th></tr></thead>
              <tbody>{data.items.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className={tdCls}><span className="block">{u.first_name} {u.last_name}</span><span className="text-xs text-muted">{u.email}</span></td>
                  <td className={tdCls}>{dateOnly(u.created_at)}</td>
                  <td className={tdCls}><Badge status={u.kyc_status} /></td>
                  <td className={tdCls}>{u.payin_eligible ? <Button size="sm" onClick={() => setPayFor(u.id)}>Pay salary</Button> : <span className="text-xs text-muted">{u.payin_ineligible_reason}</span>}</td>
                  <td className={tdCls}><Link href={`/admin/users/${u.id}`} aria-label={`View ${u.first_name} ${u.last_name}`} className="inline-block rounded-md p-1.5 hover:bg-slate-100"><Eye className="h-4 w-4" aria-hidden /></Link></td>
                </tr>))}</tbody>
            </table>)}
        </TableBlock>
      </Panel>
      <PayinModal userId={payFor} onClose={() => { setPayFor(null); mutate(); }} />
    </>
  );
}
