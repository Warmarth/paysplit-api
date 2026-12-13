"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PieChart, Play } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { dateTime, naira } from "@/lib/format";
import SplitBreakdown from "@/components/SplitBreakdown";
import type { ExecItem, Execution } from "@/components/types";
import { Alert, Badge, Button, Card, Empty, ErrorState, Modal, PageHeader, Pager, Skeleton, Spinner } from "@/components/ui";

type Preview = { eligible: boolean; reason: string | null; kyc_approved: boolean; salary: { transaction_id: string; reference: string; amount_minor: number; received_at: string } | null;
  available_minor: number; allocated_minor: number; remaining_minor: number; items: (ExecItem & { transaction_id: null })[] };

function Splits() {
  const router = useRouter();
  const wantRun = useSearchParams().get("run") === "1";
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useApi<{ items: Execution[]; total: number; limit: number }>(`/splits?page=${page}`);
  const { data: pv, mutate: refreshPv } = useApi<Preview>("/splits/preview");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (wantRun) setOpen(true); }, [wantRun]);
  const canRun = pv?.eligible && pv.kyc_approved;

  async function run() {
    if (!pv?.salary) return;
    setBusy(true); setErr(null);
    try {
      const execution = await api<Execution>("/splits/run", { method: "POST", json: { salary_transaction_id: pv.salary.transaction_id } });
      router.push(`/splits/${execution.id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't run the split"); await refreshPv(); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Split history" subtitle="Every time your rules ran against a salary payment."
        action={<Button onClick={() => { setErr(null); setOpen(true); }} disabled={!canRun}><Play className="h-4 w-4" aria-hidden /> Run now</Button>} />
      {pv && !canRun && pv.salary && <div className="mb-4"><Alert tone="info">{!pv.kyc_approved ? "Verify your identity to run splits." : "Activate at least one rule to split your waiting salary."}</Alert></div>}
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-60" />
        : data.items.length === 0 ? <Empty icon={<PieChart className="h-6 w-6" />} title="No salary received yet" body="When salary lands in your PaySplit account, your active rules run automatically and each split is recorded here." />
        : <Card className="p-0"><ul className="divide-y divide-line">{data.items.map((s) => (
          <li key={s.id}><Link href={`/splits/${s.id}`} className="grid gap-2 px-5 py-4 hover:bg-canvas sm:grid-cols-[1fr_auto]">
            <span><span className="font-semibold">{naira(s.salary_minor)} salary</span> <span className="text-sm text-muted">· {s.trigger === "AUTO" ? "Automatic" : "Run now"} · {dateTime(s.created_at)}</span>
              <span className="mt-1 block text-sm text-muted">Wallets {naira(s.to_wallets)} · Beneficiaries {naira(s.to_beneficiaries)} · Remaining {naira(s.remaining_minor)}</span></span>
            <span className="self-center"><Badge status={s.status} /></span>
          </Link></li>))}</ul>
          <div className="px-5 pb-4"><Pager page={page} total={data.total} limit={data.limit} onPage={setPage} /></div></Card>}

      <Modal open={open} onClose={() => { setOpen(false); if (wantRun) router.replace("/splits"); }} title="Run split now">
        {!pv ? <Spinner /> : !pv.salary ? <Empty title="Nothing to split" body="All salary you've received has already been split. Run now only uses salary that hasn't been allocated yet." /> : (
          <div className="space-y-4">
            {err && <Alert tone="error">{err}</Alert>}
            <p className="text-sm">This splits the <strong>{naira(pv.salary.amount_minor)}</strong> salary received {dateTime(pv.salary.received_at)} (ref {pv.salary.reference}). Available now: <strong>{naira(pv.available_minor)}</strong>.</p>
            {pv.items.length ? <SplitBreakdown items={pv.items} linkTxns={false} /> : <Alert tone="warn">No active rules.</Alert>}
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-canvas p-4 text-sm"><div><dt className="text-muted">Will allocate</dt><dd className="font-semibold">{naira(pv.allocated_minor)}</dd></div>
              <div><dt className="text-muted">Stays in salary account</dt><dd className="font-semibold">{naira(pv.remaining_minor)}</dd></div></dl>
            <p className="text-xs text-muted">Transfers are confirmed by the bank after you run this. A salary payment can only be split once.</p>
            <div className="flex gap-2"><Button onClick={run} loading={busy} disabled={!canRun}>Confirm and run</Button><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button></div>
          </div>)}
      </Modal>
    </>
  );
}

export default function Page() {
  return <Suspense><Splits /></Suspense>;
}
