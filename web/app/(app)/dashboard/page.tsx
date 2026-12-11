"use client";
import Link from "next/link";
import { AlertCircle, CalendarClock, ChevronRight, Play } from "lucide-react";
import { useApi } from "@/lib/hooks";
import { dateOnly, dateTime, naira } from "@/lib/format";
import TxnList from "@/components/TxnList";
import type { Txn } from "@/components/types";
import { Alert, Badge, Card, CopyButton, Empty, ErrorState, LinkButton, Money, PageHeader, Progress, Skeleton, Stat } from "@/components/ui";

type Dash = {
  user: { first_name: string }; kyc_status: string; can_disburse: boolean;
  onboarding: Record<string, boolean>;
  salary_account: { bank_name: string; account_number: string; account_name: string; balance_minor: number } | null;
  period: { label: string }; salary_received_minor: number; allocated_minor: number; pending_transfers_minor: number;
  total_wallet_balance_minor: number; next_expected_salary_date: string | null; salary_awaited: boolean; expected_note: string;
  run_now: { available: boolean; unsplit_salary_minor: number | null };
  wallets: { id: string; name: string; category: string; balance_minor: number; target_minor: number | null }[];
  recent_splits: { id: string; status: string; trigger: string; salary_minor: number; allocated_minor: number; remaining_minor: number; created_at: string }[];
  recent_transactions: Txn[];
};

const STEPS: [string, string, string][] = [
  ["profile", "Add your country and phone number", "/onboarding"],
  ["kyc", "Verify your identity (BVN or NIN + selfie)", "/onboarding"],
  ["salary_day", "Set your expected salary day", "/settings"],
  ["has_destination", "Create a wallet or add a beneficiary", "/wallets/new"],
  ["has_active_rule", "Create and activate a split rule", "/rules/new"],
];

