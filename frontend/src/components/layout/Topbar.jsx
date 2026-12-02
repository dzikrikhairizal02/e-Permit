import { useLocation, useNavigate } from "react-router-dom";
import { Menu, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS } from "@/lib/permitConfig";

const TITLES = {
  "/dashboard": "Dashboard Operasional & Kepatuhan K3",
  "/vendors": "Manajemen Vendor & Sertifikasi Pekerja",
  "/permits": "e-Permit to Work (PTW)",
  "/permits/baru": "Pengajuan Izin Kerja Baru",
  "/security": "Pos Sekuriti - Gate Control",
  "/audit": "Audit Trail",
  "/settings": "Pengaturan Sistem",
};

export default function Topbar({ setMobileOpen }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const title =
    TITLES[location.pathname] ||
    (location.pathname.startsWith("/permits/") ? "Detail Izin Kerja" : "e-Permit to Work & Gate Pass");

  const handleLogout = async () => {
    const result = await logout();
    if (!result.ok) toast.error(`Sesi lokal dihapus, tetapi server gagal mencabut sesi: ${result.error}`);
    navigate("/login");
  };

  return (
    <header className="flex items-center justify-between border-b border-border bg-white px-5 py-4 lg:px-8" data-testid="app-topbar">
      <div className="flex items-center gap-3">
        <button className="text-slate-600 lg:hidden" onClick={() => setMobileOpen(true)} data-testid="sidebar-open-button">
          <Menu className="h-6 w-6" />
        </button>
        <h1 className="font-heading text-base font-semibold text-slate-800 sm:text-lg">{title}</h1>
      </div>
      <div className="flex items-center gap-4">
        <div className="hidden text-right sm:block">
          <p className="text-sm font-semibold text-slate-800" data-testid="topbar-user-name">{user?.name}</p>
          <p className="text-xs text-slate-500" data-testid="topbar-user-role">{ROLE_LABELS[user?.role]}</p>
        </div>
        <Button variant="outline" size="sm" onClick={handleLogout} data-testid="logout-button">
          <LogOut className="h-4 w-4" />
          Keluar
        </Button>
      </div>
    </header>
  );
}
