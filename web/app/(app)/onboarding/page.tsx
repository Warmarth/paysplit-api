"use client";
import Link from "next/link";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import SelfieCapture from "@/components/SelfieCapture";
import { Alert, Button, Card, CopyButton, Field, Input, LinkButton, PageHeader, Select, Spinner, cx } from "@/components/ui";

type Profile = { country: string | null; phone: string | null; expected_salary_day: number | null; kyc: { status: string }; can_disburse: boolean };
type Kyc = { status: string; identity: string; liveness: string; requirements: { identity: string[] } };
type Dash = { salary_account: { bank_name: string; account_number: string; account_name: string } | null };

const COUNTRIES = [["NG", "Nigeria"], ["GH", "Ghana"], ["KE", "Kenya"], ["ZA", "South Africa"], ["GB", "United Kingdom"], ["US", "United States"]];
const REASONS: Record<string, string> = {
  SELFIE_MISMATCH: "Your selfie didn't match the photo on your ID record. Retake it in good light, facing the camera.",
  NAME_MISMATCH: "The name on your account doesn't match the name on your ID record.",
  LIVENESS_FAILED: "We couldn't confirm a live photo. Use your camera rather than a photo of a photo.",
  FACE_NOT_CLEAR: "We couldn't see exactly one clear face. Make sure only you are in the frame.",
  ID_OR_PHOTO_REJECTED: "We couldn't verify that BVN/NIN with this photo. Check the number and try again.",
};

const STEP_HELP = [
  "We'll use your number for verification and messages about your account.",
  "We check your BVN or NIN and a live selfie. We never store your full number or your photo.",
  "Your dedicated account for salary. Share it with your employer or payroll.",
];

function Steps({ step }: { step: number }) {
  const labels = ["Profile Basics", "Identity & Liveness", "Salary Account"];
  return (
    <aside className="flex flex-col items-center rounded-3xl bg-gradient-to-b from-brand-50 to-white p-8 text-center">
      <svg aria-hidden viewBox="0 0 64 80" className="mb-8 h-20 w-16"><rect x="8" y="4" width="52" height="68" rx="6" fill="#e5e7eb" /><rect x="2" y="10" width="52" height="68" rx="6" fill="#f3f4f6" stroke="#d1d5db" /><circle cx="28" cy="34" r="8" fill="#9ca3af" /><rect x="16" y="46" width="24" height="10" rx="5" fill="#9ca3af" /><rect x="12" y="60" width="32" height="3" rx="1.5" fill="#9ca3af" /><rect x="12" y="66" width="32" height="3" rx="1.5" fill="#9ca3af" /></svg>
      <ol className="space-y-5" aria-label="Onboarding progress">
        {labels.map((l, i) => (
          <li key={l} aria-current={i === step ? "step" : undefined} className="flex flex-col items-center gap-1.5">
            <span aria-hidden className={cx("grid h-5 w-5 place-items-center rounded-full text-[11px]", i < step ? "bg-brand-500 text-white" : i === step ? "bg-brand-500 text-white" : "border border-slate-400 text-slate-400")}>✓</span>
            <span className={cx("text-lg", i === step ? "text-brand-700" : i < step ? "text-ink" : "text-muted")}>{i < step && <span className="sr-only">Completed: </span>}{l}</span>
          </li>))}
      </ol>
      <p className="mt-10 max-w-[260px] text-sm">{STEP_HELP[step]}</p>
    </aside>
  );
}

