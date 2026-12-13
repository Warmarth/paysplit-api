"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { BENEFICIARY_CATEGORIES } from "@/lib/constants";
import { titleCase } from "@/lib/format";
import BankAccountFields from "@/components/BankAccountFields";
import type { Beneficiary } from "@/components/types";
import { Alert, Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";

export default function NewBeneficiary() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", category: "FAMILY", bank_code: "", account_number: "", narration: "" });
  const [resolved, setResolved] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "rule" | null>(null);

  async function submit(next: "save" | "rule") {
    if (!f.name.trim()) return setErr("Enter the beneficiary's name");
    if (!resolved) return setErr("Enter a bank and account number we can verify");
    setBusy(next); setErr(null);
    try {
      const beneficiary = await api<Beneficiary>("/beneficiaries", { method: "POST", json: { ...f, narration: f.narration || null, account_name: resolved } });
      router.push(next === "rule" ? `/rules/new?destination_type=BENEFICIARY&destination_id=${beneficiary.id}` : `/beneficiaries/${beneficiary.id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save"); setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Add beneficiary" subtitle="Saving a beneficiary doesn't send any money." back={{ href: "/destinations?tab=beneficiaries", label: "Destinations" }} />
      <Card>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit("save"); }}>
          {err && <Alert tone="error">{err}</Alert>}
          <Field label="Beneficiary name" hint="What you call them, e.g. Mum">{(id, d) => <Input id={id} aria-describedby={d} required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
          <Field label="Category">{(id) => <Select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{BENEFICIARY_CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select>}</Field>
          <BankAccountFields bank={f.bank_code} number={f.account_number} onChange={(bank_code, account_number, name) => { setF((p) => ({ ...p, bank_code, account_number })); setResolved(name); }} />
          <Field label="Narration (optional)" hint="Shown on their bank statement">{(id, d) => <Input id={id} aria-describedby={d} maxLength={100} value={f.narration} onChange={(e) => setF({ ...f, narration: e.target.value })} />}</Field>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" variant="secondary" loading={busy === "save"} disabled={!!busy || !resolved}>Save beneficiary</Button>
            <Button type="button" loading={busy === "rule"} disabled={!!busy || !resolved} onClick={() => submit("rule")}>Save and create split rule</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
