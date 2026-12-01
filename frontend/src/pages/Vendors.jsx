import { useState } from "react";
import { Plus, Phone, FileBadge2, Users as UsersIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useAuth } from "@/context/AuthContext";
import { getVendors, getWorkersByVendor, addVendor, addWorker } from "@/lib/storage";
import { COMPLIANCE_META } from "@/lib/permitConfig";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";

const emptyVendor = { name: "", bidang: "", npwp: "", picName: "", picPhone: "", bpjsNumber: "", bpjsExpiry: "", k3CertNumber: "", k3CertExpiry: "" };
const emptyWorker = { name: "", nik: "", posisi: "", sioNumber: "", sioExpiry: "" };

export default function Vendors() {
  const { user } = useAuth();
  const [vendors, setVendors] = useState(getVendors());
  const [selected, setSelected] = useState(null);
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [showAddWorker, setShowAddWorker] = useState(false);
  const [vendorForm, setVendorForm] = useState(emptyVendor);
  const [workerForm, setWorkerForm] = useState(emptyWorker);

  const canManage = ["hse_admin", "vendor_admin"].includes(user.role);
  const workers = selected ? getWorkersByVendor(selected.id) : [];

  const refresh = () => setVendors(getVendors());

  const handleAddVendor = (e) => {
    e.preventDefault();
    addVendor({ ...vendorForm, status: "Terverifikasi" });
    setVendorForm(emptyVendor);
    setShowAddVendor(false);
    refresh();
  };

  const handleAddWorker = (e) => {
    e.preventDefault();
    addWorker({ ...workerForm, vendorId: selected.id });
    setWorkerForm(emptyWorker);
    setShowAddWorker(false);
  };

  const fmt = (d) => (d ? format(new Date(d), "dd MMM yyyy", { locale: idLocale }) : "-");

  return (
    <div className="space-y-5" data-testid="vendors-page">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{vendors.length} perusahaan kontraktor terdaftar</p>
        {canManage && (
          <Button onClick={() => setShowAddVendor(true)} data-testid="add-vendor-button">
            <Plus className="h-4 w-4" /> Tambah Vendor
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {vendors.map((v) => (
          <Card
            key={v.id}
            className="cursor-pointer border-slate-200 transition hover:shadow-md"
            onClick={() => setSelected(v)}
            data-testid={`vendor-card-${v.id}`}
          >
            <CardContent className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-heading font-semibold text-slate-800">{v.name}</p>
                  <p className="text-xs text-slate-500">{v.bidang}</p>
                </div>
                <Badge variant="outline" className={COMPLIANCE_META[v.status]}>{v.status}</Badge>
              </div>
              <div className="space-y-1 text-xs text-slate-500">
                <p className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" /> {v.picName} &middot; {v.picPhone}</p>
                <p className="flex items-center gap-1.5"><FileBadge2 className="h-3.5 w-3.5" /> BPJS s.d. {fmt(v.bpjsExpiry)}</p>
                <p className="flex items-center gap-1.5"><UsersIcon className="h-3.5 w-3.5" /> {getWorkersByVendor(v.id).length} pekerja terdaftar</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg" data-testid="vendor-detail-sheet">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle className="font-heading">{selected.name}</SheetTitle>
              </SheetHeader>
              <div className="mt-4 space-y-4">
                <Badge variant="outline" className={COMPLIANCE_META[selected.status]}>{selected.status}</Badge>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div><p className="text-xs text-slate-400">Bidang Usaha</p><p className="font-medium">{selected.bidang}</p></div>
                  <div><p className="text-xs text-slate-400">NPWP</p><p className="font-medium">{selected.npwp}</p></div>
                  <div><p className="text-xs text-slate-400">PIC</p><p className="font-medium">{selected.picName}</p></div>
                  <div><p className="text-xs text-slate-400">Telepon PIC</p><p className="font-medium">{selected.picPhone}</p></div>
                  <div><p className="text-xs text-slate-400">No. BPJS Ketenagakerjaan</p><p className="font-medium">{selected.bpjsNumber}</p></div>
                  <div><p className="text-xs text-slate-400">Berlaku s.d.</p><p className="font-medium">{fmt(selected.bpjsExpiry)}</p></div>
                  <div><p className="text-xs text-slate-400">No. Sertifikat K3/SIO</p><p className="font-medium">{selected.k3CertNumber}</p></div>
                  <div><p className="text-xs text-slate-400">Berlaku s.d.</p><p className="font-medium">{fmt(selected.k3CertExpiry)}</p></div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <p className="font-heading text-sm font-semibold">Daftar Personel</p>
                  {canManage && (
                    <Button size="sm" variant="outline" onClick={() => setShowAddWorker(true)} data-testid="add-worker-button">
                      <Plus className="h-3.5 w-3.5" /> Pekerja
                    </Button>
                  )}
                </div>
                <Table data-testid={`worker-table-${selected.id}`}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nama</TableHead>
                      <TableHead>Posisi</TableHead>
                      <TableHead>No. SIO/Sertifikat</TableHead>
                      <TableHead>Berlaku s.d.</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {workers.map((w) => (
                      <TableRow key={w.id} data-testid={`worker-row-${w.id}`}>
                        <TableCell className="font-medium">{w.name}</TableCell>
                        <TableCell>{w.posisi}</TableCell>
                        <TableCell className="font-mono text-xs">{w.sioNumber}</TableCell>
                        <TableCell>{fmt(w.sioExpiry)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={showAddVendor} onOpenChange={setShowAddVendor}>
        <DialogContent data-testid="add-vendor-dialog">
          <DialogHeader><DialogTitle>Tambah Vendor Baru</DialogTitle></DialogHeader>
          <form onSubmit={handleAddVendor} className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1"><Label>Nama Perusahaan</Label><Input required value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} data-testid="vendor-form-name" /></div>
            <div className="col-span-2 space-y-1"><Label>Bidang Usaha</Label><Input required value={vendorForm.bidang} onChange={(e) => setVendorForm({ ...vendorForm, bidang: e.target.value })} /></div>
            <div className="space-y-1"><Label>NPWP</Label><Input value={vendorForm.npwp} onChange={(e) => setVendorForm({ ...vendorForm, npwp: e.target.value })} /></div>
            <div className="space-y-1"><Label>Nama PIC</Label><Input value={vendorForm.picName} onChange={(e) => setVendorForm({ ...vendorForm, picName: e.target.value })} /></div>
            <div className="space-y-1"><Label>Telepon PIC</Label><Input value={vendorForm.picPhone} onChange={(e) => setVendorForm({ ...vendorForm, picPhone: e.target.value })} /></div>
            <div className="space-y-1"><Label>No. BPJS TK</Label><Input value={vendorForm.bpjsNumber} onChange={(e) => setVendorForm({ ...vendorForm, bpjsNumber: e.target.value })} /></div>
            <div className="space-y-1"><Label>BPJS Berlaku s.d.</Label><Input type="date" required value={vendorForm.bpjsExpiry} onChange={(e) => setVendorForm({ ...vendorForm, bpjsExpiry: e.target.value })} /></div>
            <div className="space-y-1"><Label>No. Sertifikat K3/SIO</Label><Input value={vendorForm.k3CertNumber} onChange={(e) => setVendorForm({ ...vendorForm, k3CertNumber: e.target.value })} /></div>
            <div className="col-span-2 space-y-1"><Label>Sertifikat K3 Berlaku s.d.</Label><Input type="date" required value={vendorForm.k3CertExpiry} onChange={(e) => setVendorForm({ ...vendorForm, k3CertExpiry: e.target.value })} /></div>
            <DialogFooter className="col-span-2">
              <Button type="submit" data-testid="vendor-form-submit">Simpan Vendor</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showAddWorker} onOpenChange={setShowAddWorker}>
        <DialogContent data-testid="add-worker-dialog">
          <DialogHeader><DialogTitle>Tambah Personel - {selected?.name}</DialogTitle></DialogHeader>
          <form onSubmit={handleAddWorker} className="space-y-3">
            <div className="space-y-1"><Label>Nama Pekerja</Label><Input required value={workerForm.name} onChange={(e) => setWorkerForm({ ...workerForm, name: e.target.value })} data-testid="worker-form-name" /></div>
            <div className="space-y-1"><Label>NIK</Label><Input value={workerForm.nik} onChange={(e) => setWorkerForm({ ...workerForm, nik: e.target.value })} /></div>
            <div className="space-y-1"><Label>Posisi / Jabatan</Label><Input required value={workerForm.posisi} onChange={(e) => setWorkerForm({ ...workerForm, posisi: e.target.value })} /></div>
            <div className="space-y-1"><Label>No. SIO/Sertifikat</Label><Input value={workerForm.sioNumber} onChange={(e) => setWorkerForm({ ...workerForm, sioNumber: e.target.value })} /></div>
            <div className="space-y-1"><Label>Berlaku s.d.</Label><Input type="date" required value={workerForm.sioExpiry} onChange={(e) => setWorkerForm({ ...workerForm, sioExpiry: e.target.value })} /></div>
            <DialogFooter>
              <Button type="submit" data-testid="worker-form-submit">Simpan Pekerja</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
