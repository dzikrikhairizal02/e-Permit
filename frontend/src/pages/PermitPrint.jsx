import { useParams, Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Printer, ArrowLeft, HardHat, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { getPermitById, getVendorById, getWorkerById, getSettings } from "@/lib/storage";
import { CATEGORY_LABELS, getAPDItemsForCategory } from "@/lib/permitConfig";

export default function PermitPrint() {
  const { id } = useParams();
  const { user } = useAuth();
  const permit = getPermitById(id);
  const settings = getSettings();

  if (!permit || permit.status !== "approved") return <p className="p-8 text-sm text-slate-500">Izin kerja tidak ditemukan atau belum disetujui.</p>;
  if (user.role === "vendor_admin" && permit.vendorId !== user.vendorId) return <p className="p-8 text-sm text-slate-500">Izin kerja tidak ditemukan.</p>;

  const vendor = getVendorById(permit.vendorId);
  const workerNames = permit.workerIds.map((wid) => getWorkerById(wid)?.name).filter(Boolean);
  const apdItems = getAPDItemsForCategory(permit.category);
  const qrValue = JSON.stringify({ reg: permit.regNumber, gatePass: permit.gatePassId });

  return (
    <div className="min-h-screen bg-slate-100 py-8">
      <div className="no-print mx-auto mb-4 flex max-w-3xl items-center justify-between px-4">
        <Button variant="outline" asChild><Link to={`/permits/${permit.id}`}><ArrowLeft className="h-4 w-4" /> Kembali</Link></Button>
        <Button onClick={() => window.print()} data-testid="print-trigger-button"><Printer className="h-4 w-4" /> Cetak / Simpan sebagai PDF</Button>
      </div>

      <div className="print-area mx-auto max-w-3xl space-y-6 bg-white p-8 shadow" data-testid="permit-print-view">
        <div className="flex items-center justify-between border-b-4 border-[#102a4c] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#102a4c] text-amber-400"><HardHat className="h-7 w-7" /></div>
            <div>
              <p className="font-heading text-lg font-bold text-[#102a4c]">{settings.companyName}</p>
              <p className="text-xs text-slate-500">{settings.companyAddress}</p>
              <p className="text-xs text-slate-500">Tel. {settings.companyPhone}</p>
              <p className="text-xs text-slate-500">{settings.letterheadSubtitle}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wide text-slate-400">Surat Izin Kerja</p>
            <p className="font-mono text-sm font-bold text-[#102a4c]">{permit.regNumber}</p>
          </div>
        </div>

        <h1 className="text-center font-heading text-xl font-bold uppercase text-slate-800">
          Permit to Work (PTW) - {CATEGORY_LABELS[permit.category]}
        </h1>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div><p className="text-xs text-slate-400">Perusahaan Vendor</p><p className="font-medium">{vendor?.name}</p></div>
          <div><p className="text-xs text-slate-400">Lokasi Kerja</p><p className="font-medium">{permit.location}</p></div>
          <div><p className="text-xs text-slate-400">Tanggal Kerja</p><p className="font-medium">{format(new Date(permit.workDate), "dd MMMM yyyy", { locale: idLocale })}</p></div>
          <div><p className="text-xs text-slate-400">Jam Kerja</p><p className="font-medium">{permit.startTime} - {permit.endTime} WIB</p></div>
          <div className="col-span-2"><p className="text-xs text-slate-400">Pekerja Ditugaskan</p><p className="font-medium">{workerNames.join(", ")}</p></div>
          <div className="col-span-2"><p className="text-xs text-slate-400">Uraian Pekerjaan</p><p className="font-medium">{permit.description}</p></div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Checklist Alat Pelindung Diri & Syarat Keselamatan</p>
          <div className="grid grid-cols-2 gap-1.5 text-sm">
            {apdItems.map((item) => (
              <div key={item.key} className="flex items-center gap-2">
                {permit.apd?.[item.key] ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-slate-300" />}
                {item.label}
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-6 border-t border-dashed border-slate-300 pt-4 text-sm">
          <div>
            <p className="text-xs text-slate-400">Disetujui oleh Supervisor Area</p>
            <p className="mt-1 font-heading font-semibold text-slate-800">{permit.supervisorApproval?.by}</p>
            <p className="text-xs text-emerald-600">Disetujui secara digital &middot; {permit.supervisorApproval?.at && format(new Date(permit.supervisorApproval.at), "dd MMM yyyy, HH:mm")}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Disetujui Final oleh Admin HSE (K3)</p>
            <p className="mt-1 font-heading font-semibold text-slate-800">{permit.hseApproval?.by}</p>
            <p className="text-xs text-emerald-600">Disetujui secara digital &middot; {permit.hseApproval?.at && format(new Date(permit.hseApproval.at), "dd MMM yyyy, HH:mm")}</p>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border-2 border-dashed border-[#102a4c] p-5" data-testid="gate-pass-card">
          <div>
            <p className="font-heading text-sm font-bold uppercase text-[#102a4c]">Kartu Gate Pass</p>
            <p className="font-mono text-lg font-bold text-slate-800">{permit.gatePassId}</p>
            <p className="mt-1 text-xs text-slate-500">Berlaku untuk tanggal {format(new Date(permit.workDate), "dd MMM yyyy", { locale: idLocale })}</p>
            <p className="text-xs text-slate-500">{workerNames.join(", ")}</p>
            <p className="text-xs text-slate-500">{vendor?.name}</p>
          </div>
          <div className="text-center" data-testid="gate-pass-qr">
            <QRCodeSVG value={qrValue} size={110} />
            <p className="mt-1 text-[10px] text-slate-400">Scan di Pos Gerbang</p>
          </div>
        </div>
      </div>
    </div>
  );
}
