"use client";
import Link from "next/link";
import { ArrowUp, Bell, ChevronRight, Eye, EyeOff, Play, Plus, Share } from "lucide-react";
import { useMemo, useState } from "react";
import { useApi } from "@/lib/hooks";
import { dateOnly, naira } from "@/lib/format";
import TxnList from "@/components/TxnList";
import type { Execution, Txn } from "@/components/types";
import { WalletIconBadge } from "@/components/WalletCard";
import { Alert, Badge, CopyButton, cx, Empty, ErrorState, LinkButton, Modal, Panel, Segmented, Skeleton, TableBlock } from "@/components/ui";

type Dash = {
  user: { first_name: string; last_name: string }; kyc_status: string; can_disburse: boolean;
  onboarding: Record<string, boolean>;
  salary_account: { bank_name: string; account_number: string; account_name: string; balance_minor: number } | null;
  period: { label: string }; salary_received_minor: number; allocated_minor: number; pending_transfers_minor: number;
  total_wallet_balance_minor: number; next_expected_salary_date: string | null; salary_awaited: boolean; expected_note: string;
  run_now: { available: boolean; unsplit_salary_minor: number | null };
  wallets: { id: string; name: string; category: string; balance_minor: number; target_minor: number | null }[];
  recent_splits: { id: string; status: string; trigger: string; salary_minor: number; allocated_minor: number; remaining_minor: number; created_at: string }[];
  recent_transactions: Txn[]; unread_notifications: number;
};
type Note = { id: string; title: string; body: string; created_at: string };

const STEPS: [string, string, string][] = [
  ["profile", "Add your country and phone number", "/onboarding"],
  ["kyc", "Verify your identity (BVN or NIN + selfie)", "/onboarding"],
  ["salary_day", "Set your expected salary day", "/settings"],
  ["has_destination", "Create a wallet or add a beneficiary", "/wallets/new"],
  ["has_active_rule", "Create and activate a split rule", "/rules/new"],
];

const short = (month: number) => naira(month).replace(/\.00$/, "");

function greeting() {
  const h = Number(new Date().toLocaleString("en-NG", { hour: "numeric", hour12: false, timeZone: "Africa/Lagos" }));
  return h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening";
}

/** Salary partition donut: wallets (blue), beneficiaries (black), remaining (grey). */
function Donut({ wallets, beneficiaries, salary }: { wallets: number; beneficiaries: number; salary: number }) {
  const radius = 70, circumference = 2 * Math.PI * radius;
  const walletShare = salary ? wallets / salary : 0, beneficiaryShare = salary ? beneficiaries / salary : 0;
  const remaining = Math.max(salary - wallets - beneficiaries, 0);
  return (
    <figure className="relative mx-auto grid h-56 w-56 place-items-center">
      <svg viewBox="0 0 180 180" className="absolute inset-0 -rotate-90" role="img" aria-label={`Wallets ${short(wallets)}, beneficiaries ${short(beneficiaries)}, remaining ${short(remaining)}`}>
        <circle cx="90" cy="90" r={radius} fill="none" stroke="#e5e7eb" strokeWidth="10" />
        {walletShare > 0 && <circle cx="90" cy="90" r={radius} fill="none" stroke="#33a7f5" strokeWidth="10" strokeDasharray={`${walletShare * circumference} ${circumference}`} strokeLinecap="round" />}
        {beneficiaryShare > 0 && <circle cx="90" cy="90" r={radius} fill="none" stroke="#171918" strokeWidth="10" strokeDasharray={`${beneficiaryShare * circumference} ${circumference}`} strokeDashoffset={-walletShare * circumference} strokeLinecap="round" />}
        <circle cx="90" cy="90" r={58} fill="none" stroke="#d1d5db" strokeWidth="1" strokeDasharray="4 4" />
      </svg>
      <figcaption className="text-center">
        <p className="text-xs text-muted">Salary Remaining</p>
        <p className="text-2xl tabular">{short(remaining)}</p>
        <p className="text-xs text-ok">{salary ? Math.round((remaining / salary) * 100) : 0}% Left</p>
      </figcaption>
    </figure>
  );
}

