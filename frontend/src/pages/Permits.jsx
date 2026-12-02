import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Eye } from "lucide-react";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { useAuth } from "@/context/AuthContext";
import { getPermits, getVendorById } from "@/lib/storage";
import { CATEGORY_LABELS, STATUS_META } from "@/lib/permitConfig";

const FILTERS = [
  { value: "all", label: "Semua" },
  { value: "pending_supervisor", label: "Menunggu Supervisor" },
  { value: "pending_hse", label: "Menunggu Admin HSE" },
  { value: "approved", label: "Disetujui" },
  { value: "rejected", label: "Ditolak" },
];

export default function Permits() {
  const { user } = useAuth();
  const [filter, setFilter] = useState("all");
  const permits = useMemo(() => {
    const allPermits = getPermits();
    const scoped = user.role === "vendor_admin"
      ? allPermits.filter((permit) => permit.vendorId === user.vendorId)
      : user.role === "security"
        ? allPermits.filter((permit) => permit.status === "approved")
        : allPermits;
    return scoped.slice().reverse();
  }, [user.role, user.vendorId]);

  const canCreate = ["hse_admin", "supervisor", "vendor_admin"].includes(user.role);

  const filtered = permits.filter((p) => {
    if (filter === "all") return true;
    if (filter === "rejected") return p.status.startsWith("rejected");
    return p.status === filter;
  });

  return (
    <div className="space-y-5" data-testid="permits-page">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList data-testid="permit-status-tabs">
            {FILTERS.map((f) => (
              <TabsTrigger key={f.value} value={f.value} data-testid={`permit-filter-${f.value}`}>{f.label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {canCreate && (
          <Button asChild data-testid="new-permit-button">
            <Link to="/permits/baru"><Plus className="h-4 w-4" /> Ajukan Izin Kerja</Link>
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <Table data-testid="permit-table">
          <TableHeader>
            <TableRow>
              <TableHead>No. Registrasi</TableHead>
              <TableHead>Kategori</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Lokasi</TableHead>
              <TableHead>Tanggal Kerja</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((p) => (
              <TableRow key={p.id} data-testid={`permit-row-${p.id}`}>
                <TableCell className="font-mono text-xs">{p.regNumber || "Belum Terbit"}</TableCell>
                <TableCell>{CATEGORY_LABELS[p.category]}</TableCell>
                <TableCell>{getVendorById(p.vendorId)?.name}</TableCell>
                <TableCell>{p.location}</TableCell>
                <TableCell>{format(new Date(p.workDate), "dd MMM yyyy", { locale: idLocale })}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={STATUS_META[p.status]?.className}>{STATUS_META[p.status]?.label}</Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Button asChild size="sm" variant="ghost" data-testid={`permit-view-button-${p.id}`}>
                    <Link to={`/permits/${p.id}`}><Eye className="h-4 w-4" /> Detail</Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-slate-400">Tidak ada data izin kerja.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
