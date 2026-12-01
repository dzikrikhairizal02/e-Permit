import { createContext, useContext, useState, useCallback } from "react";
import { authenticateUser } from "@/lib/storage";

const AuthContext = createContext(null);
const CURRENT_USER_KEY = "ptw_current_user";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem(CURRENT_USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const login = useCallback((username, password) => {
    const found = authenticateUser(username, password);
    if (!found) return { ok: false, error: "Username atau password salah." };
    const safeUser = { id: found.id, username: found.username, name: found.name, role: found.role, jabatan: found.jabatan };
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(safeUser));
    setUser(safeUser);
    return { ok: true, user: safeUser };
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(CURRENT_USER_KEY);
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
