import { useState } from "react";
import { toast } from "sonner";
import { Download, Plus, Trash2, Save } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { getSettings, saveSettings, getUsers, addUser, deleteUser } from "@/lib/storage";
import { ROLE_LABELS } from "@/lib/permitConfig";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const emptyUser = { username: "", password: "", name: "", role: "supervisor", jabatan: "" };

export default function Settings() {
  const [settings, setSettings] = useState(getSettings());
  const [users, setUsers] = useState(getUsers());
  const [showAddUser, setShowAddUser] = useState(false);
  const [userForm, setUserForm] = useState(emptyUser);
  const [downloading, setDownloading] = useState(false);

  const handleSaveSettings = (e) => {
    e.preventDefault();
    saveSettings(settings);
    toast.success("Identitas perusahaan berhasil disimpan.");
  };

  const handleAddUser = (e) => {
    e.preventDefault();
    addUser(userForm);
    setUsers(getUsers());
    setUserForm(emptyUser);
    setShowAddUser(false);
    toast.success("Akun pengguna baru berhasil ditambahkan.");
  };

  const handleDeleteUser = (id) => {
    deleteUser(id);
    setUsers(getUsers());
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await fetch(`${API}/download-source`);
      if (!res.ok) throw new Error("Gagal mengunduh");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "source-code-ptw-gatepass.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success("Source code berhasil diunduh.");
    } catch {
      toast.error("Gagal mengunduh source code. Coba lagi.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-5" data-testid="settings-page">
      <Tabs defaultValue="identitas">
        <TabsList>
          <TabsTrigger value="identitas" data-testid="settings-tab-identitas">Identitas Perusahaan</TabsTrigger>
          <TabsTrigger value="pengguna" data-testid="settings-tab-pengguna">Manajemen Pengguna</TabsTrigger>
          <TabsTrigger value="sourcecode" data-testid="settings-tab-sourcecode">Unduh Source Code</TabsTrigger>
        </TabsList>

        <TabsContent value="identitas">
          <Card className="border-slate-200">
            <CardHeader><CardTitle className="font-heading text-base">Kop Surat Dokumen PTW</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSettings} className="space-y-3">
                <div className="space-y-1"><Label>Nama Perusahaan</Label><Input value={settings.companyName} onChange={(e) => setSettings({ ...settings, companyName: e.target.value })} data-testid="settings-company-name-input" /></div>
                <div className="space-y-1"><Label>Alamat Perusahaan</Label><Input value={settings.companyAddress} onChange={(e) => setSettings({ ...settings, companyAddress: e.target.value })} data-testid="settings-company-address-input" /></div>
                <div className="space-y-1"><Label>Telepon</Label><Input value={settings.companyPhone} onChange={(e) => setSettings({ ...settings, companyPhone: e.target.value })} /></div>
                <div className="space-y-1"><Label>Subjudul Kop Surat</Label><Input value={settings.letterheadSubtitle} onChange={(e) => setSettings({ ...settings, letterheadSubtitle: e.target.value })} /></div>
                <Button type="submit" data-testid="settings-save-button"><Save className="h-4 w-4" /> Simpan Perubahan</Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pengguna">
          <Card className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="font-heading text-base">Akun Pengguna Sistem</CardTitle>
              <Button size="sm" onClick={() => setShowAddUser(true)} data-testid="add-user-button"><Plus className="h-4 w-4" /> Tambah Akun</Button>
            </CardHeader>
            <CardContent>
              <Table data-testid="user-management-table">
                <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Username</TableHead><TableHead>Peran</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id} data-testid={`user-row-${u.id}`}>
                      <TableCell className="font-medium">{u.name}</TableCell>
                      <TableCell className="font-mono text-xs">{u.username}</TableCell>
                      <TableCell>{ROLE_LABELS[u.role]}</TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="ghost" className="text-red-600" onClick={() => handleDeleteUser(u.id)} data-testid={`delete-user-button-${u.id}`}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sourcecode">
          <Card className="border-slate-200">
            <CardHeader><CardTitle className="font-heading text-base">Unduh Seluruh Source Code Proyek</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-slate-500">Mengunduh seluruh folder frontend dan backend proyek (termasuk package.json) dalam satu berkas .zip.</p>
              <Button onClick={handleDownload} disabled={downloading} data-testid="download-source-button">
                <Download className="h-4 w-4" /> {downloading ? "Menyiapkan arsip..." : "Download Source Code (.zip)"}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={showAddUser} onOpenChange={setShowAddUser}>
        <DialogContent data-testid="add-user-dialog">
          <DialogHeader><DialogTitle>Tambah Akun Pengguna</DialogTitle></DialogHeader>
          <form onSubmit={handleAddUser} className="space-y-3">
            <div className="space-y-1"><Label>Nama Lengkap</Label><Input required value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} data-testid="user-form-name" /></div>
            <div className="space-y-1"><Label>Username</Label><Input required value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} data-testid="user-form-username" /></div>
            <div className="space-y-1"><Label>Password</Label><Input required type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} data-testid="user-form-password" /></div>
            <div className="space-y-1">
              <Label>Peran</Label>
              <Select value={userForm.role} onValueChange={(v) => setUserForm({ ...userForm, role: v })}>
                <SelectTrigger data-testid="user-form-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(ROLE_LABELS).map(([val, label]) => <SelectItem key={val} value={val}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter><Button type="submit" data-testid="user-form-submit">Simpan Akun</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