/** Split cash flow by month: allocated to wallets above the line, paid to beneficiaries below. */
function CashFlow({ splits }: { splits: Execution[] }) {
  const months = useMemo(() => {
    const now = new Date();
    const months: { key: string; label: string; wallets: number; benes: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const dash = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ key: `${dash.getFullYear()}-${dash.getMonth()}`, label: dash.toLocaleString("en-NG", { month: "short", year: "2-digit" }), wallets: 0, benes: 0 });
    }
    for (const split of splits) {
      const dash = new Date(split.created_at);
      const month = months.find((o) => o.key === `${dash.getFullYear()}-${dash.getMonth()}`);
      if (month) { month.wallets += split.to_wallets; month.benes += split.to_beneficiaries; }
    }
    return months;
  }, [splits]);
  const max = Math.max(1, ...months.map((month) => Math.max(month.wallets, month.benes)));
  return (
    <div>
      <div className="relative grid h-64 grid-cols-6 gap-3 border-b border-line">
        <div aria-hidden className="absolute inset-x-0 top-1/2 border-t border-dashed border-slate-400" />
        {months.map((month) => (
          <div key={month.key} className="relative flex h-full flex-col items-center justify-center">
            <div className="flex h-1/2 w-full items-end justify-center">
              <div className="w-3/4 rounded-t-xl bg-gradient-to-b from-brand-500 to-brand-200" style={{ height: `${(month.wallets / max) * 100}%` }}
                title={`${month.label}: ${short(month.wallets)} to wallets`} />
            </div>
            <div className="flex h-1/2 w-full items-start justify-center">
              <div className="w-3/4 rounded-b-xl bg-ink" style={{ height: `${(month.benes / max) * 100}%` }} title={`${month.label}: ${short(month.benes)} to beneficiaries`} />
            </div>
          </div>))}
      </div>
      <div className="mt-2 grid grid-cols-6 gap-3 text-center text-xs text-muted">{months.map((month) => <span key={month.key}>{month.label}</span>)}</div>
      <table className="sr-only"><caption>Monthly split cash flow</caption><thead><tr><th>Month</th><th>To wallets</th><th>To beneficiaries</th></tr></thead>
        <tbody>{months.map((month) => <tr key={month.key}><td>{month.label}</td><td>{short(month.wallets)}</td><td>{short(month.benes)}</td></tr>)}</tbody></table>
    </div>
  );
}

