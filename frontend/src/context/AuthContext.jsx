import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { authenticateUser, getUsers } from "@/lib/storage";
import { apiRequest, STORAGE_MODE, storeBackendState, storeBackendToken } from "@/lib/backendApi";

const AuthContext = createContext(null);
const CURRENT_USER_KEY = "ptw_current_user";

export function AuthProvider({ children }) {
  const [ready, setReady] = useState(STORAGE_MODE !== "backend");
  const [user, setUser] = useState(() => {
    if (STORAGE_MODE === "backend") return null;
    try {
      const raw = localStorage.getItem(CURRENT_USER_KEY);
      if (!raw) return null;
      const savedUser = JSON.parse(raw);
      const account = getUsers().find((candidate) => candidate.id === savedUser.id);
      return account ? { ...savedUser, vendorId: account.vendorId } : savedUser;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (STORAGE_MODE !== "backend") return;
    const token = localStorage.getItem("ptw_backend_token");
    if (!token) {
      localStorage.removeItem(CURRENT_USER_KEY);
      setReady(true);
      return;
    }
    Promise.all([apiRequest("/auth/me", {}, token), apiRequest("/state", {}, token)])
      .then(([session, state]) => {
        storeBackendState(state);
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(session.user));
        setUser(session.user);
      })
      .catch(() => {
        storeBackendToken(null);
        localStorage.removeItem(CURRENT_USER_KEY);
      })
      .finally(() => setReady(true));
  }, []);

  const establishBackendSession = useCallback((session) => {
    storeBackendToken(session.access_token);
    if (session.expires_at) {
      localStorage.setItem("ptw_backend_expires_at", session.expires_at);
    }
    if (session.user) {
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(session.user));
      setUser(session.user);
    }
    return { ok: true, user: session.user, recoveryCodes: session.recovery_codes || [] };
  }, []);

  const login = useCallback(async (username, password) => {
    if (STORAGE_MODE === "backend") {
      try {
        const session = await apiRequest("/auth/login", {
          method: "POST",
          body: JSON.stringify({ username, password }),
        }, null);
        if (session.step) {
          storeBackendToken(null);
          localStorage.removeItem(CURRENT_USER_KEY);
          return {
            ok: true,
            step: session.step,
            challengeToken: session.challenge_token,
            user: session.user,
          };
        }
        const state = await apiRequest("/state", {}, session.access_token);
        storeBackendState(state);
        return establishBackendSession(session);
      } catch (error) {
        storeBackendToken(null);
        return { ok: false, error: error.message };
      }
    }
    const found = authenticateUser(username, password);
    if (!found) return { ok: false, error: "Username atau password salah." };
    const safeUser = { id: found.id, username: found.username, name: found.name, role: found.role, jabatan: found.jabatan, vendorId: found.vendorId };
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(safeUser));
    setUser(safeUser);
    return { ok: true, user: safeUser };
  }, [establishBackendSession]);

  const verifyMfa = useCallback(async (challengeToken, code) => {
    try {
      const session = await apiRequest("/auth/mfa/verify", {
        method: "POST",
        body: JSON.stringify({ code }),
      }, challengeToken);
      const state = await apiRequest("/state", {}, session.access_token);
      storeBackendState(state);
      return establishBackendSession(session);
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }, [establishBackendSession]);

  const completeMfaSetup = useCallback(async (challengeToken, code) => {
    try {
      const session = await apiRequest("/auth/mfa/setup/confirm", {
        method: "POST",
        body: JSON.stringify({ code }),
      }, challengeToken);
      const state = await apiRequest("/state", {}, session.access_token);
      storeBackendState(state);
      return establishBackendSession(session);
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }, [establishBackendSession]);

  const logout = useCallback(async () => {
    let logoutError = "";
    if (STORAGE_MODE === "backend") {
      const token = localStorage.getItem("ptw_backend_token");
      if (token) {
        try {
          await apiRequest("/auth/logout", { method: "POST" }, token);
        } catch (error) {
          logoutError = error.message;
        }
      }
    }
    localStorage.removeItem(CURRENT_USER_KEY);
    if (STORAGE_MODE === "backend") {
      storeBackendToken(null);
      localStorage.removeItem("ptw_backend_expires_at");
    }
    setUser(null);
    return logoutError ? { ok: false, error: logoutError } : { ok: true };
  }, []);

  return <AuthContext.Provider value={{ user, login, logout, verifyMfa, completeMfaSetup, ready }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
