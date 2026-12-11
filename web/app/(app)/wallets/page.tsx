"use client";
import Link from "next/link";
import { Plus, Wallet as WalletIcon } from "lucide-react";
import { useApi } from "@/lib/hooks";
import { naira, pct, titleCase } from "@/lib/format";
import type { Wallet } from "@/components/types";
import { Badge, Card, Empty, ErrorState, LinkButton, Money, PageHeader, Progress, Skeleton } from "@/components/ui";

export default function Wallets() {
  const { data, error, mutate } = useApi<{ items: Wallet[]; total_balance_minor: number }>("/wallets");
  return (
    <>
      <PageHeader title="Wallets" subtitle={data ? `Total ${naira(data.total_balance_minor)} across ${data.items.length} wallet${data.items.length === 1 ? "" : "s"}` : "Purpose-based pots your salary fills automatically"}
        action={<LinkButton href="/wallets/new"><Plus className="h-4 w-4" aria-hidden /> New wallet</LinkButton>} />
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <div className="grid gap-4 md:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-40" />)}</div>
        : data.items.length === 0 ? <Empty icon={<WalletIcon className="h-6 w-6" />} title="No wallets yet" body="Create a wallet for savings, rent, school fees or emergencies, then add a split rule to fill it every payday." action={<LinkButton href="/wallets/new">Create your first wallet</LinkButton>} />
        : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.items.map((w) => (
          <Link key={w.id} href={`/wallets/${w.id}`} className="group">
            <Card className="h-full transition group-hover:border-brand-200 group-hover:shadow-sm">
              <div className="flex items-start justify-between"><div><p className="font-semibold">{w.name}</p><p className="text-xs text-muted">{titleCase(w.category)}</p></div>
                {w.rule ? <Badge status={w.rule.status} /> : <span className="text-xs text-muted">No rule</span>}</div>
              <Money minor={w.balance_minor} className="mt-4 block text-2xl font-semibold" />
              {w.target_minor ? (<div className="mt-3 space-y-1"><Progress bp={w.progress_bp || 0} label={`${w.name} progress to target`} />
                <p className="text-xs text-muted">{pct(w.progress_bp || 0)} of {naira(w.target_minor)} target</p></div>) : <p className="mt-3 text-xs text-muted">No target set</p>}
            </Card>
          </Link>))}</div>}
    </>
  );
}
