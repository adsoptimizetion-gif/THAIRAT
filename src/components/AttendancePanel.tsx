"use client";

import React, { useEffect, useState } from "react";
import { CalendarDays, Clock3, MapPin, UserRound, ClipboardList } from "lucide-react";
import { getBangkokDate } from "@/lib/helpers";
import OvertimePanel from "@/components/OvertimePanel";
import HrCalendar from "@/components/HrCalendar";
import HrEmployment from "@/components/HrEmployment";


interface BranchItem {
  id: number;
  branch_code: string;
  branch_name: string;
  lat: number;
  lng: number;
  radius_meters: number;
}

type MonthRow = { id: number; user_id: number; branch_id: number; full_name: string; work_date: string; check_in_at: string | null; check_out_at: string | null; status: string };
interface HrState {
  outsideRequests: { id: number; full_name: string; work_date: string; requested_at: string; distance_meters: number; radius_meters: number; reason: string; state: "pending" | "approved" | "rejected" }[];
  month: string;
  monthly: MonthRow[];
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
    branch_id: number;
    check_in_at: string | null;
    check_out_at: string | null;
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
    account_count: number;
    logged_in_at: string;
  }>;
}

const attendanceLabels: Record<string, string> = { present: "มาทำงาน", late: "มาสาย", leave: "ลาอนุมัติแล้ว", leave_pending: "ลารออนุมัติ", absent: "ขาดงาน" };
const bangkokTime = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
function formatTime(value: string | null) {
  return value ? bangkokTime.format(new Date(value)) : "—";
}

