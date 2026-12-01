import { addDays, subDays, differenceInCalendarDays, format } from "date-fns";

const KEYS = {
  USERS: "ptw_users",
  VENDORS: "ptw_vendors",
  WORKERS: "ptw_workers",
  PERMITS: "ptw_permits",
  GATELOGS: "ptw_gatelogs",
  SETTINGS: "ptw_settings",
  SEEDED: "ptw_seeded_v2",
};

const uid = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const isoDate = (d) => format(d, "yyyy-MM-dd");

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  return differenceInCalendarDays(new Date(dateStr), new Date());
}
export function certStatus(dateStr) {
  const d = daysUntil(dateStr);
  if (d === null) return "unknown";
  if (d < 0) return "expired";
  if (d <= 30) return "expiring";
  return "valid";
}

export const DEFAULT_SETTINGS = {
  companyName: "PT Krakatau Industri Perkasa",
  companyAddress: "Kawasan Industri Krakatau, Jl. Industri Raya No. 1, Cilegon, Banten 42435",
  companyPhone: "(0254) 123-456",
  letterheadSubtitle: "Sistem Manajemen K3 - e-Permit to Work & Gate Pass",
};

export function initStorage() {
  if (read(KEYS.SEEDED, false)) return;
  const today = new Date();

  const users = [
    { id: "u1", username: "admin.hse", password: "hse123", name: "Ir. Siti Rahma, S.K3", role: "hse_admin", jabatan: "Admin HSE (K3)" },
    { id: "u2", username: "supervisor.area", password: "spv123", name: "Bambang Setiawan", role: "supervisor", jabatan: "Supervisor Area Produksi" },
    { id: "u3", username: "admin.vendor", password: "vendor123", name: "Dewi Lestari", role: "vendor_admin", jabatan: "Admin Vendor" },
    { id: "u4", username: "security.gate", password: "gate123", name: "Joko Prabowo", role: "security", jabatan: "Petugas Sekuriti Gerbang" },
  ];

  const vendors = [
    { id: "v1", name: "PT Cipta Baja Konstruksi", bidang: "Konstruksi Baja & Fabrikasi", npwp: "01.234.567.8-123.000", picName: "Rudi Hartono", picPhone: "0812-3456-7801", bpjsNumber: "BPJS-TK-10029384", bpjsExpiry: isoDate(addDays(today, 180)), k3CertNumber: "K3-SMK3-2024-0112", k3CertExpiry: isoDate(addDays(today, 15)), status: "Terverifikasi" },
    { id: "v2", name: "PT Mitra Las Utama", bidang: "Jasa Pengelasan & Perpipaan", npwp: "02.345.678.9-123.000", picName: "Yusuf Arifin", picPhone: "0812-3456-7802", bpjsNumber: "BPJS-TK-10029412", bpjsExpiry: isoDate(subDays(today, 10)), k3CertNumber: "K3-SMK3-2023-0088", k3CertExpiry: isoDate(addDays(today, 200)), status: "Ditangguhkan" },
    { id: "v3", name: "CV Listrik Jaya Teknik", bidang: "Instalasi & Pemeliharaan Listrik Industri", npwp: "03.456.789.0-123.000", picName: "Agus Setiadi", picPhone: "0812-3456-7803", bpjsNumber: "BPJS-TK-10029477", bpjsExpiry: isoDate(addDays(today, 90)), k3CertNumber: "K3-SMK3-2024-0203", k3CertExpiry: isoDate(addDays(today, 300)), status: "Terverifikasi" },
    { id: "v4", name: "PT Scaffolding Nusantara", bidang: "Jasa Ketinggian & Perancah (Scaffolding)", npwp: "04.567.890.1-123.000", picName: "Teguh Iman", picPhone: "0812-3456-7804", bpjsNumber: "BPJS-TK-10029501", bpjsExpiry: isoDate(addDays(today, 5)), k3CertNumber: "K3-SMK3-2022-0045", k3CertExpiry: isoDate(subDays(today, 30)), status: "Ditangguhkan" },
  ];

  const workers = [
    { id: "w1", vendorId: "v1", name: "Ahmad Fauzi", nik: "3201010101990001", posisi: "Juru Las Kelas 2", sioNumber: "SIO-LAS-2021-0456", sioExpiry: isoDate(addDays(today, 15)) },
    { id: "w2", vendorId: "v1", name: "Budi Santoso", nik: "3201010203990002", posisi: "Rigger", sioNumber: "SIO-RIG-2022-0789", sioExpiry: isoDate(addDays(today, 120)) },
    { id: "w3", vendorId: "v2", name: "Dedi Kurniawan", nik: "3201010304990003", posisi: "Juru Las Kelas 1", sioNumber: "SIO-LAS-2020-0234", sioExpiry: isoDate(addDays(today, 200)) },
    { id: "w4", vendorId: "v2", name: "Eko Prasetyo", nik: "3201010405990004", posisi: "Welder", sioNumber: "SIO-LAS-2019-0177", sioExpiry: isoDate(subDays(today, 5)) },
    { id: "w5", vendorId: "v3", name: "Fajar Nugroho", nik: "3201010506990005", posisi: "Teknisi Listrik Industri", sioNumber: "SIO-LIS-2023-0321", sioExpiry: isoDate(addDays(today, 300)) },
    { id: "w6", vendorId: "v3", name: "Gilang Ramadhan", nik: "3201010607990006", posisi: "AK3 Umum Listrik", sioNumber: "SIO-LIS-2023-0345", sioExpiry: isoDate(addDays(today, 250)) },
    { id: "w7", vendorId: "v4", name: "Hendra Wijaya", nik: "3201010708990007", posisi: "Teknisi Ketinggian (TKBT 1)", sioNumber: "SIO-TKBT-2021-0567", sioExpiry: isoDate(subDays(today, 10)) },
    { id: "w8", vendorId: "v4", name: "Irfan Maulana", nik: "3201010809990008", posisi: "Scaffolder", sioNumber: "SIO-SCF-2022-0678", sioExpiry: isoDate(addDays(today, 60)) },
  ];

  const baseAPD = { helm_safety: true, sepatu_safety: true, rompi: true, kacamata: true };
  const nowIso = new Date().toISOString();
  const ym = `${format(today, "yyyy")}/${format(today, "MM")}`;

  const permits = [
    {
      id: "p1", regNumber: `PTW/${ym}/0001`, category: "hot_work", vendorId: "v1", workerIds: ["w1"],
      location: "Workshop Fabrikasi Blok B", description: "Pengelasan ulang bracket penyangga pipa proses di area workshop fabrikasi.",
      workDate: isoDate(today), startTime: "08:00", endTime: "15:00",
      apd: { ...baseAPD, apar: true, fire_watch: true, tirai_las: true, sarung_tangan_las: true },
      submittedBy: "Dewi Lestari", submittedByRole: "vendor_admin", submittedAt: nowIso, status: "approved",
      supervisorApproval: { by: "Bambang Setiawan", at: nowIso, status: "approved", note: "" },
      hseApproval: { by: "Ir. Siti Rahma, S.K3", at: nowIso, status: "approved", note: "" },
      gatePassId: "GP-0001",
    },
    {
      id: "p2", regNumber: null, category: "height", vendorId: "v4", workerIds: ["w8"],
      location: "Menara Proses - Area Ketinggian", description: "Pemasangan perancah (scaffolding) untuk inspeksi menara proses unit 2.",
      workDate: isoDate(addDays(today, 1)), startTime: "07:00", endTime: "16:00",
      apd: { ...baseAPD, body_harness: true, barikade: true, lifeline: true, inspeksi_tangga: false },
      submittedBy: "Dewi Lestari", submittedByRole: "vendor_admin", submittedAt: nowIso, status: "pending_supervisor",
      supervisorApproval: null, hseApproval: null, gatePassId: null,
    },
    {
      id: "p3", regNumber: null, category: "confined_space", vendorId: "v1", workerIds: ["w2"],
      location: "Tangki Timur T-310 (Confined Space)", description: "Pembersihan endapan lumpur di dalam tangki T-310 sebelum inspeksi tahunan.",
      workDate: isoDate(addDays(today, 2)), startTime: "08:00", endTime: "14:00",
      apd: { ...baseAPD, gas_test: true, standby_rescue: true, ventilasi: true, izin_masuk: true },
      submittedBy: "Bambang Setiawan", submittedByRole: "supervisor", submittedAt: nowIso, status: "pending_hse",
      supervisorApproval: { by: "Bambang Setiawan", at: nowIso, status: "approved", note: "" }, hseApproval: null, gatePassId: null,
    },
    {
      id: "p4", regNumber: null, category: "electrical", vendorId: "v3", workerIds: ["w6"],
      location: "Ruang Panel Listrik Utama", description: "Penggantian breaker panel distribusi utama gedung produksi.",
      workDate: isoDate(addDays(today, 1)), startTime: "09:00", endTime: "13:00",
      apd: { ...baseAPD, loto: true, sarung_tangan_isolasi: false, voltage_tester: true, isolasi_sumber: true },
      submittedBy: "Dewi Lestari", submittedByRole: "vendor_admin", submittedAt: nowIso, status: "rejected_supervisor",
      supervisorApproval: { by: "Bambang Setiawan", at: nowIso, status: "rejected", note: "Sarung tangan isolasi (insulated gloves) belum tersedia di lokasi kerja. Lengkapi APD sebelum mengajukan ulang." },
      hseApproval: null, gatePassId: null,
    },
    {
      id: "p5", regNumber: `PTW/${ym}/0002`, category: "general", vendorId: "v2", workerIds: ["w3"],
      location: "Gudang Material Utama", description: "Bongkar muat material pipa dan fitting untuk kebutuhan proyek perpipaan.",
      workDate: isoDate(today), startTime: "08:30", endTime: "17:00",
      apd: { ...baseAPD },
      submittedBy: "Dewi Lestari", submittedByRole: "vendor_admin", submittedAt: nowIso, status: "approved",
      supervisorApproval: { by: "Bambang Setiawan", at: nowIso, status: "approved", note: "" },
      hseApproval: { by: "Ir. Siti Rahma, S.K3", at: nowIso, status: "approved", note: "" },
      gatePassId: "GP-0002",
    },
    {
      id: "p6", regNumber: null, category: "hot_work", vendorId: "v2", workerIds: ["w4"],
      location: "Area Produksi Blok A", description: "Pengelasan perbaikan jalur pipa bertekanan rendah di area produksi Blok A.",
      workDate: isoDate(subDays(today, 1)), startTime: "08:00", endTime: "15:00",
      apd: { ...baseAPD, apar: true, fire_watch: true, tirai_las: true, sarung_tangan_las: true },
      submittedBy: "Dewi Lestari", submittedByRole: "vendor_admin", submittedAt: nowIso, status: "rejected_hse",
      supervisorApproval: { by: "Bambang Setiawan", at: nowIso, status: "approved", note: "" },
      hseApproval: { by: "Ir. Siti Rahma, S.K3", at: nowIso, status: "rejected", note: "Sertifikat SIO Welder atas nama Eko Prasetyo sudah kedaluwarsa. Tidak dapat diterbitkan izin kerja sebelum sertifikasi diperbarui." },
      gatePassId: null,
    },
  ];

  const gateLogs = [
    { id: uid("gl"), permitId: "p1", workerId: "w1", checkInAt: new Date(new Date().setHours(7, 42)).toISOString(), checkOutAt: null, officerIn: "Joko Prabowo", officerOut: null },
    { id: uid("gl"), permitId: "p5", workerId: "w3", checkInAt: new Date(new Date().setHours(8, 15)).toISOString(), checkOutAt: null, officerIn: "Joko Prabowo", officerOut: null },
  ];

  write(KEYS.USERS, users);
  write(KEYS.VENDORS, vendors);
  write(KEYS.WORKERS, workers);
  write(KEYS.PERMITS, permits);
  write(KEYS.GATELOGS, gateLogs);
  write(KEYS.SETTINGS, DEFAULT_SETTINGS);
  write(KEYS.SEEDED, true);
}

