"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRight, Bell, Home, Landmark, LogOut, Menu, PieChart, Settings, Shuffle, Users, Wallet, X } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Me, useApi } from "@/lib/hooks";
import { cx, Spinner } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/wallets", label: "Wallets", icon: Wallet },
  { href: "/beneficiaries", label: "Beneficiaries", icon: Users },
  { href: "/rules", label: "Split rules", icon: Shuffle },
  { href: "/splits", label: "Split history", icon: PieChart },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Logo({ admin }: { admin?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-lg font-bold tracking-tight text-brand-700">
      <span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-brand-700 text-white"><Landmark className="h-4 w-4" /></span>
      PaySplit{admin && <span className="rounded bg-ink px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">Admin</span>}
    </span>
  );
}

export default function AppShell({ children, nav = NAV, role = "USER", loginPath = "/login" }:
  { children: ReactNode; nav?: typeof NAV; role?: "USER" | "ADMIN"; loginPath?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const { data: me, error, isLoading } = useApi<Me>("/auth/me");
  const { data: notif } = useApi<{ items: { id: string; read_at: string | null }[] }>(me && role === "USER" ? "/notifications?unread=true&limit=50" : null, { refreshInterval: 30000 });

  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (error) router.replace(`${loginPath}?next=${encodeURIComponent(path)}`);
    else if (me && me.role !== role) router.replace(role === "ADMIN" ? "/login" : "/admin");
  }, [error, me, role, router, path, loginPath]);

  if (isLoading || !me || me.role !== role) return <div className="min-h-screen"><Spinner label="Loading your account" /></div>;

  const logout = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); router.replace(loginPath); };
  const unread = notif?.items.length || 0;

  const Nav = (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
      {nav.map(({ href, label, icon: Icon }) => {
        const active = path === href || (href !== "/admin" && path.startsWith(href + "/"));
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition",
              active ? "bg-brand-50 text-brand-800" : "text-muted hover:bg-canvas hover:text-ink")}>
            <Icon className="h-4 w-4" aria-hidden /> {label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">Skip to content</a>
      <aside className="hidden border-r border-line bg-white p-5 lg:flex lg:flex-col lg:gap-8">
        <Logo admin={role === "ADMIN"} />
        {Nav}
        <div className="border-t border-line pt-4">
          <p className="truncate text-sm font-medium">{me.first_name} {me.last_name}</p>
          <p className="truncate text-xs text-muted">{me.email}</p>
          <button onClick={logout} className="mt-3 flex items-center gap-2 text-sm text-muted hover:text-ink"><LogOut className="h-4 w-4" aria-hidden /> Sign out</button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-white/90 px-4 py-3 backdrop-blur lg:px-8">
          <button className="rounded-md p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" aria-hidden /></button>
          <div className="lg:hidden"><Logo admin={role === "ADMIN"} /></div>
          <div className="ml-auto flex items-center gap-2">
            {role === "USER" && (
              <Link href="/notifications" className="relative rounded-full p-2 hover:bg-canvas" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                <Bell className="h-5 w-5" aria-hidden />
                {unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
              </Link>
            )}
            <span aria-hidden className="grid h-8 w-8 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">{me.first_name[0]}{me.last_name[0]}</span>
          </div>
        </header>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
            <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 flex w-72 flex-col gap-6 bg-white p-5">
              <div className="flex items-center justify-between"><Logo admin={role === "ADMIN"} /><button onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" aria-hidden /></button></div>
              {Nav}
              <button onClick={logout} className="flex items-center gap-2 text-sm text-muted"><LogOut className="h-4 w-4" aria-hidden /> Sign out</button>
            </div>
          </div>
        )}
        <main id="main" className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