export default function AttendancePanel({ management = false }: { management?: boolean }) {

  const [outside, setOutside] = useState<{ lat: number; lng: number; distance: number; radius: number; branch: string } | null>(null);
  const [outsideReason, setOutsideReason] = useState("");
  const [outsideBusy, setOutsideBusy] = useState(false);
  const [tab, setTab] = useState("history");
  const [approvalCounts, setApprovalCounts] = useState({ leave: 0, outside: 0, overtime: 0 });
  useEffect(() => {
    if (!management) return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/hr/approval-counts", { cache: "no-store", signal: controller.signal });
        if (response.ok) {
          const counts = await response.json();
          if (!controller.signal.aborted) setApprovalCounts({
            leave: Number(counts.leave) || 0,
            outside: Number(counts.outside) || 0,
            overtime: Number(counts.overtime) || 0,
          });
        }
      } catch { /* Keep the last confirmed counts until the next refresh. */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [management]);
  const [branch, setBranch] = useState("");
  const [employee, setEmployee] = useState("");
  const [month, setMonth] = useState(() => getBangkokDate().slice(0, 7));
  const [monthStatus, setMonthStatus] = useState("");
  const [date, setDate] = useState(getBangkokDate);
  const [attendanceRevision, setAttendanceRevision] = useState(0);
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

  async function loadHr() {
    const res = await fetch(`/api/hr?date=${date}&month=${month}&view=${management ? "management" : "personal"}`, { cache: "no-store" });
    if (res.status === 401) {
      setHrData(null);
      return;
    }
    if (!res.ok) setMessage("โหลดข้อมูลลงเวลาไม่สำเร็จ");
    if (res.ok) {
      const json: HrState = await res.json();
      setHrData(json);
      setAttendanceRevision((previous) => previous + 1);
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
  }, [date, month, management]);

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

  const [locating, setLocating] = useState(false);

  async function handleGpsCheckin() {
    setMessage("");
    setOutside(null);
    if (!navigator.geolocation) {
      setMessage("อุปกรณ์นี้ไม่รองรับ GPS กรุณาแจ้ง Manager/HR ลงเวลาด้วยมือ");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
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
        if (data.outside) {
          setOutside({ lat: pos.coords.latitude, lng: pos.coords.longitude, distance: data.distance_meters,
            radius: data.radius_meters, branch: data.branch_name || "สาขาของบัญชี" });
        }
        setMessage(
          res.ok
            ? data.duplicate ? `เช็กอินไว้แล้ว เวลา ${formatTime(data.record.check_in_at)}` : `เช็กอินสำเร็จที่ ${data.branch_name || "สาขาของบัญชี"} (ระยะห่าง ${data.distance_meters} ม. / รัศมีที่ตั้งไว้ ${data.radius_meters} ม.)`
            : data.error
        );
        if (res.ok) await loadHr();
        } catch {
          setMessage("เชื่อมต่อระบบไม่สำเร็จ กรุณาตรวจประวัติก่อนเช็กอินซ้ำ");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setMessage("ไม่สามารถดึงพิกัด GPS ได้ กรุณาอนุญาตตำแหน่งหรือแจ้ง Manager/HR ลงเวลาด้วยมือ");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  }

  async function submitOutside(data: Record<string, unknown>, success: string) {
    setOutsideBusy(true);
    try {
      const response = await fetch("/api/hr", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      const result = await response.json();
      setMessage(response.ok ? success : result.error);
      if (response.ok) {
        setOutside(null);
        setOutsideReason("");
        await loadHr();
      }
    } catch {
      setMessage("เชื่อมต่อระบบไม่สำเร็จ กรุณาตรวจสถานะก่อนลองใหม่");
    } finally {
      setOutsideBusy(false);
    }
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

  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    if (management) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [management]);

  if (!hrData) return <p role="status">{message || "กำลังโหลดข้อมูลลงเวลา…"}</p>;

  if (management && !hrData.canManage) return <p>คุณไม่มีสิทธิ์จัดการ HR</p>;
  const matches = (row: { branch_id: number; user_id: number }) =>
    (!branch || String(row.branch_id) === branch) && (!employee || String(row.user_id) === employee);
  const sharedDevices = new Set(hrData.loginLogs.filter((log) => log.account_count > 1).map((log) => log.device_id));
  const monthly = (hrData.month === month ? hrData.monthly : []).filter(matches);
  return (
    <div className="space-y-5">
      <header className="flex items-center gap-3 rounded-2xl bg-[#122546] px-5 py-4 text-white">
        <span className="text-lg font-bold">HRM</span><span className="border-l border-white/25 pl-3 text-sm">RepairOps · บุคลากร</span>
      </header>
      {!management ? <>
        <div>
          <h1 className="text-2xl font-bold text-[#122546]">เช็กอินของฉัน</h1>
          <p className="mt-1 text-sm text-slate-600">{hrData.currentUser.full_name}</p>
        </div>
        <section className="rounded-2xl bg-gradient-to-br from-sky-100 to-blue-50 p-5 text-center sm:p-7">
          <p className="text-sm text-slate-700">{now?.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "full" })}</p>
          <p className="my-3 text-5xl font-bold tabular-nums tracking-tight text-[#122546]">{now?.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour12: false }) ?? "--:--:--"}</p>
          <div className="mx-auto flex max-w-md flex-col gap-2">
            <button type="button" onClick={handleGpsCheckin} disabled={locating} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 font-bold text-white hover:bg-blue-800 disabled:opacity-50"><MapPin size={22}/>{locating ? "กำลังตรวจตำแหน่ง…" : "เช็กอินเข้างาน"}</button>
            <button type="button" onClick={handleCheckout} className="min-h-11 rounded-xl border border-blue-200 bg-white px-4 text-sm font-semibold text-[#122546]">เช็กเอาต์</button>
          </div>
        </section>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4"><MapPin size={19} className="mb-2 text-blue-700"/><p className="text-xs text-slate-600">สาขาประจำ</p><p className="font-semibold">{hrData.branches.find((item) => item.id === hrData.currentUser.branch_id)?.branch_name ?? "ยังไม่ได้กำหนดสาขา"}</p></div>
          <div className="rounded-xl border border-slate-200 bg-white p-4"><Clock3 size={19} className="mb-2 text-blue-700"/><p className="text-xs text-slate-600">ลงเวลาวันนี้</p><p className="font-semibold">{formatTime(hrData.myAttendance.find((row) => row.work_date?.slice(0,10) === getBangkokDate())?.check_in_at ?? null)}</p></div>
        </div>
        <nav aria-label="บริการพนักงาน" className="grid grid-cols-3 gap-2 text-center text-xs font-semibold text-[#122546]">
          <a className="rounded-xl border bg-white p-3" href="#hr-my-schedule"><CalendarDays className="mx-auto mb-1" size={20}/>ตารางงาน</a>
          <a className="rounded-xl border bg-white p-3" href="#hr-my-leave"><ClipboardList className="mx-auto mb-1" size={20}/>ขอลา</a>
          <a className="rounded-xl border bg-white p-3" href="#hr-monthly"><UserRound className="mx-auto mb-1" size={20}/>ประวัติลงเวลา</a>
        </nav>
      </> : <div><h1 className="text-2xl font-bold text-[#122546]">ภาพรวมผู้จัดการ</h1><p className="mt-1 text-sm text-slate-600">การลงเวลาและคำขอของทีม</p></div>}
      {message && <p role="status" className="rounded-lg border border-slate-200 bg-white p-3 text-sm">{message}</p>}
      {management && tab === "history" && <div className="flex flex-wrap gap-2">
        {["admin", "owner"].includes(hrData.currentUser.role) && <select aria-label="กรองสาขา" value={branch} onChange={(e) => { setBranch(e.target.value); setEmployee(""); }} className="rounded border p-2">
          <option value="">ทุกสาขา</option>{hrData.branches.map((item) => <option key={item.id} value={item.id}>{item.branch_name}</option>)}
        </select>}
        <select aria-label="กรองพนักงาน" value={employee} onChange={(e) => setEmployee(e.target.value)} className="rounded border p-2">
          <option value="">พนักงานทั้งหมด</option>{[...new Map([...hrData.attendance, ...hrData.monthly].filter((row) => !branch || String(row.branch_id) === branch).map((row) => [row.user_id, row.full_name])).entries()].map(([id,name]) =>
            <option key={id} value={id}>{name}</option>)}
        </select>
      </div>}
      {(!management || tab === "history") && <section id="hr-monthly" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="font-semibold">สรุปประจำเดือน{management ? " · คน-วัน" : ""}</h2>
        <input type="month" aria-label="เดือนสรุป" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rounded border p-2" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(attendanceLabels).filter(([key]) => key !== "leave_pending").map(([key,label]) =>
          <button key={key} type="button" aria-pressed={monthStatus === key} onClick={() => setMonthStatus(monthStatus === key ? "" : key)}
            className={`min-h-16 rounded-xl px-2 py-2 text-xs font-semibold aria-pressed:ring-2 aria-pressed:ring-blue-700 ${({present:"bg-sky-100",late:"bg-amber-100",absent:"bg-rose-100",leave:"bg-violet-100"} as Record<string,string>)[key] ?? "bg-slate-100"}`}><span className="block text-xl tabular-nums">{monthly.filter((row) => row.status === key).length}</span>{label}</button>)}</div>
        {monthStatus && <ul className="space-y-1 text-sm">{monthly.filter((row) => row.status === monthStatus).map((row) =>
          <li key={row.id}><button type="button" className="underline" onClick={() => setDate(row.work_date)}>{row.work_date}</button>
            {" · "}{row.full_name} · {formatTime(row.check_in_at)} – {formatTime(row.check_out_at)}</li>)}</ul>}
      </section>}
      {management && <nav aria-label="จัดการ HR" className="flex flex-wrap gap-2 rounded-xl border bg-white p-3">
        {[["history","วันนี้และประวัติ"],["leave","อนุมัติลา"],["manual","ลงเวลาด้วยมือ"],["radius","รัศมีเช็กอินสาขา"],["devices","Device ID"],["outside","เช็กอินนอกสถานที่"],["overtime","เวลาทำงานและ OT"],["calendar","ปฏิทิน"],["employment","พนักงาน"],["annual","รายงานประจำปี"]].map(([key,label]) =>
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-2 text-sm ${tab === key ? "bg-[#122546] text-white" : "bg-slate-50"}`}>{label}{key === "leave" && approvalCounts.leave > 0 && <span
              aria-label={`${approvalCounts.leave} คำขอรออนุมัติ`}
              className="ml-2 inline-block rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-slate-950 motion-safe:animate-pulse">
              {approvalCounts.leave}
            </span>}</button>)}
      </nav>}
      {management && <section aria-label="สรุปคำขออนุมัติ" className="grid gap-3 md:grid-cols-3">
        {[
          {key:"leave",label:"คำขอลา",count:approvalCounts.leave},
          {key:"outside",label:"เช็กอินนอกสถานที่",count:approvalCounts.outside},
          {key:"overtime",label:"คำขอ OT",count:approvalCounts.overtime},
        ].map((item) => <button key={item.key} type="button" onClick={() => setTab(item.key)}
          className={`flex items-center justify-between rounded-xl border p-4 text-left shadow-sm transition hover:shadow ${item.count ? "border-amber-300 bg-amber-50 text-amber-950" : "border-slate-200 bg-white text-slate-700"}`}>
          <span><strong className="block">{item.label}</strong><span className="text-xs">{item.count ? "รอการอนุมัติ" : "ไม่มีรายการรออนุมัติ"}</span></span>
          <span className={`grid h-9 min-w-9 place-items-center rounded-full px-2 text-sm font-bold ${item.count ? "bg-amber-500 text-white" : "bg-slate-100"}`}>{item.count}</span>
        </button>)}
      </section>}
      {management && hrData.loginLogs.some((log) => log.account_count > 1) && (
        <section role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-900">
          <strong>พบหลายบัญชีใช้ Device ID เดียวกัน</strong>
          <button type="button" className="ml-3 underline" onClick={() => setTab("devices")}>ตรวจสอบอุปกรณ์</button>
        </section>
      )}
      {(!management || tab === "overtime") && <OvertimePanel management={management} />}
      {management && tab === "calendar" && <HrCalendar management />}
      {management && (tab === "employment" || tab === "annual") && <HrEmployment key={tab} report={tab === "annual"} />}
      {management && tab === "devices" && (
        <section className="space-y-3 overflow-x-auto rounded-xl border bg-white p-5">
          <h2 className="font-semibold">อุปกรณ์ที่ใช้เข้าสู่ระบบ</h2>
          <p className="text-sm text-slate-600">การเข้าสู่ระบบล่าสุดของแต่ละบัญชีต่อ Device ID ใน 30 วันที่ผ่านมา</p>
          {hrData.loginLogs.length ? (
            <table className="w-full min-w-[550px] text-left text-sm">
              <thead><tr><th className="p-2">บัญชี</th><th className="p-2">Device ID</th><th className="p-2">เข้าระบบล่าสุด (เวลาไทย)</th><th className="p-2">สถานะ</th></tr></thead>
              <tbody>{hrData.loginLogs.map((log) => (
                <tr key={log.id} className={log.account_count > 1 ? "border-t bg-red-50 text-red-900" : "border-t"}>
                  <td className="p-2">{log.username}</td>
                  <td className="break-all p-2 font-mono text-xs">{log.device_id?.trim() || "—"}</td>
                  <td className="p-2">{new Date(log.logged_in_at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}</td>
                  <td className="p-2">{log.account_count > 1 ? `ตรวจสอบ · ใช้ร่วม ${log.account_count} บัญชี` : log.device_id?.trim() ? "ไม่พบ ID ซ้ำ" : "ไม่มี Device ID"}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="text-sm text-slate-500">ยังไม่มีประวัติการเข้าสู่ระบบ</p>}
        </section>
      )}
      {(!management || tab === "outside") && (
        <section className="space-y-3 rounded-xl border bg-white p-5">
          <h2 className="font-semibold">คำขอเช็กอินนอกสถานที่</h2>
          {outside && !management && (
            <form className="space-y-2" onSubmit={(e) => {
              e.preventDefault();
              if (!outsideBusy) void submitOutside({ action: "request_outside_checkin", lat: outside.lat, lng: outside.lng, reason: outsideReason }, "ส่งคำขอแล้ว รอผู้จัดการอนุมัติ");
            }}>
              <p>สาขาที่ใช้ตรวจ: {outside.branch} · ระยะห่าง {outside.distance} ม. · รัศมี {outside.radius} ม.</p>
              <textarea aria-label="เหตุผลที่เช็กอินนอกสถานที่" required maxLength={500} value={outsideReason}
                onChange={(e) => setOutsideReason(e.target.value)} className="block w-full rounded border p-2" placeholder="ระบุเหตุผล" />
              <button disabled={outsideBusy || !outsideReason.trim()} className="rounded bg-[#122546] px-3 py-2 text-white disabled:opacity-50">ส่งคำขออนุมัติ</button>
            </form>
          )}
          {(hrData.outsideRequests ?? []).map((item) => (
            <article key={item.id} className="space-y-2 rounded-lg border p-3 text-sm">
              <p><strong>{item.full_name}</strong> · {item.work_date} {formatTime(item.requested_at)} · {item.distance_meters} / {item.radius_meters} ม.</p>
              <p>{item.reason} · {item.state === "pending" ? "รออนุมัติ" : item.state === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติ"}</p>
              {management && item.state === "pending" && <div className="flex gap-2">
                <button disabled={outsideBusy} type="button" className="rounded border px-3 py-1"
                  onClick={() => submitOutside({ action: "review_outside_checkin", id: item.id, decision: "approved" }, "อนุมัติและบันทึกเวลาแล้ว")}>อนุมัติ</button>
                <button disabled={outsideBusy} type="button" className="rounded border px-3 py-1"
                  onClick={() => submitOutside({ action: "review_outside_checkin", id: item.id, decision: "rejected" }, "ไม่อนุมัติคำขอแล้ว")}>ไม่อนุมัติ</button>
              </div>}
            </article>
          ))}
          {!outside && !(hrData.outsideRequests ?? []).length && <p className="text-sm text-slate-500">ยังไม่มีคำขอ</p>}
        </section>
      )}
      {management && tab === "history" && <section className="space-y-4 overflow-x-auto rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">ประวัติการลงเวลา</h2>
          <input aria-label="วันที่ลงเวลา" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="rounded border p-2" />
          <button type="button" onClick={() => setDate(getBangkokDate())} className="rounded border px-3 py-2 text-sm">วันนี้</button>
        </div>
        {hrData.date !== date ? <p>กำลังโหลดข้อมูล…</p> :
          <table className="w-full min-w-[620px] text-left text-sm"><thead><tr><th>พนักงาน</th><th>เข้างาน</th><th>เลิกงาน</th><th>สถานะ</th><th>Device ID</th></tr></thead>
            <tbody>{hrData.attendance.filter(matches).map((row) => <tr key={row.user_id} className="border-t">
              <td className="py-2">{row.full_name}</td><td>{formatTime(row.check_in_at)}</td><td>{formatTime(row.check_out_at)}</td>
              <td>{attendanceLabels[row.status] ?? row.status ?? "ยังไม่ลงเวลา"}</td>
              <td className={sharedDevices.has(row.device_id) ? "break-all bg-red-50 px-2 font-mono text-xs text-red-900" : "break-all px-2 font-mono text-xs"}>
                {row.device_id?.trim() || "—"}
                {sharedDevices.has(row.device_id) && <span className="ml-2 font-sans font-semibold">พบใช้ร่วมหลายบัญชี</span>}
              </td>
            </tr>)}</tbody></table>}
        {hrData.date === date && !hrData.attendance.length && <p className="text-sm text-slate-500">ยังไม่มีข้อมูลในวันที่เลือก</p>}
      </section>}
      {!management && <div id="hr-my-schedule"><HrCalendar management={false} attendanceRevision={attendanceRevision} /></div>}
        <div className="space-y-6">
          <section className="grid md:grid-cols-2 gap-6">
            {!management && <form id="hr-my-leave" onSubmit={handleRequestLeave} className="bg-white p-5 rounded-xl shadow-sm space-y-3">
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
            </form>}

            {management && (tab === "radius" || tab === "manual") && (
              <div className="space-y-6">
                {tab === "radius" && <form onSubmit={handleSaveRadius} className="bg-white p-5 rounded-xl shadow-sm space-y-3">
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
                </form>}

                {tab === "manual" && <form onSubmit={handleManualAttendance} className="bg-white p-5 rounded-xl shadow-sm space-y-3">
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
                </form>}
              </div>
            )}
          </section>

          {(!management || tab === "leave") && <section className="bg-white p-5 rounded-xl shadow-sm space-y-3">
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
                    {management && <th>จัดการ</th>}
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
                      {management && (
                        <td className="space-x-2">{lr.status === "pending" && <>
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
                        </>}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>}
        </div>
    </div>
  );
}
