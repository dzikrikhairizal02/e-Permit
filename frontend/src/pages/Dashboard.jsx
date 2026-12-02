import { useMemo } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Users, FileCheck2, Clock3, AlertTriangle, ArrowUpRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/context/AuthContext";
import { getPermits, getVendors, getWorkers, getGateLogs, certStatus, daysUntil } from "@/lib/storage";
import { CATEGORY_LABELS, STATUS_META } from "@/lib/permitConfig";

function StatCard({ icon: Icon, label, value, tone, testId }) {
  return (
    <Card className="border-slate-200" data-testid={testId}>
      <CardContent className="flex items-center gap-4 p-5">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${tone}`}>
          <Icon className="h-6 w-6" />
        </div>
        <div>
          <p className="text-2xl font-bold text-slate-800">{value}</p>
          <p className="text-sm text-slate-500">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const todayISO = format(new Date(), "yyyy-MM-dd");

  const { permits, vendors, workers, gateLogs } = useMemo(
    () => {
      const allVendors = getVendors();
      const visibleVendors = user.role === "vendor_admin"
        ? allVendors.filter((vendor) => vendor.id === user.vendorId)
        : allVendors;
      const visibleVendorIds = new Set(visibleVendors.map((vendor) => vendor.id));
      const allWorkers = getWorkers();
      const visibleWorkers = user.role === "vendor_admin"
        ? allWorkers.filter((worker) => visibleVendorIds.has(worker.vendorId))
        : allWorkers;
      const allPermits = getPermits();
      const visiblePermits = user.role === "vendor_admin"
        ? allPermits.filter((permit) => visibleVendorIds.has(permit.vendorId))
        : allPermits;
      const visiblePermitIds = new Set(visiblePermits.map((permit) => permit.id));
      return {
        permits: visiblePermits,
        vendors: visibleVendors,
        workers: visibleWorkers,
        gateLogs: getGateLogs().filter((log) => visiblePermitIds.has(log.permitId)),
      };
    },
    [user.role, user.vendorId]
  );

  const onSiteCount = gateLogs.filter((g) => g.checkInAt && !g.checkOutAt).length;
  const activeToday = permits.filter((p) => p.status === "approved" && p.workDate === todayISO).length;
  const pendingApproval = permits.filter((p) => p.status === "pending_supervisor" || p.status === "pending_hse");

  const expiringDocs = useMemo(() => {
    const items = [];
    vendors.forEach((v) => {
      ["bpjsExpiry", "k3CertExpiry"].forEach((field) => {
        const status = certStatus(v[field]);
        if (status === "expired" || status === "expiring" || status === "unknown") {
          items.push({
            name: v.name,
            doc: field === "bpjsExpiry" ? "BPJS Ketenagakerjaan" : "Sertifikat K3 / SIO Perusahaan",
            status,
            days: daysUntil(v[field]),
          });
        }
      });
    });
    workers.forEach((w) => {
      const status = certStatus(w.sioExpiry);
      if (status === "expired" || status === "expiring" || status === "unknown") {
        const vendor = vendors.find((v) => v.id === w.vendorId);
        items.push({ name: `${w.name} (${vendor?.name || "-"})`, doc: `Sertifikat ${w.posisi}`, status, days: daysUntil(w.sioExpiry) });
      }
    });
    return items;
  }, [vendors, workers]);

  return (
    <div className="space-y-6" data-testid="dashboard-page">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Personel Vendor On-Site" value={onSiteCount} tone="bg-blue-50 text-blue-600" testId="dashboard-stat-onsite" />
        <StatCard icon={FileCheck2} label="Izin Kerja Aktif Hari Ini" value={activeToday} tone="bg-emerald-50 text-emerald-600" testId="dashboard-stat-active-permits" />
        <StatCard icon={Clock3} label="Menunggu Persetujuan" value={pendingApproval.length} tone="bg-amber-50 text-amber-600" testId="dashboard-stat-pending-approval" />
        <StatCard icon={AlertTriangle} label="Dokumen Mendekati/Kedaluwarsa" value={expiringDocs.length} tone="bg-red-50 text-red-600" testId="dashboard-stat-expiring-docs" />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card className="border-slate-200" data-testid="dashboard-pending-list">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="font-heading text-base">Menunggu Persetujuan</CardTitle>
            <Link to="/permits" className="flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline">
              Lihat semua <ArrowUpRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            {pendingApproval.length === 0 && <p className="text-sm text-slate-400">Tidak ada izin kerja yang menunggu persetujuan.</p>}
            {pendingApproval.map((p) => (
              <Link
                key={p.id}
                to={`/permits/${p.id}`}
                className="flex items-center justify-between rounded-lg border border-slate-100 p-3 hover:bg-slate-50"
                data-testid={`dashboard-pending-item-${p.id}`}
              >
                <div>
                  <p className="text-sm font-medium text-slate-800">{CATEGORY_LABELS[p.category]}</p>
                  <p className="text-xs text-slate-500">{p.location} &middot; {format(new Date(p.workDate), "dd MMM yyyy", { locale: idLocale })}</p>
                </div>
                <Badge variant="outline" className={STATUS_META[p.status]?.className}>{STATUS_META[p.status]?.label}</Badge>
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card className="border-slate-200" data-testid="dashboard-expiry-list">
          <CardHeader>
            <CardTitle className="font-heading text-base">Peringatan Dini Dokumen Vendor</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            {expiringDocs.length === 0 && <p className="text-sm text-slate-400">Semua dokumen vendor & pekerja masih berlaku.</p>}
            {expiringDocs.map((item, idx) => (
              <div key={idx} className="flex items-center justify-between rounded-lg border border-slate-100 p-3" data-testid={`dashboard-expiry-item-${idx}`}>
                <div>
                  <p className="text-sm font-medium text-slate-800">{item.name}</p>
                  <p className="text-xs text-slate-500">{item.doc}</p>
                </div>
                <Badge variant="outline" className={item.status === "expired" || item.status === "unknown" ? "bg-red-50 text-red-700 border-red-200" : "bg-amber-50 text-amber-700 border-amber-200"}>
                  {item.status === "expired" ? `Kedaluwarsa ${Math.abs(item.days)} hari lalu` : item.status === "unknown" ? "Tanggal tidak tercatat" : `${item.days} hari lagi`}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
