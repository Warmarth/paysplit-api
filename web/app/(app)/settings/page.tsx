"use client";
import { useEffect, useState } from "react";
import { api, download } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { dateOnly } from "@/lib/format";
import { Alert, Badge, Button, Card, CopyButton, Field, Input, LinkButton, PageHeader, Select, Spinner } from "@/components/ui";

type Profile = { email: string; first_name: string; last_name: string; country: string | null; phone: string | null; expected_salary_day: number | null;
  next_expected_salary_date: string | null; expected_salary_note: string; kyc: { status: string } };
type Prefs = { preferences: Record<string, boolean>; mandatory: string[] };
const PREF_LABELS: Record<string, string> = { salary_received: "Salary received", split_results: "Split results", receipts: "Transfer receipts", monthly_summary: "Monthly split summary", reminders: "Upcoming salary reminders" };

export default function Settings() {
  const { data: p, mutate } = useApi<Profile>("/profile");
  const { data: dash } = useApi<{ salary_account: { bank_name: string; account_number: string; account_name: string } | null }>("/dashboard");
  const { data: prefs, mutate: mutPrefs } = useApi<Prefs>("/settings/notifications");
  const [phone, setPhone] = useState("");
  const [day, setDay] = useState("");
  const [pw, setPw] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const [msg, setMsg] = useState<Record<string, { tone: "success" | "error"; text: string } | undefined>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => { if (p) { setPhone(p.phone || ""); setDay(p.expected_salary_day ? String(p.expected_salary_day) : ""); } }, [p]);
  if (!p) return <Spinner />;

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key); setMsg((m) => ({ ...m, [key]: undefined }));
    try { await fn(); setMsg((m) => ({ ...m, [key]: { tone: "success", text: ok } })); }
    catch (e) { setMsg((m) => ({ ...m, [key]: { tone: "error", text: e instanceof Error ? e.message : "Failed" } })); }
    finally { setBusy(null); }
  }
  const Msg = ({ k }: { k: string }) => (msg[k] ? <div className="mb-3"><Alert tone={msg[k]!.tone}>{msg[k]!.text}</Alert></div> : null);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" />
      <Card title="Profile">
        <Msg k="profile" />
        <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Name</dt><dd className="font-medium">{p.first_name} {p.last_name}</dd></div>
          <div><dt className="text-muted">Email</dt><dd className="font-medium">{p.email}</dd></div>
          <div><dt className="text-muted">Country</dt><dd className="font-medium">{p.country || "Not set"}</dd></div>
          <div><dt className="text-muted">Verification</dt><dd><Badge status={p.kyc.status} /> {p.kyc.status !== "APPROVED" && <LinkButton variant="ghost" href="/onboarding">Continue</LinkButton>}</dd></div>
        </dl>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run("profile", async () => { await api("/profile", { method: "PATCH", json: { phone, expected_salary_day: day ? Number(day) : null } }); await mutate(); }, "Profile saved"); }}>
          <Field label="Phone number">{(id) => <Input id={id} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
          <Field label="Expected salary day" hint={p.next_expected_salary_date ? `Next expected: ${dateOnly(p.next_expected_salary_date)}. ${p.expected_salary_note}` : p.expected_salary_note}>
            {(id, d) => <Select id={id} aria-describedby={d} value={day} onChange={(e) => setDay(e.target.value)}><option value="">Not set</option>{Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</Select>}</Field>
          <div><Button type="submit" loading={busy === "profile"}>Save profile</Button></div>
        </form>
      </Card>

      <Card title="Salary account">
        {dash?.salary_account ? (
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">Bank</dt><dd className="font-medium">{dash.salary_account.bank_name}</dd></div>
            <div><dt className="text-muted">Account number</dt><dd className="flex items-center font-medium tabular">{dash.salary_account.account_number}<CopyButton value={dash.salary_account.account_number} /></dd></div>
            <div><dt className="text-muted">Account name</dt><dd className="font-medium">{dash.salary_account.account_name}</dd></div>
          </dl>) : <p className="text-sm text-muted">Your dedicated salary account is created after identity verification.</p>}
      </Card>

      <Card title="Notifications">
        <Msg k="prefs" />
        {prefs && <form onSubmit={(e) => { e.preventDefault(); run("prefs", async () => { await api("/settings/notifications", { method: "PUT", json: prefs.preferences }); await mutPrefs(); }, "Preferences saved"); }}>
          <fieldset className="space-y-3"><legend className="mb-2 text-sm text-muted">Optional emails (you&apos;ll always see these in the app)</legend>
            {Object.entries(prefs.preferences).map(([k, v]) => (
              <label key={k} className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={v}
                onChange={(e) => mutPrefs({ ...prefs, preferences: { ...prefs.preferences, [k]: e.target.checked } }, { revalidate: false })} />{PREF_LABELS[k] || k}</label>))}
          </fieldset>
          <p className="mt-3 text-xs text-muted">Always sent: {prefs.mandatory.join(", ")}.</p>
          <Button className="mt-4" type="submit" loading={busy === "prefs"}>Save preferences</Button>
        </form>}
      </Card>

      <Card title="Security">
        <Msg k="pw" />
        <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); run("pw", async () => { await api("/auth/change-password", { method: "POST", json: pw }); setPw({ current_password: "", new_password: "", confirm_password: "" }); }, "Password changed"); }}>
          <Field label="Current password">{(id) => <Input id={id} type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} required />}</Field>
          <Field label="New password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} required />}</Field>
          <Field label="Confirm new password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.confirm_password} onChange={(e) => setPw({ ...pw, confirm_password: e.target.value })} required />}</Field>
          <div><Button type="submit" loading={busy === "pw"}>Change password</Button></div>
        </form>
      </Card>

      <Card title="Your data">
        <p className="mb-3 text-sm text-muted">Download a copy of everything PaySplit holds about you. Bank numbers are masked, and we never store your full BVN/NIN or your selfie.</p>
        <Button variant="secondary" onClick={() => download("/profile/export")}>Export my data (JSON)</Button>
      </Card>
    </div>
  );
}
