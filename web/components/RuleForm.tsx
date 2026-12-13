"use client";
import { useState } from "react";
import { koboToInput, naira, pct, toKobo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Beneficiary, Wallet } from "./types";
import { Alert, Button, Field, Input, Select, cx } from "./ui";

export type RuleDraft = { name: string; destination_type: "WALLET" | "BENEFICIARY"; destination_id: string; method: "FIXED" | "PERCENTAGE"; amount: string; priority: number };
export type RulePayload = { name: string; destination_type: string; destination_id: string; method: string; value: number; priority: number };

export function toPayload(draft: RuleDraft): RulePayload | string {
  if (!draft.name.trim()) return "Give the rule a name";
  if (!draft.destination_id) return "Choose a destination";
  let value: number | null;
  if (draft.method === "FIXED") value = toKobo(draft.amount);
  else {
    const percent = Number(draft.amount);
    value = /^\d+(\.\d{1,2})?$/.test(draft.amount) && percent > 0 && percent <= 100 ? Math.round(percent * 100) : null;  // basis points
  }
  if (!value || value <= 0) return draft.method === "FIXED" ? "Enter a valid amount" : "Enter a percentage between 0.01 and 100";
  return { name: draft.name.trim(), destination_type: draft.destination_type, destination_id: draft.destination_id, method: draft.method, value, priority: draft.priority };
}

export function draftFromRule(r: { name: string; destination_type: "WALLET" | "BENEFICIARY"; destination_id: string; method: "FIXED" | "PERCENTAGE"; value: number; priority: number }): RuleDraft {
  return { name: r.name, destination_type: r.destination_type, destination_id: r.destination_id, method: r.method,
    amount: r.method === "FIXED" ? koboToInput(r.value) : String(r.value / 100), priority: r.priority };
}

export function describe(p: { method: string; value: number }) {
  return p.method === "FIXED" ? naira(p.value) : `${pct(p.value)} of each salary`;
}

export default function RuleForm({ draft, setDraft, lockDestination, onSubmit, submitLabel, busy, error }:
  { draft: RuleDraft; setDraft: (draft: RuleDraft) => void; lockDestination?: boolean; onSubmit: () => void; submitLabel: string; busy?: boolean; error?: string | null }) {
  const { data: wallets } = useApi<{ items: Wallet[] }>("/wallets");
  const { data: benes } = useApi<{ items: Beneficiary[] }>("/beneficiaries");
  const [touched, setTouched] = useState(false);
  const payload = toPayload(draft);
  const options = draft.destination_type === "WALLET" ? wallets?.items : benes?.items;
  const set = (p: Partial<RuleDraft>) => setDraft({ ...draft, ...p });

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (typeof payload !== "string") onSubmit(); }} noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      {touched && typeof payload === "string" && <Alert tone="error">{payload}</Alert>}
      <Field label="Rule name">{(id) => <Input id={id} maxLength={80} value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Send Mum her monthly support" />}</Field>
      <fieldset disabled={lockDestination}>
        <legend className="mb-2 text-sm font-medium">Destination type</legend>
        <div className="flex gap-3">
          {(["WALLET", "BENEFICIARY"] as const).map((t) => (
            <label key={t} className={cx("flex flex-1 cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm", draft.destination_type === t ? "border-brand-500 bg-brand-50" : "border-line", lockDestination && "cursor-not-allowed opacity-70")}>
              <input type="radio" name="dtype" checked={draft.destination_type === t} onChange={() => set({ destination_type: t, destination_id: "" })} />
              {t === "WALLET" ? "Wallet (savings)" : "Beneficiary (transfer)"}
            </label>))}
        </div>
      </fieldset>
      <Field label="Destination" hint={options && options.length === 0 ? `You have no ${draft.destination_type === "WALLET" ? "wallets" : "beneficiaries"} yet.` : undefined}>
        {(id, describedBy) => <Select id={id} aria-describedby={describedBy} value={draft.destination_id} disabled={lockDestination} onChange={(e) => set({ destination_id: e.target.value })}>
          <option value="">Select…</option>
          {options?.map((o) => <option key={o.id} value={o.id} disabled={!!o.rule && o.id !== draft.destination_id}>{o.name}{o.rule && o.id !== draft.destination_id ? " (already has a rule)" : ""}</option>)}
        </Select>}</Field>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Allocation method</legend>
        <div className="flex gap-3">
          {(["FIXED", "PERCENTAGE"] as const).map((m) => (
            <label key={m} className={cx("flex flex-1 cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm", draft.method === m ? "border-brand-500 bg-brand-50" : "border-line")}>
              <input type="radio" name="method" checked={draft.method === m} onChange={() => set({ method: m, amount: "" })} />
              {m === "FIXED" ? "Fixed amount (₦)" : "Percentage (%)"}
            </label>))}
        </div>
      </fieldset>
      <Field label={draft.method === "FIXED" ? "Amount (₦)" : "Percentage of salary"} hint={draft.method === "PERCENTAGE" ? "Calculated on the full salary received, before other rules run. Fractions of a kobo are rounded down." : "Sent in full only if enough is left when this rule's turn comes; otherwise it's skipped, never partly paid."}>
        {(id, describedBy) => <Input id={id} aria-describedby={describedBy} inputMode="decimal" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} placeholder={draft.method === "FIXED" ? "100000" : "10"} />}</Field>
      <Field label="Priority" hint="1 runs first, 10 runs last. Equal priorities run in the order they were created.">
        {(id, describedBy) => <Select id={id} aria-describedby={describedBy} value={draft.priority} onChange={(e) => set({ priority: Number(e.target.value) })}>
          {Array.from({ length: 10 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}{i === 0 ? " (highest)" : i === 9 ? " (lowest)" : ""}</option>)}
        </Select>}</Field>
      <Button type="submit" loading={busy}>{submitLabel}</Button>
    </form>
  );
}
