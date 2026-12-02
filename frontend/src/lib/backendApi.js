export const STORAGE_MODE = process.env.REACT_APP_STORAGE_MODE === "backend" ? "backend" : "local";
const API_BASE = `${process.env.REACT_APP_API_URL || ""}/api`;
const TOKEN_KEY = "ptw_backend_token";
const REVISION_KEY = "ptw_backend_revision";

let writeQueue = Promise.resolve();

export async function apiRequest(path, options = {}, token = localStorage.getItem(TOKEN_KEY)) {
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(!isFormData ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || `Permintaan backend gagal (${response.status}).`);
  return body;
}

export async function downloadBackendDocument(documentId) {
  const downloadWindow = window.open("about:blank", "_blank");
  if (downloadWindow) downloadWindow.opener = null;
  try {
    const response = await fetch(`${API_BASE}/documents/${encodeURIComponent(documentId)}/download`, {
      headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY) || ""}` },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || `Unduhan dokumen gagal (${response.status}).`);
    }
    if (response.headers.get("content-type")?.includes("application/json")) {
      const body = await response.json();
      if (!downloadWindow) throw new Error("Izinkan pop-up untuk mengunduh bukti dokumen.");
      downloadWindow.location.replace(body.downloadUrl);
      return;
    }
    if (response.redirected) {
      if (!downloadWindow) throw new Error("Izinkan pop-up untuk mengunduh bukti dokumen.");
      downloadWindow.location.replace(response.url);
      return;
    }
    downloadWindow?.close();
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = "dokumen-kepatuhan";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch (error) {
    downloadWindow?.close();
    throw error;
  }
}

export function saveBackendState(snapshot) {
  if (STORAGE_MODE !== "backend" || !localStorage.getItem(TOKEN_KEY)) return;
  writeQueue = writeQueue
    .catch(() => {})
    .then(async () => {
      const result = await apiRequest("/state", {
        method: "PUT",
        body: JSON.stringify({ state: snapshot, revision: Number(localStorage.getItem(REVISION_KEY) || 1) }),
      });
      if (result.revision) localStorage.setItem(REVISION_KEY, String(result.revision));
    })
    .catch((error) => {
      window.dispatchEvent(new CustomEvent("backend-save-error", { detail: error.message }));
    });
}

export function storeBackendState(snapshot) {
  const { revision, ...state } = snapshot;
  Object.entries(state).forEach(([key, value]) => {
    if (value !== undefined) localStorage.setItem(key, JSON.stringify(value));
  });
  if (revision !== undefined) localStorage.setItem(REVISION_KEY, String(revision));
}

export function storeBackendToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}
