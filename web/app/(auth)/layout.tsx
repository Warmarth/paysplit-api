import Link from "next/link";
import { Logo } from "@/components/AppShell";

/** Figma: auth screens are a centred white modal card over a dimmed hero. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="hero-dark relative grid min-h-screen place-items-center px-4 py-10">
      <Link href="/login" className="absolute left-6 top-6 rounded-xl bg-white/95 px-3 py-2" aria-label="Paysplit"><Logo /></Link>
      <div className="w-full max-w-[540px] rounded-3xl bg-white px-6 py-8 shadow-2xl sm:px-10">
        <svg aria-hidden viewBox="0 0 40 40" className="mx-auto mb-4 h-10 w-10"><path d="M12 4h16l8 8v16l-8 8H12l-8-8V12z" fill="#171918" /><path d="M8 36 36 4" stroke="#fff" strokeWidth="3" /></svg>
        {children}
      </div>
    </main>
  );
}
