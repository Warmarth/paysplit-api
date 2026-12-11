"use client";
import Link from "next/link";
import { Plus, Shuffle } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/hooks";
import { titleCase } from "@/lib/format";
import { describe } from "@/components/RuleForm";
import type { Rule } from "@/components/types";
import { Alert, Badge, Card, cx, Empty, ErrorState, LinkButton, PageHeader, Skeleton } from "@/components/ui";

const TABS = ["ALL", "ACTIVE", "PAUSED", "DRAFT"] as const;

export default function Rules() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("ALL");
  const { data, error, mutate } = useApi<{ items: Rule[]; kyc_approved: boolean }>(`/rules${tab === "ALL" ? "" : `?status=${tab}`}`);
  return (
    <>
      <PageHeader title="Split rules" subtitle="Your instructions for each salary. They run in priority order when salary arrives."
        action={<LinkButton href="/rules/new"><Plus className="h-4 w-4" aria-hidden /> New rule</LinkButton>} />
      {data && !data.kyc_approved && <div className="mb-4"><Alert tone="warn">You can create draft rules now. Activating rules needs identity verification. <Link className="font-semibold underline" href="/onboarding">Verify now</Link></Alert></div>}
      <div role="tablist" aria-label="Filter rules" className="mb-4 inline-flex rounded-lg border border-line bg-white p-1">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
          className={cx("rounded-md px-3 py-1.5 text-sm font-medium", tab === t ? "bg-brand-700 text-white" : "text-muted hover:text-ink")}>{titleCase(t)}</button>)}
      </div>
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-60" />
        : data.items.length === 0 ? <Empty icon={<Shuffle className="h-6 w-6" />} title={tab === "ALL" ? "No split rules yet" : `No ${tab.toLowerCase()} rules`} body="Each rule sends a fixed amount or a percentage of your salary to one wallet or beneficiary." action={<LinkButton href="/rules/new">Create a rule</LinkButton>} />
        : <Card className="p-0">
          <table className="w-full text-sm">
            <caption className="sr-only">Split rules in execution order</caption>
            <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
              <th scope="col" className="px-5 py-3 font-medium">Priority</th><th scope="col" className="py-3 pr-3 font-medium">Rule</th>
              <th scope="col" className="hidden py-3 pr-3 font-medium sm:table-cell">Destination</th><th scope="col" className="py-3 pr-3 font-medium">Allocation</th>
              <th scope="col" className="py-3 pr-5 font-medium">Status</th></tr></thead>
            <tbody>{data.items.map((r) => (
              <tr key={r.id} className="border-b border-line/70 last:border-0 hover:bg-canvas">
                <td className="px-5 py-3"><span className="grid h-7 w-7 place-items-center rounded-full bg-brand-50 font-semibold text-brand-800">{r.priority}</span></td>
                <td className="py-3 pr-3"><Link href={`/rules/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                  {r.blocked_reason && <p className="text-xs text-amber-800">{r.blocked_reason}</p>}</td>
                <td className="hidden py-3 pr-3 sm:table-cell">{r.destination_name}<p className="text-xs text-muted">{r.destination_type === "WALLET" ? "Wallet" : "Beneficiary"}</p></td>
                <td className="py-3 pr-3 tabular">{describe(r)}</td>
                <td className="py-3 pr-5"><Badge status={r.status} /></td>
              </tr>))}</tbody>
          </table>
        </Card>}
    </>
  );
}
