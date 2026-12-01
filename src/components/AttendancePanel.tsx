"use client";

import React, { useEffect, useState } from "react";
import { getBangkokDate } from "@/lib/helpers";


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
  myAttendance: Array<{ id: number; work_date: string; check_in_at: string | null; check_out_at: string | null; status: string }>;
  loginLogs: Array<{
    id: number;
    username: string;
    device_id: string | null;
    ip_address: string | null;
    logged_in_at: string;
  }>;
}

const attendanceLabels: Record<string, string> = { present: "มาทำงาน", late: "มาสาย", leave: "ลา", absent: "ขาดงาน" };
const bangkokTime = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
function formatTime(value: string | null) {
  return value ? bangkokTime.format(new Date(value)) : "—";
}

export default function AttendancePanel() {

  const [hrData, setHrData] = useState<HrState | null>(null);
  const [message, setMessage] = useState("");

  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [branchRadius, setBranchRadius] = useState("1000");

  const [manualUserId, setManualUserId] = useState("");
  const [manualStatus, setManualStatus] = useState<"present" | "late" | "leave" | "absent">("present");
  const [manualDate, setManualDate] = useState(getBangkokDate);
  const [manualIn, setManualIn] = useState("");
  const [manualOut, setManualOut] = useState("");
  const [manualReason, setManualReason] = useState("");

  const [leaveType, setLeaveType] = useState("sick");
  const [startDate, setStartDate] = useState(getBangkokDate());
  const [endDate, setEndDate] = useState(getBangkokDate());
  const [leaveReason, setLeaveReason] = useState("");

  const [empCode, setEmpCode] = useState("");
  const [empUsername, setEmpUsername] = useState("");
  const [empPassword, setEmpPassword] = useState("");
  const [empName, setEmpName] = useState("");
  const [empDept, setEmpDept] = useState("เคาะ");
  const [empRole, setEmpRole] = useState("staff");

  async function loadHr() {
    const res = await fetch("/api/hr", { cache: "no-store" });
    if (res.status === 401) {
      setHrData(null);
      return;
    }
    if (!res.ok) setMessage("โหลดข้อมูลลงเวลาไม่สำเร็จ");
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
    loadHr().catch(() => setMessage("โหลดข้อมูลลงเวลาไม่สำเร็จ"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCheckout() {
    try {
      const res = await fetch("/api/hr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check_out" }),
      });
      const data = await res.json();
      setMessage(res.ok ? "เช็กเอาต์เรียบร้อย" : data.error);
      if (res.ok) await loadHr();
    } catch {
      setMessage("เชื่อมต่อระบบลงเวลาไม่สำเร็จ");
    }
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
        work_date: manualDate,
        check_in_time: manualIn,
        check_out_time: manualOut,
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

  if (!hrData) return <p role="status">{message || "กำลังโหลดข้อมูลลงเวลา…"}</p>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4">
        <button type="button" onClick={handleGpsCheckin} className="rounded-lg bg-[#122546] px-4 py-2 text-sm font-semibold text-white">เช็กอินเข้างาน</button>
        <button type="button" onClick={handleCheckout} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold">เช็กเอาต์</button>
      </div>
      {message && <p role="status" className="rounded-lg border border-slate-200 bg-white p-3 text-sm">{message}</p>}
      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 font-semibold">ประวัติลงเวลาของฉัน</h2>
        <table className="w-full min-w-[340px] text-left text-sm">
          <thead><tr><th>วันที่</th><th>เข้างาน</th><th>เลิกงาน</th><th>สถานะ</th></tr></thead>
          <tbody>{hrData.myAttendance.map((item) => (
            <tr key={item.id} className="border-t border-slate-100">
              <td className="py-2">{item.work_date.slice(0, 10)}</td>
              <td>{formatTime(item.check_in_at)}</td>
              <td>{formatTime(item.check_out_at)}</td>
              <td>{attendanceLabels[item.status] ?? item.status}</td>
            </tr>
          ))}</tbody>
        </table>
        {!hrData.myAttendance.length && <p className="mt-3 text-sm text-slate-500">ยังไม่มีประวัติลงเวลา</p>}
      </section>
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
                  <div className="grid gap-2 sm:grid-cols-3">
                    <label className="text-xs">วันที่<input required type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} className="block w-full rounded-lg border border-slate-200 p-2" /></label>
                    <label className="text-xs">เวลาเข้า<input type="time" value={manualIn} onChange={(e) => setManualIn(e.target.value)} className="block w-full rounded-lg border border-slate-200 p-2" /></label>
                    <label className="text-xs">เวลาออก<input type="time" value={manualOut} onChange={(e) => setManualOut(e.target.value)} className="block w-full rounded-lg border border-slate-200 p-2" /></label>
                  </div>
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

          {["owner", "admin"].includes(hrData.currentUser.role) && (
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
                    type="password"
                    required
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
    </div>
  );
}