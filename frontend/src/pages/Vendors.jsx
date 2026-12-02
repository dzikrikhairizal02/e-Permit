import { useEffect, useState } from "react";
import { Plus, Phone, FileBadge2, Users as UsersIcon, Upload, Download } from "lucide-react";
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
import { getVendors, getWorkersByVendor, getSites, addVendor, addWorker, updateVendor, updateWorker, getVendorReadinessIssues, getWorkerReadinessIssues } from "@/lib/storage";
import { COMPLIANCE_META } from "@/lib/permitConfig";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { apiRequest, downloadBackendDocument, STORAGE_MODE } from "@/lib/backendApi";

const emptyVendor = { name: "", bidang: "", npwp: "", picName: "", picPhone: "", bpjsNumber: "", bpjsExpiry: "", k3CertNumber: "", k3CertExpiry: "", siteId: "" };
const WORKER_COMPETENCIES = [
  { key: "hot_work", label: "Pekerjaan Panas / Pengelasan" },
  { key: "height", label: "Bekerja di Ketinggian" },
  { key: "confined_space", label: "Ruang Terbatas" },
  { key: "electrical", label: "Keselamatan Kelistrikan / LOTO" },
];
const emptyWorker = { name: "", nik: "", posisi: "", sioNumber: "", sioExpiry: "", inductionExpiry: "", medicalClearanceExpiry: "", competencies: {} };
const VENDOR_DOCUMENTS = [{ value: "bpjs", label: "BPJS Ketenagakerjaan" }, { value: "k3_cert", label: "Sertifikat K3 Vendor" }];
const WORKER_DOCUMENTS = [
  { value: "sio", label: "SIO / Sertifikat Profesi" },
  { value: "induction", label: "Sertifikat Induksi K3" },
  { value: "medical", label: "Surat Keterangan Sehat" },
  ...WORKER_COMPETENCIES.map(({ key, label }) => ({ value: `competency_${key}`, label: `Kompetensi ${label}` })),
];

