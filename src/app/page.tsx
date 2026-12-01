"use client";

import React, { useEffect, useState } from "react";
import StationBoard from "@/components/StationBoard";

interface BranchItem {
  id: number;
  branch_code: string;
  branch_name: string;
  lat: number;
  lng: number;
  radius_meters: number;
}

interface HrState {
  currentUser: {
    id: number;
    username: string;
    full_name: string;
    role: string;
    department: string;
    branch_id: number | null;
  };
  canManage: boolean;
  date: string;
  branches: BranchItem[];
  attendance: Array<{
    id: number;
    work_date: string;
    user_id: number;
    full_name: string;
    status: string;
    entry_mode: string;
    distance_meters: number | null;
    reason: string | null;
    device_id: string | null;
  }>;
  leaveRequests: Array<{
    id: number;
    full_name: string;
    leave_type: string;
    start_date: string;
    end_date: string;
    reason: string;
    status: string;
  }>;
  staffList: Array<{
    id: number;
    employee_code: string;
    username: string;
    full_name: string;
    role: string;
    department: string;
  }>;
  loginLogs: Array<{
    id: number;
    username: string;
    device_id: string | null;
    ip_address: string | null;
    logged_in_at: string;
  }>;
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<"board" | "hr">("board");

  const [username, setUsername] = useState("gxem");
  const [password, setPassword] = useState("1234");
  const [authError, setAuthError] = useState("");
  const [loadingLogin, setLoadingLogin] = useState(false);

  const [hrData, setHrData] = useState<HrState | null>(null);
  const [message, setMessage] = useState("");

  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [branchRadius, setBranchRadius] = useState("1000");

  const [manualUserId, setManualUserId] = useState("");
  const [manualStatus, setManualStatus] = useState<"present" | "late" | "leave" | "absent">("present");
  const [manualReason, setManualReason] = useState("");

  const [leaveType, setLeaveType] = useState("sick");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [leaveReason, setLeaveReason] = useState("");

  const [empCode, setEmpCode] = useState("");
  const [empUsername, setEmpUsername] = useState("");
  const [empPassword, setEmpPassword] = useState("1234");
  const [empName, setEmpName] = useState("");
  const [empDept, setEmpDept] = useState("เคาะ");
  const [empRole, setEmpRole] = useState("staff");

  async function loadHr() {
    const res = await fetch("/api/hr", { cache: "no-store" });
    if (res.status === 401) {
      setHrData(null);
      return;
    }
    if (res.ok) {
      const json: HrState = await res.json();
      setHrData(json);
      if (json.staffList?.length && !manualUserId) {
        setManualUserId(String(json.staffList[0].id));
      }
      if (json.branches?.length && !selectedBranchId) {
        const defaultB = json.branches[0];
        setSelectedBranchId(String(defaultB.id));
        setBranchRadius(String(defaultB.radius_meters));
      }
    }
  }

