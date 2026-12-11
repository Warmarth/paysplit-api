"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { Alert, Button, Field, Input } from "@/components/ui";

function LoginForm({ admin = false }: { admin?: boolean }) {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await api(admin ? "/auth/admin/login" : "/auth/login", { method: "POST", json: { email, password } });
      const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
      router.replace(safeNext || (admin ? "/admin" : "/dashboard"));
    } catch (e) {
      if (e instanceof ApiError && e.code === "EMAIL_NOT_VERIFIED") {
        router.push(`/verify-email?email=${encodeURIComponent(email)}`);
        return;
      }
      setErr(e instanceof Error ? e.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {err && <Alert tone="error">{err}</Alert>}
      <Field label="Email address">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
      <Field label="Password">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
      <div className="flex justify-end"><Link href="/forgot-password" className="text-sm text-brand-700 underline">Forgot password?</Link></div>
      <div className="-mx-6 border-t border-line pt-5 sm:-mx-10" /><Button type="submit" loading={busy} className="w-full">Confirm</Button>
    </form>
  );
}

export function LoginPage({ admin = false }: { admin?: boolean }) {
  return (
    <>
      <h1 className="text-center text-2xl font-normal">{admin ? "Admin sign in" : "Welcome back!"}</h1>
      <p className="mb-6 mt-1 text-center text-sm text-muted">{admin ? "Restricted to PaySplit administrators." : "Please enter your details to log in to your account"}</p>
      <Suspense><LoginForm admin={admin} /></Suspense>
      {!admin && <p className="mt-6 text-center text-sm text-muted">Don&apos;t have an account? <Link href="/register" className="font-medium text-brand-700 underline">Create One</Link></p>}
    </>
  );
}

