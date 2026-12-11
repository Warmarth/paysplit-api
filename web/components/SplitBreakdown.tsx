import Link from "next/link";
import { naira } from "@/lib/format";
import { describe } from "./RuleForm";
import type { ExecItem } from "./types";
import { Badge } from "./ui";

export default function SplitBreakdown({ items, linkTxns = true }: { items: Pick<ExecItem, "rule_name" | "destination_name" | "destination_type" | "method" | "value" | "priority" | "requested_minor" | "available_minor" | "allocated_minor" | "status" | "reason" | "transaction_id">[]; linkTxns?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="sr-only">Allocation breakdown by rule</caption>
        <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
          <th scope="col" className="py-2 pr-3 font-medium">#</th><th scope="col" className="py-2 pr-3 font-medium">Rule → destination</th>
          <th scope="col" className="py-2 pr-3 text-right font-medium">Requested</th><th scope="col" className="py-2 pr-3 text-right font-medium">Available</th>
          <th scope="col" className="py-2 pr-3 text-right font-medium">Allocated</th><th scope="col" className="py-2 font-medium">Status</th></tr></thead>
        <tbody>{items.map((i, n) => (
          <tr key={n} className="border-b border-line/70 align-top last:border-0">
            <td className="py-3 pr-3 text-muted">{i.priority}</td>
            <td className="py-3 pr-3"><span className="font-medium">{i.rule_name}</span><span className="block text-xs text-muted">{i.destination_name} · {i.destination_type === "WALLET" ? "Wallet" : "Beneficiary"} · {describe(i)}</span></td>
            <td className="py-3 pr-3 text-right tabular">{naira(i.requested_minor)}</td>
            <td className="py-3 pr-3 text-right tabular text-muted">{naira(i.available_minor)}</td>
            <td className="py-3 pr-3 text-right font-semibold tabular">{naira(i.allocated_minor)}</td>
            <td className="py-3"><Badge status={i.status} />{i.reason && <span className="mt-1 block max-w-[220px] text-xs text-muted">{i.reason}</span>}
              {linkTxns && i.transaction_id && <Link href={`/transactions/${i.transaction_id}`} className="mt-1 block text-xs text-brand-700 hover:underline">Transaction</Link>}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}
