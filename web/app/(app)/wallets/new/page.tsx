"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { toKobo } from "@/lib/format";
import { Alert, Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import type { Wallet } from "@/components/types";

import { WALLET_CATEGORIES } from "@/lib/constants";

export default function NewWallet() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", category: "SAVINGS", target: "", description: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "rule" | null>(null);
  const targetKobo = f.target ? toKobo(f.target) : null;
  const targetErr = f.target && (!targetKobo || targetKobo <= 0) ? "Enter a valid amount, e.g. 250000" : null;

  async function submit(next: "save" | "rule") {
    if (!f.name.trim()) return setErr("Give your wallet a name");
    if (targetErr) return;
    setBusy(next); setErr(null);
    try {
      const wallet = await api<Wallet>("/wallets", { method: "POST", json: { name: f.name, category: f.category, target_minor: targetKobo || null, description: f.description || null } });
      router.push(next === "rule" ? `/rules/new?destination_type=WALLET&destination_id=${wallet.id}` : `/wallets/${wallet.id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't create wallet"); setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="New wallet" back={{ href: "/destinations?tab=wallets", label: "Destinations" }} />
      <Card>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit("save"); }}>
          {err && <Alert tone="error">{err}</Alert>}
          <Field label="Wallet name">{(id) => <Input id={id} required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. House rent" />}</Field>
          <Field label="Category">{(id) => <Select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {WALLET_CATEGORIES.map((c) => <option key={c} value={c}>{c[0] + c.slice(1).toLowerCase()}</option>)}</Select>}</Field>
          <Field label="Target amount (optional)" error={targetErr} hint="Just for tracking progress. It doesn't lock your money.">
            {(id, d) => <Input id={id} aria-describedby={d} inputMode="decimal" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} placeholder="₦0.00" aria-invalid={!!targetErr} />}</Field>
          <Field label="Description (optional)">{(id) => <Input id={id} maxLength={280} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" variant="secondary" loading={busy === "save"} disabled={!!busy}>Save wallet</Button>
            <Button type="button" loading={busy === "rule"} disabled={!!busy} onClick={() => submit("rule")}>Save and create split rule</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