  useEffect(() => {
    loadHr();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setLoadingLogin(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "เข้าสู่ระบบไม่สำเร็จ");
      } else {
        await loadHr();
      }
    } catch {
      setAuthError("เชื่อมต่อฐานข้อมูลไม่สำเร็จ");
    } finally {
      setLoadingLogin(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setHrData(null);
  }

  async function handleGpsCheckin() {
    setMessage("");
    if (!navigator.geolocation) {
      setMessage("อุปกรณ์นี้ไม่รองรับ GPS กรุณาแจ้ง Manager/HR ลงเวลาด้วยมือ");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const res = await fetch("/api/hr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "gps_checkin",
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          }),
        });
        const data = await res.json();
        setMessage(
          res.ok
            ? `เช็กอินสำเร็จ (ระยะห่าง ${data.distance_meters} ม. / รัศมีที่ตั้งไว้ ${data.radius_meters} ม.)`
            : data.error
        );
        await loadHr();
      },
      () => {
        setMessage("ไม่สามารถดึงพิกัด GPS ได้ กรุณาอนุญาตตำแหน่งหรือแจ้ง Manager/HR ลงเวลาด้วยมือ");
      }
    );
  }

  async function handleSaveRadius(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_branch_radius",
        branch_id: Number(selectedBranchId),
        radius_meters: Number(branchRadius),
      }),
    });
    const data = await res.json();
    setMessage(res.ok ? `อัปเดตรัศมีสาขาเป็น ${data.branch.radius_meters} เมตรแล้ว` : data.error);
    await loadHr();
  }

  async function handleManualAttendance(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "manual_attendance",
        user_id: Number(manualUserId),
        status: manualStatus,
        reason: manualReason,
      }),
    });
    const data = await res.json();
    setMessage(res.ok ? "บันทึกการลงเวลาด้วยมือเรียบร้อย" : data.error);
    if (res.ok) setManualReason("");
    await loadHr();
  }

  async function handleRequestLeave(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "request_leave",
        leave_type: leaveType,
        start_date: startDate,
        end_date: endDate,
        reason: leaveReason,
      }),
    });
    const data = await res.json();
    setMessage(res.ok ? "ส่งคำขอลาเรียบร้อย รอการอนุมัติ" : data.error);
    if (res.ok) setLeaveReason("");
    await loadHr();
  }

  async function handleReviewLeave(leaveId: number, decision: "approved" | "rejected") {
    setMessage("");
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "review_leave", leave_id: leaveId, decision }),
    });
    const data = await res.json();
    setMessage(res.ok ? "อัปเดตสถานะคำขอลาแล้ว" : data.error);
    await loadHr();
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_employee",
        employee_code: empCode,
        username: empUsername,
        password: empPassword,
        full_name: empName,
        department: empDept,
        role: empRole,
      }),
    });
    const data = await res.json();
    setMessage(res.ok ? "บันทึกข้อมูลพนักงานเรียบร้อย" : data.error);
    if (res.ok) {
      setEmpCode("");
      setEmpUsername("");
      setEmpName("");
    }
    await loadHr();
  }

  if (!hrData) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <form onSubmit={handleLogin} className="w-full max-w-sm bg-white rounded-xl shadow p-6 space-y-4">
          <h1 className="text-xl font-bold text-slate-800">RepairOps — เข้าสู่ระบบ</h1>
          {authError && (
            <div className="p-2.5 rounded bg-red-50 text-red-700 text-sm">{authError}</div>
          )}
          <div>
            <label className="block text-sm text-slate-600 mb-1">ชื่อผู้ใช้</label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-slate-900"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-600 mb-1">รหัสผ่าน</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-slate-900"
            />
          </div>
          <button
            disabled={loadingLogin}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium py-2.5 rounded-lg"
          >
            {loadingLogin ? "กำลังตรวจสอบ..." : "เข้าสู่ระบบ"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl shadow-sm border border-slate-200">
        <div>
          <h1 className="text-xl font-bold text-slate-800">
            RepairOps — ระบบบริหารงานซ่อม 12 สถานี & พนักงาน
          </h1>
          <p className="text-sm text-slate-500">
            ผู้ใช้: <strong>{hrData.currentUser.full_name}</strong> ({hrData.currentUser.role})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("board")}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              activeTab === "board"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            กระดานชิ้นงาน & 12 สถานี
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("hr")}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              activeTab === "hr"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            เช็กอิน & ระบบ HR
          </button>
          <button
            type="button"
            onClick={handleGpsCheckin}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-medium"
          >
            เช็กอินเข้างาน
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="border border-slate-300 text-slate-600 hover:bg-slate-100 px-3 py-2 rounded-lg text-sm"
          >
            ออกจากระบบ
          </button>
        </div>
      </header>

      {message && (
        <div className="bg-sky-50 border border-sky-200 text-sky-900 px-4 py-2.5 rounded-lg text-sm">
          {message}
        </div>
      )}

      {activeTab === "board" ? (
        <StationBoard />
      ) : (
        <div className="space-y-6">
          <section className="grid md:grid-cols-2 gap-6">
            <form onSubmit={handleRequestLeave} className="bg-white p-5 rounded-xl shadow-sm space-y-3">
              <h2 className="font-bold text-slate-800">ยื่นคำขอลางาน</h2>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value)}
                  className="border rounded-lg px-3 py-2 text-sm"
                >
                  <option value="sick">ลาป่วย</option>
                  <option value="personal">ลากิจ</option>
                  <option value="annual">ลาพักร้อน</option>
                </select>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
              <input
                placeholder="เหตุผลการลา"
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
              <button className="bg-slate-800 text-white px-4 py-2 rounded-lg text-sm">
                ส่งคำขอลา
              </button>
            </form>

            {hrData.canManage ? (
              <div className="space-y-6">
                <form onSubmit={handleSaveRadius} className="bg-white p-5 rounded-xl shadow-sm space-y-3">
                  <h2 className="font-bold text-slate-800">กำหนดรัศมีเช็กอินของสาขา (เมตร)</h2>
                  <div className="flex gap-2">
                    <select
                      value={selectedBranchId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedBranchId(id);
                        const found = hrData.branches.find((b) => String(b.id) === id);
                        if (found) setBranchRadius(String(found.radius_meters));
                      }}
                      className="border rounded-lg px-3 py-2 text-sm flex-1"
                    >
                      {hrData.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.branch_code} — {b.branch_name} (ปัจจุบัน {b.radius_meters} ม.)
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={branchRadius}
                      onChange={(e) => setBranchRadius(e.target.value)}
                      className="border rounded-lg px-3 py-2 text-sm w-32"
                    />
                    <button className="bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 rounded-lg text-sm">
                      บันทึกรัศมี
                    </button>
                  </div>
                </form>

                <form onSubmit={handleManualAttendance} className="bg-white p-5 rounded-xl shadow-sm space-y-3">
                  <h2 className="font-bold text-slate-800">ลงเวลาด้วยมือ (Manager / HR เท่านั้น)</h2>
                  <select
                    value={manualUserId}
                    onChange={(e) => setManualUserId(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  >
                    {hrData.staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.employee_code} — {s.full_name} ({s.role})
                      </option>
                    ))}
                  </select>
                  <select
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value as "present" | "late" | "leave" | "absent")}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="present">มาทำงาน</option>
                    <option value="late">มาสาย</option>
                    <option value="leave">ลา</option>
                    <option value="absent">ขาดงาน</option>
                  </select>
                  <input
                    required
                    placeholder="ระบุเหตุผลที่ลงเวลาด้วยมือ (บังคับ)"
                    value={manualReason}
                    onChange={(e) => setManualReason(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                  <button className="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-lg text-sm">
                    บันทึกเวลาด้วยมือ
                  </button>
                </form>
              </div>
            ) : (
              <div className="bg-white p-5 rounded-xl shadow-sm text-sm text-slate-500">
                เมนูตั้งค่ารัศมี ลงเวลาด้วยมือ และจัดการพนักงาน สงวนสิทธิ์สำหรับ Manager / HR เท่านั้น
              </div>
            )}
          </section>

          <section className="bg-white p-5 rounded-xl shadow-sm space-y-3">
            <h2 className="font-bold text-slate-800">รายการคำขอลา</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="py-2">พนักงาน</th>
                    <th>ประเภท</th>
                    <th>วันที่</th>
                    <th>เหตุผล</th>
                    <th>สถานะ</th>
                    {hrData.canManage && <th>จัดการ</th>}
                  </tr>
                </thead>
                <tbody>
                  {hrData.leaveRequests.map((lr) => (
                    <tr key={lr.id} className="border-b">
                      <td className="py-2">{lr.full_name}</td>
                      <td>{lr.leave_type}</td>
                      <td>
                        {lr.start_date.slice(0, 10)} ถึง {lr.end_date.slice(0, 10)}
                      </td>
                      <td>{lr.reason}</td>
                      <td>{lr.status}</td>
                      {hrData.canManage && (
                        <td className="space-x-2">
                          <button
                            onClick={() => handleReviewLeave(lr.id, "approved")}
                            className="px-2.5 py-1 bg-emerald-600 text-white rounded text-xs"
                          >
                            อนุมัติ
                          </button>
                          <button
                            onClick={() => handleReviewLeave(lr.id, "rejected")}
                            className="px-2.5 py-1 bg-rose-600 text-white rounded text-xs"
                          >
                            ไม่อนุมัติ
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {hrData.canManage && (
            <section className="grid md:grid-cols-2 gap-6">
              <form onSubmit={handleCreateStaff} className="bg-white p-5 rounded-xl shadow-sm space-y-3">
                <h2 className="font-bold text-slate-800">เพิ่ม / แก้ไขรายชื่อพนักงาน</h2>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    placeholder="รหัสพนักงาน เช่น EMP-002"
                    value={empCode}
                    onChange={(e) => setEmpCode(e.target.value)}
                    className="border rounded-lg px-3 py-2 text-sm"
                  />
                  <input
                    placeholder="Username"
                    value={empUsername}
                    onChange={(e) => setEmpUsername(e.target.value)}
                    className="border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <input
                  placeholder="ชื่อ-นามสกุล"
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    placeholder="แผนก (เช่น เคาะ, พ่นสี)"
                    value={empDept}
                    onChange={(e) => setEmpDept(e.target.value)}
                    className="border rounded-lg px-3 py-2 text-sm"
                  />
                  <select
                    value={empRole}
                    onChange={(e) => setEmpRole(e.target.value)}
                    className="border rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="staff">staff</option>
                    <option value="supervisor">supervisor</option>
                    <option value="branch_manager">branch_manager</option>
                  </select>
                  <input
                    placeholder="รหัสผ่านเริ่มต้น"
                    value={empPassword}
                    onChange={(e) => setEmpPassword(e.target.value)}
                    className="border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <button className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm">
                  บันทึกพนักงาน
                </button>
              </form>

              <div className="bg-white p-5 rounded-xl shadow-sm space-y-3">
                <h2 className="font-bold text-slate-800">ประวัติการล็อกอิน & device_id</h2>
                <div className="max-h-60 overflow-y-auto text-xs space-y-2">
                  {hrData.loginLogs.map((log) => (
                    <div key={log.id} className="p-2 rounded bg-slate-50 border">
                      <div>
                        <strong>{log.username}</strong> — device_id: <code>{log.device_id || "-"}</code>
                      </div>
                      <div className="text-slate-500">
                        IP: {log.ip_address || "-"} | {log.logged_in_at.slice(0, 19).replace("T", " ")}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </main>
  );
}