export default function Onboarding() {
  const { data: profile, mutate: refreshProfile, isLoading } = useApi<Profile>("/profile");
  const { data: kyc, mutate: refreshKyc } = useApi<Kyc>("/kyc");
  const { data: dash, mutate: refreshDash } = useApi<Dash>("/dashboard");
  const [f, setF] = useState({ country: "NG", phone: "", expected_salary_day: "" });
  const [idType, setIdType] = useState<"BVN" | "NIN">("BVN");
  const [idNumber, setIdNumber] = useState("");
  const [selfie, setSelfie] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [editProfile, setEditProfile] = useState(false);

  useEffect(() => {
    if (profile) setF({ country: profile.country || "NG", phone: profile.phone || "", expected_salary_day: profile.expected_salary_day ? String(profile.expected_salary_day) : "" });
  }, [profile]);

  if (isLoading || !profile) return <Spinner />;
  const profileDone = !!(profile.country && profile.phone) && !editProfile;
  const approved = profile.kyc.status === "APPROVED";
  const step = !profileDone ? 0 : !approved ? 1 : 2;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await api("/profile", { method: "PATCH", json: { country: f.country, phone: f.phone, ...(f.expected_salary_day ? { expected_salary_day: Number(f.expected_salary_day) } : {}) } });
      await refreshProfile(); setEditProfile(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save"); } finally { setBusy(false); }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!selfie) return setErr("Take a selfie first.");
    setBusy(true); setErr(null); setReasons([]);
    try {
      const result = await api<{ status: string; reasons: string[] }>("/kyc/verify", { method: "POST", json: { id_type: idType, id_number: idNumber, selfie_image: selfie } });
      setReasons(result.reasons || []);
      if (result.status !== "APPROVED") setSelfie(null);
      await Promise.all([refreshProfile(), refreshKyc(), refreshDash()]);
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 503 ? "Verification is temporarily unavailable. Nothing was saved, so you can try again in a moment." : e instanceof Error ? e.message : "Verification failed");
    } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Complete KYC" subtitle="Three quick steps to start splitting your salary. You can explore PaySplit while you finish." />
      <div className="grid gap-4 rounded-[28px] border border-line bg-white p-3 lg:grid-cols-[380px_1fr]">
      <Steps step={step} />
      <div className="rounded-3xl border border-line bg-slate-50 p-2">
      <div className="flex justify-between px-4 py-2 text-sm"><a href="/dashboard" className="text-muted hover:text-ink">‹ Dashboard</a>{step < 2 && <a href="/dashboard" className="text-brand-700">Skip for now ›</a>}</div>
      <div className="rounded-2xl border border-line bg-white p-6 sm:p-10 [&>section]:border-0 [&>section]:p-0">
      {err && <div className="mb-4"><Alert tone="error">{err}</Alert></div>}

      {step === 0 && (
        <Card title="Profile Basics">
          <form onSubmit={saveProfile} className="space-y-4">
            <Field label="Country">{(id) => (
              <Select id={id} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} disabled={profile.kyc.status !== "NOT_STARTED"}>
                {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
              </Select>)}</Field>
            <Field label="Phone number" hint={f.country === "NG" ? "e.g. 0803 123 4567" : "International format, e.g. +447700900123"}>
              {(id, d) => <Input id={id} aria-describedby={d} type="tel" autoComplete="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
            <Field label="Expected salary day (optional)" hint="The day of the month your salary usually arrives. It's only an estimate: splits run when salary actually lands.">
              {(id, d) => <Select id={id} aria-describedby={d} value={f.expected_salary_day} onChange={(e) => setF({ ...f, expected_salary_day: e.target.value })}>
                <option value="">Not set</option>
                {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </Select>}</Field>
            <Button type="submit" loading={busy}>Save and continue</Button>
          </form>
        </Card>
      )}

      {step === 1 && (
        f.country !== "NG" && profile.country !== "NG" ? (
          <Alert tone="warn" title="Not available in your country yet">Identity verification currently supports Nigeria (BVN or NIN). You can still set up wallets, beneficiaries and draft rules.</Alert>
        ) : (
          <Card title={<span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-brand-700" aria-hidden /> Verify your identity</span>}>
            {kyc && kyc.status !== "NOT_STARTED" && kyc.status !== "APPROVED" && (
              <div className="mb-4"><Alert tone="warn" title="We couldn't verify you yet">
                {reasons.length ? <ul className="list-disc pl-5">{reasons.map((r) => <li key={r}>{REASONS[r] || r}</li>)}</ul> : "Please check your details and try again."}
              </Alert></div>
            )}
            <p className="mb-4 text-sm text-muted">We check your BVN or NIN and a live selfie with our verification partner. We never store your full number or your photo.</p>
            <form onSubmit={verify} className="space-y-5">
              <fieldset>
                <legend className="mb-2 text-sm font-medium">ID type</legend>
                <div className="flex gap-3">
                  {(["BVN", "NIN"] as const).map((t) => (
                    <label key={t} className={cx("flex flex-1 cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm", idType === t ? "border-brand-500 bg-brand-50" : "border-line")}>
                      <input type="radio" name="idtype" value={t} checked={idType === t} onChange={() => { setIdType(t); setIdNumber(""); }} /> {t}
                    </label>))}
                </div>
              </fieldset>
              <Field label={idType === "BVN" ? "Bank Verification Number" : "National Identification Number"} hint={idNumber.length === 11 ? "11 digits ✓" : `${idNumber.length} of 11 digits entered`}>
                {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" autoComplete="off" maxLength={11} value={idNumber} onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ""))} required />}</Field>
              <div><p className="mb-2 text-sm font-medium">Liveness selfie</p><SelfieCapture value={selfie} onChange={setSelfie} /></div>
              <div className="flex gap-2">
                <Button type="submit" loading={busy} disabled={idNumber.length !== 11 || !selfie}>Verify identity</Button>
                <Button type="button" variant="ghost" onClick={() => setEditProfile(true)}>Edit profile</Button>
              </div>
            </form>
          </Card>
        )
      )}

      {step === 2 && (
        <Card>
          <div className="flex flex-col items-center gap-3 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-600" aria-hidden />
            <h2 className="text-xl font-semibold">You&apos;re verified</h2>
            {dash?.salary_account ? (
              <>
                <p className="text-sm text-muted">Give these details to your employer or payroll team. Salary paid here is split automatically.</p>
                <div className="w-full max-w-sm rounded-xl border border-line bg-canvas p-4 text-left">
                  <p className="text-xs text-muted">Bank</p><p className="font-medium">{dash.salary_account.bank_name}</p>
                  <p className="mt-2 text-xs text-muted">Account number</p>
                  <div className="flex items-center justify-between"><p className="text-lg font-semibold tabular">{dash.salary_account.account_number}</p><CopyButton value={dash.salary_account.account_number} /></div>
                  <p className="mt-2 text-xs text-muted">Account name</p><p className="font-medium">{dash.salary_account.account_name}</p>
                </div>
              </>
            ) : (
              <div className="w-full max-w-sm space-y-3">
                <Alert tone="warn" title="Salary account not ready yet">Your identity is verified, but our banking partner couldn&apos;t create your salary account just now. You can try again; nothing is lost.</Alert>
                <Button loading={busy} onClick={async () => { setBusy(true); setErr(null); try { await api("/kyc/salary-account", { method: "POST" }); await refreshDash(); } catch (e) { setErr(e instanceof Error ? e.message : "Still unavailable"); } finally { setBusy(false); } }}>Set up salary account</Button>
              </div>
            )}
            <div className="mt-2 flex gap-2">
              <LinkButton href="/wallets/new">Create a wallet</LinkButton>
              <LinkButton href="/dashboard" variant="secondary">Go to dashboard</LinkButton>
            </div>
            <Link href="/beneficiaries/new" className="text-sm text-brand-700 hover:underline">or add a beneficiary</Link>
          </div>
        </Card>
      )}
      </div>
      </div>
      </div>
    </div>
  );
}
