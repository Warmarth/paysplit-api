"use client";
import AppShell from "@/components/AppShell";

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Manage Users", match: ["/admin/users", "/admin/payins", "/admin/transactions"] },
  { href: "/admin/settings", label: "Settings" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AppShell nav={NAV} role="ADMIN" loginPath="/admin/login">{children}</AppShell>;
}
