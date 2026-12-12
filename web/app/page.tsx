"use client";
import Link from "next/link";
import { ArrowRight, Bell, Search, ShieldCheck, Shuffle, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** Landing page, from the Figma "Landing Page" frame (6239:53804 / 6418:11594). */

function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-lg font-medium text-white">
      <svg aria-hidden viewBox="0 0 32 32" className="h-8 w-8"><rect x="3" y="3" width="26" height="26" rx="8" fill="#33a7f5" /><path d="M8 25 25 8" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></svg>
      Paysplit
    </span>
  );
}

function StoreBadge({ store }: { store: "apple" | "google" }) {
  return (
    <span aria-disabled="true" title="Mobile apps are coming soon"
      className="flex h-[58px] items-center gap-3 rounded-2xl bg-black/60 px-5 text-white ring-1 ring-white/10">
      {store === "apple" ? (
        <svg aria-hidden viewBox="0 0 24 24" className="h-7 w-7 fill-white"><path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.1 1-4 2.4-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.3 1.3-2.7 1.3-2.8 0 0-2.6-1-2.6-3.9ZM14 5.4c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.1-.6 2.8-1.4Z" /></svg>
      ) : (
        <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6 fill-white"><path d="M4 2.5v19l10.5-9.5L4 2.5Zm12 8.1 2.9-1.7c.9.5.9 1.8 0 2.2L16 12.8 14.9 12l1.1-1.4ZM5.3 2l9.7 8.8-1.9 1.7L5.3 2Zm0 20 7.8-10.5 1.9 1.7L5.3 22Z" /></svg>
      )}
      <span className="leading-tight">
        <span className="block text-xs text-white/80">Coming soon on the</span>
        <span className="block text-lg">{store === "apple" ? "App Store" : "Google play"}</span>
      </span>
    </span>
  );
}

