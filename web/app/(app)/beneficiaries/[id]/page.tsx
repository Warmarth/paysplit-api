"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { BENEFICIARY_CATEGORIES } from "@/lib/constants";
import { useApi } from "@/lib/hooks";
import { dateOnly, dateTime, naira, pct, titleCase } from "@/lib/format";
import BankAccountFields from "@/components/BankAccountFields";
import type { Beneficiary } from "@/components/types";
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, LinkButton, Modal, Money, PageHeader, Select, Spinner } from "@/components/ui";

type Detail = Beneficiary & { transfers: { id: string; reference: string; status: string; amount_minor: number; failure_reason: string | null; created_at: string }[] };

export default function BeneficiaryDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: b, error, mutate } = useApi<Detail>(`/beneficiaries/${id}`);
  const [modal, setModal] = useState<"edit" | "delete" | null>(null);
  const [f, setF] = useState({ name: "", category: "", narration: "", bank_code: "", account_number: "" });
  const [changeBank, setChangeBank] = useState(false);
  const [resolved, setResolved] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!b) return <Spinner />;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (changeBank && !resolved) return setErr("Enter new bank details we can verify");
    setBusy(true); setErr(null);
    try {
      await api(`/beneficiaries/${id}`, { method: "PATCH", json: { name: f.name, category: f.category, narration: f.narration || null,
        ...(changeBank ? { bank_code: f.bank_code, account_number: f.account_number } : {}) } });
      setModal(null); mutate();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save"); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setErr(null);
    try { await api(`/beneficiaries/${id}`, { method: "DELETE" }); router.replace("/destinations?tab=beneficiaries"); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't remove"); setBusy(false); }
  }

  return (
    <>
      <PageHeader title={b.name} subtitle={titleCase(b.category)} back={{ href: "/destinations?tab=beneficiaries", label: "Destinations" }}
        action={<Button variant="secondary" onClick={() => { setF({ name: b.name, category: b.category, narration: b.narration || "", bank_code: "", account_number: "" }); setChangeBank(false); setErr(null); setModal("edit"); }}>Edit</Button>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Payment details">
          <dl className="space-y-3 text-sm">
            {[["Bank", b.bank_name], ["Account number", b.account_number_masked], ["Account name", b.account_name || "—"], ["Narration", b.narration || "—"], ["Added", dateOnly(b.created_at)]].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>))}
          </dl>
          {!b.payout_ready && <div className="mt-4"><Alert tone="warn">Payout details need re-checking. Edit the bank details to fix this.</Alert></div>}
        </Card>
        <Card title="Split rule">
          {b.rule ? (<div className="space-y-3"><p className="font-medium">{b.rule.name} <Badge status={b.rule.status} /></p>
            <p className="text-sm text-muted">{b.rule.method === "FIXED" ? naira(b.rule.value) : `${pct(b.rule.value)} of salary`} · Priority {b.rule.priority}</p>
            <LinkButton href={`/rules/${b.rule.id}`} variant="secondary">Reconfigure rule</LinkButton></div>)
            : <Empty title="No rule yet" body="Create a rule to pay this beneficiary from every salary." action={<LinkButton href={`/rules/new?destination_type=BENEFICIARY&destination_id=${b.id}`}>Create split rule</LinkButton>} />}
        </Card>
      </div>
      <Card className="mt-4" title="Transfers" action={<Link href={`/transactions?beneficiary_id=${b.id}`} className="text-sm text-brand-700 hover:underline">Full history</Link>}>
        {b.transfers.length === 0 ? <Empty title="No transfers yet" body="Transfers to this beneficiary will appear here with their status." /> : (
          <ul className="divide-y divide-line">{b.transfers.map((t) => (
            <li key={t.id}><Link href={`/transactions/${t.id}`} className="flex items-center justify-between gap-2 py-3 text-sm">
              <span><span className="font-medium">{t.reference}</span><span className="block text-xs text-muted">{dateTime(t.created_at)}{t.failure_reason ? ` · ${t.failure_reason}` : ""}</span></span>
              <span className="flex items-center gap-3"><Money minor={t.amount_minor} className="font-semibold" /><Badge status={t.status} /></span>
            </Link></li>))}</ul>)}
      </Card>
      <div className="mt-6"><Button variant="danger" onClick={() => { setErr(null); setModal("delete"); }}>Remove beneficiary</Button></div>

      <Modal open={modal === "edit"} onClose={() => setModal(null)} title="Edit beneficiary">
        <form className="space-y-4" onSubmit={save}>
          {err && <Alert tone="error">{err}</Alert>}
          <Field label="Name">{(fid) => <Input id={fid} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />}</Field>
          <Field label="Category">{(fid) => <Select id={fid} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{BENEFICIARY_CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select>}</Field>
          <Field label="Narration">{(fid) => <Input id={fid} value={f.narration} onChange={(e) => setF({ ...f, narration: e.target.value })} />}</Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={changeBank} onChange={(e) => setChangeBank(e.target.checked)} /> Change bank details (we&apos;ll verify them again)</label>
          {changeBank && <BankAccountFields bank={f.bank_code} number={f.account_number} onChange={(bank_code, account_number, name) => { setF((p) => ({ ...p, bank_code, account_number })); setResolved(name); }} />}
          <Button type="submit" loading={busy}>Save changes</Button>
        </form>
      </Modal>
      <Modal open={modal === "delete"} onClose={() => setModal(null)} title="Remove this beneficiary?">
        {err && <div className="mb-3"><Alert tone="error">{err}</Alert></div>}
        <p className="text-sm text-muted">Their split rule will be removed too. Past transfers stay in your history.</p>
        <div className="mt-4 flex gap-2"><Button variant="danger" onClick={remove} loading={busy}>Remove</Button><Button variant="secondary" onClick={() => setModal(null)}>Cancel</Button></div>
      </Modal>
    </>
  );
}
