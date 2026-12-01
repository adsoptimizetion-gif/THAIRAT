"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Wrench,
  LayoutDashboard,
  CalendarDays,
  CarFront,
  Users,
  Package,
  ShieldCheck,
  Building2,
  LogOut,
  Lock,
  CheckCircle2,
} from "lucide-react";
import { AuthUser, Branch, ROLE_LABELS } from "@/lib/helpers";
import DashboardView from "@/components/DashboardView";
import OperationsView from "@/components/OperationsView";
import TechnicianReport from "@/components/TechnicianReport";
import AttendancePanel from "@/components/AttendancePanel";
import StockView from "@/components/StockView";
import AdminView from "@/components/AdminView";

type MainMenu = "checkin" | "dashboard" | "calendar" | "stations" | "operations" | "hr" | "stock" | "admin";

export default function RepairOpsApp() {
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<string>("ALL");
  const [activeMenu, setActiveMenu] = useState<MainMenu>("checkin");
  const [toast, setToast] = useState<string | null>(null);

  // Login form
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/login");
        const data = await res.json();
        if (res.ok && data.user) {
          setUser(data.user);
          setBranches(data.branches || []);
          const canSeeAll = ["owner", "admin"].includes(data.user.role);
          setSelectedBranch(
            canSeeAll ? "ALL" : String(data.user.branch_id || "")
          );
        }
      } catch {
        // ignore
      } finally {
        setCheckingAuth(false);
      }
    })();
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");
    setLoginLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "เข้าสู่ระบบไม่สำเร็จ");
        return;
      }
      const profile = await fetch("/api/auth/login", { cache: "no-store" });
      if (!profile.ok) {
        setLoginError("โหลดบัญชีหรือสาขาไม่สำเร็จ กรุณาลองอีกครั้ง");
        return;
      }
      const { user: signedInUser, branches: availableBranches } = await profile.json();
      setUser(signedInUser);
      setBranches(availableBranches);
      const canSeeAll = ["owner", "admin"].includes(signedInUser.role);
      setSelectedBranch(canSeeAll ? "ALL" : String(signedInUser.branch_id ?? ""));
    } catch {
      setLoginError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error();
    } catch {
      notify("ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง");
      return;
    }
    setActiveMenu("checkin");
    setUser(null);
    setUsername("");
    setPassword("");
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8fafc]">
        <div className="text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#122546] text-white flex items-center justify-center mx-auto mb-3 shadow-sm">
            <Wrench className="w-6 h-6 animate-spin" />
          </div>
          <p className="text-sm font-medium text-slate-500">
            กำลังเตรียมระบบ RepairOps...
          </p>
        </div>
      </div>
    );
  }

  // หน้าเข้าสู่ระบบ โทน Clean Corporate Blue & Aqua
  if (!user) {
    return (
      <div className="min-h-screen bg-[#f5f7fa] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm w-full max-w-md overflow-hidden">
          <div className="p-8 pb-6 text-center border-b border-slate-100">
            <div className="w-14 h-14 bg-[#122546] text-white rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-sm">
              <Wrench className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-bold tracking-wide text-slate-800">
              REPAIR<span className="text-[#122546]">OPS</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              เข้าสู่ระบบจัดการงานซ่อม
            </p>
          </div>

          <form onSubmit={handleLogin} className="p-8 space-y-4">
            {loginError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-600 text-xs px-4 py-2.5 rounded-xl font-semibold">
                {loginError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                ชื่อผู้ใช้ (Username)
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-[#122546] outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                รหัสผ่าน (Password)
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-[#122546] outline-none text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-3 bg-[#122546] hover:bg-[#20385e] text-white font-bold rounded-xl shadow-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Lock className="w-4 h-4" />
              {loginLoading ? "กำลังตรวจสอบ..." : "เข้าสู่ระบบ"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const isAdminOrOwner = user.role === "owner" || user.role === "admin";

  const canManageHr = isAdminOrOwner || ["manager", "branch_manager", "supervisor", "hr"].includes(user.role);
  const menus: {
    id: MainMenu;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }[] = [
    { id: "checkin", label: "เช็กอินของฉัน", icon: <Users className="w-4 h-4" />, visible: true },
    {
      id: "dashboard",
      label: "ภาพรวม",
      icon: <LayoutDashboard className="w-4 h-4" />,
      visible: true,
    },
    {
      id: "calendar",
      label: "ปฏิทินรถ",
      icon: <CalendarDays className="w-4 h-4" />,
      visible: true,
    },
    {
      id: "operations",
      label: "รายการรถ",
      icon: <CarFront className="w-4 h-4" />,
      visible: true,
    },
    {
      id: "stock",
      label: "สต๊อก",
      icon: <Package className="w-4 h-4" />,
      visible: true,
    },
    {
      id: "stations",
      label: "สรุปผลงานช่าง",
      icon: <Wrench className="w-4 h-4" />,
      visible: true,
    },
    {
      id: "hr",
      label: "จัดการ HR",
      icon: <Users className="w-4 h-4" />,
      visible: canManageHr,
    },
    {
      id: "admin",
      label: "หลังบ้าน",
      icon: <ShieldCheck className="w-4 h-4" />,
      visible: isAdminOrOwner,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f7fa] text-slate-800">
      {toast && (
        <div role="status" className="fixed bottom-5 right-5 z-[200] bg-[#122546] text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-sm font-semibold">
          <CheckCircle2 className="w-4 h-4 text-[#122546] bg-white rounded-full shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Navigation Header สไตล์ Clean Corporate */}
      <header className="bg-[#122546] text-white sticky top-0 z-50 shadow-xs">
        <div className="max-w-[1600px] mx-auto px-4 md:px-6 h-[64px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-white/15 w-9 h-9 rounded-xl flex items-center justify-center">
              <Wrench className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base md:text-lg font-bold tracking-wider leading-none">
                REPAIR<span className="text-sky-200">OPS</span>
              </h1>
              <p className="text-[11px] text-sky-100/80">
                ระบบจัดการงานซ่อม
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 bg-white/15 px-3 py-1.5 rounded-xl border border-white/20">
              <Building2 className="w-4 h-4 text-sky-200 shrink-0" />
              <select
                aria-label="เลือกสาขา"
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                disabled={!isAdminOrOwner}
                className="bg-transparent text-xs md:text-sm font-semibold text-white outline-none cursor-pointer disabled:cursor-not-allowed [&>option]:text-slate-800"
              >
                {isAdminOrOwner && (
                  <option value="ALL">รวมทุกสาขา (ภาพรวม)</option>
                )}
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="hidden sm:flex flex-col text-right border-l border-white/20 pl-3">
              <span className="text-sm font-bold leading-tight">
                {user.full_name}
              </span>
              <span className="text-[11px] text-sky-100">
                {ROLE_LABELS[user.role]} · {user.branch_name}
              </span>
            </div>

            <button
              onClick={handleLogout}
              aria-label="ออกจากระบบ"
              title="ออกจากระบบ"
              className="p-2 rounded-xl hover:bg-white/15 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-bar เมนูหลัก 5 หน้า */}
        <div className="bg-white border-b border-slate-200 text-slate-600">
          <div className="max-w-[1600px] mx-auto px-4 md:px-6 flex items-center gap-1 overflow-x-auto">
            {menus
              .filter((m) => m.visible)
              .map((m) => {
                const active = activeMenu === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => setActiveMenu(m.id)}
                    aria-current={active ? "page" : undefined}
                    className={`px-4 py-3 text-sm font-semibold flex items-center gap-2 whitespace-nowrap border-b-2 transition cursor-pointer ${
                      active
                        ? "text-[#122546] border-[#122546] bg-sky-50/50"
                        : "text-slate-600 border-transparent hover:text-[#122546] hover:bg-slate-50"
                    }`}
                  >
                    {m.icon}
                    <span>{m.label}</span>
                  </button>
                );
              })}
          </div>
        </div>
      </header>

      {/* พื้นที่แสดงผลแต่ละหน้า (แยกไฟล์ชัดเจน) */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto p-4 md:p-6">
        {activeMenu === "dashboard" && (
          <DashboardView
            branches={branches}
            selectedBranch={selectedBranch}
            onNavigate={(target) => setActiveMenu(target === "hr" && !canManageHr ? "checkin" : target)}
            notify={notify}
          />
        )}

        {(activeMenu === "operations" || activeMenu === "calendar") && (
          <OperationsView key={activeMenu} initialTab={activeMenu === "calendar" ? "calendar" : "board"}
            user={user} selectedBranch={selectedBranch} notify={notify} />
        )}

        {activeMenu === "stations" && <TechnicianReport key={selectedBranch} branch={selectedBranch} />}
        {activeMenu === "checkin" && <AttendancePanel key="personal" />}
        {activeMenu === "hr" && canManageHr && <AttendancePanel key="management" management />}

        {activeMenu === "stock" && (
          <StockView key={selectedBranch}
            user={user}
            branches={branches}
            selectedBranch={selectedBranch}
            notify={notify}
          />
        )}

        {activeMenu === "admin" && isAdminOrOwner && (
          <AdminView onBranchesChange={setBranches} notify={notify} />
        )}
      </main>
    </div>
  );
}