/** The dashboard in a laptop, drawn in HTML/CSS so it always matches the real app. */
function LaptopMock() {
  const bars = [[38, 18], [0, 30], [62, 40], [28, 0], [70, 26], [0, 22], [86, 0], [40, 46], [0, 18]];
  return (
    <div aria-hidden className="pointer-events-none select-none [perspective:1600px]">
      <div className="origin-bottom-left [transform:rotateY(-24deg)_rotateX(10deg)_rotateZ(-4deg)]">
        <div className="rounded-[22px] bg-[#1b1d20] p-2.5 shadow-[0_40px_120px_rgba(0,0,0,.7)] ring-1 ring-white/10">
          <div className="w-[680px] overflow-hidden rounded-xl bg-[#f8fafc] text-[#171918]">
            <div className="flex h-9 items-center justify-between bg-white px-4 text-[9px]">
              <span className="flex items-center gap-1.5 font-semibold"><span className="h-3.5 w-3.5 rounded bg-[#33a7f5]" />Paysplit</span>
              <span className="flex gap-4"><b className="border-b-2 border-[#33a7f5] pb-1">Dashboard</b><span>Transactions</span><span>Destination</span><span>Split Rules</span></span>
              <span className="flex gap-1.5"><Search className="h-3 w-3" /><Bell className="h-3 w-3" /></span>
            </div>
            <div className="hero-dark flex h-28 items-end justify-between px-4 pb-3 text-white">
              <div><p className="text-base">Good Afternoon, Paul!</p><p className="text-[8px] text-white/70">Saturday, December 25th, 2025</p></div>
              <div className="mb-6 w-36 rounded-lg bg-white/5 p-2 text-[7px] ring-1 ring-white/10"><p>🔔 Notification</p><p className="mt-1.5 text-[8px]">Split ₦47,500 to Emergency wallet</p></div>
              <span className="rounded-md bg-[#33a7f5] px-2 py-1 text-[8px]">+ Create Wallet</span>
            </div>
            <div className="grid grid-cols-4 gap-2 px-4 py-3 text-[8px]">
              <div><p>Salary Account Balance</p><p className="mt-1 text-xl font-semibold">₦850,000</p></div>
              {[["Split Allocation", "₦612,500"], ["Total in Wallets", "₦1,610,000"], ["Next Split Run", "Nov 25, 2026"]].map(([a, b]) => (
                <div key={a} className="stat-card rounded-lg p-2"><p>{a}</p><p className="mt-2 text-sm">{b}</p></div>))}
            </div>
            <div className="mx-4 mb-4 grid grid-cols-[1fr_170px] gap-2">
              <div className="rounded-lg bg-white p-2 ring-1 ring-[#e2e3de]">
                <p className="text-[8px]">Salary Allocation &amp; Split Cash Flow</p>
                <div className="relative mt-2 flex h-24 items-center gap-2">
                  <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-slate-300" />
                  {bars.map(([up, down], i) => (
                    <div key={i} className="flex h-full flex-1 flex-col">
                      <div className="flex h-1/2 items-end"><div className="w-full rounded-t bg-gradient-to-b from-[#33a7f5] to-[#b3defb]" style={{ height: `${up}%` }} /></div>
                      <div className="flex h-1/2 items-start"><div className="w-full rounded-b bg-[#171918]" style={{ height: `${down}%` }} /></div>
                    </div>))}
                </div>
              </div>
              <div className="grid place-items-center rounded-lg bg-white ring-1 ring-[#e2e3de]">
                <div className="grid h-20 w-20 place-items-center rounded-full border-[6px] border-[#33a7f5] border-r-[#171918] border-b-slate-200 text-center text-[7px]">₦237,500</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  const [signedIn, setSignedIn] = useState<"USER" | "ADMIN" | null>(null);
  useEffect(() => { api<{ role: "USER" | "ADMIN" }>("/auth/me").then((m) => setSignedIn(m.role)).catch(() => {}); }, []);
  const home = signedIn === "ADMIN" ? "/admin" : "/dashboard";

  return (
    <div className="min-h-screen bg-black text-white">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2 focus:text-black">Skip to content</a>
      <section className="relative overflow-hidden bg-[radial-gradient(90%_80%_at_0%_100%,#0b3a5c_0%,transparent_60%),radial-gradient(70%_60%_at_100%_0%,#13202b_0%,#000_70%)]">
        <header className="relative z-10 mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 py-5 sm:px-6 lg:px-[50px]">
          <Link href="/" aria-label="Paysplit home"><Logo /></Link>
          <nav aria-label="Main" className="hidden gap-10 text-[17px] text-white/90 md:flex">
            <a href="#about" className="hover:text-white">About PaySplit</a>
            <a href="#how" className="hover:text-white">How it works</a>
            <a href="#contact" className="hover:text-white">Contact</a>
          </nav>
          <div className="flex items-center gap-3">
            {signedIn ? (
              <Link href={home} className="flex items-center gap-2 whitespace-nowrap rounded-xl bg-brand-500 px-5 py-4 text-[15px] hover:bg-brand-600">Go to {signedIn === "ADMIN" ? "admin" : "dashboard"} <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            ) : (<>
              <Link href="/login" className="flex items-center gap-2 whitespace-nowrap px-2 py-3 text-[15px] hover:text-brand-200 sm:px-4 sm:py-4">Login <ArrowRight className="h-4 w-4" aria-hidden /></Link>
              <Link href="/register" className="flex items-center gap-2 whitespace-nowrap rounded-xl bg-brand-500 px-3 py-3 text-[15px] hover:bg-brand-600 sm:px-5 sm:py-4">Get Started <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            </>)}
          </div>
        </header>

        <div id="main" className="relative mx-auto grid min-h-[800px] max-w-[1440px] items-center gap-10 px-6 pb-24 pt-10 lg:grid-cols-[520px_1fr] lg:px-14">
          <div className="relative z-10">
            <h1 className="text-5xl font-normal leading-[0.98] tracking-tight sm:text-6xl lg:text-[68px]">We automate salary partitions that ignite financial clarity.</h1>
            <p className="mt-6 max-w-md text-lg text-white/70">Set your rules once. When your salary lands, PaySplit sends money to family, fills your savings wallets and keeps a clear record of every naira.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={signedIn ? home : "/register"} className="flex h-[58px] items-center gap-2 rounded-2xl bg-brand-500 px-6 text-lg hover:bg-brand-600">{signedIn ? "Open PaySplit" : "Create free account"} <ArrowRight className="h-5 w-5" aria-hidden /></Link>
            </div>
            <div className="mt-4 flex flex-wrap gap-2"><StoreBadge store="apple" /><StoreBadge store="google" /></div>
          </div>
          <div className="relative hidden h-[620px] lg:block">
            <div aria-hidden className="absolute left-[10%] top-[38%] h-[520px] w-[520px] rounded-full bg-[#33a7f5]/10 blur-3xl" />
            <div className="absolute left-0 top-10"><LaptopMock /></div>
            <div aria-hidden className="absolute -bottom-24 -left-40 h-52 w-[140%] rounded-[50%] bg-gradient-to-b from-[#2a2d31] to-black" />
          </div>
        </div>
      </section>

      <section id="about" className="bg-canvas px-6 py-20 text-ink lg:px-14">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-3xl font-normal sm:text-4xl">About PaySplit</h2>
          <p className="mt-3 max-w-2xl text-muted">PaySplit gives your salary a plan. A dedicated salary account receives your pay, and the split rules you choose share it out automatically, in the order you set.</p>
          <div id="how" className="mt-10 grid gap-4 md:grid-cols-3">
            {[[ShieldCheck, "1. Verify once", "Confirm your identity with your BVN or NIN and a quick selfie. We never store your full number or your photo."],
              [Shuffle, "2. Set your rules", "Send a fixed amount or a percentage to wallets and beneficiaries, in priority order. Nothing is ever part-paid."],
              [Wallet, "3. Get paid, it splits", "When salary arrives, your rules run once, transfers are confirmed with the bank and every naira is recorded."]].map(([Icon, t, b]) => {
              const I = Icon as typeof ShieldCheck;
              return (
                <article key={t as string} className="stat-card rounded-3xl p-6 ring-1 ring-line">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-500 text-white"><I className="h-5 w-5" aria-hidden /></span>
                  <h3 className="mt-5 text-lg">{t as string}</h3><p className="mt-2 text-sm text-muted">{b as string}</p>
                </article>);
            })}
          </div>
        </div>
      </section>

      <footer id="contact" className="border-t border-white/10 bg-black px-6 py-10 lg:px-14">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 text-sm text-white/70">
          <Logo />
          <p>Questions or feedback? <a className="text-brand-200 underline" href="https://github.com/Warmarth/paysplit-api/issues" rel="noopener noreferrer">Contact us on GitHub</a></p>
          <p>Sandbox demo · no real money moves</p>
        </div>
      </footer>
    </div>
  );
}
