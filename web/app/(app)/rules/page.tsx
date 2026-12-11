"use client";
import Link from "next/link";
import { Pause, Pencil, Play, Plus, Shuffle, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { dateTime, naira } from "@/lib/format";
import { describe } from "@/components/RuleForm";
import type { Execution, Rule } from "@/components/types";
import { Alert, Badge, Button, cx, Empty, ErrorState, LinkButton, Modal, PageHeader, Panel, SearchBox, Segmented, Skeleton, TableBlock, tdCls, thCls } from "@/components/ui";

type Tab = "ALL" | "ACTIVE" | "PAUSED" | "DRAFT";
const COLORS = ["#33a7f5", "#2ee6e6", "#171918", "#0f3d5c", "#1e3a8a", "#60b8f7", "#7c3aed", "#f97316", "#16a34a", "#e11d48"];
const short = (m: number) => naira(m).replace(/\.00$/, "");

export default function Rules() {
  const [tab, setTab] = useState<Tab>("ALL");
  const [q, setQ] = useState("");
  const { data, error, mutate } = useApi<{ items: Rule[]; kyc_approved: boolean }>("/rules");
  const { data: splits } = useApi<{ items: Execution[] }>("/splits?limit=1");
  const [del, setDel] = useState<Rule | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setErr(null), [tab]);

  const baseline = splits?.items[0]?.salary_minor ?? 0;
  const plan = useMemo(() => {
    // Mirrors the server's split order: priority, then created date. Percentages use the full salary.
    const active = (data?.items || []).filter((r) => r.status === "ACTIVE").sort((a, b) => a.priority - b.priority || a.created_at.localeCompare(b.created_at));
    let left = baseline;
    return active.map((r, i) => {
      const want = r.method === "FIXED" ? r.value : Math.floor((baseline * r.value) / 10000);
      const got = baseline && want <= left ? want : 0;
      left -= got;
      return { r, got, color: COLORS[i % COLORS.length] };
    });
  }, [data, baseline]);
  const allocated = plan.reduce((s, p) => s + p.got, 0);
  const rows = (data?.items || []).filter((r) => (tab === "ALL" || r.status === tab) && (!q || `${r.name} ${r.destination_name}`.toLowerCase().includes(q.toLowerCase())));

  async function act(r: Rule, action: string, method = "POST") {
    setBusy(r.id + action); setErr(null);
    try { await api(action === "delete" ? `/rules/${r.id}` : `/rules/${r.id}/${action}`, { method }); await mutate(); setDel(null); }
    catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong"); } finally { setBusy(null); }
  }

  return (
    <>
      <PageHeader title="Split Rules" action={<LinkButton href="/rules/new"><Plus className="h-4 w-4" aria-hidden /> Add New Rule</LinkButton>} />
      {data && !data.kyc_approved && <div className="mb-4"><Alert tone="warn">You can create draft rules now. Activating them needs identity verification. <Link className="font-semibold underline" href="/onboarding">Verify now</Link></Alert></div>}
      {err && <div className="mb-4"><Alert tone="error">{err}</Alert></div>}
      <Panel>
        <section className="mb-4 rounded-3xl bg-gradient-to-b from-brand-50 to-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><p className="text-xs text-muted">Monthly Salary Baseline</p><p className="mt-1 text-3xl tabular">{baseline ? short(baseline) : "No salary yet"}</p>
              {!baseline && <p className="mt-1 text-xs text-muted">The preview uses your latest salary once one arrives.</p>}</div>
            <div className="flex gap-8 text-right">
              <div><p className="text-xs text-muted">Total Allocated</p><p className="text-lg tabular">{short(allocated)}</p></div>
              <div><p className="text-xs text-muted">Salary Account Remainder</p><p className="text-lg text-ok tabular">{short(Math.max(baseline - allocated, 0))}</p></div>
            </div>
          </div>
          <div className="mt-6 flex justify-between text-sm"><span className="text-muted">Allocation Progress: <span className="font-semibold text-ink">{baseline ? Math.round((allocated / baseline) * 100) : 0}% of Salary</span></span>
            <span className="text-muted">{short(Math.max(baseline - allocated, 0))} unallocated</span></div>
          <div className="mt-2 flex h-5 overflow-hidden rounded-md bg-slate-100" role="img" aria-label={`Active rules allocate ${short(allocated)} of ${short(baseline)}`}>
            {baseline > 0 && plan.filter((p) => p.got).map((p) => <div key={p.r.id} className="stripes h-full" style={{ width: `${(p.got / baseline) * 100}%`, background: p.color }} title={`${p.r.name}: ${short(p.got)}`} />)}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {plan.map((p) => <li key={p.r.id} className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />{p.r.destination_name}{!p.got && baseline > 0 && <span className="text-xs text-muted">(would be skipped)</span>}</li>)}
            <li className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-slate-300" />Salary account balance</li>
          </ul>
        </section>

        <TableBlock title="All Salary Rules"
          tools={<><SearchBox value={q} onChange={setQ} /><Segmented label="Filter rules" value={tab} onChange={setTab} options={[["ALL", "All"], ["ACTIVE", "Active"], ["PAUSED", "Paused"], ["DRAFT", "Draft"]]} /></>}
          footer={data && <p className="px-2 py-3 text-sm text-muted">Showing {rows.length} of {data.items.length} rules · Rules run by priority (1 first) when salary arrives.</p>}>
          {error ? <div className="p-4"><ErrorState error={error} retry={() => mutate()} /></div> : !data ? <Skeleton className="m-4 h-48" />
            : rows.length === 0 ? <div className="p-4"><Empty icon={<Shuffle className="h-6 w-6" />} title={data.items.length ? "No matching rules" : "No split rules yet"} body="Each rule sends a fixed amount or a percentage of your salary to one wallet or beneficiary." action={<LinkButton href="/rules/new">Create a rule</LinkButton>} /></div>
            : <table className="w-full min-w-[860px]">
              <caption className="sr-only">Split rules</caption>
              <thead><tr className="border-b border-line"><th scope="col" className={thCls}>Priority</th><th scope="col" className={thCls}>Rule Name</th><th scope="col" className={thCls}>Destination</th><th scope="col" className={thCls}>Method</th>
                <th scope="col" className={thCls}>Date Created</th><th scope="col" className={thCls}>Status</th><th scope="col" className={thCls}>Action</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-canvas">
                  <td className={tdCls}><span className="grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-xs">{r.priority}</span></td>
                  <td className={tdCls}><Link href={`/rules/${r.id}`} className="hover:underline">{r.name}</Link>{r.blocked_reason && <p className="text-xs text-amber-700">{r.blocked_reason}</p>}</td>
                  <td className={tdCls}>{r.destination_name} <span className="text-muted">({r.destination_type === "WALLET" ? "wallet" : "beneficiary"})</span></td>
                  <td className={cx(tdCls, "font-medium tabular")}>{describe(r).replace(" of each salary", "")}</td>
                  <td className={cx(tdCls, "whitespace-nowrap")}>{dateTime(r.created_at)}</td>
                  <td className={tdCls}><Badge status={r.status} /></td>
                  <td className={tdCls}><div className="flex items-center gap-1">
                    {r.status === "ACTIVE" && <button className="rounded-md p-1.5 hover:bg-slate-100" onClick={() => act(r, "pause")} aria-label={`Pause ${r.name}`} disabled={!!busy}><Pause className="h-4 w-4" aria-hidden /></button>}
                    {r.status !== "ACTIVE" && <button className="rounded-md p-1.5 hover:bg-slate-100" onClick={() => act(r, r.status === "PAUSED" ? "resume" : "activate")} aria-label={`Activate ${r.name}`} disabled={!!busy}><Play className="h-4 w-4" aria-hidden /></button>}
                    <Link className="rounded-md p-1.5 hover:bg-slate-100" href={`/rules/${r.id}`} aria-label={`Edit ${r.name}`}><Pencil className="h-4 w-4" aria-hidden /></Link>
                    <button className="rounded-md p-1.5 text-bad hover:bg-bad-bg" onClick={() => setDel(r)} aria-label={`Delete ${r.name}`}><Trash2 className="h-4 w-4" aria-hidden /></button>
                  </div></td>
                </tr>))}</tbody>
            </table>}
        </TableBlock>
      </Panel>
      <Modal open={!!del} onClose={() => setDel(null)} title="Delete this rule?">
        <p className="text-sm text-muted">&ldquo;{del?.name}&rdquo; won&apos;t run on future salaries. Past splits that used it stay in your history.</p>
        <div className="mt-4 flex gap-2"><Button variant="danger" loading={busy === `${del?.id}delete`} onClick={() => del && act(del, "delete", "DELETE")}>Delete rule</Button><Button variant="secondary" onClick={() => setDel(null)}>Cancel</Button></div>
      </Modal>
    </>
  );
}
