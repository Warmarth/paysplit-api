"use client";
import { CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Alert, Field, Input, Select } from "./ui";

/** Bank + account number with live account-name lookup through the payment provider. */
export default function BankAccountFields({ bank, number, onChange }: { bank: string; number: string; onChange: (bank: string, number: string, name: string | null) => void }) {
  const { data: banks, error } = useApi<{ banks: { code: string; name: string }[] }>("/banks", { revalidateOnFocus: false });
  const [name, setName] = useState<string | null>(null);
  const [lookup, setLookup] = useState<"idle" | "busy" | "error">("idle");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setName(null); setMsg(null);
    if (!bank || number.length !== 10) { setLookup("idle"); return; }
    let live = true;
    setLookup("busy");
    const t = setTimeout(async () => {
      try {
        const r = await api<{ account_name: string }>(`/banks/resolve?bank_code=${encodeURIComponent(bank)}&account_number=${number}`);
        if (live) { setName(r.account_name); setLookup("idle"); onChange(bank, number, r.account_name); }
      } catch (e) { if (live) { setLookup("error"); setMsg(e instanceof Error ? e.message : "Lookup failed"); onChange(bank, number, null); } }
    }, 400);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bank, number]);

  return (
    <div className="space-y-4">
      {error && <Alert tone="warn">We couldn&apos;t load the bank list. Refresh to try again.</Alert>}
      <Field label="Bank">{(id) => (
        <Select id={id} required value={bank} onChange={(e) => onChange(e.target.value, number, null)} disabled={!banks}>
          <option value="">{banks ? "Select a bank" : "Loading banks…"}</option>
          {banks?.banks.map((b) => <option key={b.code + b.name} value={b.code}>{b.name}</option>)}
        </Select>)}</Field>
      <Field label="Account number" hint="10 digits (NUBAN)">{(id, d) => (
        <Input id={id} aria-describedby={d} inputMode="numeric" maxLength={10} required value={number} onChange={(e) => onChange(bank, e.target.value.replace(/\D/g, ""), null)} />)}</Field>
      <div aria-live="polite" className="min-h-6 text-sm">
        {lookup === "busy" && <span className="text-muted">Checking account…</span>}
        {name && <span className="flex items-center gap-1.5 font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden /> {name}</span>}
        {lookup === "error" && <span className="text-red-700">{msg}</span>}
      </div>
    </div>
  );
}
