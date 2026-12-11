"use client";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { dateTime, TYPE_LABEL } from "@/lib/format";
import { Badge, cx, Money } from "./ui";
import type { Txn } from "./types";

/** Table on desktop, compact list on mobile (PRD 11.3). */
export default function TxnList({ items }: { items: Txn[] }) {
  return (
    <>
      <table className="hidden w-full text-sm md:table">
        <caption className="sr-only">Transactions</caption>
        <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
          <th scope="col" className="py-2 pr-3 font-medium">Date</th><th scope="col" className="py-2 pr-3 font-medium">Description</th>
          <th scope="col" className="py-2 pr-3 font-medium">Type</th><th scope="col" className="py-2 pr-3 font-medium">Reference</th>
          <th scope="col" className="py-2 pr-3 font-medium">Status</th><th scope="col" className="py-2 text-right font-medium">Amount</th>
        </tr></thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id} className="border-b border-line/70 last:border-0 hover:bg-canvas">
              <td className="whitespace-nowrap py-3 pr-3 text-muted">{dateTime(t.created_at)}</td>
              <td className="py-3 pr-3"><Link href={`/transactions/${t.id}`} className="font-medium hover:underline">{t.description || TYPE_LABEL[t.type]}</Link>
                <p className="text-xs text-muted">{t.source} → {t.destination}</p></td>
              <td className="py-3 pr-3">{TYPE_LABEL[t.type] || t.type}{t.is_test && <span className="ml-1 rounded bg-slate-100 px-1 text-[10px]">TEST</span>}</td>
              <td className="py-3 pr-3 font-mono text-xs">{t.reference}</td>
              <td className="py-3 pr-3"><Badge status={t.display_status} /></td>
              <td className={cx("py-3 text-right font-semibold", t.direction === "IN" ? "text-emerald-700" : "text-ink")}>
                <Money minor={t.direction === "IN" ? t.amount_minor : -t.amount_minor} sign /></td>
            </tr>))}
        </tbody>
      </table>
      <ul className="divide-y divide-line md:hidden">
        {items.map((t) => (
          <li key={t.id}>
            <Link href={`/transactions/${t.id}`} className="flex items-center gap-3 py-3">
              <span aria-hidden className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full", t.direction === "IN" ? "bg-emerald-50 text-emerald-700" : "bg-canvas text-ink")}>
                {t.direction === "IN" ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{t.description || TYPE_LABEL[t.type]}</span>
                <span className="block text-xs text-muted">{dateTime(t.created_at)}</span></span>
              <span className="text-right"><Money minor={t.direction === "IN" ? t.amount_minor : -t.amount_minor} sign className="block text-sm font-semibold" />
                <Badge status={t.display_status} /></span>
            </Link>
          </li>))}
      </ul>
    </>
  );
}
