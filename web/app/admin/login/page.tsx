import { Logo } from "@/components/AppShell";
import { LoginPage } from "@/components/LoginPage";

export default function AdminLogin() {
  return (
    <main className="grid min-h-screen place-items-center bg-ink px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8">
        <div className="mb-6"><Logo admin /></div>
        <LoginPage admin />
      </div>
    </main>
  );
}
