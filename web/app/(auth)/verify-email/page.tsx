"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/lib/api";
import { Alert, Button, Field, Input } from "@/components/ui";

function Verify() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get("email") || "");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/auth/verify-email", { method: "POST", json: { email, code } });
      router.replace("/login?next=/onboarding");
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : "Verification failed" });
    } finally {
      setBusy(false);
    }
  }
  async function resend() {
    try {
      await api("/auth/resend-verification", { method: "POST", json: { email } });
      setMsg({ tone: "success", text: "If your account needs verifying, a new code is on its way. Codes expire after 15 minutes." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : "Couldn't resend" });
    }
  }
  return (
    <>
      <h1 className="text-center text-2xl font-normal">Verify your email</h1>
      <p className="mb-6 mt-1 text-center text-sm text-muted">We sent a 6-digit code to your email. Enter it below to continue.</p>
      <form onSubmit={submit} className="space-y-4">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Field label="Email address">{(id) => <Input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
        <Field label="Verification code">{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required className="tracking-[0.4em] text-lg" />}</Field>
        <Button type="submit" loading={busy} disabled={code.length !== 6 || !email} className="w-full">Verify email</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={resend} disabled={!email}>Resend code</Button>
      </form>
    </>
  );
}

export default function Page() {
  return <Suspense><Verify /></Suspense>;
}
