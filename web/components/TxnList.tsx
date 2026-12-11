"use client";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Repeat } from "lucide-react";
import { useRouter } from "next/navigation";
import { dateTime, TYPE_LABEL } from "@/lib/format";
import { Badge, cx, Money, tdCls, thCls } from "./ui";
import type { Txn } from "./types";

const CATEGORY: Record<string, string> = {
  SALARY_IN: "Salary", WALLET_ALLOCATION: "Savings", BENEFICIARY_TRANSFER: "Transfer", WALLET_TO_SALARY: "Wallet move", REVERSAL: "Refund", FEE: "Fee",
};

function tone(t: Txn) {
  if (t.type === "SALARY_IN" || t.type === "REVERSAL") return { cls: "text-ok", bg: "bg-ok-bg text-ok", Icon: ArrowDownLeft };
  if (t.type === "BENEFICIARY_TRANSFER") return { cls: "text-bad", bg: "bg-bad-bg text-bad", Icon: ArrowUpRight };
  return { cls: "text-brand-700", bg: "bg-brand-50 text-brand-600", Icon: Repeat };
}

/** Figma "Transaction & Splits History" table on desktop; compact list on mobile (PRD 11.3). */
export default function TxnList({ items }: { items: Txn[] }) {
  const router = useRouter();
  return (
    <>
      <table className="hidden w-full md:table">
        <caption className="sr-only">Transactions</caption>
        <thead><tr className="border-b border-line">
          <th scope="col" className={thCls}>Reference</th><th scope="col" className={thCls}>Destination</th>
          <th scope="col" className={thCls}>Category</th><th scope="col" className={thCls}>Date</th>
          <th scope="col" className={thCls}>Status</th><th scope="col" className={thCls}>Amount</th><th className={thCls}><span className="sr-only">Open</span></th>
        </tr></thead>
        <tbody>
          {items.map((t) => {
            const { cls, bg, Icon } = tone(t);
            return (
              <tr key={t.id} onClick={() => router.push(`/transactions/${t.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-canvas">
                <td className={cx(tdCls, "font-mono text-xs")}>{t.reference}{t.is_test && <span className="ml-1 rounded bg-slate-100 px-1 font-sans text-[10px]">TEST</span>}</td>
                <td className={tdCls}><span className="flex items-center gap-2"><span aria-hidden className={cx("grid h-5 w-5 shrink-0 place-items-center rounded-full", bg)}><Icon className="h-3 w-3" /></span>
                  <span>{t.description || TYPE_LABEL[t.type]}</span></span></td>
                <td className={tdCls}><span className="rounded-lg border border-line bg-slate-50 px-2.5 py-1 text-xs">{CATEGORY[t.type] || t.type}</span></td>
                <td className={cx(tdCls, "whitespace-nowrap")}>{dateTime(t.created_at)}</td>
                <td className={tdCls}><Badge status={t.display_status} /></td>
                <td className={cx(tdCls, "whitespace-nowrap", cls)}><Money minor={t.direction === "IN" ? t.amount_minor : -t.amount_minor} /></td>
                <td className={tdCls}><Link href={`/transactions/${t.id}`} aria-label={`Open ${t.reference}`} onClick={(e) => e.stopPropagation()}><ChevronRight className="h-4 w-4" aria-hidden /></Link></td>
              </tr>);
          })}
        </tbody>
      </table>
      <ul className="divide-y divide-line md:hidden">
        {items.map((t) => {
          const { cls, bg, Icon } = tone(t);
          return (
            <li key={t.id}>
              <Link href={`/transactions/${t.id}`} className="flex items-center gap-3 px-3 py-3">
                <span aria-hidden className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full", bg)}><Icon className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm">{t.description || TYPE_LABEL[t.type]}</span>
                  <span className="block text-xs text-muted">{dateTime(t.created_at)}</span></span>
                <span className="text-right"><Money minor={t.direction === "IN" ? t.amount_minor : -t.amount_minor} className={cx("block text-sm", cls)} />
                  <Badge status={t.display_status} /></span>
              </Link>
            </li>);
        })}
      </ul>
    </>
  );
}
