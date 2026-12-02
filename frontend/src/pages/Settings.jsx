import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Save, MapPin } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { getSettings, saveSettings, getUsers, getVendors, getSites, saveSites, saveUsers, addUser, deleteUser } from "@/lib/storage";
import { ROLE_LABELS } from "@/lib/permitConfig";
import { useAuth } from "@/context/AuthContext";

const emptyUser = { username: "", password: "", name: "", role: "supervisor", jabatan: "", vendorId: "" };
const emptySite = { code: "", name: "", timezone: "Asia/Jakarta", status: "active" };

export default function Settings() {
  const { user } = useAuth();
  const [settings, setSettings] = useState(getSettings());
  const [users, setUsers] = useState(getUsers());
  const [sites, setSites] = useState(getSites());
  const [vendors] = useState(getVendors());
  const [showAddUser, setShowAddUser] = useState(false);
  const [userForm, setUserForm] = useState(emptyUser);
  const [siteForm, setSiteForm] = useState(emptySite);

  const handleSaveSettings = (e) => {
    e.preventDefault();
    saveSettings(settings);
    toast.success("Identitas perusahaan berhasil disimpan.");
  };

  const handleAddUser = (e) => {
    e.preventDefault();
    if (userForm.role === "vendor_admin" && !userForm.vendorId) {
      toast.error("Pilih perusahaan untuk akun Admin Vendor.");
      return;
    }
    const vendor = vendors.find((item) => item.id === userForm.vendorId);
    const newUser = {
      ...userForm,
      siteIds: userForm.role === "vendor_admin" ? [vendor?.siteId || sites[0]?.id] : userForm.siteIds,
    };
    if (!newUser.siteIds?.length || newUser.siteIds.includes(undefined)) {
      toast.error("Pilih minimal satu site untuk akun ini.");
      return;
    }
    if (!addUser(newUser)) {
      toast.error("Username sudah digunakan.");
      return;
    }
    setUsers(getUsers());
    setUserForm(emptyUser);
    setShowAddUser(false);
    toast.success("Akun pengguna baru berhasil ditambahkan.");
  };

  const handleDeleteUser = (id) => {
    if (id === user.id) {
      toast.error("Akun yang sedang digunakan tidak dapat dihapus.");
      return;
    }
    deleteUser(id);
    setUsers(getUsers());
  };

  const handleAddSite = (e) => {
    e.preventDefault();
    const code = siteForm.code.trim().toUpperCase();
    if (!code || !siteForm.name.trim() || sites.some((site) => site.code.toUpperCase() === code)) {
      toast.error("Kode site wajib diisi dan harus unik, serta nama site tidak boleh kosong.");
      return;
    }
    const nextSites = [...sites, { ...siteForm, id: `site_${Date.now().toString(36)}`, code, name: siteForm.name.trim() }];
    saveSites(nextSites);
    setSites(nextSites);
    setSiteForm(emptySite);
    toast.success("Site berhasil ditambahkan.");
  };

  const toggleUserSite = (targetUser, siteId) => {
    if (targetUser.role === "vendor_admin" || targetUser.id === user.id) return;
    const currentSiteIds = targetUser.siteIds || [];
    const siteIds = currentSiteIds.includes(siteId)
      ? currentSiteIds.filter((id) => id !== siteId)
      : [...currentSiteIds, siteId];
    if (!siteIds.length) {
      toast.error("Akun harus tetap memiliki minimal satu site.");
      return;
    }
    const nextUsers = users.map((item) => item.id === targetUser.id ? { ...item, siteIds } : item);
    saveUsers(nextUsers);
    setUsers(nextUsers);
    toast.success("Penugasan site pengguna diperbarui.");
  };

  return (
    <div className="max-w-3xl space-y-5" data-testid="settings-page">
      <Tabs defaultValue="identitas">
        <TabsList>
          <TabsTrigger value="identitas" data-testid="settings-tab-identitas">Identitas Perusahaan</TabsTrigger>
          <TabsTrigger value="pengguna" data-testid="settings-tab-pengguna">Manajemen Pengguna</TabsTrigger>
          <TabsTrigger value="sites" data-testid="settings-tab-sites">Lokasi / Plant</TabsTrigger>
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
                <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Username</TableHead><TableHead>Peran</TableHead><TableHead>Penugasan Site</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id} data-testid={`user-row-${u.id}`}>
                      <TableCell className="font-medium">{u.name}</TableCell>
                      <TableCell className="font-mono text-xs">{u.username}</TableCell>
                      <TableCell>{ROLE_LABELS[u.role]}</TableCell>
                      <TableCell>
                        {u.role === "hse_admin" ? (
                          <span className="text-xs text-slate-500">Semua site</span>
                        ) : u.role === "vendor_admin" ? (
                          <span className="text-xs text-slate-500">{sites.find((site) => site.id === u.siteIds?.[0])?.name || "Site vendor"}</span>
                        ) : (
                          <div className="space-y-1">
                            {sites.map((site) => (
                              <label key={site.id} className="flex items-center gap-1.5 text-xs">
                                <input
                                  type="checkbox"
                                  checked={(u.siteIds || []).includes(site.id)}
                                  disabled={u.id === user.id}
                                  onChange={() => toggleUserSite(u, site.id)}
                                  data-testid={`user-${u.id}-site-${site.id}`}
                                />
                                {site.name}
                              </label>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="ghost" className="text-red-600" disabled={u.id === user.id} onClick={() => handleDeleteUser(u.id)} data-testid={`delete-user-button-${u.id}`}>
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

        <TabsContent value="sites">
          <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
            <Card className="border-slate-200">
              <CardHeader><CardTitle className="flex items-center gap-2 font-heading text-base"><MapPin className="h-4 w-4" /> Tambah Lokasi / Plant</CardTitle></CardHeader>
              <CardContent>
                <form onSubmit={handleAddSite} className="space-y-3">
                  <div className="space-y-1"><Label>Kode Site</Label><Input required maxLength={12} value={siteForm.code} onChange={(e) => setSiteForm({ ...siteForm, code: e.target.value })} placeholder="Contoh: CLG2" data-testid="site-code-input" /></div>
                  <div className="space-y-1"><Label>Nama Site</Label><Input required value={siteForm.name} onChange={(e) => setSiteForm({ ...siteForm, name: e.target.value })} placeholder="Nama pabrik atau lokasi" data-testid="site-name-input" /></div>
                  <div className="space-y-1"><Label>Zona Waktu</Label><Input required value={siteForm.timezone} onChange={(e) => setSiteForm({ ...siteForm, timezone: e.target.value })} data-testid="site-timezone-input" /></div>
                  <Button type="submit" data-testid="add-site-button"><Plus className="h-4 w-4" /> Tambah Site</Button>
                </form>
              </CardContent>
            </Card>
            <Card className="border-slate-200">
              <CardHeader><CardTitle className="font-heading text-base">Site Terdaftar</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {sites.map((site) => (
                  <div key={site.id} className="flex items-center justify-between rounded-md border border-slate-200 p-3" data-testid={`site-row-${site.id}`}>
                    <div><p className="font-medium">{site.name}</p><p className="text-xs text-slate-500">{site.code} · {site.timezone}</p></div>
                    <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-700">{site.status === "active" ? "Aktif" : "Nonaktif"}</span>
                  </div>
                ))}
                {!sites.length && <p className="text-sm text-slate-500">Belum ada site.</p>}
              </CardContent>
            </Card>
          </div>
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
              <Select value={userForm.role} onValueChange={(v) => setUserForm({ ...userForm, role: v, vendorId: v === "vendor_admin" ? userForm.vendorId : "" })}>
                <SelectTrigger data-testid="user-form-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(ROLE_LABELS).map(([val, label]) => <SelectItem key={val} value={val}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {userForm.role !== "vendor_admin" && (
              <div className="space-y-1.5">
                <Label>Penugasan Site</Label>
                {sites.map((site) => (
                  <label key={site.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={(userForm.siteIds || []).includes(site.id)}
                      onChange={(e) => setUserForm({
                        ...userForm,
                        siteIds: e.target.checked
                          ? [...(userForm.siteIds || []), site.id]
                          : (userForm.siteIds || []).filter((id) => id !== site.id),
                      })}
                      data-testid={`new-user-site-${site.id}`}
                    />
                    {site.name}
                  </label>
                ))}
              </div>
            )}
            {userForm.role === "vendor_admin" && (
              <div className="space-y-1">
                <Label>Perusahaan Vendor</Label>
                <Select value={userForm.vendorId} onValueChange={(vendorId) => setUserForm({ ...userForm, vendorId })}>
                  <SelectTrigger data-testid="user-form-vendor"><SelectValue placeholder="Pilih perusahaan vendor" /></SelectTrigger>
                  <SelectContent>
                    {vendors.map((vendor) => <SelectItem key={vendor.id} value={vendor.id}>{vendor.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <DialogFooter><Button type="submit" data-testid="user-form-submit">Simpan Akun</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

    </div>
  );
}