export default function Vendors() {
  const { user } = useAuth();
  const [vendors, setVendors] = useState(getVendors());
  const [sites] = useState(getSites());
  const [selected, setSelected] = useState(null);
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [showAddWorker, setShowAddWorker] = useState(false);
  const [vendorForm, setVendorForm] = useState(emptyVendor);
  const [workerForm, setWorkerForm] = useState(emptyWorker);
  const [editingVendorId, setEditingVendorId] = useState(null);
  const [editingWorkerId, setEditingWorkerId] = useState(null);
  const [documentResourceType, setDocumentResourceType] = useState("vendor");
  const [documentWorkerId, setDocumentWorkerId] = useState("");
  const [documentCategory, setDocumentCategory] = useState("bpjs");
  const [documentFile, setDocumentFile] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [documentError, setDocumentError] = useState("");
  const [documentsLoading, setDocumentsLoading] = useState(false);

  const canManage = user.role === "hse_admin" || (user.role === "vendor_admin" && selected?.id === user.vendorId);
  const visibleVendors = user.role === "vendor_admin"
    ? vendors.filter((vendor) => vendor.id === user.vendorId)
    : vendors;
  const workers = selected ? getWorkersByVendor(selected.id) : [];
  const documentResourceId = documentResourceType === "vendor" ? selected?.id : documentWorkerId;
  const documentCategories = documentResourceType === "vendor" ? VENDOR_DOCUMENTS : WORKER_DOCUMENTS;

  useEffect(() => {
    if (STORAGE_MODE !== "backend" || !documentResourceId) {
      setDocuments([]);
      return undefined;
    }
    let active = true;
    setDocumentsLoading(true);
    setDocumentError("");
    const params = new URLSearchParams({ resourceType: documentResourceType, resourceId: documentResourceId });
    apiRequest(`/documents?${params}`)
      .then((response) => {
        if (active) setDocuments(response.documents);
      })
      .catch((error) => {
        if (active) setDocumentError(error.message);
      })
      .finally(() => {
        if (active) setDocumentsLoading(false);
      });
    return () => { active = false; };
  }, [selected?.id, documentResourceId, documentResourceType]);

  const refresh = () => {
    const updatedVendors = getVendors();
    setVendors(updatedVendors);
    if (selected) setSelected(updatedVendors.find((vendor) => vendor.id === selected.id) || null);
  };

  const handleAddVendor = (e) => {
    e.preventDefault();
    if (editingVendorId) updateVendor(editingVendorId, vendorForm);
    else addVendor({ ...vendorForm, siteId: vendorForm.siteId || sites[0]?.id, status: "Terverifikasi" });
    setVendorForm(emptyVendor);
    setEditingVendorId(null);
    setShowAddVendor(false);
    refresh();
  };

  const handleAddWorker = (e) => {
    e.preventDefault();
    if (editingWorkerId) updateWorker(editingWorkerId, workerForm);
    else addWorker({ ...workerForm, vendorId: selected.id, siteId: selected.siteId });
    setWorkerForm(emptyWorker);
    setEditingWorkerId(null);
    setShowAddWorker(false);
  };

  const handleUploadDocument = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!documentFile || !documentResourceId) {
      setDocumentError("Pilih objek dan file bukti terlebih dahulu.");
      return;
    }
    const formData = new FormData();
    formData.append("resourceType", documentResourceType);
    formData.append("resourceId", documentResourceId);
    formData.append("category", documentCategory);
    formData.append("file", documentFile);
    try {
      await apiRequest("/documents", { method: "POST", body: formData });
      setDocumentFile(null);
      form.reset();
      const params = new URLSearchParams({ resourceType: documentResourceType, resourceId: documentResourceId });
      const response = await apiRequest(`/documents?${params}`);
      setDocuments(response.documents);
      setDocumentError("");
    } catch (error) {
      setDocumentError(error.message);
    }
  };

  const handleDownloadDocument = async (document) => {
    try {
      await downloadBackendDocument(document.id);
    } catch (error) {
      setDocumentError(error.message);
    }
  };

  const editVendor = () => {
    setVendorForm({
      name: selected.name, bidang: selected.bidang, npwp: selected.npwp, picName: selected.picName,
      picPhone: selected.picPhone, bpjsNumber: selected.bpjsNumber, bpjsExpiry: selected.bpjsExpiry,
      k3CertNumber: selected.k3CertNumber, k3CertExpiry: selected.k3CertExpiry, status: selected.status,
      siteId: selected.siteId,
    });
    setEditingVendorId(selected.id);
    setShowAddVendor(true);
  };
  const editWorker = (worker) => {
    setWorkerForm({
      name: worker.name,
      nik: worker.nik,
      posisi: worker.posisi,
      sioNumber: worker.sioNumber,
      sioExpiry: worker.sioExpiry,
      inductionExpiry: worker.inductionExpiry || "",
      medicalClearanceExpiry: worker.medicalClearanceExpiry || "",
      competencies: worker.competencies || {},
    });
    setEditingWorkerId(worker.id);
    setShowAddWorker(true);
  };

  const fmt = (d) => (d ? format(new Date(d), "dd MMM yyyy", { locale: idLocale }) : "-");

  return (
    <div className="space-y-5" data-testid="vendors-page">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{visibleVendors.length} perusahaan kontraktor terdaftar</p>
        {user.role === "hse_admin" && (
          <Button onClick={() => { setEditingVendorId(null); setVendorForm(emptyVendor); setShowAddVendor(true); }} data-testid="add-vendor-button">
            <Plus className="h-4 w-4" /> Tambah Vendor
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibleVendors.map((v) => (
          <Card
            key={v.id}
            className="cursor-pointer border-slate-200 transition hover:shadow-md"
            onClick={() => {
              setSelected(v);
              setDocumentResourceType("vendor");
              setDocumentWorkerId("");
              setDocumentCategory("bpjs");
            }}
            data-testid={`vendor-card-${v.id}`}
          >
            <CardContent className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-heading font-semibold text-slate-800">{v.name}</p>
                  <p className="text-xs text-slate-500">{v.bidang}</p>
                  <p className="text-xs text-slate-400">{sites.find((site) => site.id === v.siteId)?.name || "Site belum ditentukan"}</p>
                </div>
                <Badge variant="outline" className={COMPLIANCE_META[v.status]}>{v.status}</Badge>
              </div>
              <div className="space-y-1 text-xs text-slate-500">
                {getVendorReadinessIssues(v, format(new Date(), "yyyy-MM-dd")).length
                  ? <Badge variant="outline" className="border-amber-300 text-amber-700">Dokumen perlu diperbarui</Badge>
                  : <Badge variant="outline" className="border-emerald-300 text-emerald-700">Dokumen vendor valid</Badge>}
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
                <div className="flex items-center justify-between">
                  <Badge variant="outline" className={COMPLIANCE_META[selected.status]}>{selected.status}</Badge>
                  {user.role === "hse_admin" && <Button size="sm" variant="outline" onClick={editVendor}>Edit Vendor</Button>}
                </div>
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
                    <Button size="sm" variant="outline" onClick={() => { setEditingWorkerId(null); setWorkerForm(emptyWorker); setShowAddWorker(true); }} data-testid="add-worker-button">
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
                      <TableHead>Kesiapan Izin</TableHead>
                      {user.role === "hse_admin" && <TableHead>Aksi</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {workers.map((w) => (
                      <TableRow key={w.id} data-testid={`worker-row-${w.id}`}>
                        <TableCell className="font-medium">{w.name}</TableCell>
                        <TableCell>{w.posisi}</TableCell>
                        <TableCell className="font-mono text-xs">{w.sioNumber}</TableCell>
                        <TableCell>{fmt(w.sioExpiry)}</TableCell>
                        <TableCell>
                          {getWorkerReadinessIssues(w, format(new Date(), "yyyy-MM-dd")).length
                            ? <Badge variant="outline" className="border-amber-300 text-amber-700">Perlu verifikasi</Badge>
                            : <Badge variant="outline" className="border-emerald-300 text-emerald-700">Siap dasar</Badge>}
                        </TableCell>
                        {user.role === "hse_admin" && <TableCell><Button size="sm" variant="outline" onClick={() => editWorker(w)}>Edit</Button></TableCell>}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <section className="space-y-3 rounded-lg border border-slate-200 p-4" data-testid="vendor-document-register">
                  <div>
                    <h3 className="font-heading text-sm font-semibold">Register Bukti Kepatuhan</h3>
                    <p className="mt-1 text-xs text-slate-500">File PDF/JPEG/PNG, maksimal 10 MB per versi.</p>
                  </div>
                  {STORAGE_MODE === "backend" ? (
                    <>
                      {(user.role === "hse_admin" || user.role === "vendor_admin") && (
                        <form onSubmit={handleUploadDocument} className="grid gap-2 sm:grid-cols-2">
                          <Select value={documentResourceType} onValueChange={(value) => {
                            setDocumentResourceType(value);
                            setDocumentCategory(value === "vendor" ? "bpjs" : "sio");
                            setDocumentWorkerId(workers[0]?.id || "");
                          }}>
                            <SelectTrigger data-testid="document-resource-type"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="vendor">Dokumen perusahaan</SelectItem>
                              <SelectItem value="worker">Dokumen pekerja</SelectItem>
                            </SelectContent>
                          </Select>
                          {documentResourceType === "worker" && (
                            <Select value={documentWorkerId} onValueChange={setDocumentWorkerId}>
                              <SelectTrigger data-testid="document-worker-select"><SelectValue placeholder="Pilih pekerja" /></SelectTrigger>
                              <SelectContent>{workers.map((worker) => <SelectItem key={worker.id} value={worker.id}>{worker.name}</SelectItem>)}</SelectContent>
                            </Select>
                          )}
                          <Select value={documentCategory} onValueChange={setDocumentCategory}>
                            <SelectTrigger data-testid="document-category"><SelectValue /></SelectTrigger>
                            <SelectContent>{documentCategories.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
                          </Select>
                          <Input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required
                            onChange={(event) => setDocumentFile(event.target.files?.[0] || null)} data-testid="document-file-input" />
                          <Button type="submit" className="sm:col-span-2" disabled={!documentResourceId}><Upload className="h-4 w-4" /> Unggah Bukti</Button>
                        </form>
                      )}
                      {documentError && <p role="alert" className="text-sm text-red-600">{documentError}</p>}
                      {documentsLoading ? <p className="text-sm text-slate-500">Memuat register dokumen...</p> : (
                        <div className="divide-y divide-slate-100">
                          {documents.map((document) => (
                            <div key={document.id} className="flex items-center justify-between gap-3 py-2" data-testid={`document-row-${document.id}`}>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium">{document.fileName}</p>
                                <p className="text-xs text-slate-500">{document.category} · v{document.version} · {fmt(document.uploadedAt)}</p>
                              </div>
                              <Button type="button" size="sm" variant="outline" onClick={() => handleDownloadDocument(document)} aria-label={`Unduh ${document.fileName}`}>
                                <Download className="h-4 w-4" />
                              </Button>
                            </div>
                          ))}
                          {!documents.length && !documentError && <p className="py-2 text-sm text-slate-500">Belum ada bukti dokumen untuk objek ini.</p>}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-slate-500">Unggah bukti dokumen tersedia pada mode backend dengan penyimpanan filesystem atau S3 yang dikonfigurasi.</p>
                  )}
                </section>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={showAddVendor} onOpenChange={setShowAddVendor}>
        <DialogContent data-testid="add-vendor-dialog">
          <DialogHeader><DialogTitle>{editingVendorId ? "Perbarui Data Vendor" : "Tambah Vendor Baru"}</DialogTitle></DialogHeader>
          <form onSubmit={handleAddVendor} className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1"><Label>Nama Perusahaan</Label><Input required value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} data-testid="vendor-form-name" /></div>
            <div className="col-span-2 space-y-1"><Label>Bidang Usaha</Label><Input required value={vendorForm.bidang} onChange={(e) => setVendorForm({ ...vendorForm, bidang: e.target.value })} /></div>
            <div className="col-span-2 space-y-1">
              <Label>Lokasi / Site</Label>
              <Select value={vendorForm.siteId || sites[0]?.id} disabled={Boolean(editingVendorId)} onValueChange={(siteId) => setVendorForm({ ...vendorForm, siteId })}>
                <SelectTrigger data-testid="vendor-form-site"><SelectValue placeholder="Pilih site" /></SelectTrigger>
                <SelectContent>
                  {sites.filter((site) => site.status === "active").map((site) => <SelectItem key={site.id} value={site.id}>{site.name} ({site.code})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>NPWP</Label><Input value={vendorForm.npwp} onChange={(e) => setVendorForm({ ...vendorForm, npwp: e.target.value })} /></div>
            <div className="space-y-1"><Label>Nama PIC</Label><Input value={vendorForm.picName} onChange={(e) => setVendorForm({ ...vendorForm, picName: e.target.value })} /></div>
            <div className="space-y-1"><Label>Telepon PIC</Label><Input value={vendorForm.picPhone} onChange={(e) => setVendorForm({ ...vendorForm, picPhone: e.target.value })} /></div>
            <div className="space-y-1"><Label>No. BPJS TK</Label><Input value={vendorForm.bpjsNumber} onChange={(e) => setVendorForm({ ...vendorForm, bpjsNumber: e.target.value })} /></div>
            <div className="space-y-1"><Label>BPJS Berlaku s.d.</Label><Input type="date" required value={vendorForm.bpjsExpiry} onChange={(e) => setVendorForm({ ...vendorForm, bpjsExpiry: e.target.value })} /></div>
            <div className="space-y-1"><Label>No. Sertifikat K3/SIO</Label><Input value={vendorForm.k3CertNumber} onChange={(e) => setVendorForm({ ...vendorForm, k3CertNumber: e.target.value })} /></div>
            <div className="col-span-2 space-y-1"><Label>Sertifikat K3 Berlaku s.d.</Label><Input type="date" required value={vendorForm.k3CertExpiry} onChange={(e) => setVendorForm({ ...vendorForm, k3CertExpiry: e.target.value })} /></div>
            <div className="col-span-2 space-y-1">
              <Label>Status Kepatuhan</Label>
              <Select value={vendorForm.status || "Terverifikasi"} onValueChange={(status) => setVendorForm({ ...vendorForm, status })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Terverifikasi">Terverifikasi</SelectItem>
                  <SelectItem value="Ditangguhkan">Ditangguhkan</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter className="col-span-2">
              <Button type="submit" data-testid="vendor-form-submit">{editingVendorId ? "Simpan Perubahan" : "Simpan Vendor"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showAddWorker} onOpenChange={setShowAddWorker}>
        <DialogContent data-testid="add-worker-dialog">
          <DialogHeader><DialogTitle>{editingWorkerId ? "Perbarui Data Personel" : `Tambah Personel - ${selected?.name}`}</DialogTitle></DialogHeader>
          <form onSubmit={handleAddWorker} className="space-y-3">
            <div className="space-y-1"><Label>Nama Pekerja</Label><Input required value={workerForm.name} onChange={(e) => setWorkerForm({ ...workerForm, name: e.target.value })} data-testid="worker-form-name" /></div>
            <div className="space-y-1"><Label>NIK</Label><Input value={workerForm.nik} onChange={(e) => setWorkerForm({ ...workerForm, nik: e.target.value })} /></div>
            <div className="space-y-1"><Label>Posisi / Jabatan</Label><Input required value={workerForm.posisi} onChange={(e) => setWorkerForm({ ...workerForm, posisi: e.target.value })} /></div>
            <div className="space-y-1"><Label>No. SIO/Sertifikat</Label><Input value={workerForm.sioNumber} onChange={(e) => setWorkerForm({ ...workerForm, sioNumber: e.target.value })} /></div>
            <div className="space-y-1"><Label>Berlaku s.d.</Label><Input type="date" required value={workerForm.sioExpiry} onChange={(e) => setWorkerForm({ ...workerForm, sioExpiry: e.target.value })} /></div>
            <div className="space-y-1"><Label>Induksi K3 berlaku s.d.</Label><Input type="date" required value={workerForm.inductionExpiry} onChange={(e) => setWorkerForm({ ...workerForm, inductionExpiry: e.target.value })} data-testid="worker-induction-expiry" /></div>
            <div className="space-y-1"><Label>Surat sehat berlaku s.d.</Label><Input type="date" required value={workerForm.medicalClearanceExpiry} onChange={(e) => setWorkerForm({ ...workerForm, medicalClearanceExpiry: e.target.value })} data-testid="worker-medical-expiry" /></div>
            <div className="col-span-2 space-y-3 rounded-md border border-slate-200 p-3">
              <p className="text-sm font-medium">Kompetensi pekerjaan khusus (isi jika relevan)</p>
              {WORKER_COMPETENCIES.map(({ key, label }) => (
                <div key={key} className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1"><Label>{label} · No. sertifikat</Label><Input value={workerForm.competencies?.[key]?.number || ""} onChange={(e) => setWorkerForm({
                    ...workerForm,
                    competencies: { ...workerForm.competencies, [key]: { ...workerForm.competencies?.[key], number: e.target.value } },
                  })} data-testid={`worker-competency-${key}-number`} /></div>
                  <div className="space-y-1"><Label>Berlaku s.d.</Label><Input type="date" value={workerForm.competencies?.[key]?.expiry || ""} onChange={(e) => setWorkerForm({
                    ...workerForm,
                    competencies: { ...workerForm.competencies, [key]: { ...workerForm.competencies?.[key], expiry: e.target.value } },
                  })} data-testid={`worker-competency-${key}-expiry`} /></div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button type="submit" data-testid="worker-form-submit">{editingWorkerId ? "Simpan Perubahan" : "Simpan Pekerja"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
