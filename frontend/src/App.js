import { useEffect } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppLayout from "@/components/layout/AppLayout";
import { initStorage } from "@/lib/storage";
import { STORAGE_MODE } from "@/lib/backendApi";
import Login from "@/pages/Login";
import Dashboard from "@/pages/Dashboard";
import Vendors from "@/pages/Vendors";
import Permits from "@/pages/Permits";
import PermitForm from "@/pages/PermitForm";
import PermitDetail from "@/pages/PermitDetail";
import PermitPrint from "@/pages/PermitPrint";
import Security from "@/pages/Security";
import Settings from "@/pages/Settings";
import AuditLog from "@/pages/AuditLog";

if (STORAGE_MODE === "local") initStorage();

function RoleHomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === "security" ? "/security" : "/dashboard"} replace />;
}

function App() {
  useEffect(() => {
    const handleBackendError = (event) => toast.error(`Gagal menyimpan ke backend: ${event.detail}`);
    window.addEventListener("backend-save-error", handleBackendError);
    return () => window.removeEventListener("backend-save-error", handleBackendError);
  }, []);

  return (
    <AuthProvider>
      <BrowserRouter basename={process.env.PUBLIC_URL || "/"}>
        <Toaster position="top-right" richColors />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/permits/:id/cetak"
            element={
              <ProtectedRoute>
                <PermitPrint />
              </ProtectedRoute>
            }
          />
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<RoleHomeRedirect />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route
              path="/vendors"
              element={
                <ProtectedRoute roles={["hse_admin", "supervisor", "vendor_admin"]}>
                  <Vendors />
                </ProtectedRoute>
              }
            />
            <Route path="/permits" element={<Permits />} />
            <Route
              path="/permits/baru"
              element={
                <ProtectedRoute roles={["hse_admin", "supervisor", "vendor_admin"]}>
                  <PermitForm />
                </ProtectedRoute>
              }
            />
            <Route path="/permits/:id" element={<PermitDetail />} />
            <Route
              path="/security"
              element={
                <ProtectedRoute roles={["hse_admin", "security"]}>
                  <Security />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute roles={["hse_admin"]}>
                  <Settings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/audit"
              element={
                <ProtectedRoute roles={["hse_admin"]}>
                  <AuditLog />
                </ProtectedRoute>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
