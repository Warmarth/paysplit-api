"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { Alert, Button, Field, Input } from "@/components/ui";

export default function Forgot() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/auth/forgot-password", { method: "POST", json: { email } });
      router.push(`/reset-password?email=${encodeURIComponent(email)}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1 className="text-center text-2xl font-normal">Reset your password</h1>
      <p className="mb-6 mt-1 text-center text-sm text-muted">Enter your email and we&apos;ll send you a reset code.</p>
      <form onSubmit={submit} className="space-y-4">
        {err && <Alert tone="error">{err}</Alert>}
        <Field label="Email address">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Button type="submit" loading={busy} className="w-full">Send reset code</Button>
      </form>
      <p className="mt-6 text-center text-sm"><Link href="/login" className="text-brand-700 underline">Back to sign in</Link></p>
    </>
  );
}
