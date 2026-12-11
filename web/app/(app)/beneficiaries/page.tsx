"use client";
import Link from "next/link";
import { Plus, Users } from "lucide-react";
import { useApi } from "@/lib/hooks";
import { naira, pct, titleCase } from "@/lib/format";
import type { Beneficiary } from "@/components/types";
import { Badge, Card, Empty, ErrorState, LinkButton, PageHeader, Skeleton } from "@/components/ui";

export default function Beneficiaries() {
  const { data, error, mutate } = useApi<{ items: Beneficiary[] }>("/beneficiaries");
  return (
    <>
      <PageHeader title="Beneficiaries" subtitle="People and businesses your salary pays automatically"
        action={<LinkButton href="/beneficiaries/new"><Plus className="h-4 w-4" aria-hidden /> Add beneficiary</LinkButton>} />
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <Skeleton className="h-60" />
        : data.items.length === 0 ? <Empty icon={<Users className="h-6 w-6" />} title="No beneficiaries saved" body="Add family members, your landlord or anyone you pay every month. Saving a beneficiary never sends money on its own." action={<LinkButton href="/beneficiaries/new">Add a beneficiary</LinkButton>} />
        : <Card><ul className="divide-y divide-line">{data.items.map((b) => (
          <li key={b.id}><Link href={`/beneficiaries/${b.id}`} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <span className="flex items-center gap-3">
              <span aria-hidden className="grid h-10 w-10 place-items-center rounded-full bg-brand-50 font-semibold text-brand-800">{b.name[0]}</span>
              <span><span className="block font-medium">{b.name}</span><span className="block text-sm text-muted">{b.bank_name} · {b.account_number_masked} · {titleCase(b.category)}</span></span>
            </span>
            <span className="text-right text-sm">{b.rule ? <><span className="block font-medium">{b.rule.method === "FIXED" ? naira(b.rule.value) : pct(b.rule.value)}</span><Badge status={b.rule.status} /></> : <span className="text-muted">No rule</span>}</span>
          </Link></li>))}</ul></Card>}
    </>
  );
}
