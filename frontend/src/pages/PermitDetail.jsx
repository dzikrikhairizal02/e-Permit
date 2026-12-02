import { useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { toast } from "sonner";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { CheckCircle2, XCircle, Printer, ArrowLeft, Clock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/AuthContext";
import { getPermitById, getVendorById, getWorkerById, approvePermitStage, rejectPermitStage, getPermitEligibility } from "@/lib/storage";
import { CATEGORY_LABELS, STATUS_META, getAPDItemsForCategory } from "@/lib/permitConfig";

export default function PermitDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [, forceUpdate] = useState(0);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState("");

  const permit = getPermitById(id);
  if (!permit) return <p className="text-sm text-slate-500">Izin kerja tidak ditemukan.</p>;
  if (user.role === "vendor_admin" && permit.vendorId !== user.vendorId) return <p className="text-sm text-slate-500">Izin kerja tidak ditemukan.</p>;
  if (user.role === "security" && permit.status !== "approved") return <p className="text-sm text-slate-500">Izin kerja tidak ditemukan.</p>;

  const vendor = getVendorById(permit.vendorId);
  const apdItems = getAPDItemsForCategory(permit.category);
  const refresh = () => forceUpdate((n) => n + 1);

  const canApproveSupervisor = user.role === "supervisor" && permit.status === "pending_supervisor";
  const canApproveHSE = user.role === "hse_admin" && permit.status === "pending_hse";
  const stage = canApproveHSE ? "hse" : canApproveSupervisor ? "supervisor" : null;

  const handleApprove = () => {
    const issues = getPermitEligibility(permit.vendorId, permit.workerIds, permit.apd, permit.category, permit);
    if (issues.length) {
      toast.error(`Persetujuan diblokir: ${issues[0]}`);
      return;
    }
    if (!approvePermitStage(id, stage, user.name, user.role)) {
      toast.error("Izin tidak lagi berada pada tahap persetujuan ini atau tidak memenuhi syarat K3.");
      return;
    }
    toast.success(stage === "hse" ? "Izin kerja disetujui final. PTW & Gate Pass telah diterbitkan." : "Izin kerja disetujui, menunggu persetujuan Admin HSE.");
    refresh();
  };
  const handleReject = () => {
    if (!rejectNote.trim()) {
      toast.error("Catatan alasan penolakan wajib diisi.");
      return;
    }
    if (!rejectPermitStage(id, stage, user.name, user.role, rejectNote)) {
      toast.error("Izin tidak lagi berada pada tahap yang dapat ditolak.");
      return;
    }
    toast.error("Izin kerja ditolak.");
    setRejectOpen(false);
    setRejectNote("");
    refresh();
  };

  const fmtDateTime = (iso) => (iso ? format(new Date(iso), "dd MMM yyyy, HH:mm", { locale: idLocale }) : "-");

  return (
    <div className="max-w-3xl space-y-5" data-testid="permit-detail-page">
      <Button variant="ghost" size="sm" onClick={() => navigate("/permits")} className="-ml-2">
        <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Izin Kerja
      </Button>

      <Card className="border-slate-200">
        <CardHeader className="flex flex-row items-start justify-between">
          <div>
            <CardTitle className="font-heading text-lg">{CATEGORY_LABELS[permit.category]}</CardTitle>
            <p className="font-mono text-xs text-slate-400">{permit.regNumber || "No. registrasi belum terbit"}</p>
          </div>
          <Badge variant="outline" className={STATUS_META[permit.status]?.className} data-testid="permit-detail-status">
            {STATUS_META[permit.status]?.label}
          </Badge>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div><p className="text-xs text-slate-400">Vendor</p><p className="font-medium">{vendor?.name}</p></div>
          <div><p className="text-xs text-slate-400">Lokasi</p><p className="font-medium">{permit.location}</p></div>
          <div><p className="text-xs text-slate-400">Tanggal Kerja</p><p className="font-medium">{format(new Date(permit.workDate), "dd MMMM yyyy", { locale: idLocale })}</p></div>
          <div><p className="text-xs text-slate-400">Jam Kerja</p><p className="font-medium">{permit.startTime} - {permit.endTime} WIB</p></div>
          <div className="sm:col-span-2"><p className="text-xs text-slate-400">Uraian Pekerjaan</p><p className="font-medium">{permit.description}</p></div>
          <div className="sm:col-span-2"><p className="text-xs text-slate-400">Pekerja Ditugaskan</p>
            <p className="font-medium">{permit.workerIds.map((wid) => getWorkerById(wid)?.name).join(", ")}</p>
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader><CardTitle className="font-heading text-base">Checklist APD & Keselamatan</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {apdItems.map((item) => (
            <div key={item.key} className="flex items-center gap-2 text-sm">
              {permit.apd?.[item.key] ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-slate-300" />}
              {item.label}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader><CardTitle className="font-heading text-base">Riwayat Persetujuan</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-4 w-4 text-slate-400" />
            <div><p className="text-sm font-medium">Diajukan oleh {permit.submittedBy}</p><p className="text-xs text-slate-400">{fmtDateTime(permit.submittedAt)}</p></div>
          </div>
          {permit.supervisorApproval && (
            <div className="flex items-start gap-3">
              {permit.supervisorApproval.status === "approved" ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 text-red-600" />}
              <div>
                <p className="text-sm font-medium">{permit.supervisorApproval.status === "approved" ? "Disetujui" : "Ditolak"} oleh Supervisor Area - {permit.supervisorApproval.by}</p>
                <p className="text-xs text-slate-400">{fmtDateTime(permit.supervisorApproval.at)}</p>
                {permit.supervisorApproval.note && <p className="mt-1 rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{permit.supervisorApproval.note}</p>}
              </div>
            </div>
          )}
          {permit.hseApproval && (
            <div className="flex items-start gap-3">
              {permit.hseApproval.status === "approved" ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 text-red-600" />}
              <div>
                <p className="text-sm font-medium">{permit.hseApproval.status === "approved" ? "Disetujui Final" : "Ditolak"} oleh Admin HSE - {permit.hseApproval.by}</p>
                <p className="text-xs text-slate-400">{fmtDateTime(permit.hseApproval.at)}</p>
                {permit.hseApproval.note && <p className="mt-1 rounded-md bg-red-50 px-2 py-1 text-xs text-red-700">{permit.hseApproval.note}</p>}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap justify-end gap-3">
        {permit.status === "approved" && (
          <Button asChild variant="outline" data-testid="permit-print-button">
            <Link to={`/permits/${permit.id}/cetak`} target="_blank"><Printer className="h-4 w-4" /> Cetak PTW & Gate Pass</Link>
          </Button>
        )}
        {stage && (
          <>
            <Button variant="outline" className="border-red-300 text-red-600 hover:bg-red-50" onClick={() => setRejectOpen(true)} data-testid={`reject-button-${permit.id}`}>
              <XCircle className="h-4 w-4" /> Tolak
            </Button>
            <Button onClick={handleApprove} data-testid={`approve-button-${permit.id}`}>
              <CheckCircle2 className="h-4 w-4" /> {stage === "hse" ? "Setujui Final" : "Setujui"}
            </Button>
          </>
        )}
      </div>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent data-testid="reject-dialog">
          <DialogHeader><DialogTitle>Tolak Izin Kerja</DialogTitle></DialogHeader>
          <Textarea placeholder="Tuliskan alasan penolakan..." value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} data-testid="reject-reason-textarea" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>Batal</Button>
            <Button variant="destructive" onClick={handleReject} data-testid="reject-confirm-button">Tolak Izin Kerja</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
