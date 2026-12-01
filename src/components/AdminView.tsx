"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Building2,
  MapPin,
  UserPlus,
  Users,
  Navigation,
  ExternalLink,
  Pencil,
  Check,
} from "lucide-react";
import { Branch, ROLE_LABELS, Role, STATIONS_12 } from "@/lib/helpers";

interface AdminUserRow {
  id: number;
  employee_code: string;
  username: string;
  full_name: string;
  role: Role;
  department: string;
  branch_id: number | null;
  branch_name?: string;
  base_salary: number;
  commission_per_part: number;
  is_active: boolean;
}

interface Props {
  onBranchesChange: (branches: Branch[]) => void;
  notify: (msg: string) => void;
}

export default function AdminView({ onBranchesChange, notify }: Props) {
  const [subTab, setSubTab] = useState<"branches" | "users">("branches");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loadingGps, setLoadingGps] = useState(false);

  // ฟอร์มสาขา + พิกัด Lat/Lng
  const [branchForm, setBranchForm] = useState({
    id: "" as string | number,
    branch_code: "",
    branch_name: "",
    lat: "13.7563",
    lng: "100.5018",
    radius_meters: "1000",
  });

  // ฟอร์มพนักงาน
  const [userForm, setUserForm] = useState({
    id: "" as string | number,
    employee_code: "",
    username: "",
    password: "",
    full_name: "",
    role: "staff" as Role,
    department: "01.เคาะ",
    branch_id: "",
    base_salary: "15000",
    commission_per_part: "300",
  });

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin");
      if (!res.ok) return;
      const data = await res.json();
      setBranches(data.branches || []);
      setUsers(data.users || []);
      onBranchesChange(data.branches || []);
      if (!userForm.branch_id && data.branches?.[0]?.id) {
        setUserForm((prev) => ({ ...prev, branch_id: String(data.branches[0].id) }));
      }
    } catch {
      // ignore
    }
  }, [onBranchesChange, userForm.branch_id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function fillCurrentLocation() {
    if (!navigator.geolocation) {
      notify("เบราว์เซอร์นี้ไม่รองรับการดึงพิกัด GPS");
      return;
    }
    setLoadingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBranchForm((prev) => ({
          ...prev,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        setLoadingGps(false);
        notify("ดึงค่าละติจูด / ลองจิจูด ปัจจุบันสำเร็จ");
      },
      () => {
        setLoadingGps(false);
        notify("ไม่สามารถดึงพิกัดได้ กรุณาอนุญาตสิทธิ์ Location หรือพิมพ์ตัวเลขเอง");
      },
      { enableHighAccuracy: true }
    );
  }

  async function handleSaveBranch(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_branch", ...branchForm }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "บันทึกสาขาไม่สำเร็จ");

    notify(`บันทึกข้อมูลสาขา ${data.branch.branch_name} เรียบร้อย`);
    setBranchForm({
      id: "",
      branch_code: "",
      branch_name: "",
      lat: "13.7563",
      lng: "100.5018",
      radius_meters: "1000",
    });
    loadData();
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_user", ...userForm }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "บันทึกพนักงานไม่สำเร็จ");

    notify(`บันทึกบัญชีพนักงาน ${data.user.full_name} เรียบร้อย`);
    setUserForm({
      id: "",
      employee_code: "",
      username: "",
      password: "",
      full_name: "",
      role: "staff",
      department: "01.เคาะ",
      branch_id: String(branches[0]?.id || ""),
      base_salary: "15000",
      commission_per_part: "300",
    });
    loadData();
  }

  return (
    <div className="space-y-6">
      {/* แถบสลับเมนูย่อยในหน้าแอดมิน */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 inline-flex flex-wrap gap-1.5 shadow-2xs">
        <button
          onClick={() => setSubTab("branches")}
          className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
            subTab === "branches"
              ? "bg-[#122546] text-white shadow-xs"
              : "text-slate-600 hover:bg-sky-50 hover:text-[#122546]"
          }`}
        >
          <Building2 className="w-4 h-4" />
          ตั้งค่าสาขา &amp; พิกัดละติจูด/ลองจิจูด
        </button>
        <button
          onClick={() => setSubTab("users")}
          className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
            subTab === "users"
              ? "bg-[#122546] text-white shadow-xs"
              : "text-slate-600 hover:bg-sky-50 hover:text-[#122546]"
          }`}
        >
          <Users className="w-4 h-4" />
          ตั้งยูเซอร์พนักงาน &amp; กำหนดสิทธิ์ ({users.length})
        </button>
      </div>

      {/* ========================================= */}
      {/* 1. จัดการข้อมูลสาขา + พิกัดละติจูด/ลองจิจูด  */}
      {/* ========================================= */}
      {subTab === "branches" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSaveBranch}
            className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  {branchForm.id ? "แก้ไขข้อมูลสาขา" : "เพิ่มสาขาใหม่ & พิกัดเช็กอิน"}
                </h3>
                <p className="text-xs text-slate-500">
                  ระบุตัวเลข Latitude / Longitude เพื่อใช้ตรวจรัศมีเช็กอิน
                </p>
              </div>
              <MapPin className="w-5 h-5 text-[#122546]" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  รหัสสาขา
                </label>
                <input
                  required
                  placeholder="เช่น HQ, RANGSIT"
                  value={branchForm.branch_code}
                  onChange={(e) =>
                    setBranchForm({ ...branchForm, branch_code: e.target.value })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-[#122546] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  ชื่อสาขา
                </label>
                <input
                  required
                  placeholder="เช่น สาขารังสิต"
                  value={branchForm.branch_name}
                  onChange={(e) =>
                    setBranchForm({ ...branchForm, branch_name: e.target.value })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:border-[#122546] outline-none"
                />
              </div>
            </div>

            <div className="bg-sky-50/60 border border-sky-100 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#122546]">
                  พิกัด GPS ของสาขา
                </span>
                <button
                  type="button"
                  onClick={fillCurrentLocation}
                  disabled={loadingGps}
                  className="text-xs font-semibold text-[#122546] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  {loadingGps ? "กำลังดึงพิกัด..." : "ดึงพิกัดที่ฉันยืนอยู่ตอนนี้"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ละติจูด (Latitude)
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="13.756300"
                    value={branchForm.lat}
                    onChange={(e) =>
                      setBranchForm({ ...branchForm, lat: e.target.value })
                    }
                    className="w-full bg-white px-3 py-2 rounded-lg border border-slate-200 font-mono text-xs focus:border-[#122546] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ลองจิจูด (Longitude)
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="100.501800"
                    value={branchForm.lng}
                    onChange={(e) =>
                      setBranchForm({ ...branchForm, lng: e.target.value })
                    }
                    className="w-full bg-white px-3 py-2 rounded-lg border border-slate-200 font-mono text-xs focus:border-[#122546] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  รัศมีอนุญาตให้เช็กอิน (เมตร)
                </label>
                <input
                  type="number"
                  min="50"
                  step="50"
                  required
                  value={branchForm.radius_meters}
                  onChange={(e) =>
                    setBranchForm({ ...branchForm, radius_meters: e.target.value })
                  }
                  className="w-full bg-white px-3 py-2 rounded-lg border border-slate-200 text-sm focus:border-[#122546] outline-none"
                />
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2.5 bg-[#2c4874] hover:bg-[#20385e] text-white font-semibold rounded-xl text-sm shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {branchForm.id ? "อัปเดตสาขา" : "บันทึกข้อมูลสาขา"}
              </button>
              {branchForm.id && (
                <button
                  type="button"
                  onClick={() =>
                    setBranchForm({
                      id: "",
                      branch_code: "",
                      branch_name: "",
                      lat: "13.7563",
                      lng: "100.5018",
                      radius_meters: "1000",
                    })
                  }
                  className="px-4 py-2.5 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  ยกเลิก
                </button>
              )}
            </div>
          </form>

          {/* ตารางรายชื่อสาขาทั้งหมด */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
            <div className="px-6 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-800">
                รายการสาขาและพิกัดเช็กอินทั้งหมด ({branches.length} สาขา)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-sky-50/70 text-[#122546] text-xs uppercase border-b border-sky-100">
                    <th className="py-3.5 px-4">รหัส</th>
                    <th className="py-3.5 px-4">ชื่อสาขา</th>
                    <th className="py-3.5 px-4">ละติจูด (Lat) / ลองจิจูด (Lng)</th>
                    <th className="py-3.5 px-4 text-center">รัศมีเช็กอิน</th>
                    <th className="py-3.5 px-4 text-center">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {branches.map((b) => (
                    <tr key={b.id} className="hover:bg-sky-50/30 transition">
                      <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#122546]">
                        {b.branch_code}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-800">
                        {b.branch_name}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600">
                        {b.lat !== null && b.lng !== null ? (
                          <div className="flex items-center gap-2">
                            <span>
                              {b.lat}, {b.lng}
                            </span>
                            <a
                              href={`https://www.google.com/maps?q=${b.lat},${b.lng}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#122546] hover:underline inline-flex items-center gap-0.5"
                              title="เปิดดูหมุดใน Google Maps"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        ) : (
                          <span className="text-slate-400">ยังไม่ระบุพิกัด</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-700 text-xs font-semibold">
                          {b.radius_meters.toLocaleString()} ม.
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={() =>
                            setBranchForm({
                              id: b.id,
                              branch_code: b.branch_code,
                              branch_name: b.branch_name,
                              lat: String(b.lat ?? ""),
                              lng: String(b.lng ?? ""),
                              radius_meters: String(b.radius_meters ?? 1000),
                            })
                          }
                          className="px-3 py-1.5 rounded-lg border border-sky-200 text-[#122546] hover:bg-sky-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> แก้ไขพิกัด
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* 2. จัดการยูเซอร์พนักงาน & สิทธิ์การใช้งาน      */}
      {/* ========================================= */}
      {subTab === "users" && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveUser}
            className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#122546]" />
                {userForm.id ? "แก้ไขข้อมูลพนักงาน" : "สร้างยูเซอร์ใหม่ให้พนักงาน"}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <input
                required
                placeholder="รหัสพนักงาน เช่น EMP-005"
                value={userForm.employee_code}
                onChange={(e) =>
                  setUserForm({ ...userForm, employee_code: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-[#122546] outline-none"
              />
              <input
                required
                placeholder="Username สำหรับล็อกอิน"
                value={userForm.username}
                onChange={(e) =>
                  setUserForm({ ...userForm, username: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-[#122546] outline-none"
              />
              <input
                required={!userForm.id}
                placeholder={
                  userForm.id ? "รหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "ตั้งรหัสผ่าน"
                }
                value={userForm.password}
                onChange={(e) =>
                  setUserForm({ ...userForm, password: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-[#122546] outline-none"
              />
              <input
                required
                placeholder="ชื่อ - นามสกุลจริง"
                value={userForm.full_name}
                onChange={(e) =>
                  setUserForm({ ...userForm, full_name: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-[#122546] outline-none"
              />

              <select
                value={userForm.role}
                onChange={(e) =>
                  setUserForm({ ...userForm, role: e.target.value as Role })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:border-[#122546] outline-none"
              >
                <option value="staff">พนักงาน / ช่าง (Staff)</option>
                <option value="supervisor">หัวหน้างาน (Supervisor)</option>
                <option value="branch_manager">ผู้จัดการสาขา (Manager)</option>
                <option value="admin">แอดมิน (Admin)</option>
                <option value="owner">เจ้าของระบบ (Owner)</option>
              </select>

              <select
                value={userForm.department}
                onChange={(e) =>
                  setUserForm({ ...userForm, department: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:border-[#122546] outline-none"
              >
                <option value="บริหาร">บริหาร / ธุรการ</option>
                <option value="SA">SA รับรถ</option>
                <option value="คลังอะไหล่">คลังอะไหล่</option>
                {STATIONS_12.map((st) => (
                  <option key={st} value={st}>
                    สถานี {st}
                  </option>
                ))}
              </select>

              <select
                value={userForm.branch_id}
                onChange={(e) =>
                  setUserForm({ ...userForm, branch_id: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:border-[#122546] outline-none"
              >
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    สาขา: {b.branch_name}
                  </option>
                ))}
              </select>

              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#2c4874] hover:bg-[#20385e] text-white font-semibold rounded-xl text-sm shadow-xs transition cursor-pointer"
                >
                  {userForm.id ? "อัปเดตยูเซอร์" : "บันทึกยูเซอร์"}
                </button>
                {userForm.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setUserForm({
                        id: "",
                        employee_code: "",
                        username: "",
                        password: "",
                        full_name: "",
                        role: "staff",
                        department: "01.เคาะ",
                        branch_id: String(branches[0]?.id || ""),
                        base_salary: "15000",
                        commission_per_part: "300",
                      })
                    }
                    className="px-3 py-2.5 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                )}
              </div>
            </div>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-sky-50/70 text-[#122546] text-xs uppercase border-b border-sky-100">
                    <th className="py-3.5 px-4">รหัส</th>
                    <th className="py-3.5 px-4">Username</th>
                    <th className="py-3.5 px-4">ชื่อ - นามสกุล</th>
                    <th className="py-3.5 px-4">ระดับสิทธิ์</th>
                    <th className="py-3.5 px-4">แผนก / สถานี</th>
                    <th className="py-3.5 px-4">สาขาที่สังกัด</th>
                    <th className="py-3.5 px-4 text-center">แก้ไข</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-sky-50/30 transition">
                      <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#122546]">
                        {u.employee_code}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs">{u.username}</td>
                      <td className="py-3.5 px-4 font-semibold text-slate-800">
                        {u.full_name}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-full bg-sky-50 text-[#122546] text-xs font-semibold">
                          {ROLE_LABELS[u.role]}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {u.department}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-slate-700">
                        {u.branch_name || "-"}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={() =>
                            setUserForm({
                              id: u.id,
                              employee_code: u.employee_code,
                              username: u.username,
                              password: "",
                              full_name: u.full_name,
                              role: u.role,
                              department: u.department,
                              branch_id: String(u.branch_id || ""),
                              base_salary: String(u.base_salary || 0),
                              commission_per_part: String(
                                u.commission_per_part || 0
                              ),
                            })
                          }
                          className="px-3 py-1 rounded-lg border border-sky-200 text-[#122546] hover:bg-sky-50 text-xs font-semibold cursor-pointer"
                        >
                          แก้ไข
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}