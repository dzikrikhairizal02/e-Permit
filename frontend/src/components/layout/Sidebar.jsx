import { NavLink } from "react-router-dom";
import { LayoutDashboard, Building2, FileCheck2, ShieldCheck, Settings as SettingsIcon, HardHat, X, History } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { STORAGE_MODE } from "@/lib/backendApi";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["hse_admin", "supervisor", "vendor_admin", "security"] },
  { to: "/vendors", label: "Vendor & Pekerja", icon: Building2, roles: ["hse_admin", "supervisor", "vendor_admin"] },
  { to: "/permits", label: "e-Permit to Work", icon: FileCheck2, roles: ["hse_admin", "supervisor", "vendor_admin", "security"] },
  { to: "/security", label: "Pos Sekuriti", icon: ShieldCheck, roles: ["hse_admin", "security"] },
  { to: "/audit", label: "Audit Trail", icon: History, roles: ["hse_admin"] },
  { to: "/settings", label: "Pengaturan", icon: SettingsIcon, roles: ["hse_admin"] },
];

export default function Sidebar({ mobileOpen, setMobileOpen }) {
  const { user } = useAuth();
  const items = NAV_ITEMS.filter((item) => item.roles.includes(user?.role));

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
          data-testid="sidebar-backdrop"
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[#102a4c] text-white transition-transform duration-200 lg:static lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
        data-testid="app-sidebar"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-400 text-[#102a4c]">
              <HardHat className="h-5 w-5" />
            </div>
            <div>
              <p className="font-heading text-sm font-bold leading-tight">e-Permit System</p>
              <p className="text-[11px] text-white/50 leading-tight">PTW & Gate Pass K3</p>
            </div>
          </div>
          <button
            className="text-white/60 hover:text-white lg:hidden"
            onClick={() => setMobileOpen(false)}
            data-testid="sidebar-close-button"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-5">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              data-testid={`sidebar-link-${item.to.replace("/", "")}`}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors",
                  isActive ? "bg-amber-400 text-[#102a4c]" : "text-white/70 hover:bg-white/10 hover:text-white"
                )
              }
            >
              <item.icon className="h-4.5 w-4.5" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-white/10 px-5 py-4 text-[11px] text-white/40">
          {STORAGE_MODE === "backend" ? "Mode Backend · MongoDB" : "Mode Lokal · localStorage"}
        </div>
      </aside>
    </>
  );
}
