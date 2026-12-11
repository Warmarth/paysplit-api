"use client";
import { ArrowLeftRight, Banknote, LayoutDashboard, Settings } from "lucide-react";
import AppShell from "@/components/AppShell";

const NAV = [
  { href: "/admin", label: "Overview & users", icon: LayoutDashboard },
  { href: "/admin/payins", label: "Test pay-ins", icon: Banknote },
  { href: "/admin/transactions", label: "Salary transactions", icon: ArrowLeftRight },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AppShell nav={NAV} role="ADMIN" loginPath="/admin/login">{children}</AppShell>;
}
