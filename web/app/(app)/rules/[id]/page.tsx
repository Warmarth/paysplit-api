"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { dateTime, naira } from "@/lib/format";
import RuleForm, { describe, draftFromRule, RuleDraft, toPayload } from "@/components/RuleForm";
import type { Rule } from "@/components/types";
import { Alert, Badge, Button, Card, Empty, ErrorState, Modal, PageHeader, Spinner } from "@/components/ui";

type Detail = Rule & { history: { execution_id: string; created_at: string; requested_minor: number; allocated_minor: number; status: string; reason: string | null }[] };

function RuleDetail() {
  const { id } = useParams<{ id: string }>();
  const existing = useSearchParams().get("existing");
  const router = useRouter();
  const { data: r, error, mutate } = useApi<Detail>(`/rules/${id}`);
  const [editing, setEditing] = useState<RuleDraft | null>(null);
  const [confirm, setConfirm] = useState<"activate" | "delete" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!r) return <Spinner />;
  const destHref = `/${r.destination_type === "WALLET" ? "wallets" : "beneficiaries"}/${r.destination_id}`;

  async function act(path: string, method = "POST", json?: unknown) {
    setBusy(true); setErr(null);
    try { await api(path, { method, json }); await mutate(); setConfirm(null); setEditing(null); return true; }
    catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong"); return false; }
    finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={r.name} subtitle={<>To <Link href={destHref} className="text-brand-700 hover:underline">{r.destination_name}</Link> · {r.destination_type === "WALLET" ? "Wallet" : "Beneficiary"}</>}
        back={{ href: "/rules", label: "Split rules" }}
        action={<div className="flex flex-wrap gap-2">
          {r.status === "ACTIVE" && <Button variant="secondary" onClick={() => act(`/rules/${id}/pause`)} loading={busy}>Pause</Button>}
          {r.status === "PAUSED" && <Button onClick={() => act(`/rules/${id}/resume`)} loading={busy}>Resume</Button>}
          {r.status === "DRAFT" && <Button onClick={() => setConfirm("activate")}>Activate</Button>}
          <Button variant="secondary" onClick={() => { setErr(null); setEditing(draftFromRule(r)); }}>Edit</Button>
        </div>} />
      {existing && <div className="mb-4"><Alert>This destination already has a rule. Each wallet or beneficiary has one rule, so you can reconfigure it here.</Alert></div>}
      {err && !editing && !confirm && <div className="mb-4"><Alert tone="error">{err}</Alert></div>}
      {r.blocked_reason && <div className="mb-4"><Alert tone="warn">{r.blocked_reason}</Alert></div>}
      <Card>
        <dl className="grid gap-4 text-sm sm:grid-cols-4">
          <div><dt className="text-muted">Status</dt><dd className="mt-1"><Badge status={r.status} /></dd></div>
          <div><dt className="text-muted">Allocation</dt><dd className="mt-1 font-semibold">{describe(r)}</dd></div>
          <div><dt className="text-muted">Priority</dt><dd className="mt-1 font-semibold">{r.priority} of 10</dd></div>
          <div><dt className="text-muted">Created</dt><dd className="mt-1">{dateTime(r.created_at)}</dd></div>
        </dl>
      </Card>
      <Card className="mt-4" title="Execution history">
        {r.history.length === 0 ? <Empty title="Hasn't run yet" body="Results appear here each time a salary split uses this rule." /> : (
          <ul className="divide-y divide-line">{r.history.map((h) => (
            <li key={h.execution_id}><Link href={`/splits/${h.execution_id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>{dateTime(h.created_at)}{h.reason && <span className="block text-xs text-muted">{h.reason}</span>}</span>
              <span className="flex items-center gap-3"><span className="text-muted">Requested {naira(h.requested_minor)}</span><span className="font-semibold">{naira(h.allocated_minor)}</span><Badge status={h.status} /></span>
            </Link></li>))}</ul>)}
      </Card>
      <div className="mt-6"><Button variant="danger" onClick={() => { setErr(null); setConfirm("delete"); }}>Delete rule</Button></div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Reconfigure rule">
        {editing && <RuleForm draft={editing} setDraft={setEditing} lockDestination submitLabel="Save changes" busy={busy} error={err}
          onSubmit={() => { const payload = toPayload(editing); if (typeof payload !== "string") act(`/rules/${id}`, "PATCH", { name: payload.name, method: payload.method, value: payload.value, priority: payload.priority }); }} />}
      </Modal>
      <Modal open={confirm === "activate"} onClose={() => setConfirm(null)} title="Activate this rule?">
        {err && <div className="mb-3"><Alert tone="error">{err}</Alert></div>}
        <p className="text-sm">From your next confirmed salary, <strong>{describe(r)}</strong> goes to <strong>{r.destination_name}</strong> at priority {r.priority}.</p>
        <div className="mt-4 flex gap-2"><Button onClick={() => act(`/rules/${id}/activate`)} loading={busy}>Confirm and activate</Button><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button></div>
      </Modal>
      <Modal open={confirm === "delete"} onClose={() => setConfirm(null)} title="Delete this rule?">
        <p className="text-sm text-muted">Future salaries won&apos;t use it. Past splits that used it stay in your history.</p>
        <div className="mt-4 flex gap-2"><Button variant="danger" loading={busy} onClick={async () => { if (await act(`/rules/${id}`, "DELETE")) router.replace("/rules"); }}>Delete rule</Button><Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button></div>
      </Modal>
    </div>
  );
}

export default function Page() {
  return <Suspense><RuleDetail /></Suspense>;
}