// ---- users ----
export const getUsers = () => read(KEYS.USERS, []);
export function authenticateUser(username, password) {
  return getUsers().find((u) => u.username === username && u.password === password) || null;
}
export function addUser(user) {
  const users = getUsers();
  const newUser = { id: uid("u"), ...user };
  write(KEYS.USERS, [...users, newUser]);
  return newUser;
}
export function deleteUser(id) {
  write(KEYS.USERS, getUsers().filter((u) => u.id !== id));
}

// ---- vendors ----
export const getVendors = () => read(KEYS.VENDORS, []);
export const getVendorById = (id) => getVendors().find((v) => v.id === id);
export function addVendor(vendor) {
  const vendors = getVendors();
  const newVendor = { id: uid("v"), status: "Terverifikasi", ...vendor };
  write(KEYS.VENDORS, [...vendors, newVendor]);
  return newVendor;
}
export function updateVendor(id, patch) {
  write(KEYS.VENDORS, getVendors().map((v) => (v.id === id ? { ...v, ...patch } : v)));
}

// ---- workers ----
export const getWorkers = () => read(KEYS.WORKERS, []);
export const getWorkersByVendor = (vendorId) => getWorkers().filter((w) => w.vendorId === vendorId);
export const getWorkerById = (id) => getWorkers().find((w) => w.id === id);
export function addWorker(worker) {
  const workers = getWorkers();
  const newWorker = { id: uid("w"), ...worker };
  write(KEYS.WORKERS, [...workers, newWorker]);
  return newWorker;
}

