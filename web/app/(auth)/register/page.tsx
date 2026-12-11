"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { Alert, Button, Field, Input } from "@/components/ui";

const RULES: [string, (p: string) => boolean][] = [
  ["At least 10 characters", (p) => p.length >= 10],
  ["An uppercase letter", (p) => /[A-Z]/.test(p)],
  ["A lowercase letter", (p) => /[a-z]/.test(p)],
  ["A number", (p) => /\d/.test(p)],
];

export default function Register() {
  const router = useRouter();
  const [f, setF] = useState({ first_name: "", last_name: "", email: "", password: "", confirm_password: "" });
  const [touched, setTouched] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const pwOk = RULES.every(([, t]) => t(f.password));
  const match = f.password === f.confirm_password;
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email);
  const valid = f.first_name.trim() && f.last_name.trim() && emailOk && pwOk && match;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setBusy(true);
    setErr(null);
    try {
      await api("/auth/register", { method: "POST", json: f });
      router.push(`/verify-email?email=${encodeURIComponent(f.email)}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="text-center text-2xl font-normal">Create your account</h1>
      <p className="mb-6 mt-1 text-center text-sm text-muted">It takes a minute. You&apos;ll verify your email next.</p>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <Alert tone="error">{err}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" error={touched && !f.first_name.trim() ? "Required" : null}>{(id, d) => <Input id={id} aria-describedby={d} autoComplete="given-name" value={f.first_name} onChange={set("first_name")} aria-invalid={touched && !f.first_name.trim()} />}</Field>
          <Field label="Last name" error={touched && !f.last_name.trim() ? "Required" : null}>{(id, d) => <Input id={id} aria-describedby={d} autoComplete="family-name" value={f.last_name} onChange={set("last_name")} aria-invalid={touched && !f.last_name.trim()} />}</Field>
        </div>
        <Field label="Email address" error={touched && !emailOk ? "Enter a valid email address" : null}>{(id, d) => <Input id={id} aria-describedby={d} type="email" autoComplete="email" value={f.email} onChange={set("email")} aria-invalid={touched && !emailOk} />}</Field>
        <Field label="Password" hint={
          <ul className="mt-1 grid grid-cols-2 gap-1" aria-label="Password requirements">
            {RULES.map(([label, t]) => (
              <li key={label} className={t(f.password) ? "text-emerald-700" : "text-muted"}>
                {t(f.password) ? <Check className="mr-1 inline h-3 w-3" aria-hidden /> : <X className="mr-1 inline h-3 w-3" aria-hidden />}
                {label}<span className="sr-only">{t(f.password) ? " (met)" : " (not met)"}</span>
              </li>))}
          </ul>}>{(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="new-password" value={f.password} onChange={set("password")} aria-invalid={touched && !pwOk} />}</Field>
        <Field label="Confirm password" error={touched && !match ? "Passwords don't match" : null}>{(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="new-password" value={f.confirm_password} onChange={set("confirm_password")} aria-invalid={touched && !match} />}</Field>
        <Button type="submit" loading={busy} className="w-full">Create account</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">Already have an account? <Link href="/login" className="font-medium text-brand-700 underline">Sign in</Link></p>
    </>
  );
}
