"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { dateTime, koboToInput, naira, pct, titleCase, toKobo, TYPE_LABEL } from "@/lib/format";
import type { Wallet } from "@/components/types";
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, LinkButton, Modal, Money, PageHeader, Progress, Select, Spinner, Stat } from "@/components/ui";
import { WALLET_CATEGORIES } from "@/lib/constants";

type Detail = Wallet & { activity: { id: string; reference: string; type: string; status: string; amount_minor: number; description: string; created_at: string }[] };

export default function WalletDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: w, error, mutate } = useApi<Detail>(`/wallets/${id}`);
  const [modal, setModal] = useState<"move" | "edit" | "delete" | null>(null);
  const [amount, setAmount] = useState("");
  const [key, setKey] = useState("");
  const [step, setStep] = useState<"enter" | "confirm">("enter");
  const [edit, setEdit] = useState({ name: "", category: "", target: "", description: "" });
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!w) return <Spinner />;
  const kobo = toKobo(amount);
  const amountErr = amount && (!kobo || kobo <= 0) ? "Enter a valid amount" : kobo && kobo > w.balance_minor ? `You can move up to ${naira(w.balance_minor)}` : null;

  const openMove = () => { setAmount(""); setStep("enter"); setErr(null); setKey(crypto.randomUUID()); setModal("move"); };
  async function move() {
    setBusy(true); setErr(null);
    try {
      await api(`/wallets/${id}/move-to-salary`, { method: "POST", json: { amount_minor: kobo, idempotency_key: key } });
      setModal(null); setOk(`${naira(kobo)} moved to your salary account.`); mutate();
    } catch (e) { setErr(e instanceof Error ? e.message : "Move failed"); } finally { setBusy(false); }
  }
  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    const t = edit.target ? toKobo(edit.target) : null;
    if (edit.target && !t) return setErr("Enter a valid target amount");
    setBusy(true); setErr(null);
    try {
      await api(`/wallets/${id}`, { method: "PATCH", json: { name: edit.name, category: edit.category, target_minor: t, description: edit.description || null } });
      setModal(null); mutate();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save"); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setErr(null);
    try { await api(`/wallets/${id}`, { method: "DELETE" }); router.replace("/destinations?tab=wallets"); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't delete"); setBusy(false); }
  }

  return (
    <>
      <PageHeader title={w.name} subtitle={titleCase(w.category) + (w.description ? ` · ${w.description}` : "")} back={{ href: "/destinations?tab=wallets", label: "Destinations" }}
        action={<div className="flex gap-2">
          <Button variant="secondary" onClick={() => { setEdit({ name: w.name, category: w.category, target: koboToInput(w.target_minor), description: w.description || "" }); setErr(null); setModal("edit"); }}>Edit</Button>
          <Button onClick={openMove} disabled={w.balance_minor <= 0}>Move to salary account</Button></div>} />
      {ok && <div className="mb-4"><Alert tone="success">{ok}</Alert></div>}
      <div className="grid gap-4 md:grid-cols-4">
        <Stat label="Available balance" value={naira(w.balance_minor)} sub={w.pending_minor ? `${naira(w.pending_minor)} pending` : undefined} />
        <Stat label="Total allocated" value={naira(w.total_allocated_minor)} />
        <Stat label="Moved to salary" value={naira(w.total_moved_to_salary_minor)} />
        <Stat label="Target" value={w.target_minor ? naira(w.target_minor) : "None"} sub={w.target_minor ? `${pct(w.progress_bp || 0)} reached` : "Informational only"} />
      </div>
      {w.target_minor ? <Card className="mt-4"><Progress bp={w.progress_bp || 0} label="Progress to target" /><p className="mt-2 text-xs text-muted">Targets help you track progress. They don&apos;t lock funds or change how splits run.</p></Card> : null}

      <Card className="mt-4" title="Split rule">
        {w.rule ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-medium">{w.rule.name} <Badge status={w.rule.status} /></p>
              <p className="text-sm text-muted">{w.rule.method === "FIXED" ? naira(w.rule.value) : pct(w.rule.value) + " of salary"} · Priority {w.rule.priority}</p></div>
            <LinkButton href={`/rules/${w.rule.id}`} variant="secondary">Reconfigure rule</LinkButton>
          </div>
        ) : <Empty title="No rule for this wallet" body="Add a rule so part of every salary lands here automatically." action={<LinkButton href={`/rules/new?destination_type=WALLET&destination_id=${w.id}`}>Create split rule</LinkButton>} />}
      </Card>

      <Card className="mt-4" title="Activity" action={<Link href={`/transactions?wallet_id=${w.id}`} className="text-sm text-brand-700 hover:underline">Full history</Link>}>
        {w.activity.length === 0 ? <Empty title="No activity yet" body="Allocations from your salary will show here." /> : (
          <ul className="divide-y divide-line">{w.activity.map((t) => (
            <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex items-center justify-between gap-2 py-3 text-sm">
              <span><span className="font-medium">{TYPE_LABEL[t.type]}</span><span className="block text-xs text-muted">{dateTime(t.created_at)} · {t.reference}</span></span>
              <span className="flex items-center gap-3"><Money minor={t.type === "WALLET_TO_SALARY" ? -t.amount_minor : t.amount_minor} sign className="font-semibold" /><Badge status={t.status} /></span>
            </Link></li>))}</ul>)}
      </Card>
      <div className="mt-6"><Button variant="danger" onClick={() => { setErr(null); setModal("delete"); }}>Delete wallet</Button></div>

      <Modal open={modal === "move"} onClose={() => setModal(null)} title="Move to salary account">
        {err && <div className="mb-3"><Alert tone="error">{err}</Alert></div>}
        {step === "enter" ? (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (kobo && !amountErr) setStep("confirm"); }}>
            <Field label="Amount" error={amountErr} hint={`Available: ${naira(w.balance_minor)}`}>{(fid, d) => <Input id={fid} aria-describedby={d} inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!amountErr} />}</Field>
            <Button type="submit" disabled={!kobo || !!amountErr}>Review</Button>
          </form>
        ) : (
          <div className="space-y-4">
            <dl className="divide-y divide-line rounded-xl border border-line text-sm">
              {[["From", `${w.name} wallet`], ["To", "Your PaySplit salary account"], ["Amount", naira(kobo)], ["Fee", naira(0)]].map(([k, v]) => (
                <div key={k} className="flex justify-between px-4 py-3"><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>))}
            </dl>
            <div className="flex gap-2"><Button onClick={move} loading={busy}>Confirm move</Button><Button variant="secondary" onClick={() => setStep("enter")}>Back</Button></div>
          </div>
        )}
      </Modal>

      <Modal open={modal === "edit"} onClose={() => setModal(null)} title="Edit wallet">
        <form className="space-y-4" onSubmit={saveEdit}>
          {err && <Alert tone="error">{err}</Alert>}
          <Field label="Name">{(fid) => <Input id={fid} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required />}</Field>
          <Field label="Category">{(fid) => <Select id={fid} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{WALLET_CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select>}</Field>
          <Field label="Target amount" hint="Leave empty to remove the target.">{(fid, d) => <Input id={fid} aria-describedby={d} inputMode="decimal" value={edit.target} onChange={(e) => setEdit({ ...edit, target: e.target.value })} />}</Field>
          <Field label="Description">{(fid) => <Input id={fid} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />}</Field>
          <Button type="submit" loading={busy}>Save changes</Button>
        </form>
      </Modal>

      <Modal open={modal === "delete"} onClose={() => setModal(null)} title="Delete this wallet?">
        {err && <div className="mb-3"><Alert tone="error">{err}</Alert></div>}
        <p className="text-sm text-muted">The wallet must be empty. Its split rule will be removed too. Past transactions stay in your history.</p>
        <div className="mt-4 flex gap-2"><Button variant="danger" onClick={remove} loading={busy}>Delete wallet</Button><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button></div>
      </Modal>
    </>
  );
}
