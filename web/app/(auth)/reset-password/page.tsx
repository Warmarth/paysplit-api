"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/lib/api";
import { Alert, Button, Field, Input } from "@/components/ui";

function Reset() {
  const router = useRouter();
  const params = useSearchParams();
  const [f, setF] = useState({ email: params.get("email") || "", code: "", new_password: "", confirm_password: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/auth/reset-password", { method: "POST", json: f });
      router.replace("/login");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Reset failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1 className="text-center text-2xl font-normal">Choose a new password</h1>
      <p className="mb-6 mt-1 text-center text-sm text-muted">If an account exists for that email, a code has been sent. It expires in 15 minutes.</p>
      <form onSubmit={submit} className="space-y-4">
        {err && <Alert tone="error">{err}</Alert>}
        <Field label="Email address">{(id) => <Input id={id} type="email" value={f.email} onChange={set("email")} required />}</Field>
        <Field label="Reset code">{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={f.code} onChange={set("code")} required />}</Field>
        <Field label="New password" hint="At least 10 characters with an uppercase letter, a lowercase letter and a number.">{(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="new-password" value={f.new_password} onChange={set("new_password")} required />}</Field>
        <Field label="Confirm new password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={f.confirm_password} onChange={set("confirm_password")} required />}</Field>
        <Button type="submit" loading={busy} className="w-full">Update password</Button>
      </form>
    </>
  );
}

export default function Page() {
  return <Suspense><Reset /></Suspense>;
}
