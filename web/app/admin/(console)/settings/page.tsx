"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Me, useApi } from "@/lib/hooks";
import { Alert, Button, Card, Field, Input, PageHeader, Spinner } from "@/components/ui";

export default function AdminSettings() {
  const { data: me, mutate } = useApi<Me>("/auth/me");
  const [f, setF] = useState({ first_name: "", last_name: "", phone: "" });
  const [pw, setPw] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const [msg, setMsg] = useState<{ k: string; tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (me) setF({ first_name: me.first_name, last_name: me.last_name, phone: me.phone || "" }); }, [me]);
  if (!me) return <Spinner />;
  async function run(k: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(k); setMsg(null);
    try { await fn(); setMsg({ k, tone: "success", text: ok }); } catch (e) { setMsg({ k, tone: "error", text: e instanceof Error ? e.message : "Failed" }); } finally { setBusy(null); }
  }
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Admin settings" subtitle={me.email} />
      <Card title="Profile">
        {msg?.k === "p" && <div className="mb-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run("p", async () => { await api("/admin/profile", { method: "PATCH", json: { ...f, phone: f.phone || null } }); await mutate(); }, "Profile saved"); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">{(id) => <Input id={id} value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} required />}</Field>
            <Field label="Last name">{(id) => <Input id={id} value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} required />}</Field>
          </div>
          <Field label="Phone number">{(id) => <Input id={id} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
          <Button type="submit" loading={busy === "p"}>Save</Button>
        </form>
      </Card>
      <Card title="Change password">
        {msg?.k === "pw" && <div className="mb-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run("pw", async () => { await api("/auth/change-password", { method: "POST", json: pw }); setPw({ current_password: "", new_password: "", confirm_password: "" }); }, "Password changed"); }}>
          <Field label="Current password">{(id) => <Input id={id} type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} required />}</Field>
          <Field label="New password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} required />}</Field>
          <Field label="Confirm new password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.confirm_password} onChange={(e) => setPw({ ...pw, confirm_password: e.target.value })} required />}</Field>
          <Button type="submit" loading={busy === "pw"}>Change password</Button>
        </form>
      </Card>
    </div>
  );
}