export default function Dashboard() {
  const { data: d, error, mutate, isLoading } = useApi<Dash>("/dashboard", { refreshInterval: 20000 });
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (isLoading || !d) return (
    <div className="space-y-4"><Skeleton className="h-8 w-60" /><div className="grid gap-4 md:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)}</div><Skeleton className="h-64" /></div>
  );
  const todo = STEPS.filter(([k]) => !d.onboarding[k]);

  return (
    <>
      <PageHeader title={`Hello, ${d.user.first_name}`} subtitle={`Overview for ${d.period.label}`}
        action={d.run_now.available ? <LinkButton href="/splits?run=1"><Play className="h-4 w-4" aria-hidden /> Run split now</LinkButton> : undefined} />

      {todo.length > 0 && (
        <Card className="mb-6 border-brand-200 bg-brand-50/60" title="Finish setting up">
          {!d.can_disburse && <p className="mb-3 text-sm text-brand-800">You can create wallets, beneficiaries and draft rules now. Money moves only after your identity is verified.</p>}
          <ul className="space-y-2">
            {todo.map(([k, label, href]) => (
              <li key={k}><Link href={href} className="flex items-center justify-between rounded-lg bg-white px-4 py-3 text-sm font-medium hover:ring-1 hover:ring-brand-200">
                <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 text-brand-700" aria-hidden /> {label}</span><ChevronRight className="h-4 w-4" aria-hidden /></Link></li>))}
          </ul>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Salary account">
          {d.salary_account ? (
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-sm text-muted">Available balance</p>
                <Money minor={d.salary_account.balance_minor} className="text-3xl font-semibold" />
                <p className="mt-3 text-sm text-muted">{d.salary_account.bank_name} · {d.salary_account.account_name}</p>
                <p className="flex items-center gap-1 text-lg font-semibold tabular">{d.salary_account.account_number}<CopyButton value={d.salary_account.account_number} label="Copy account number" /></p>
              </div>
              <div className="rounded-xl bg-canvas p-4 text-sm">
                <p className="flex items-center gap-2 text-muted"><CalendarClock className="h-4 w-4" aria-hidden /> Next expected salary</p>
                <p className="mt-1 font-semibold">{d.next_expected_salary_date ? dateOnly(d.next_expected_salary_date) : "Not set"}</p>
                <p className="mt-1 max-w-[220px] text-xs text-muted">{d.expected_note}</p>
              </div>
            </div>
          ) : (
            <Empty title="No salary account yet" body={d.kyc_status === "APPROVED" ? "You're verified, but your salary account isn't set up yet." : "Verify your identity and we'll create a dedicated account for your salary."}
              action={<LinkButton href="/onboarding">{d.kyc_status === "APPROVED" ? "Set up salary account" : "Verify identity"}</LinkButton>} />
          )}
          {d.salary_awaited && <div className="mt-4"><Alert tone="warn">Salary expected but not received yet. Your split will run as soon as it arrives.</Alert></div>}
          {d.run_now.available && <div className="mt-4"><Alert tone="info">You have {naira(d.run_now.unsplit_salary_minor)} of salary that hasn&apos;t been split yet. <Link href="/splits?run=1" className="font-semibold underline">Review and run now</Link>.</Alert></div>}
        </Card>
        <div className="grid gap-4">
          <Stat label="Verification" value={<Badge status={d.kyc_status} />} sub={d.can_disburse ? "You can send money" : "Required before money moves"} />
          <Stat label="Wallets total" value={naira(d.total_wallet_balance_minor)} sub={`${d.wallets.length} wallet${d.wallets.length === 1 ? "" : "s"}`} />
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Stat label={`Salary received · ${d.period.label}`} value={naira(d.salary_received_minor)} />
        <Stat label="Successfully allocated" value={naira(d.allocated_minor)} sub={d.pending_transfers_minor ? `${naira(d.pending_transfers_minor)} pending` : "Wallets + transfers"} />
        <Stat label="Remaining in salary account" value={naira(d.salary_account?.balance_minor ?? 0)} sub="Not split automatically" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card title="Wallets" action={<Link href="/wallets" className="text-sm text-brand-700 hover:underline">View all</Link>}>
          {d.wallets.length === 0 ? <Empty title="No wallets yet" body="Create wallets for savings, rent or emergencies." action={<LinkButton href="/wallets/new">Create wallet</LinkButton>} /> : (
            <ul className="space-y-4">{d.wallets.slice(0, 5).map((w) => (
              <li key={w.id}><Link href={`/wallets/${w.id}`} className="block">
                <div className="flex justify-between text-sm"><span className="font-medium">{w.name}</span><Money minor={w.balance_minor} className="font-semibold" /></div>
                {w.target_minor ? <div className="mt-1.5"><Progress bp={Math.min((w.balance_minor * 10000) / w.target_minor, 10000)} label={`${w.name} target progress`} /></div> : null}
              </Link></li>))}</ul>)}
        </Card>
        <Card className="lg:col-span-2" title="Recent splits" action={<Link href="/splits" className="text-sm text-brand-700 hover:underline">History</Link>}>
          {d.recent_splits.length === 0 ? <Empty title="No splits yet" body="When your salary arrives, your active rules run automatically and the result shows here." /> : (
            <ul className="divide-y divide-line">{d.recent_splits.map((s) => (
              <li key={s.id}><Link href={`/splits/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span><span className="font-medium">{naira(s.salary_minor)} salary</span> <span className="text-muted">· {s.trigger === "AUTO" ? "Automatic" : "Run now"} · {dateTime(s.created_at)}</span></span>
                <span className="flex items-center gap-3"><span className="text-muted">Allocated {naira(s.allocated_minor)}</span><Badge status={s.status} /></span>
              </Link></li>))}</ul>)}
        </Card>
      </div>

      <Card className="mt-6" title="Recent transactions" action={<Link href="/transactions" className="text-sm text-brand-700 hover:underline">View all</Link>}>
        {d.recent_transactions.length === 0 ? <Empty title="No transactions yet" body="Salary, allocations and transfers will appear here." /> : <TxnList items={d.recent_transactions} />}
      </Card>
    </>
  );
}
