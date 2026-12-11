"use client";
import Link from "next/link";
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
    primary: "bg-brand-700 text-white hover:bg-brand-800 disabled:bg-brand-700/50",
    secondary: "bg-white text-ink border border-line hover:bg-canvas",
    ghost: "text-brand-700 hover:bg-brand-50",
    danger: "bg-white text-red-700 border border-red-200 hover:bg-red-50",
  }[variant];
  return (
    <button
      className={cx("inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed",
        size === "sm" ? "px-3 py-1.5 text-sm" : "px-4 py-2.5 text-sm", styles, className)}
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
    primary: "bg-brand-700 text-white hover:bg-brand-800",
    secondary: "bg-white text-ink border border-line hover:bg-canvas",
    ghost: "text-brand-700 hover:bg-brand-50",
  }[variant];
  return <Link href={href} className={cx("inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition", styles, className)}>{children}</Link>;
}

export function Field({ label, error, hint, children, id }: { label: string; error?: string | null; hint?: ReactNode; children: (id: string, describedBy?: string) => ReactNode; id?: string }) {
  const auto = useId();
  const fid = id || auto;
  const hintId = hint ? `${fid}-hint` : undefined;
  const errId = error ? `${fid}-err` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={fid} className="block text-sm font-medium text-ink">{label}</label>
      {children(fid, [hintId, errId].filter(Boolean).join(" ") || undefined)}
      {hint && <p id={hintId} className="text-xs text-muted">{hint}</p>}
      {error && <p id={errId} role="alert" className="text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}

export const inputCls = "w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-ink placeholder:text-muted/70 focus:border-brand-500 aria-[invalid=true]:border-red-500";

export function Input(p: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(inputCls, p.className)} />;
}

export function Select({ children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(inputCls, "pr-8", p.className)}>{children}</select>;
}

export function Card({ children, className, title, action }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cx("rounded-2xl border border-line bg-white p-5", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const BADGE: Record<string, string> = {
  SUCCESS: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  SUCCESSFUL: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  APPROVED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  ACTIVE: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  CONFIRMED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  PENDING: "bg-amber-50 text-amber-800 ring-amber-200",
  RETRYING: "bg-amber-50 text-amber-800 ring-amber-200",
  SUBMITTED: "bg-amber-50 text-amber-800 ring-amber-200",
  IN_PROGRESS: "bg-amber-50 text-amber-800 ring-amber-200",
  PENDING_REVIEW: "bg-amber-50 text-amber-800 ring-amber-200",
  PARTIALLY_COMPLETED: "bg-orange-50 text-orange-800 ring-orange-200",
  ACTION_REQUIRED: "bg-orange-50 text-orange-800 ring-orange-200",
  PAUSED: "bg-slate-100 text-slate-700 ring-slate-200",
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-200",
  NOT_STARTED: "bg-slate-100 text-slate-700 ring-slate-200",
  SKIPPED_INSUFFICIENT_FUNDS: "bg-slate-100 text-slate-700 ring-slate-200",
  SKIPPED_OTHER: "bg-slate-100 text-slate-700 ring-slate-200",
  FAILED: "bg-red-50 text-red-800 ring-red-200",
  REJECTED: "bg-red-50 text-red-800 ring-red-200",
  REVERSED: "bg-red-50 text-red-800 ring-red-200",
  REVERIFY_REQUIRED: "bg-red-50 text-red-800 ring-red-200",
};
const LABEL: Record<string, string> = { SKIPPED_INSUFFICIENT_FUNDS: "Skipped — insufficient funds", SKIPPED_OTHER: "Skipped" };

export function Badge({ status }: { status?: string | null }) {
  if (!status) return null;
  return (
    <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", BADGE[status] || BADGE.DRAFT)}>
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
      <div className="mb-1 rounded-full bg-brand-50 p-3 text-brand-700">{icon || <Inbox className="h-6 w-6" aria-hidden />}</div>
      <h3 className="font-semibold">{title}</h3>
      {body && <p className="max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Alert({ tone = "info", children, title }: { tone?: "info" | "warn" | "error" | "success"; children: ReactNode; title?: string }) {
  const t = {
    info: "border-brand-200 bg-brand-50 text-brand-800",
    warn: "border-amber-200 bg-amber-50 text-amber-900",
    error: "border-red-200 bg-red-50 text-red-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("rounded-xl border p-4 text-sm", t)}>
      {title && <p className="mb-1 font-semibold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, action, back }: { title: string; subtitle?: ReactNode; action?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {back && <Link href={back.href} className="mb-2 inline-block text-sm text-brand-700 hover:underline">← {back.label}</Link>}
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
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
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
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
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold text-ink tabular">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

export function Progress({ bp, label }: { bp: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bp / 100)}
      className="h-2 w-full overflow-hidden rounded-full bg-brand-50">
      <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(bp / 100, 100)}%` }} />
    </div>
  );
}

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
      <span className="text-muted">Page {page} of {pages} · {total} total</span>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}
