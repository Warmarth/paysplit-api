"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import RuleForm, { describe, RuleDraft, RulePayload, toPayload } from "@/components/RuleForm";
import type { Rule } from "@/components/types";
import { Alert, Button, Card, PageHeader } from "@/components/ui";

function NewRule() {
  const router = useRouter();
  const q = useSearchParams();
  const preType = q.get("destination_type") as "WALLET" | "BENEFICIARY" | null;
  const preId = q.get("destination_id");
  const { data: kyc } = useApi<{ can_disburse: boolean }>("/kyc");
  const [draft, setDraft] = useState<RuleDraft>({ name: "", destination_type: preType || "WALLET", destination_id: preId || "", method: "FIXED", amount: "", priority: 1 });
  const [review, setReview] = useState<RulePayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // If the preselected destination already has a rule, send the user to reconfigure it (one rule per destination).
  useEffect(() => {
    if (!preType || !preId) return;
    api<{ rule: { id: string } | null }>(`/${preType === "WALLET" ? "wallets" : "beneficiaries"}/${preId}`)
      .then((d) => { if (d.rule) router.replace(`/rules/${d.rule.id}?existing=1`); }).catch(() => {});
  }, [preType, preId, router]);

  async function save(activate: boolean) {
    if (!review) return;
    setBusy(activate ? "activate" : "draft"); setErr(null);
    try {
      const rule = await api<Rule>("/rules", { method: "POST", json: { ...review, activate } });
      router.push(`/rules/${rule.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "RULE_EXISTS") { const rid = (e.detail as { rule_id?: string })?.rule_id; if (rid) return router.replace(`/rules/${rid}?existing=1`); }
      setErr(e instanceof Error ? e.message : "Couldn't save the rule"); setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={review ? "Review your rule" : "New split rule"} back={{ href: "/rules", label: "Split rules" }} />
      <Card>
        {!review ? (
          <RuleForm draft={draft} setDraft={setDraft} lockDestination={!!preId} submitLabel="Review rule" onSubmit={() => { const payload = toPayload(draft); if (typeof payload !== "string") setReview(payload); }} />
        ) : (
          <div className="space-y-4">
            {err && <Alert tone="error">{err}</Alert>}
            <ReviewList p={review} />
            {kyc && !kyc.can_disburse && <Alert tone="warn">You can save this as a draft now. Activation unlocks once your identity is verified.</Alert>}
            <p className="text-sm text-muted">Saving never moves money. An active rule runs on your next confirmed salary.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => save(true)} loading={busy === "activate"} disabled={!!busy || (kyc && !kyc.can_disburse)}>Confirm and activate</Button>
              <Button variant="secondary" onClick={() => save(false)} loading={busy === "draft"} disabled={!!busy}>Save as draft</Button>
              <Button variant="ghost" onClick={() => setReview(null)} disabled={!!busy}>Edit</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function ReviewList({ p }: { p: RulePayload }) {
  const { data: dest } = useApi<{ name: string; category: string }>(`/${p.destination_type === "WALLET" ? "wallets" : "beneficiaries"}/${p.destination_id}`);
  return (
    <dl className="divide-y divide-line rounded-xl border border-line text-sm">
      {[["Rule name", p.name], ["Destination", `${dest?.name || "…"} (${p.destination_type === "WALLET" ? "wallet" : "beneficiary"})`], ["Category", dest?.category?.toLowerCase() || "—"],
        ["Allocation", describe(p)], ["Priority", String(p.priority)]].map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium capitalize-first">{v}</dd></div>))}
    </dl>
  );
}

export default function Page() {
  return <Suspense><NewRule /></Suspense>;
}
