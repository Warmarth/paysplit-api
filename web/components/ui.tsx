"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, CheckCircle2, Copy, Inbox, Loader2, RefreshCw, X } from "lucide-react";
import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { naira, titleCase } from "@/lib/format";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
  size?: "sm" | "md";
};
export function Button({ variant = "primary", loading, size = "md", className, children, disabled, ...p }: BtnProps) {
  const styles = {
    primary: "bg-brand-500 text-white hover:bg-brand-600 disabled:bg-brand-500/50",
    secondary: "bg-white text-ink border border-line hover:bg-canvas",
    ghost: "text-brand-600 hover:bg-brand-50",
    danger: "bg-white text-bad border border-bad/30 hover:bg-bad-bg",
  }[variant];
  return (
    <button
      className={cx("inline-flex items-center justify-center gap-2 rounded-xl font-medium transition disabled:cursor-not-allowed",
        size === "sm" ? "px-3 py-1.5 text-sm" : "px-5 py-3 text-sm", styles, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...p}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function LinkButton({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "secondary" | "ghost"; className?: string }) {
  const styles = {
    primary: "bg-brand-500 text-white hover:bg-brand-600",
    secondary: "bg-white text-ink border border-line hover:bg-canvas",
    ghost: "text-brand-600 hover:bg-brand-50",
  }[variant];
  return <Link href={href} className={cx("inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-medium transition", styles, className)}>{children}</Link>;
}

export function Field({ label, error, hint, children, id }: { label: string; error?: string | null; hint?: ReactNode; children: (id: string, describedBy?: string) => ReactNode; id?: string }) {
  const auto = useId();
  const fid = id || auto;
  const hintId = hint ? `${fid}-hint` : undefined;
  const errId = error ? `${fid}-err` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={fid} className="block text-sm text-ink">{label}</label>
      {children(fid, [hintId, errId].filter(Boolean).join(" ") || undefined)}
      {hint && <p id={hintId} className="text-xs text-muted">{hint}</p>}
      {error && <p id={errId} role="alert" className="text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}

export const inputCls = "w-full rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand-500 aria-[invalid=true]:border-bad";

export function Input(p: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(inputCls, p.className)} />;
}

export function Select({ children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(inputCls, "pr-8", p.className)}>{children}</select>;
}

export function Card({ children, className, title, action }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cx("rounded-3xl border border-line bg-white p-5", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-lg font-normal text-ink">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const OK = "bg-ok-bg text-ok ring-ok/20", WAIT = "bg-amber-50 text-amber-700 ring-amber-200", BAD = "bg-bad-bg text-bad ring-bad/20", NEUTRAL = "bg-slate-100 text-slate-600 ring-slate-200";
const BADGE: Record<string, string> = {
  SUCCESS: OK, SUCCESSFUL: OK, APPROVED: OK, ACTIVE: OK, CONFIRMED: OK,
  PENDING: WAIT, RETRYING: WAIT, SUBMITTED: WAIT, IN_PROGRESS: WAIT, PENDING_REVIEW: WAIT,
  PARTIALLY_COMPLETED: "bg-orange-50 text-orange-700 ring-orange-200", ACTION_REQUIRED: "bg-orange-50 text-orange-700 ring-orange-200",
  PAUSED: NEUTRAL, DRAFT: NEUTRAL, NOT_STARTED: NEUTRAL, SKIPPED_INSUFFICIENT_FUNDS: NEUTRAL, SKIPPED_OTHER: NEUTRAL, DELETED: NEUTRAL,
  FAILED: BAD, REJECTED: BAD, REVERSED: BAD, REVERIFY_REQUIRED: BAD, UNAVAILABLE: BAD,
};
const LABEL: Record<string, string> = { SKIPPED_INSUFFICIENT_FUNDS: "Skipped — insufficient funds", SKIPPED_OTHER: "Skipped" };

export function Badge({ status }: { status?: string | null }) {
  if (!status) return null;
  return (
    <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", BADGE[status] || BADGE.DRAFT)}>
      {LABEL[status] || titleCase(status)}
    </span>
  );
}

export function Money({ minor, className, sign }: { minor: number | null | undefined; className?: string; sign?: boolean }) {
  return <span className={cx("tabular", className)}>{naira(minor, { sign })}</span>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {label}…
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-lg bg-line/70", className)} />;
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : "Something went wrong";
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
      <AlertTriangle className="h-6 w-6 text-red-700" aria-hidden />
      <p className="text-sm text-red-900">{msg}</p>
      {retry && <Button variant="secondary" size="sm" onClick={retry}><RefreshCw className="h-4 w-4" aria-hidden /> Try again</Button>}
    </div>
  );
}

export function Empty({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-white px-6 py-10 text-center">
      <div className="mb-1 rounded-full bg-brand-50 p-3 text-brand-600">{icon || <Inbox className="h-6 w-6" aria-hidden />}</div>
      <h3 className="font-semibold">{title}</h3>
      {body && <p className="max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Alert({ tone = "info", children, title }: { tone?: "info" | "warn" | "error" | "success"; children: ReactNode; title?: string }) {
  const toneClass = {
    info: "border-brand-200 bg-brand-50 text-brand-800",
    warn: "border-amber-200 bg-amber-50 text-amber-900",
    error: "border-red-200 bg-red-50 text-red-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("rounded-xl border p-4 text-sm", toneClass)}>
      {title && <p className="mb-1 font-semibold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, action, back }: { title: string; subtitle?: ReactNode; action?: ReactNode; back?: { href: string; label: string } }) {
  const admin = usePathname().startsWith("/admin");
  const root = admin ? { href: "/admin", label: "Overview" } : { href: "/dashboard", label: "Dashboard" };
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-normal tracking-tight text-ink">{title}</h1>
        <nav aria-label="Breadcrumb" className="mt-1.5 text-sm">
          <ol className="flex flex-wrap items-center gap-1.5 text-muted">
            <li><Link href={root.href} className="text-brand-700 hover:underline">{root.label}</Link></li>
            {back && back.href !== root.href && <><li aria-hidden>/</li><li><Link href={back.href} className="text-brand-700 hover:underline">{back.label}</Link></li></>}
            <li aria-hidden>/</li><li aria-current="page" className="max-w-[40ch] truncate">{title}</li>
          </ol>
        </nav>
        {subtitle && <p className="mt-2 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="ghost" size="sm" onClick={async () => { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}
      aria-label={`${label} ${value}`}>
      {done ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </Button>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="modal-title"
      className="m-auto w-[min(560px,92vw)] rounded-2xl border border-line p-0 backdrop:bg-ink/40">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 id="modal-title" className="text-lg font-semibold">{title}</h2>
        <button onClick={onClose} aria-label="Close" className="rounded-md p-1 hover:bg-canvas"><X className="h-5 w-5" aria-hidden /></button>
      </div>
      <div className="max-h-[75vh] overflow-y-auto p-5">{open && children}</div>
    </dialog>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat-card rounded-2xl p-5">
      <p className="text-[15px] text-ink">{label}</p>
      <p className="mt-6 text-3xl font-normal text-ink tabular">{value}</p>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </div>
  );
}

export function Progress({ bp, label }: { bp: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bp / 100)}
      className="h-6 w-full overflow-hidden rounded-full bg-slate-100">
      <div className="stripes relative h-full rounded-full bg-ink" style={{ width: `${Math.max(Math.min(bp / 100, 100), 6)}%` }}>
        <span aria-hidden className="absolute -right-1 top-1/2 h-7 w-7 -translate-y-1/2 rounded-full border border-slate-300 bg-gradient-to-br from-white to-slate-300 shadow" />
      </div>
    </div>
  );
}

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const shown = Math.min(total, page * limit);
  const nums = Array.from(new Set([1, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages))).sort((a, b) => a - b);
  return (
    <nav aria-label="Pagination" className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-sm">
      <span className="text-muted">Showing {shown} of {total} entries</span>
      {pages > 1 && <div className="flex items-center gap-1">
        <button className="rounded-full p-2 text-muted disabled:opacity-40" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
        {nums.map((n, i) => (
          <span key={n} className="flex items-center">
            {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-muted">…</span>}
            <button onClick={() => onPage(n)} aria-current={n === page ? "page" : undefined}
              className={cx("grid h-8 w-8 place-items-center rounded-full text-sm", n === page ? "bg-ink text-white" : "text-ink hover:bg-slate-100")}>{n}</button>
          </span>))}
        <button className="rounded-full bg-slate-100 p-2 disabled:opacity-40" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
      </div>}
    </nav>
  );
}

/** Figma: big rounded white container that wraps a page's content. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-[28px] border border-line bg-white p-3 sm:p-4", className)}>{children}</div>;
}

/** Figma: grey-headed table block with a title, search and segmented filter. */
export function TableBlock({ title, tools, children, footer }: { title: ReactNode; tools?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="rounded-3xl border border-line bg-slate-50 p-2">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
        <h2 className="text-lg font-normal">{title}</h2>
        {tools && <div className="flex flex-wrap items-center gap-2">{tools}</div>}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">{children}</div>
      {footer && <div className="px-2 pb-1">{footer}</div>}
    </section>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-xl border border-line bg-slate-100 p-1">
      {options.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}
          className={cx("rounded-lg px-3 py-1.5 text-sm", value === v ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>{l}</button>))}
    </div>
  );
}

export function SearchBox({ value, onChange, label = "Search" }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label}
        className="w-44 rounded-xl border border-line bg-white py-2 pl-9 pr-3 text-sm placeholder:text-muted" />
    </label>
  );
}

export const thCls = "px-4 py-3 text-left text-xs font-normal text-muted";
export const tdCls = "px-4 py-3 text-sm";
