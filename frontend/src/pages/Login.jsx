import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { HardHat, ShieldCheck, Lock, User, ArrowRight } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const DEMO_ACCOUNTS = [
  { role: "Admin HSE (K3)", username: "admin.hse", password: "hse123" },
  { role: "Supervisor Area", username: "supervisor.area", password: "spv123" },
  { role: "Admin Vendor", username: "admin.vendor", password: "vendor123" },
  { role: "Petugas Sekuriti", username: "security.gate", password: "gate123" },
];

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = (e) => {
    e.preventDefault();
    const result = login(username, password);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate(result.user.role === "security" ? "/security" : "/dashboard");
  };

  const fillDemo = (acc) => {
    setUsername(acc.username);
    setPassword(acc.password);
    setError("");
  };

  return (
    <div className="flex min-h-screen bg-[#0b2240]">
      <div className="hidden w-1/2 flex-col justify-between bg-[#0b2240] p-12 text-white lg:flex relative overflow-hidden">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-amber-400/10" />
        <div className="absolute bottom-0 left-0 h-56 w-56 rounded-full bg-blue-500/10" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400 text-[#0b2240]">
            <HardHat className="h-6 w-6" />
          </div>
          <div>
            <p className="font-heading text-lg font-bold">e-Permit to Work</p>
            <p className="text-xs text-white/50">& Gate Pass System</p>
          </div>
        </div>
        <div className="relative space-y-6">
          <h2 className="font-heading text-4xl font-bold leading-tight">
            Sistem Manajemen<br />Kontraktor, Vendor<br />& Izin Kerja K3
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-white/60">
            Kelola persetujuan Permit to Work bertingkat, sertifikasi vendor & pekerja,
            serta validasi Gate Pass di pos sekuriti secara real-time demi keselamatan kerja di area pabrik.
          </p>
          <div className="flex items-center gap-3 text-sm text-white/70">
            <ShieldCheck className="h-5 w-5 text-amber-400" />
            Standar K3 Pabrik &middot; Alur Persetujuan 2 Tahap
          </div>
        </div>
        <p className="relative text-xs text-white/30">&copy; 2026 Sistem Manajemen K3 Terintegrasi</p>
      </div>

      <div className="flex w-full items-center justify-center bg-slate-50 p-6 lg:w-1/2">
        <div className="w-full max-w-sm">
          <div className="mb-8 text-center lg:text-left">
            <h1 className="font-heading text-2xl font-bold text-slate-800">Masuk ke Sistem</h1>
            <p className="mt-1 text-sm text-slate-500">Gunakan akun sesuai jabatan lapangan Anda.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" data-testid="login-form">
            <div className="space-y-1.5">
              <Label htmlFor="username">Username</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="username"
                  className="pl-9"
                  placeholder="contoh: admin.hse"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  data-testid="login-username-input"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="password"
                  type="password"
                  className="pl-9"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  data-testid="login-password-input"
                />
              </div>
            </div>

            {error && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="login-error-message">
                {error}
              </p>
            )}

            <Button type="submit" className="w-full bg-[#102a4c] hover:bg-[#15345e]" data-testid="login-submit-button">
              Masuk <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="mt-6 rounded-lg border border-slate-200 bg-white p-3.5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Kredensial Demo</p>
            <div className="space-y-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => fillDemo(acc)}
                  data-testid={`demo-credential-${acc.username}`}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-slate-50"
                >
                  <span className="font-medium text-slate-700">{acc.role}</span>
                  <span className="font-mono text-slate-400">{acc.username} / {acc.password}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
