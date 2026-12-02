import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { format } from "date-fns";
import { Search, LogIn, LogOut, ShieldCheck, Camera, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { useAuth } from "@/context/AuthContext";
import {
  findPermitByRegOrGatePass, getVendorById, getWorkerById, getGateLogs,
  getPermitById, checkInWorker, checkOutWorker,
} from "@/lib/storage";
import { CATEGORY_LABELS } from "@/lib/permitConfig";

export default function Security() {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [, setRevision] = useState(0);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef(null);
  const refresh = () => setRevision((n) => n + 1);

  const gateLogs = getGateLogs();
  const onSite = gateLogs.filter((g) => g.checkInAt && !g.checkOutAt);
  const currentTime = format(new Date(), "HH:mm");
  const checkInAllowed = result?.workDate === format(new Date(), "yyyy-MM-dd")
    && currentTime >= result?.startTime
    && currentTime <= result?.endTime;

  const displayPermit = (value) => {
    const permit = findPermitByRegOrGatePass(value);
    if (!permit || permit.status !== "approved") {
      setResult(null);
      setNotFound(true);
      return false;
    }
    setNotFound(false);
    setResult(permit);
    return true;
  };
  const handleSearch = (e) => {
    e.preventDefault();
    displayPermit(query);
  };

  useEffect(() => {
    if (!scanning) return undefined;
    let active = true;
    let stream;
    let timeout;
    const startScan = async () => {
      if (typeof window.BarcodeDetector !== "function") {
        toast.error("Pemindaian QR tidak didukung browser ini. Gunakan pemindai QR sebagai input keyboard.");
        setScanning(false);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const detect = async () => {
          if (!active) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length) {
              const value = codes[0].rawValue;
              setQuery(value);
              displayPermit(value);
              setScanning(false);
              return;
            }
            timeout = window.setTimeout(detect, 400);
          } catch {
            toast.error("QR tidak dapat dibaca. Coba pindai kembali atau masukkan nomor izin.");
            setScanning(false);
          }
        };
        detect();
      } catch {
        toast.error("Kamera tidak dapat diakses. Periksa izin kamera atau gunakan input nomor izin.");
        setScanning(false);
      }
    };
    startScan();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [scanning]);

  const logFor = (permitId, workerId) => getGateLogs().find((g) => g.permitId === permitId && g.workerId === workerId);

  const handleCheckIn = (workerId) => {
    const outcome = checkInWorker(result.id, workerId, user.name);
    if (!outcome.ok) {
      toast.error(outcome.error);
      return;
    }
    toast.success("Check-in berhasil dicatat.");
    refresh();
  };
  const handleCheckOut = (workerId) => {
    const outcome = checkOutWorker(result.id, workerId, user.name);
    if (!outcome.ok) {
      toast.error(outcome.error);
      return;
    }
    toast.success("Check-out berhasil dicatat.");
    refresh();
  };

  return (
    <div className="space-y-5" data-testid="security-page">
      <Card className="border-slate-200">
        <CardHeader><CardTitle className="font-heading text-base">Validasi Nomor Izin / Gate Pass</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input className="pl-9" placeholder="Contoh: GP-0001 atau PTW/2026/12/0001" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="security-search-input" />
            </div>
            <Button type="submit" data-testid="security-search-button">Cari</Button>
            <Button type="button" variant="outline" onClick={() => setScanning(true)} data-testid="security-scan-button"><Camera className="h-4 w-4" /> Pindai QR</Button>
          </form>
          {scanning && (
            <div className="mt-3 space-y-2 rounded-lg border border-slate-200 p-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Arahkan kamera ke QR Gate Pass</p>
                <Button type="button" size="sm" variant="ghost" onClick={() => setScanning(false)}><X className="h-4 w-4" /> Tutup</Button>
              </div>
              <video ref={videoRef} className="max-h-64 w-full rounded-md bg-black object-contain" muted playsInline />
            </div>
          )}
          {notFound && <p className="mt-3 text-sm text-red-600" data-testid="security-not-found">Nomor izin/gate pass tidak ditemukan atau belum disetujui.</p>}

          {result && (
            <div className="mt-4 space-y-3 rounded-lg border border-slate-200 p-4" data-testid="security-result-card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-heading font-semibold">{CATEGORY_LABELS[result.category]} &middot; {getVendorById(result.vendorId)?.name}</p>
                  <p className="text-xs text-slate-500">{result.location} &middot; {result.startTime}-{result.endTime} WIB</p>
                </div>
                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Disetujui</Badge>
              </div>
              {!checkInAllowed && <p className="text-xs text-amber-700">Check-in hanya tersedia pada tanggal dan jam kerja yang tercantum di izin.</p>}
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Pekerja</TableHead><TableHead>Check-In</TableHead><TableHead>Check-Out</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {result.workerIds.map((wid) => {
                    const worker = getWorkerById(wid);
                    const log = logFor(result.id, wid);
                    return (
                      <TableRow key={wid} data-testid={`security-worker-row-${wid}`}>
                        <TableCell className="font-medium">{worker?.name}</TableCell>
                        <TableCell>{log?.checkInAt ? format(new Date(log.checkInAt), "HH:mm") : "-"}</TableCell>
                        <TableCell>{log?.checkOutAt ? format(new Date(log.checkOutAt), "HH:mm") : "-"}</TableCell>
                        <TableCell className="text-right">
                          {!log?.checkInAt && (
                            <Button size="sm" disabled={!checkInAllowed} onClick={() => handleCheckIn(wid)} data-testid={`security-checkin-button-${wid}`}>
                              <LogIn className="h-3.5 w-3.5" /> Check-In
                            </Button>
                          )}
                          {log?.checkInAt && !log?.checkOutAt && (
                            <Button size="sm" variant="outline" onClick={() => handleCheckOut(wid)} data-testid={`security-checkout-button-${wid}`}>
                              <LogOut className="h-3.5 w-3.5" /> Check-Out
                            </Button>
                          )}
                          {log?.checkInAt && log?.checkOutAt && <span className="text-xs text-slate-400">Selesai</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader className="flex flex-row items-center gap-2">
          <ShieldCheck className="h-4.5 w-4.5 text-emerald-600" />
          <CardTitle className="font-heading text-base">Personel Sedang On-Site ({onSite.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <Table data-testid="security-onsite-table">
            <TableHeader>
              <TableRow><TableHead>Pekerja</TableHead><TableHead>Vendor</TableHead><TableHead>No. Gate Pass</TableHead><TableHead>Jam Masuk</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {onSite.map((g) => {
                const worker = getWorkerById(g.workerId);
                const vendor = getVendorById(worker?.vendorId);
                return (
                  <TableRow key={g.id}>
                    <TableCell className="font-medium">{worker?.name}</TableCell>
                    <TableCell>{vendor?.name}</TableCell>
                    <TableCell className="font-mono text-xs">{getPermitById(g.permitId)?.gatePassId || "-"}</TableCell>
                    <TableCell>{format(new Date(g.checkInAt), "dd MMM yyyy, HH:mm")}</TableCell>
                  </TableRow>
                );
              })}
              {onSite.length === 0 && <TableRow><TableCell colSpan={4} className="py-6 text-center text-sm text-slate-400">Tidak ada personel on-site saat ini.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