// ---- permits ----
export const getPermits = () => read(KEYS.PERMITS, []);
export const getPermitById = (id) => getPermits().find((p) => p.id === id);

function nextRegNumber(permits) {
  const today = new Date();
  const ym = `${format(today, "yyyy")}/${format(today, "MM")}`;
  const countThisMonth = permits.filter((p) => p.regNumber && p.regNumber.startsWith(`PTW/${ym}/`)).length;
  return `PTW/${ym}/${String(countThisMonth + 1).padStart(4, "0")}`;
}
function nextGatePassId(permits) {
  const count = permits.filter((p) => p.gatePassId).length;
  return `GP-${String(count + 1).padStart(4, "0")}`;
}

export function addPermit(permit) {
  const permits = getPermits();
  const newPermit = {
    id: uid("p"), regNumber: null, gatePassId: null,
    submittedAt: new Date().toISOString(), status: "pending_supervisor",
    supervisorApproval: null, hseApproval: null,
    ...permit,
  };
  write(KEYS.PERMITS, [...permits, newPermit]);
  return newPermit;
}

export function approvePermitStage(id, stage, approverName, note = "") {
  const permits = getPermits();
  const updated = permits.map((p) => {
    if (p.id !== id) return p;
    const at = new Date().toISOString();
    if (stage === "supervisor") {
      return { ...p, status: "pending_hse", supervisorApproval: { by: approverName, at, status: "approved", note } };
    }
    if (stage === "hse") {
      const regNumber = p.regNumber || nextRegNumber(permits);
      const gatePassId = p.gatePassId || nextGatePassId(permits);
      return { ...p, status: "approved", regNumber, gatePassId, hseApproval: { by: approverName, at, status: "approved", note } };
    }
    return p;
  });
  write(KEYS.PERMITS, updated);
  const permit = updated.find((p) => p.id === id);
  if (permit?.status === "approved") {
    const existingLogs = getGateLogs();
    const hasLogs = existingLogs.some((g) => g.permitId === id);
    if (!hasLogs) {
      const newLogs = permit.workerIds.map((workerId) => ({
        id: uid("gl"), permitId: id, workerId, checkInAt: null, checkOutAt: null, officerIn: null, officerOut: null,
      }));
      write(KEYS.GATELOGS, [...existingLogs, ...newLogs]);
    }
  }
  return permit;
}

