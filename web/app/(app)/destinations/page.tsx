"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Plus, Users } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { useApi } from "@/lib/hooks";
import { naira, pct, titleCase } from "@/lib/format";
import TxnList from "@/components/TxnList";
import type { Beneficiary, Txn, Wallet } from "@/components/types";
import WalletCard from "@/components/WalletCard";
import { Badge, Empty, ErrorState, LinkButton, PageHeader, Pager, Panel, SearchBox, Segmented, Skeleton, TableBlock } from "@/components/ui";

type Tab = "wallets" | "beneficiaries";
type Flow = "ALL" | "IN" | "OUT";

function Destinations() {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get("tab") === "beneficiaries" ? "beneficiaries" : "wallets");
  const [flow, setFlow] = useState<Flow>("ALL");
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => { const timer = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(timer); }, [q]);
  const { data: wallets, error: we, mutate: mw } = useApi<{ items: Wallet[]; total_balance_minor: number }>("/wallets");
  const { data: benes, error: be, mutate: mb } = useApi<{ items: Beneficiary[] }>("/beneficiaries");
  const type = tab === "beneficiaries" ? "BENEFICIARY_TRANSFER" : flow === "IN" ? "WALLET_ALLOCATION" : flow === "OUT" ? "WALLET_TO_SALARY" : "";
  const { data: act } = useApi<{ items: Txn[]; total: number; limit: number }>(`/transactions?limit=10&page=${page}${type ? `&type=${type}` : ""}${dq ? `&q=${encodeURIComponent(dq)}` : ""}`);

  const switchTab = (timer: Tab) => { setTab(timer); setPage(1); setFlow("ALL"); router.replace(`/destinations?tab=${timer}`, { scroll: false }); };

  return (
    <>
      <PageHeader title="Destinations" />
      <Panel>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1">
          <Segmented label="Destination type" value={tab} onChange={switchTab} options={[["wallets", "Wallets"], ["beneficiaries", "Beneficiary"]]} />
          {tab === "wallets"
            ? <LinkButton href="/wallets/new" className="py-2"><Plus className="h-4 w-4" aria-hidden /> Create Wallet</LinkButton>
            : <LinkButton href="/beneficiaries/new" className="py-2"><Plus className="h-4 w-4" aria-hidden /> Add Beneficiary</LinkButton>}
        </div>

        {tab === "wallets" ? (
          we ? <ErrorState error={we} retry={() => mw()} /> : !wallets ? <div className="grid gap-4 md:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-52" />)}</div>
            : wallets.items.length === 0 ? <Empty title="No wallets yet" body="Create wallets for rent, school fees, emergencies or savings, then add a split rule to fill them every payday." action={<LinkButton href="/wallets/new">Create your first wallet</LinkButton>} />
            : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{wallets.items.map((w) => <WalletCard key={w.id} w={w} />)}</div>
        ) : (
          be ? <ErrorState error={be} retry={() => mb()} /> : !benes ? <Skeleton className="h-40" />
            : benes.items.length === 0 ? <Empty icon={<Users className="h-6 w-6" />} title="No beneficiaries saved" body="Add family, your landlord or anyone you pay monthly. Saving one never sends money by itself." action={<LinkButton href="/beneficiaries/new">Add a beneficiary</LinkButton>} />
            : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{benes.items.map((b) => (
              <article key={b.id} className="flex flex-col rounded-3xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-line/60">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3"><span aria-hidden className="grid h-11 w-11 place-items-center rounded-lg bg-ink text-lg font-semibold text-white">{b.name[0]}</span>
                    <div><h3 className="font-medium">{b.name}</h3><p className="text-xs text-muted">{titleCase(b.category)}</p></div></div>
                  {b.rule ? <Badge status={b.rule.status} /> : <span className="text-xs text-muted">No rule</span>}
                </div>
                <p className="mt-5 text-sm">{b.bank_name} · <span className="tabular">{b.account_number_masked}</span></p>
                <p className="text-sm text-muted">{b.account_name}</p>
                {b.rule && <p className="mt-2 text-lg tabular">{b.rule.method === "FIXED" ? naira(b.rule.value) : pct(b.rule.value)} <span className="text-xs text-muted">per salary</span></p>}
                <div className="mt-auto flex justify-end border-t border-dashed border-line pt-4 text-xs" style={{ marginTop: "1.25rem" }}>
                  <Link href={`/beneficiaries/${b.id}`} className="flex items-center gap-1 font-medium hover:underline">View beneficiary <ArrowRight className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">{b.name}</span></Link>
                </div>
              </article>))}</div>
        )}

        <div className="mt-5">
          <TableBlock title={tab === "wallets" ? "All Wallet Activity" : "All Beneficiary Transfers"}
            tools={<><SearchBox value={q} onChange={setQ} />{tab === "wallets" && <Segmented label="Money direction" value={flow} onChange={(v) => { setFlow(v); setPage(1); }} options={[["ALL", "All"], ["IN", "Money in"], ["OUT", "Money out"]]} />}</>}
            footer={act && <Pager page={page} total={act.total} limit={act.limit} onPage={setPage} />}>
            {!act ? <Skeleton className="m-4 h-40" /> : act.items.length === 0 ? <div className="p-4"><Empty title="No activity yet" body="Allocations and transfers from your salary will appear here." /></div> : <TxnList items={act.items} />}
          </TableBlock>
        </div>
      </Panel>
    </>
  );
}

export default function Page() {
  return <Suspense><Destinations /></Suspense>;
}
