import { useEffect, useState } from "react";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { AlertCircle, History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { STORAGE_MODE, apiRequest } from "@/lib/backendApi";

const ACTION_LABELS = {
  created: "Dibuat",
  updated: "Diubah",
  deleted: "Dihapus",
};

const RESOURCE_LABELS = {
  users: "Akun",
  vendors: "Vendor",
  workers: "Pekerja",
  permits: "Izin kerja",
  gatelogs: "Catatan gerbang",
  settings: "Pengaturan",
};

export default function AuditLog() {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(STORAGE_MODE === "backend");

  useEffect(() => {
    if (STORAGE_MODE !== "backend") return undefined;
    let active = true;
    apiRequest("/audit?limit=100")
      .then((response) => {
        if (active) setEvents(response.events);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-5" data-testid="audit-log-page">
      {STORAGE_MODE !== "backend" ? (
        <Card className="border-slate-200">
          <CardContent className="flex items-start gap-3 p-5 text-sm text-slate-600">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            Audit trail tersedia pada versi backend. Mode lokal hanya menyimpan data di browser ini.
          </CardContent>
        </Card>
      ) : (
        <Card className="border-slate-200">
          <CardHeader className="flex flex-row items-center gap-2">
            <History className="h-5 w-5 text-slate-500" />
            <CardTitle className="font-heading text-base">Aktivitas perubahan terakhir</CardTitle>
          </CardHeader>
          <CardContent>
            {error && <p role="alert" className="mb-4 text-sm text-red-600">Gagal memuat audit trail: {error}</p>}
            {loading ? (
              <p className="text-sm text-slate-500">Memuat audit trail...</p>
            ) : (
              <div className="overflow-x-auto">
                <Table data-testid="audit-log-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Waktu</TableHead>
                      <TableHead>Pengguna</TableHead>
                      <TableHead>Aktivitas</TableHead>
                      <TableHead>Objek</TableHead>
                      <TableHead>Perubahan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {events.map((event) => (
                      <TableRow key={event.id} data-testid={`audit-event-${event.id}`}>
                        <TableCell className="whitespace-nowrap text-xs">
                          {format(new Date(event.occurredAt), "dd MMM yyyy, HH:mm:ss", { locale: idLocale })}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium">{event.actorName}</p>
                          <p className="text-xs text-slate-500">{event.actorRole}</p>
                        </TableCell>
                        <TableCell><Badge variant="outline">{ACTION_LABELS[event.action] || event.action}</Badge></TableCell>
                        <TableCell>
                          <p>{RESOURCE_LABELS[event.resource] || event.resource}</p>
                          <p className="font-mono text-xs text-slate-500">{event.resourceId}</p>
                        </TableCell>
                        <TableCell className="max-w-64 text-xs text-slate-600">{event.changedFields.join(", ") || "-"}</TableCell>
                      </TableRow>
                    ))}
                    {!events.length && !error && (
                      <TableRow><TableCell colSpan={5} className="py-8 text-center text-slate-400">Belum ada perubahan tercatat.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
