import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { HardHat, ShieldCheck, Lock, User, ArrowRight } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, STORAGE_MODE } from "@/lib/backendApi";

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
  const [step, setStep] = useState("password");
  const [challengeToken, setChallengeToken] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaSecret, setMfaSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [authenticatedUser, setAuthenticatedUser] = useState(null);
  const { login, verifyMfa, completeMfaSetup } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (step === "recovery") {
      navigate("/dashboard");
      return;
    }

    let result;
    if (step === "password") {
      result = await login(username, password);
      if (result.ok && result.step) {
        setChallengeToken(result.challengeToken);
        setStep(result.step);
        if (result.step === "mfa_setup") {
          try {
            const setup = await apiRequest("/auth/mfa/setup", { method: "POST" }, result.challengeToken);
            setMfaSecret(setup.secret);
            setOtpauthUri(setup.otpauth_uri);
          } catch (setupError) {
            setError(setupError.message);
          }
        }
        return;
      }
    } else if (step === "mfa_verify") {
      result = await verifyMfa(challengeToken, mfaCode);
    } else {
      result = await completeMfaSetup(challengeToken, mfaCode);
      if (result.ok) {
        setRecoveryCodes(result.recoveryCodes);
        setAuthenticatedUser(result.user);
        setStep("recovery");
        return;
      }
    }
    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate(result.user.role === "security" ? "/security" : "/dashboard");
  };

  const fillDemo = (acc) => {
    setStep("password");
    setUsername(acc.username);
    setPassword(acc.password);
    setChallengeToken("");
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
            <p className="mt-1 text-sm text-slate-500">
              Gunakan akun sesuai jabatan lapangan Anda. Mode: {STORAGE_MODE === "backend" ? "Backend (MongoDB)" : "Lokal (browser)"}
            </p>
          </div>

          {step === "recovery" ? (
            <div className="space-y-4 rounded-lg border border-amber-300 bg-amber-50 p-4" data-testid="mfa-recovery-codes">
              <h2 className="font-semibold text-slate-800">Simpan kode pemulihan Anda</h2>
              <p className="text-sm text-slate-600">Setiap kode hanya dapat digunakan sekali. Kode ini hanya ditampilkan sekarang.</p>
              <div className="grid grid-cols-2 gap-2 rounded bg-white p-3 font-mono text-sm" aria-label="Kode pemulihan MFA">
                {recoveryCodes.map((code) => <span key={code}>{code}</span>)}
              </div>
              <Button type="button" className="w-full" onClick={() => navigate(authenticatedUser?.role === "security" ? "/security" : "/dashboard")}>
                Saya sudah menyimpan kode
              </Button>
            </div>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4" data-testid="login-form">
            {step === "password" && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="username">Username</Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input id="username" className="pl-9" placeholder="contoh: admin.hse" value={username}
                      onChange={(e) => setUsername(e.target.value)} data-testid="login-username-input" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input id="password" type="password" className="pl-9" placeholder="••••••••" value={password}
                      onChange={(e) => setPassword(e.target.value)} data-testid="login-password-input" />
                  </div>
                </div>
              </>
            )}

            {step === "mfa_verify" && (
              <div className="space-y-2">
                <h2 className="font-semibold text-slate-800">Verifikasi dua langkah</h2>
                <p className="text-sm text-slate-500">Masukkan kode dari aplikasi authenticator atau satu kode pemulihan.</p>
                <Label htmlFor="mfa-code">Kode autentikasi</Label>
                <Input id="mfa-code" autoComplete="one-time-code" value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)} data-testid="mfa-code-input" />
              </div>
            )}

            {step === "mfa_setup" && (
              <div className="space-y-3">
                <h2 className="font-semibold text-slate-800">Aktifkan autentikasi dua langkah</h2>
                <p className="text-sm text-slate-500">Pindai QR dengan aplikasi authenticator, lalu masukkan kode 6 digit.</p>
                {otpauthUri && <div className="flex justify-center rounded bg-white p-3"><QRCodeSVG value={otpauthUri} size={180} /></div>}
                <div className="rounded bg-slate-100 p-3 text-center">
                  <p className="text-xs text-slate-500">Kunci manual</p>
                  <p className="break-all font-mono text-sm font-semibold" data-testid="mfa-secret">{mfaSecret}</p>
                </div>
                <Label htmlFor="mfa-code">Kode autentikasi</Label>
                <Input id="mfa-code" autoComplete="one-time-code" inputMode="numeric" value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)} data-testid="mfa-code-input" />
              </div>
            )}

            {error && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="login-error-message">
                {error}
              </p>
            )}

            <Button type="submit" className="w-full bg-[#102a4c] hover:bg-[#15345e]" data-testid="login-submit-button">
              {step === "password" ? "Masuk" : step === "mfa_setup" ? "Aktifkan MFA" : "Verifikasi"} <ArrowRight className="h-4 w-4" />
            </Button>
            {step !== "password" && (
              <Button type="button" variant="ghost" className="w-full" onClick={() => { setStep("password"); setChallengeToken(""); setMfaCode(""); setError(""); }}>
                Kembali ke login
              </Button>
            )}
          </form>
          )}

          {step === "password" && <div className="mt-6 rounded-lg border border-slate-200 bg-white p-3.5">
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
          </div>}
        </div>
      </div>
    </div>
  );
}
