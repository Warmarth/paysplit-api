"use client";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { toKobo } from "@/lib/format";
import { describe } from "./RuleForm";
import { Alert, Button, Field, Input, Modal, Spinner } from "./ui";

type UserDetail = { user: { first_name: string; last_name: string; email: string }; salary_account: { bank_name: string; account_number: string } | null;
  rules: { name: string; method: string; value: number; priority: number; status: string; destination_name: string; deleted_at: string | null }[] };

export default function PayinModal({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const { data } = useApi<UserDetail>(userId ? `/admin/users/${userId}` : null);
  const [amount, setAmount] = useState("");
  const [res, setRes] = useState<{ id: string; authorization_url: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const kobo = toKobo(amount);
  const active = data?.rules.filter((r) => r.status === "ACTIVE" && !r.deleted_at) || [];

  async function start() {
    setBusy(true); setErr(null);
    try { setRes(await api("/admin/payins", { method: "POST", json: { user_id: userId, amount_minor: kobo } })); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't start pay-in"); } finally { setBusy(false); }
  }

  return (
    <Modal open={!!userId} onClose={() => { setRes(null); setAmount(""); onClose(); }} title="Test salary pay-in">
      {!data ? <Spinner /> : res ? (
        <div className="space-y-4">
          <Alert tone="info" title="Pay-in created">Complete the payment on Paystack&apos;s test checkout (use a Paystack test card). The salary is credited and split only when Paystack confirms it by webhook.</Alert>
          <div className="flex flex-wrap gap-2">
            <a href={res.authorization_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-600">Open Paystack checkout <ExternalLink className="h-4 w-4" aria-hidden /></a>
            <a href={`/admin/payins/${res.id}`} className="inline-flex items-center rounded-lg border border-line px-4 py-2.5 text-sm font-medium">Track this run</a>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {err && <Alert tone="error">{err}</Alert>}
          <dl className="rounded-xl border border-line p-4 text-sm">
            <div className="flex justify-between"><dt className="text-muted">User</dt><dd className="font-medium">{data.user.first_name} {data.user.last_name}</dd></div>
            <div className="mt-2 flex justify-between"><dt className="text-muted">Salary account</dt><dd className="font-medium">{data.salary_account?.bank_name} · {data.salary_account?.account_number}</dd></div>
          </dl>
          <div><p className="mb-2 text-sm font-medium">Active split rules</p>
            {active.length === 0 ? <p className="text-sm text-muted">No active rules: the salary will be credited but nothing split.</p> : (
              <ol className="space-y-1 text-sm">{active.map((r) => <li key={r.name} className="flex justify-between rounded-lg bg-canvas px-3 py-2"><span>{r.priority}. {r.name} → {r.destination_name}</span><span className="font-medium">{describe(r)}</span></li>)}</ol>)}
          </div>
          <Field label="Salary amount (₦)" hint="Test mode only. No real money moves.">{(id, d) => <Input id={id} aria-describedby={d} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="600000" />}</Field>
          <Button onClick={start} loading={busy} disabled={!kobo || kobo < 10000}>Start Paystack pay-in</Button>
        </div>
      )}
    </Modal>
  );
}
