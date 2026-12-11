import { Logo } from "@/components/AppShell";
import { LoginPage } from "@/components/LoginPage";

export default function AdminLogin() {
  return (
    <main className="hero-dark grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-[540px] rounded-3xl bg-white p-8 sm:p-10">
        <div className="mb-6"><Logo admin /></div>
        <LoginPage admin />
      </div>
    </main>
  );
}
