import { Logo } from "@/components/AppShell";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col justify-center px-6 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8"><Logo /></div>
          {children}
        </div>
      </div>
      <div aria-hidden className="hidden flex-col justify-end bg-brand-700 p-12 text-white lg:flex">
        <p className="max-w-md text-3xl font-semibold leading-tight">Your salary, split the moment it lands.</p>
        <p className="mt-4 max-w-md text-brand-100">Set rules once. PaySplit sends money to family, saves for rent and keeps a clear record of every naira.</p>
        <div className="mt-10 grid max-w-md grid-cols-3 gap-3 text-sm">
          {[["10%", "Tithe"], ["₦100,000", "Mum"], ["₦200,000", "Savings"]].map(([a, b]) => (
            <div key={b} className="rounded-xl bg-white/10 p-3"><p className="font-semibold">{a}</p><p className="text-brand-100">{b}</p></div>
          ))}
        </div>
      </div>
    </main>
  );
}
