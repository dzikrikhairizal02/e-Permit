import { addDays, format } from "date-fns";
import {
  addPermit,
  approvePermitStage,
  findPermitByRegOrGatePass,
  getPermitEligibility,
  getPermitById,
  getWorkers,
  initStorage,
} from "./storage";

const futureWorkDate = (days) => format(addDays(new Date(), days), "yyyy-MM-dd");
const completeBaseApd = {
  helm_safety: true,
  sepatu_safety: true,
  rompi: true,
  kacamata: true,
};

beforeEach(() => {
  localStorage.clear();
  initStorage();
});

test("blocks permits with missing safety checklist items", () => {
  const issues = getPermitEligibility(
    "v3",
    ["w5"],
    { ...completeBaseApd, loto: true, voltage_tester: true, isolasi_sumber: true },
    "electrical",
    { workDate: futureWorkDate(2), startTime: "08:00", endTime: "17:00" }
  );

  expect(issues).toContain("Sarung Tangan Isolasi (Insulated Gloves) belum dikonfirmasi.");
});

test("enforces vendor and worker roles through both approval stages", () => {
  const permit = addPermit({
    category: "general",
    vendorId: "v3",
    workerIds: ["w5"],
    location: "Ruang Panel Listrik Utama",
    description: "Inspeksi area kerja.",
    workDate: futureWorkDate(60),
    startTime: "08:00",
    endTime: "17:00",
    apd: completeBaseApd,
    submittedBy: "Admin Vendor",
    submittedByRole: "vendor_admin",
  });

  expect(permit).not.toBeNull();
  expect(approvePermitStage(permit.id, "supervisor", "Admin HSE", "hse_admin")).toBeNull();
  expect(approvePermitStage(permit.id, "supervisor", "Supervisor", "supervisor").status).toBe("pending_hse");
  expect(approvePermitStage(permit.id, "hse", "Supervisor", "supervisor")).toBeNull();
  expect(approvePermitStage(permit.id, "hse", "Admin HSE", "hse_admin").status).toBe("approved");
});

test("rejects a permit scheduled after a required certificate expires", () => {
  const issues = getPermitEligibility(
    "v1",
    ["w2"],
    completeBaseApd,
    "general",
    { workDate: futureWorkDate(20), startTime: "08:00", endTime: "17:00" }
  );

  expect(issues).toContain("Sertifikat K3 vendor tidak berlaku hingga tanggal kerja.");
});

test("requires valid worker medical clearance and task competency for a permit", () => {
  const workers = getWorkers().map((worker) => worker.id === "w1"
    ? { ...worker, medicalClearanceExpiry: futureWorkDate(1), competencies: {} }
    : worker);
  localStorage.setItem("ptw_workers", JSON.stringify(workers));

  const issues = getPermitEligibility(
    "v1",
    ["w1"],
    { ...completeBaseApd, apar: true, fire_watch: true, tirai_las: true, sarung_tangan_las: true },
    "hot_work",
    { workDate: futureWorkDate(2), startTime: "08:00", endTime: "17:00" }
  );

  expect(issues).toContain("Surat keterangan sehat Ahmad Fauzi tidak berlaku hingga tanggal kerja.");
  expect(issues).toContain("Kompetensi pekerjaan panas Ahmad Fauzi belum valid hingga tanggal kerja.");
});

test("finds a gate pass using the JSON payload encoded in its QR code", () => {
  const seededPermit = getPermitById("p1");
  const permit = findPermitByRegOrGatePass(JSON.stringify({ reg: seededPermit.regNumber, gatePass: seededPermit.gatePassId }));

  expect(permit?.id).toBe("p1");
});