export default function Dashboard() {
  const { data: d, error, mutate, isLoading } = useApi<Dash>("/dashboard", { refreshInterval: 20000 });
  const { data: notes } = useApi<{ items: Note[] }>("/notifications?limit=3");
  const { data: splits } = useApi<{ items: Execution[] }>("/splits?limit=100");
  const { data: rules } = useApi<{ items: { status: string }[] }>("/rules?status=ACTIVE");
  const [hide, setHide] = useState(false);
  const [acct, setAcct] = useState(false);
  const [tab, setTab] = useState<"ALL" | "WALLET" | "BENE">("ALL");

  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (isLoading || !d) return <div className="space-y-4"><Skeleton className="h-72 w-full" /><div className="grid gap-4 md:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-32" />)}</div></div>;

  const todo = STEPS.filter(([k]) => !d.onboarding[k]);
  const latest = splits?.items[0];
  const walletsIn = latest?.to_wallets ?? 0, benesOut = latest?.to_beneficiaries ?? 0;
  const pctOfSalary = d.salary_received_minor ? Math.round((d.allocated_minor / d.salary_received_minor) * 100) : 0;
  const note = notes?.items[0];
  const recent = d.recent_transactions.filter((t) => tab === "ALL" || (tab === "WALLET" ? !!t.wallet_id : !!t.beneficiary_id));

  return (
    <div className="-mx-4 -mt-6 lg:-mx-9">
      <section className="hero-dark relative overflow-hidden px-4 pb-6 pt-24 text-white lg:px-9">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="text-3xl font-normal sm:text-4xl">{greeting()}, {d.user.first_name}!</h1>
            <p className="mt-2 text-white/80"><span className="font-semibold text-white">{new Date().toLocaleDateString("en-NG", { weekday: "long", timeZone: "Africa/Lagos" })},</span> {dateOnly(new Date().toISOString())}</p>
          </div>
          {note && (
            <Link href="/notifications" className="hidden w-80 rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur lg:block">
              <span className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><Bell className="h-4 w-4" aria-hidden /> Notification</span><span className="text-brand-200">View ›</span></span>
              <span className="mt-4 block text-lg leading-snug">{note.title}</span>
              <span className="mt-1 line-clamp-2 block text-sm text-white/70">{note.body}</span>
            </Link>
          )}
          <div className="flex gap-3">
            <Link href="/transactions" className="flex items-center gap-2 rounded-xl border border-white/30 px-5 py-3 text-sm hover:bg-white/10">Export <Share className="h-4 w-4" aria-hidden /></Link>
            <Link href="/wallets/new" className="flex items-center gap-2 rounded-xl bg-brand-500 px-5 py-3 text-sm hover:bg-brand-600"><Plus className="h-4 w-4" aria-hidden /> Create Wallet</Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] px-4 lg:px-9">
        <div className="grid items-end gap-4 py-5 lg:grid-cols-[1.3fr_1fr_1fr_1fr]">
          <div className="py-2">
            <p className="text-[15px]">Salary Account Balance</p>
            {d.salary_account ? (<>
              <p className="mt-2 flex items-center gap-3 text-4xl font-semibold tabular sm:text-5xl">{hide ? "₦ ••••••" : short(d.salary_account.balance_minor)}
                <button onClick={() => setHide(!hide)} aria-label={hide ? "Show balance" : "Hide balance"} aria-pressed={hide} className="rounded-full p-1 hover:bg-slate-100">{hide ? <EyeOff className="h-6 w-6" aria-hidden /> : <Eye className="h-6 w-6" aria-hidden />}</button></p>
              <p className="mt-2 text-sm text-muted">*****{d.salary_account.account_number.slice(-4)} {d.salary_account.account_name}{" "}
                <button onClick={() => setAcct(true)} className="text-brand-700 underline">View Account Details</button></p>
            </>) : (
              <div className="mt-2"><p className="text-sm text-muted">{d.kyc_status === "APPROVED" ? "Your salary account isn't set up yet." : "Verify your identity to get your dedicated salary account."}</p>
                <LinkButton href="/onboarding" className="mt-3 py-2">{d.kyc_status === "APPROVED" ? "Set up salary account" : "Complete KYC"}</LinkButton></div>)}
          </div>
          <Link href="/splits" className="stat-card block rounded-2xl p-5">
            <span className="flex items-center justify-between text-[15px]">Split Allocation <ChevronRight className="h-4 w-4" aria-hidden /></span>
            <span className="mt-6 block text-3xl tabular">{short(d.allocated_minor)}</span>
            <span className="mt-1 flex justify-between text-sm text-muted"><span>{rules?.items.length ?? 0} split rule{rules?.items.length === 1 ? "" : "s"} active</span>
              {d.salary_received_minor > 0 && <span className="flex items-center gap-1 text-ok"><ArrowUp className="h-3.5 w-3.5" aria-hidden />{pctOfSalary}% of Salary</span>}</span>
          </Link>
          <Link href="/destinations" className="stat-card block rounded-2xl p-5">
            <span className="flex items-center justify-between text-[15px]">Total in Wallets <ChevronRight className="h-4 w-4" aria-hidden /></span>
            <span className="mt-6 block text-3xl tabular">{short(d.total_wallet_balance_minor)}</span>
            <span className="mt-1 flex justify-between text-sm text-muted"><span>{d.wallets.length} wallet{d.wallets.length === 1 ? "" : "s"}</span><span>{d.wallets.filter((walletShare) => walletShare.target_minor).length} with targets</span></span>
          </Link>
          <Link href="/settings" className="stat-card block rounded-2xl p-5">
            <span className="flex items-center justify-between text-[15px]">Expected Next Split Run <ChevronRight className="h-4 w-4" aria-hidden /></span>
            <span className="mt-6 block text-3xl">{d.next_expected_salary_date ? new Date(`${d.next_expected_salary_date}T12:00:00`).toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" }) : "Not set"}</span>
            <span className="mt-1 flex items-center justify-between text-sm text-muted">Fund Status:
              {d.run_now.available ? <Badge status="PENDING" /> : d.salary_awaited ? <span className="rounded-full bg-bad-bg px-2 py-0.5 text-[11px] text-bad">Awaiting salary</span> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px]">Runs on arrival</span>}</span>
          </Link>
        </div>

        {todo.length > 0 && (
          <section className="mb-5 rounded-3xl border border-brand-200 bg-brand-50/60 p-5" aria-label="Finish setting up">
            <h2 className="text-lg">Finish setting up</h2>
            {!d.can_disburse && <p className="mt-1 text-sm text-brand-800">You can create wallets, beneficiaries and draft rules now. Money moves only after your identity is verified.</p>}
            <ul className="mt-3 grid gap-2 md:grid-cols-2">{todo.map(([k, label, href]) => (
              <li key={k}><Link href={href} className="flex items-center justify-between rounded-xl bg-white px-4 py-3 text-sm hover:ring-1 hover:ring-brand-200">{label}<ChevronRight className="h-4 w-4" aria-hidden /></Link></li>))}</ul>
          </section>)}
        {d.run_now.available && <div className="mb-5"><Alert tone="info">{naira(d.run_now.unsplit_salary_minor)} of salary hasn&apos;t been split yet. <Link href="/splits?run=1" className="font-semibold underline"><Play className="inline h-3.5 w-3.5" aria-hidden /> Review and run now</Link></Alert></div>}
        {d.salary_awaited && <div className="mb-5"><Alert tone="warn">Salary expected but not received yet. Your split runs as soon as it arrives.</Alert></div>}

        <Panel className="mb-8">
          <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
            <div className="space-y-4">
              <section className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><h2 className="text-[17px]">Salary Allocation &amp; Split Cash Flow</h2>
                    <p className="mt-2 text-3xl tabular">{short(d.salary_received_minor)} <span className="text-xs text-muted">received in {d.period.label}</span></p></div>
                  <div className="flex items-center gap-4 text-sm"><span className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 rounded-full bg-brand-500" /> Wallets</span><span className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 rounded-full bg-ink" /> Beneficiaries</span></div>
                </div>
                <div className="mt-6">{splits ? <CashFlow splits={splits.items} /> : <Skeleton className="h-64" />}</div>
              </section>
              <TableBlock title="Recent Activity & Splits"
                tools={<Segmented label="Activity type" value={tab} onChange={setTab} options={[["ALL", "All Transactions"], ["WALLET", "Wallets"], ["BENE", "Beneficiaries"]]} />}
                footer={<div className="flex items-center justify-between px-2 py-2 text-sm"><span className="text-muted">Showing {recent.length} recent entries</span><Link href="/transactions" className="text-brand-700 hover:underline">View Full Ledger ›</Link></div>}>
                {recent.length === 0 ? <div className="p-4"><Empty title="No activity yet" body="Salary, allocations and transfers will appear here." /></div> : <TxnList items={recent} />}
              </TableBlock>
            </div>
            <div className="space-y-4">
              <section className="rounded-3xl border border-line bg-slate-50 p-2">
                <div className="flex items-center justify-between px-3 py-2"><h2 className="text-lg">Salary Partition</h2><Link href="/rules" className="text-brand-700 hover:underline">See rules ›</Link></div>
                <div className="rounded-2xl border border-line bg-white p-5">
                  {latest ? <>
                    <Donut salary={latest.salary_minor} wallets={walletsIn} beneficiaries={benesOut} />
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <Link href="/destinations?tab=wallets" className="flex items-center justify-between border-l-4 border-brand-500 pl-3"><span><span className="block text-lg tabular">{short(walletsIn)}</span><span className="text-xs text-muted">Wallets</span></span><ChevronRight className="h-4 w-4" aria-hidden /></Link>
                      <Link href="/destinations?tab=beneficiaries" className="flex items-center justify-between border-l-4 border-ink pl-3"><span><span className="block text-lg tabular">{short(benesOut)}</span><span className="text-xs text-muted">Beneficiaries</span></span><ChevronRight className="h-4 w-4" aria-hidden /></Link>
                    </div>
                    <p className="mt-3 text-center text-xs text-muted">Latest split · <Link className="underline" href={`/splits/${latest.id}`}>{dateOnly(latest.created_at)}</Link> · <Badge status={latest.status} /></p>
                  </> : <Empty title="No splits yet" body="When salary arrives, your active rules run and the partition shows here." />}
                </div>
              </section>
              <section className="rounded-3xl border border-line bg-slate-50 p-2">
                <Link href="/destinations?tab=wallets" className="flex items-center justify-between px-3 py-2"><h2 className="text-lg">Wallets</h2><ChevronRight className="h-5 w-5" aria-hidden /></Link>
                {d.wallets.length === 0 ? <div className="rounded-2xl bg-white p-4"><Empty title="No wallets yet" action={<LinkButton href="/wallets/new">Create wallet</LinkButton>} /></div> : (
                  <ul className="space-y-1">{d.wallets.slice(0, 4).map((walletShare, i) => (
                    <li key={walletShare.id}><Link href={`/wallets/${walletShare.id}`} className={cx("flex items-center gap-3 rounded-2xl bg-gradient-to-r to-white p-3", ["from-green-50", "from-red-50", "from-violet-50", "from-sky-50"][i % 4])}>
                      <WalletIconBadge category={walletShare.category} size="h-10 w-10" />
                      <span className="min-w-0 flex-1"><span className="block truncate">{walletShare.name}</span><span className="text-xs text-muted">{walletShare.category[0] + walletShare.category.slice(1).toLowerCase()}</span></span>
                      <span className="text-lg tabular">{short(walletShare.balance_minor)}</span></Link></li>))}</ul>)}
              </section>
            </div>
          </div>
        </Panel>
      </div>

      <Modal open={acct} onClose={() => setAcct(false)} title="Salary account details">
        {d.salary_account && <div className="space-y-4">
          <p className="text-sm text-muted">Give these details to your employer or payroll. Salary paid here is split by your active rules automatically.</p>
          <dl className="divide-y divide-line rounded-2xl border border-line text-sm">
            <div className="flex justify-between px-4 py-3"><dt className="text-muted">Bank</dt><dd>{d.salary_account.bank_name}</dd></div>
            <div className="flex items-center justify-between px-4 py-2"><dt className="text-muted">Account number</dt><dd className="flex items-center gap-1 text-base tabular">{d.salary_account.account_number}<CopyButton value={d.salary_account.account_number} /></dd></div>
            <div className="flex justify-between px-4 py-3"><dt className="text-muted">Account name</dt><dd>{d.salary_account.account_name}</dd></div>
          </dl>
        </div>}
      </Modal>
    </div>
  );
}