export function rejectPermitStage(id, stage, approverName, note) {
  const permits = getPermits();
  const updated = permits.map((p) => {
    if (p.id !== id) return p;
    const at = new Date().toISOString();
    if (stage === "supervisor") {
      return { ...p, status: "rejected_supervisor", supervisorApproval: { by: approverName, at, status: "rejected", note } };
    }
    if (stage === "hse") {
      return { ...p, status: "rejected_hse", hseApproval: { by: approverName, at, status: "rejected", note } };
    }
    return p;
  });
  write(KEYS.PERMITS, updated);
  return updated.find((p) => p.id === id);
}

// ---- gate logs ----
export const getGateLogs = () => read(KEYS.GATELOGS, []);
export function findPermitByRegOrGatePass(query) {
  const q = query.trim().toUpperCase();
  if (!q) return null;
  return getPermits().find(
    (p) => (p.regNumber && p.regNumber.toUpperCase() === q) || (p.gatePassId && p.gatePassId.toUpperCase() === q)
  ) || null;
}
export function checkInWorker(permitId, workerId, officerName) {
  const logs = getGateLogs();
  const updated = logs.map((g) =>
    g.permitId === permitId && g.workerId === workerId
      ? { ...g, checkInAt: new Date().toISOString(), officerIn: officerName }
      : g
  );
  write(KEYS.GATELOGS, updated);
}
export function checkOutWorker(permitId, workerId, officerName) {
  const logs = getGateLogs();
  const updated = logs.map((g) =>
    g.permitId === permitId && g.workerId === workerId
      ? { ...g, checkOutAt: new Date().toISOString(), officerOut: officerName }
      : g
  );
  write(KEYS.GATELOGS, updated);
}

// ---- settings ----
export const getSettings = () => read(KEYS.SETTINGS, DEFAULT_SETTINGS);
export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  write(KEYS.SETTINGS, next);
  return next;
}
