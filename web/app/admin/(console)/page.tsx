"use client";
import Link from "next/link";
import { ChevronRight, Eye } from "lucide-react";
import { Me, useApi } from "@/lib/hooks";
import { dateOnly, naira } from "@/lib/format";
import { Badge, Empty, Panel, Skeleton, TableBlock, tdCls, thCls } from "@/components/ui";

type Overview = { total_users: number; verified_users: number; unverified_users: number; total_salary_minor: number; test_salary_minor: number; executions: number; pending_transactions: number };
type U = { id: string; email: string; first_name: string; last_name: string; created_at: string; kyc_status: string };
type T = { id: string; reference: string; status: string; amount_minor: number; user_id: string; email: string; first_name: string; last_name: string; split_status: string | null };

function StatCard({ label, value, sub, href, link }: { label: string; value: React.ReactNode; sub: string; href: string; link?: string }) {
  return (
    <Link href={href} className="stat-card block rounded-2xl p-5">
      <span className="flex items-center justify-between text-[15px]">{label}<ChevronRight className="h-4 w-4" aria-hidden /></span>
      <span className="mt-6 block text-3xl tabular">{value}</span>
      <span className="mt-1 flex justify-between text-sm text-muted">{sub}{link && <span className="text-brand-700">{link}</span>}</span>
    </Link>
  );
}

export default function AdminHome() {
  const { data: me } = useApi<Me>("/auth/me");
  const { data: o } = useApi<Overview>("/admin/overview", { refreshInterval: 15000 });
  const { data: users } = useApi<{ items: U[]; total: number }>("/admin/users?limit=7");
  const { data: pays } = useApi<{ items: T[]; total: number }>("/admin/transactions?limit=7");
  const h = Number(new Date().toLocaleString("en-NG", { hour: "numeric", hour12: false, timeZone: "Africa/Lagos" }));
  const rate = o && o.total_users ? Math.round((o.verified_users / o.total_users) * 100) : 0;
  return (
    <>
      <h1 className="text-3xl font-normal sm:text-4xl">{h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening"}, {me?.first_name}!</h1>
      <p className="mt-2 text-muted"><span className="font-semibold text-ink">{new Date().toLocaleDateString("en-NG", { weekday: "long", timeZone: "Africa/Lagos" })},</span> {dateOnly(new Date().toISOString())}</p>
      <div className="my-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Users" value={o?.total_users ?? "…"} sub="Registered customers" href="/admin/users" link="Browse/view all" />
        <StatCard label="Verified Users" value={o?.verified_users ?? "…"} sub={`${rate}% verification rate`} href="/admin/users" />
        <StatCard label="Pending Verification" value={o?.unverified_users ?? "…"} sub="Not yet verified" href="/admin/users" />
        <StatCard label="Total Salary Paid" value={o ? naira(o.total_salary_minor).replace(/\.00$/, "") : "…"} sub={o ? `${o.executions} splits · test-mode data` : ""} href="/admin/transactions" />
      </div>
      <Panel>
        <div className="grid gap-4 xl:grid-cols-2">
          <TableBlock title="Recent Users" footer={<div className="flex justify-between px-2 py-3 text-sm"><span className="text-muted">Showing {users?.items.length ?? 0} of {users?.total ?? 0} users</span><Link href="/admin/users" className="text-brand-700 hover:underline">View Full List ›</Link></div>}>
            {!users ? <Skeleton className="m-4 h-60" /> : users.items.length === 0 ? <div className="p-4"><Empty title="No users yet" /></div> : (
              <table className="w-full min-w-[520px]"><caption className="sr-only">Recent users</caption>
                <thead><tr className="border-b border-line"><th scope="col" className={thCls}>Employee</th><th scope="col" className={thCls}>Joined</th><th scope="col" className={thCls}>Verification</th><th scope="col" className={thCls}>Action</th></tr></thead>
                <tbody>{users.items.map((u) => (
                  <tr key={u.id} className="border-b border-line last:border-0">
                    <td className={tdCls}><span className="block">{u.first_name} {u.last_name}</span><span className="text-xs text-muted">{u.email}</span></td>
                    <td className={tdCls}>{dateOnly(u.created_at)}</td><td className={tdCls}><Badge status={u.kyc_status} /></td>
                    <td className={tdCls}><Link href={`/admin/users/${u.id}`} aria-label={`View ${u.first_name}`} className="inline-block rounded-md p-1.5 hover:bg-slate-100"><Eye className="h-4 w-4" aria-hidden /></Link></td>
                  </tr>))}</tbody></table>)}
          </TableBlock>
          <TableBlock title="Recent Salary Payments" footer={<div className="flex justify-between px-2 py-3 text-sm"><span className="text-muted">Showing {pays?.items.length ?? 0} of {pays?.total ?? 0} payments</span><Link href="/admin/transactions" className="text-brand-700 hover:underline">View Full Ledger ›</Link></div>}>
            {!pays ? <Skeleton className="m-4 h-60" /> : pays.items.length === 0 ? <div className="p-4"><Empty title="No salary payments yet" body="Start a test pay-in from Manage Users." /></div> : (
              <table className="w-full min-w-[520px]"><caption className="sr-only">Recent salary payments</caption>
                <thead><tr className="border-b border-line"><th scope="col" className={thCls}>Employee</th><th scope="col" className={thCls}>Pay ID</th><th scope="col" className={thCls}>Split</th><th scope="col" className={thCls}>Amount</th></tr></thead>
                <tbody>{pays.items.map((t) => (
                  <tr key={t.id} className="border-b border-line last:border-0">
                    <td className={tdCls}><Link href={`/admin/users/${t.user_id}`} className="block hover:underline">{t.first_name} {t.last_name}</Link><span className="text-xs text-muted">{t.email}</span></td>
                    <td className={`${tdCls} font-mono text-xs`}>{t.reference}</td>
                    <td className={tdCls}>{t.split_status ? <Badge status={t.split_status} /> : <span className="text-xs text-muted">Not split</span>}</td>
                    <td className={`${tdCls} text-ok tabular`}>{naira(t.amount_minor)}</td>
                  </tr>))}</tbody></table>)}
          </TableBlock>
        </div>
      </Panel>
    </>
  );
}
