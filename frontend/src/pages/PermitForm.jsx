import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useAuth } from "@/context/AuthContext";
import { getVendors, getWorkersByVendor, addPermit, getPermitEligibility } from "@/lib/storage";
import { CATEGORIES, LOCATIONS, getAPDItemsForCategory } from "@/lib/permitConfig";

export default function PermitForm() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const vendors = useMemo(() => {
    const allVendors = getVendors();
    return user.role === "vendor_admin" ? allVendors.filter((vendor) => vendor.id === user.vendorId) : allVendors;
  }, [user.role, user.vendorId]);

  const [vendorId, setVendorId] = useState("");
  const [category, setCategory] = useState("general");
  const [workerIds, setWorkerIds] = useState([]);
  const [location, setLocation] = useState("");
  const [workDate, setWorkDate] = useState("");
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("17:00");
  const [description, setDescription] = useState("");
  const [apd, setApd] = useState({});

  const apdItems = useMemo(() => getAPDItemsForCategory(category), [category]);
  const workers = vendorId ? getWorkersByVendor(vendorId) : [];

  const toggleWorker = (id) => {
    setWorkerIds((prev) => (prev.includes(id) ? prev.filter((w) => w !== id) : [...prev, id]));
  };
  const toggleApd = (key, checked) => setApd((prev) => ({ ...prev, [key]: checked }));

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!vendorId || workerIds.length === 0 || !location || !workDate || !description) {
      toast.error("Lengkapi seluruh data wajib sebelum mengajukan izin kerja.");
      return;
    }
    const apdFull = Object.fromEntries(apdItems.map((item) => [item.key, !!apd[item.key]]));
    const eligibilityIssues = getPermitEligibility(vendorId, workerIds, apdFull, category, { workDate, startTime, endTime });
    if (eligibilityIssues.length) {
      toast.error(eligibilityIssues[0]);
      return;
    }
    const permit = addPermit({
      category, vendorId, workerIds, location, workDate, startTime, endTime, description,
      apd: apdFull, submittedBy: user.name, submittedByRole: user.role,
    });
    if (!permit) {
      toast.error("Pengajuan diblokir karena data vendor, pekerja, atau keselamatan tidak memenuhi syarat.");
      return;
    }
    toast.success("Izin kerja berhasil diajukan dan menunggu persetujuan Supervisor Area.");
    navigate(`/permits/${permit.id}`);
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-3xl space-y-5" data-testid="permit-form">
      <Card className="border-slate-200">
        <CardHeader><CardTitle className="font-heading text-base">Informasi Pekerjaan</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Kategori Risiko Pekerjaan</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger data-testid="permit-form-category"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Perusahaan Vendor</Label>
            <Select value={vendorId} onValueChange={(v) => { setVendorId(v); setWorkerIds([]); }}>
              <SelectTrigger data-testid="permit-form-vendor"><SelectValue placeholder="Pilih vendor" /></SelectTrigger>
              <SelectContent>
                {vendors.map((v) => <SelectItem key={v.id} value={v.id} disabled={v.status !== "Terverifikasi"}>{v.name}{v.status !== "Terverifikasi" ? " (Ditangguhkan)" : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Lokasi Kerja</Label>
            <Select value={location} onValueChange={setLocation}>
              <SelectTrigger data-testid="permit-form-location"><SelectValue placeholder="Pilih lokasi" /></SelectTrigger>
              <SelectContent>
                {LOCATIONS.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Tanggal Kerja</Label>
            <Input type="date" required value={workDate} onChange={(e) => setWorkDate(e.target.value)} data-testid="permit-form-date" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Jam Mulai</Label><Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} data-testid="permit-form-start-time" /></div>
            <div className="space-y-1.5"><Label>Jam Selesai</Label><Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} data-testid="permit-form-end-time" /></div>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Uraian Pekerjaan</Label>
            <Textarea required rows={3} value={description} onChange={(e) => setDescription(e.target.value)} data-testid="permit-form-description" />
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader><CardTitle className="font-heading text-base">Pekerja yang Ditugaskan</CardTitle></CardHeader>
        <CardContent>
          {!vendorId && <p className="text-sm text-slate-400">Pilih vendor terlebih dahulu.</p>}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {workers.map((w) => (
              <label key={w.id} className="flex items-center gap-2.5 rounded-lg border border-slate-100 p-2.5 text-sm" data-testid={`permit-form-worker-${w.id}`}>
                <Checkbox checked={workerIds.includes(w.id)} onCheckedChange={() => toggleWorker(w.id)} />
                <div>
                  <p className="font-medium text-slate-700">{w.name}</p>
                  <p className="text-xs text-slate-400">{w.posisi}</p>
                </div>
              </label>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader><CardTitle className="font-heading text-base">Checklist APD & Syarat Keselamatan</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {apdItems.map((item) => (
            <label key={item.key} className="flex items-center gap-2.5 rounded-lg border border-slate-100 p-2.5 text-sm" data-testid={`permit-form-apd-${item.key}`}>
              <Checkbox checked={!!apd[item.key]} onCheckedChange={(c) => toggleApd(item.key, c)} />
              {item.label}
            </label>
          ))}
        </CardContent>
      </Card>

      <div className="flex justify-end gap-3">
        <Button type="button" variant="outline" onClick={() => navigate("/permits")}>Batal</Button>
        <Button type="submit" data-testid="permit-form-submit">Ajukan Izin Kerja</Button>
      </div>
    </form>
  );
}
