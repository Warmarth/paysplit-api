"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, ChevronDown, LogOut, Menu, PieChart, Settings, X } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Me, useApi } from "@/lib/hooks";
import { cx, Spinner } from "./ui";

type NavItem = { href: string; label: string; match?: string[] };
const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/transactions", label: "Transactions" },
  { href: "/destinations", label: "Destination", match: ["/destinations", "/wallets", "/beneficiaries"] },
  { href: "/rules", label: "Split Rules", match: ["/rules", "/splits"] },
];

export function Logo({ admin }: { admin?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
      <svg aria-hidden viewBox="0 0 32 32" className="h-8 w-8"><rect x="3" y="3" width="26" height="26" rx="8" fill="#33a7f5" /><path d="M8 25 25 8" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></svg>
      Paysplit{admin && <span className="rounded bg-ink px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">Admin</span>}
    </span>
  );
}

/** Full-screen loader. The free API host sleeps when idle, so the first request can take up to a minute. */
function Booting() {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSlow(true), 4000); return () => clearTimeout(timer); }, []);
  return (
    <div className="grid min-h-screen place-items-center px-6 text-center">
      <div className="space-y-4"><div className="flex justify-center"><Logo /></div><Spinner label="Loading your account" />
        {slow && <p role="status" className="max-w-sm text-sm text-muted">Waking up the server. On the free hosting plan this can take up to a minute after a quiet period. Thanks for waiting.</p>}</div>
    </div>
  );
}

export default function AppShell({ children, nav = NAV, role = "USER", loginPath = "/login" }:
  { children: ReactNode; nav?: NavItem[]; role?: "USER" | "ADMIN"; loginPath?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { data: me, error, isLoading } = useApi<Me>("/auth/me");
  const { data: notif } = useApi<{ items: { id: string }[] }>(me && role === "USER" ? "/notifications?unread=true&limit=50" : null, { refreshInterval: 30000 });

  useEffect(() => { setOpen(false); setMenu(false); }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => {
    if (error) router.replace(`${loginPath}?next=${encodeURIComponent(path)}`);
    else if (me && me.role !== role) router.replace(role === "ADMIN" ? "/login" : "/admin");
  }, [error, me, role, router, path, loginPath]);

  if (isLoading || !me || me.role !== role) return <Booting />;

  const logout = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); router.replace(loginPath); };
  const unread = notif?.items.length || 0;
  const isActive = (n: NavItem) => (n.match || [n.href]).some((m) => path === m || (m !== "/admin" && path.startsWith(m + "/")));
  const extra = role === "USER"
    ? [{ href: "/splits", label: "Split history", icon: PieChart }, { href: "/settings", label: "Profile & settings", icon: Settings }]
    : [{ href: "/admin/settings", label: "Settings", icon: Settings }];

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-4 lg:px-9">
          <button className="rounded-md p-2 md:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" aria-hidden /></button>
          <Link href={role === "ADMIN" ? "/admin" : "/dashboard"} aria-label="Paysplit home"><Logo admin={role === "ADMIN"} /></Link>
          <nav aria-label="Main" className="mx-auto hidden h-full md:flex">
            {nav.map((n) => {
              const active = isActive(n);
              return (
                <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                  className={cx("relative flex items-center px-3 text-sm transition", active ? "font-semibold text-ink" : "text-ink/80 hover:text-ink")}>
                  {n.label}
                  {active && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t bg-brand-500" />}
                </Link>);
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            {role === "USER" && (
              <Link href="/notifications" className="relative grid h-10 w-10 place-items-center rounded-xl border border-line hover:bg-canvas" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                <Bell className="h-5 w-5" aria-hidden />
                {unread > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-bad px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
              </Link>
            )}
            <div className="relative" ref={menuRef}>
              <button onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu"
                className="flex h-10 items-center gap-2 rounded-xl border border-line px-2 pr-3 text-sm hover:bg-canvas">
                <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800">{me.first_name[0]}{me.last_name[0]}</span>
                <span className="hidden sm:inline">{me.first_name}</span><ChevronDown className="h-4 w-4 text-muted" aria-hidden />
              </button>
              {menu && (
                <div role="menu" className="absolute right-0 mt-2 w-60 rounded-2xl border border-line bg-white p-2 shadow-lg">
                  <p className="px-3 py-2 text-xs text-muted">{me.email}</p>
                  {extra.map(({ href, label, icon: Icon }) => (
                    <Link key={href} role="menuitem" href={href} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-canvas"><Icon className="h-4 w-4" aria-hidden />{label}</Link>))}
                  <button role="menuitem" onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-bad hover:bg-bad-bg"><LogOut className="h-4 w-4" aria-hidden />Sign out</button>
                </div>)}
            </div>
          </div>
        </div>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col gap-2 bg-white p-5">
            <div className="mb-4 flex items-center justify-between"><Logo admin={role === "ADMIN"} /><button onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" aria-hidden /></button></div>
            {[...nav, ...extra].map((n) => (
              <Link key={n.href} href={n.href} className={cx("rounded-lg px-3 py-2.5 text-sm", path.startsWith(n.href) ? "bg-brand-50 font-semibold" : "")}>{n.label}</Link>))}
            <button onClick={logout} className="mt-4 flex items-center gap-2 px-3 text-sm text-bad"><LogOut className="h-4 w-4" aria-hidden /> Sign out</button>
          </div>
        </div>
      )}
      <main id="main" className="mx-auto max-w-[1440px] px-4 py-6 lg:px-9">{children}</main>
    </div>
  );
}
