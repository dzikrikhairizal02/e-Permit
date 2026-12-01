export const ROLE_LABELS = {
  hse_admin: "Admin HSE (K3)",
  supervisor: "Supervisor Area",
  vendor_admin: "Admin Vendor",
  security: "Petugas Sekuriti",
};

export const CATEGORIES = [
  { value: "general", label: "General Work", icon: "HardHat" },
  { value: "hot_work", label: "Hot Work / Las", icon: "Flame" },
  { value: "height", label: "Working at Height / Ketinggian", icon: "Mountain" },
  { value: "confined_space", label: "Confined Space", icon: "Wind" },
  { value: "electrical", label: "Electrical", icon: "Zap" },
];

export const CATEGORY_LABELS = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.label]));

export const LOCATIONS = [
  "Area Produksi Blok A",
  "Area Produksi Blok B",
  "Workshop Fabrikasi Blok B",
  "Tangki Penyimpanan T-204",
  "Tangki Timur T-310 (Confined Space)",
  "Gudang Material Utama",
  "Ruang Panel Listrik Utama",
  "Menara Proses - Area Ketinggian",
  "Pos Gerbang Utama",
];

export const BASE_APD = [
  { key: "helm_safety", label: "Helm Keselamatan (Safety Helmet)" },
  { key: "sepatu_safety", label: "Sepatu Keselamatan (Safety Shoes)" },
  { key: "rompi", label: "Rompi Reflektif (Safety Vest)" },
  { key: "kacamata", label: "Kacamata Pelindung (Safety Glasses)" },
];

export const CATEGORY_APD = {
  general: [],
  hot_work: [
    { key: "apar", label: "APAR / Alat Pemadam Api Ringan Siaga" },
    { key: "fire_watch", label: "Petugas Fire Watch Standby" },
    { key: "tirai_las", label: "Tirai Las / Welding Curtain Terpasang" },
    { key: "sarung_tangan_las", label: "Sarung Tangan Las" },
  ],
  height: [
    { key: "body_harness", label: "Full Body Harness Terpasang & Terkait" },
    { key: "barikade", label: "Area Kerja Dibarikade / Diberi Tanda" },
    { key: "lifeline", label: "Lifeline / Anchor Point Terverifikasi" },
    { key: "inspeksi_tangga", label: "Tangga/Scaffolding Sudah Diinspeksi" },
  ],
  confined_space: [
    { key: "gas_test", label: "Gas Test / Pengukuran Kualitas Udara" },
    { key: "standby_rescue", label: "Tim Standby Rescue Siaga" },
    { key: "ventilasi", label: "Ventilasi / Blower Udara Terpasang" },
    { key: "izin_masuk", label: "Izin Masuk Ruang Terbatas Terbit" },
  ],
  electrical: [
    { key: "loto", label: "LOTO (Lock Out Tag Out) Terpasang" },
    { key: "sarung_tangan_isolasi", label: "Sarung Tangan Isolasi (Insulated Gloves)" },
    { key: "voltage_tester", label: "Voltage Tester Tersedia & Dites" },
    { key: "isolasi_sumber", label: "Sumber Listrik Sudah Diisolasi" },
  ],
};

export function getAPDItemsForCategory(category) {
  return [...BASE_APD, ...(CATEGORY_APD[category] || [])];
}

export const STATUS_META = {
  pending_supervisor: { label: "Menunggu Supervisor", className: "bg-amber-50 text-amber-700 border-amber-200" },
  pending_hse: { label: "Menunggu Admin HSE", className: "bg-blue-50 text-blue-700 border-blue-200" },
  approved: { label: "Disetujui", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected_supervisor: { label: "Ditolak Supervisor", className: "bg-red-50 text-red-700 border-red-200" },
  rejected_hse: { label: "Ditolak Admin HSE", className: "bg-red-50 text-red-700 border-red-200" },
};

export const COMPLIANCE_META = {
  Terverifikasi: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Ditangguhkan: "bg-red-50 text-red-700 border-red-200",
};
