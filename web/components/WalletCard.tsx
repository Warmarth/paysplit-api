import Link from "next/link";
import { ArrowRight, GraduationCap, HeartPulse, Home, LineChart, PiggyBank, Plane, Receipt, Wallet as WalletIcon } from "lucide-react";
import { dateOnly, naira, pct, titleCase } from "@/lib/format";
import type { Wallet } from "./types";
import { cx, Progress } from "./ui";

export const WALLET_STYLE: Record<string, { card: string; icon: string; Icon: typeof Plane }> = {
  SAVINGS: { card: "from-green-50", icon: "bg-green-600", Icon: PiggyBank },
  TRAVEL: { card: "from-green-50", icon: "bg-green-600", Icon: Plane },
  EMERGENCY: { card: "from-red-50", icon: "bg-orange-600", Icon: HeartPulse },
  INVESTMENT: { card: "from-violet-50", icon: "bg-violet-600", Icon: LineChart },
  RENT: { card: "from-sky-50", icon: "bg-sky-600", Icon: Home },
  BILLS: { card: "from-amber-50", icon: "bg-amber-600", Icon: Receipt },
  EDUCATION: { card: "from-indigo-50", icon: "bg-indigo-600", Icon: GraduationCap },
  OTHER: { card: "from-slate-100", icon: "bg-slate-600", Icon: WalletIcon },
};

export function WalletIconBadge({ category, size = "h-11 w-11" }: { category: string; size?: string }) {
  const style = WALLET_STYLE[category] || WALLET_STYLE.OTHER;
  return <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-lg text-white", style.icon, size)}><style.Icon className="h-5 w-5" /></span>;
}

export default function WalletCard({ w }: { w: Wallet }) {
  const style = WALLET_STYLE[w.category] || WALLET_STYLE.OTHER;
  return (
    <article className={cx("flex flex-col rounded-3xl bg-gradient-to-b to-white p-5 ring-1 ring-line/60", style.card)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3"><WalletIconBadge category={w.category} />
          <div><h3 className="font-medium">{w.name}</h3><p className="text-xs text-muted">{titleCase(w.category)}</p></div></div>
        <p className="text-2xl tabular">{naira(w.balance_minor).replace(/\.00$/, "")}</p>
      </div>
      {w.target_minor ? (
        <div className="mt-6">
          <div className="mb-2 flex justify-between text-xs"><span className="text-muted">Target: {naira(w.target_minor).replace(/\.00$/, "")}</span><span className="font-medium">{pct(w.progress_bp || 0)}</span></div>
          <Progress bp={w.progress_bp || 0} label={`${w.name}: ${pct(w.progress_bp || 0)} of target`} />
        </div>
      ) : <p className="mt-6 text-xs text-muted">No target set{w.rule ? "" : " · no split rule yet"}</p>}
      <div className="mt-auto flex items-center justify-between border-t border-dashed border-line pt-4 text-xs" style={{ marginTop: "1.5rem" }}>
        <span className="text-muted">Created: {dateOnly(w.created_at)}</span>
        <Link href={`/wallets/${w.id}`} className="flex items-center gap-1 font-medium text-ink hover:underline">View wallet <ArrowRight className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">{w.name}</span></Link>
      </div>
    </article>
  );
}
