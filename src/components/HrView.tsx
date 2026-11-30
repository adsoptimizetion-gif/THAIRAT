"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  MapPin,
  Clock,
  CalendarPlus,
  CheckCircle2,
  XCircle,
  BarChart3,
  AlertCircle,
  LogOut as CheckOutIcon,
} from "lucide-react";
import { AuthUser, getBangkokDate } from "@/lib/helpers";

interface AttendanceRow {
  id: number;
  work_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  distance_meters: number | null;
  location_status: string;
  status: string;
  note: string | null;
}

interface LeaveRow {
  id: number;
  user_id?: number;
  full_name?: string;
  department?: string;
  branch_name?: string;
  leave_type: "sick" | "personal" | "vacation" | "other";
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  approver_name?: string;
}

interface OutRangeRow {
  id: number;
  work_date: string;
  check_in_at: string;
  distance_meters: number;
  note: string | null;
  full_name: string;
  department: string;
  branch_name: string;
}

interface StaffSummaryRow {
  user_id: number;
  employee_code: string;
  full_name: string;
  department: string;
  branch_name: string;
  today_status: string | null;
  today_location_status: string | null;
  today_check_in: string | null;
  today_check_out: string | null;
  today_distance: number | null;
  present_days: number;
  late_days: number;
  leave_days: number;
  absent_days: number;
}

const LEAVE_LABELS: Record<string, string> = {
  sick: "ลาป่วย",
  personal: "ลากิจ",
  vacation: "ลาพักร้อน",
  other: "ลาอื่น ๆ",
};

interface Props {
  user: AuthUser;
  selectedBranch: string;
  isManagerLevel: boolean;
  notify: (msg: string) => void;
}

export default function HrView({
  user,
  selectedBranch,
  isManagerLevel,
  notify,
}: Props) {
  const [subTab, setSubTab] = useState<"staff" | "manager">("staff");
  const [filterDate, setFilterDate] = useState(getBangkokDate());
  const [filterMonth, setFilterMonth] = useState(getBangkokDate().slice(0, 7));

  const [todayRec, setTodayRec] = useState<AttendanceRow | null>(null);
  const [myHistory, setMyHistory] = useState<AttendanceRow[]>([]);
  const [myLeaves, setMyLeaves] = useState<LeaveRow[]>([]);
  const [pendingLeaves, setPendingLeaves] = useState<LeaveRow[]>([]);
  const [pendingOutRange, setPendingOutRange] = useState<OutRangeRow[]>([]);
  const [staffSummary, setStaffSummary] = useState<StaffSummaryRow[]>([]);

  const [checkingGps, setCheckingGps] = useState(false);
  const [outOfRangePrompt, setOutOfRangePrompt] = useState<{
    lat: number;
    lng: number;
    distanceMeters: number;
    radiusMeters: number;
    branchName: string;
    reason: string;
  } | null>(null);

  // ฟอร์มขออนุมัติลา
  const [leaveForm, setLeaveForm] = useState({
    leave_type: "sick",
    start_date: getBangkokDate(),
    end_date: getBangkokDate(),
    days_count: "1",
    reason: "",
  });

  const loadHr = useCallback(async () => {
    try {
      const q = new URLSearchParams({
        user_id: String(user.id),
        branch_id: selectedBranch,
        date: filterDate,
        month: filterMonth,
      });
      const res = await fetch(`/api/hr?${q.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setTodayRec(data.todayRecord || null);
      setMyHistory(data.myHistory || []);
      setMyLeaves(data.myLeaves || []);
      setPendingLeaves(data.pendingLeaves || []);
      setPendingOutRange(data.pendingOutRange || []);
      setStaffSummary(data.staffSummary || []);
    } catch {
      // ignore
    }
  }, [user.id, selectedBranch, filterDate, filterMonth]);

  useEffect(() => {
    loadHr();
  }, [loadHr]);

  // คำนวณจำนวนวันลาอัตโนมัติเมื่อเปลี่ยนวันเริ่ม-สิ้นสุด
  function updateLeaveDates(start: string, end: string) {
    const s = new Date(`${start}T00:00:00`);
    const e = new Date(`${end}T00:00:00`);
    const diff = Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
    setLeaveForm((prev) => ({
      ...prev,
      start_date: start,
      end_date: end < start ? start : end,
      days_count: String(end < start ? 1 : diff),
    }));
  }

  async function submitCheckIn(
    lat: number | null,
    lng: number | null,
    allowOutOfRange = false,
    note = ""
  ) {
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "check_in",
        user_id: user.id,
        lat,
        lng,
        allow_out_of_range: allowOutOfRange,
        note,
      }),
    });
    const data = await res.json();

    if (data.requiresOutOfRangeConfirm && lat !== null && lng !== null) {
      setOutOfRangePrompt({
        lat,
        lng,
        distanceMeters: data.distanceMeters,
        radiusMeters: data.radiusMeters,
        branchName: data.branchName,
        reason: "",
      });
      return;
    }

    if (!res.ok) return notify(data.error || "เช็กอินไม่สำเร็จ");

    setOutOfRangePrompt(null);
    notify(
      allowOutOfRange
        ? "ส่งคำขอเช็กอินนอกสถานที่ให้หัวหน้าอนุมัติแล้ว"
        : "เช็กอินเข้างานสำเร็จ!"
    );
    loadHr();
  }

  function handleGpsCheckIn() {
    if (!navigator.geolocation) {
      submitCheckIn(null, null);
      return;
    }
    setCheckingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCheckingGps(false);
        submitCheckIn(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setCheckingGps(false);
        notify("กรุณาเปิดอนุญาตตำแหน่ง GPS บนเบราว์เซอร์ก่อนกดเช็กอิน");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleCheckOut() {
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "check_out", user_id: user.id }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "เช็กเอาต์ไม่สำเร็จ");
    notify("บันทึกเวลาออกงานเรียบร้อย");
    loadHr();
  }

  async function handleRequestLeave(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "request_leave",
        user_id: user.id,
        ...leaveForm,
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "ส่งคำขอลาไม่สำเร็จ");

    notify("ส่งคำขออนุมัติลาเรียบร้อยแล้ว");
    setLeaveForm({ ...leaveForm, reason: "" });
    loadHr();
  }

  async function handleReviewLeave(
    leaveId: number,
    decision: "approved" | "rejected"
  ) {
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "review_leave",
        leave_id: leaveId,
        decision,
        approver_id: user.id,
      }),
    });
    if (res.ok) {
      notify(
        decision === "approved"
          ? "อนุมัติใบลาและตัดสถานะเข้าตารางวันทำงานเรียบร้อย"
          : "ปฏิเสธคำขอลาแล้ว"
      );
      loadHr();
    }
  }

  async function handleReviewOutRange(attendanceId: number, approve: boolean) {
    const res = await fetch("/api/hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "review_out_of_range",
        attendance_id: attendanceId,
        approve,
      }),
    });
    if (res.ok) {
      notify(approve ? "อนุมัติเช็กอินนอกสถานที่แล้ว" : "ปฏิเสธรายการเช็กอินแล้ว");
      loadHr();
    }
  }

  const formatTime = (iso: string | null) => {
    if (!iso) return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
    return new Intl.DateTimeFormat("th-TH", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  };

  const pendingBadgeCount = pendingLeaves.length + pendingOutRange.length;

  return (
    <div className="space-y-6">
      {/* แถบสลับมุมมอง พนักงาน / Manager */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 inline-flex flex-wrap gap-1.5 shadow-2xs">
        <button
          onClick={() => setSubTab("staff")}
          className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
            subTab === "staff"
              ? "bg-[#0076CE] text-white shadow-xs"
              : "text-slate-600 hover:bg-sky-50 hover:text-[#0076CE]"
          }`}
        >
          <MapPin className="w-4 h-4" />
          เช็กอินเข้างาน &amp; ยื่นขออนุมัติลา
        </button>

        {isManagerLevel && (
          <button
            onClick={() => setSubTab("manager")}
            className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
              subTab === "manager"
                ? "bg-[#0076CE] text-white shadow-xs"
                : "text-slate-600 hover:bg-sky-50 hover:text-[#0076CE]"
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            อนุมัติการลา &amp; ภาพรวมรายวัน/รายเดือน
            {pendingBadgeCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-xs font-bold">
                {pendingBadgeCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* ========================================= */}
      {/* มุมมองพนักงาน: เช็กอิน GPS + ยื่นใบลา         */}
      {/* ========================================= */}
      {subTab === "staff" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* การ์ดเช็กอิน GPS */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#0076CE] flex items-center justify-center">
                      <Clock className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-800">
                        ลงเวลาทำงานประจำวัน (GPS)
                      </h3>
                      <p className="text-xs text-slate-500">
                        สาขาสังกัด: {user.branch_name}
                      </p>
                    </div>
                  </div>
                  {todayRec && (
                    <span className="px-3 py-1 rounded-full bg-teal-50 text-teal-700 text-xs font-bold">
                      เข้างานแล้ว {formatTime(todayRec.check_in_at)} น.
                    </span>
                  )}
                </div>

                {outOfRangePrompt && (
                  <div className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                    <div className="flex items-start gap-2 text-amber-800 text-xs font-semibold">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        คุณอยู่ห่างจาก {outOfRangePrompt.branchName}{" "}
                        <strong>
                          {outOfRangePrompt.distanceMeters.toLocaleString()} เมตร
                        </strong>{" "}
                        (เกินรัศมี {outOfRangePrompt.radiusMeters} ม.)
                        หากไปปฏิบัติงานนอกสถานที่ กรุณาระบุเหตุผลเพื่อส่งขออนุมัติ:
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder="เช่น แวะรับรถลูกค้า / ซื้ออะไหล่ด่วน..."
                      value={outOfRangePrompt.reason}
                      onChange={(e) =>
                        setOutOfRangePrompt({
                          ...outOfRangePrompt,
                          reason: e.target.value,
                        })
                      }
                      className="w-full bg-white px-3 py-2 rounded-lg border border-amber-300 text-xs outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          submitCheckIn(
                            outOfRangePrompt.lat,
                            outOfRangePrompt.lng,
                            true,
                            outOfRangePrompt.reason
                          )
                        }
                        className="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold cursor-pointer"
                      >
                        ส่งขออนุมัติเช็กอินนอกสถานที่
                      </button>
                      <button
                        onClick={() => setOutOfRangePrompt(null)}
                        className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-600 cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  onClick={handleGpsCheckIn}
                  disabled={checkingGps || Boolean(todayRec?.check_in_at)}
                  className="py-3.5 px-4 bg-[#00B8A9] hover:bg-teal-600 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <MapPin className="w-4 h-4" />
                  {checkingGps
                    ? "กำลังตรวจสอบพิกัด..."
                    : todayRec?.check_in_at
                    ? "เช็กอินวันนี้แล้ว"
                    : "กดเช็กอินเข้างาน"}
                </button>

                <button
                  onClick={handleCheckOut}
                  disabled={!todayRec?.check_in_at || Boolean(todayRec?.check_out_at)}
                  className="py-3.5 px-4 bg-[#0076CE] hover:bg-sky-700 disabled:bg-slate-100 disabled:text-slate-400 text-white font-bold rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckOutIcon className="w-4 h-4" />
                  {todayRec?.check_out_at
                    ? `ออกงานแล้ว (${formatTime(todayRec.check_out_at)})`
                    : "กดเช็กเอาต์ออกงาน"}
                </button>
              </div>
            </div>

            {/* การ์ดฟอร์มยื่นขออนุมัติลา */}
            <form
              onSubmit={handleRequestLeave}
              className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs space-y-4"
            >
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <CalendarPlus className="w-5 h-5 text-[#0076CE]" />
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    ยื่นใบขอลางาน (ส่งหัวหน้าอนุมัติ)
                  </h3>
                  <p className="text-xs text-slate-500">
                    เมื่อได้รับอนุมัติ ระบบจะบันทึกเป็นวันลาและงดจ่ายคิวงานอัตโนมัติ
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    ประเภทการลา
                  </label>
                  <select
                    value={leaveForm.leave_type}
                    onChange={(e) =>
                      setLeaveForm({ ...leaveForm, leave_type: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white outline-none"
                  >
                    <option value="sick">ลาป่วย</option>
                    <option value="personal">ลากิจ</option>
                    <option value="vacation">ลาพักร้อน</option>
                    <option value="other">ลาอื่น ๆ</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    เริ่มวันที่
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveForm.start_date}
                    onChange={(e) =>
                      updateLeaveDates(e.target.value, leaveForm.end_date)
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    ถึงวันที่
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveForm.end_date}
                    onChange={(e) =>
                      updateLeaveDates(leaveForm.start_date, e.target.value)
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    จำนวนวัน
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={leaveForm.days_count}
                    onChange={(e) =>
                      setLeaveForm({ ...leaveForm, days_count: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-center outline-none"
                  />
                </div>
              </div>

              <input
                type="text"
                required
                placeholder="ระบุเหตุผลการลา เช่น พบแพทย์ตามนัด / ติดธุระราชการ..."
                value={leaveForm.reason}
                onChange={(e) =>
                  setLeaveForm({ ...leaveForm, reason: e.target.value })
                }
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0076CE]"
              />

              <button
                type="submit"
                className="w-full py-2.5 bg-[#0076CE] hover:bg-sky-700 text-white font-semibold rounded-xl text-sm shadow-xs transition cursor-pointer"
              >
                ส่งใบขออนุมัติลา
              </button>
            </form>
          </div>

          {/* ประวัติเช็กอิน & สถานะใบลาของฉัน */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
              <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-800">
                ประวัติการเช็กอินล่าสุดของคุณ
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-sky-50/70 text-[#0076CE] uppercase">
                    <th className="py-3 px-4">วันที่</th>
                    <th className="py-3 px-4">เข้า - ออก</th>
                    <th className="py-3 px-4">ระยะห่างสาขา</th>
                    <th className="py-3 px-4">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-3 px-4 font-mono">{h.work_date}</td>
                      <td className="py-3 px-4 font-mono font-semibold">
                        {formatTime(h.check_in_at)} - {formatTime(h.check_out_at)}
                      </td>
                      <td className="py-3 px-4 text-slate-500">
                        {h.distance_meters !== null
                          ? `${h.distance_meters} ม.`
                          : "-"}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            h.status === "present"
                              ? "bg-teal-50 text-teal-700"
                              : h.status === "late"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-sky-50 text-[#0076CE]"
                          }`}
                        >
                          {h.status === "present"
                            ? "มาปกติ"
                            : h.status === "late"
                            ? "มาสาย"
                            : h.status === "leave"
                            ? "ลางาน"
                            : "ขาดงาน"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {myHistory.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-400">
                        ยังไม่มีประวัติการเช็กอิน
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
              <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-800">
                ประวัติและสถานะคำขอลาของคุณ
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-sky-50/70 text-[#0076CE] uppercase">
                    <th className="py-3 px-4">ประเภท</th>
                    <th className="py-3 px-4">ช่วงวันที่ลา</th>
                    <th className="py-3 px-4">เหตุผล</th>
                    <th className="py-3 px-4 text-center">สถานะอนุมัติ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myLeaves.map((lv) => (
                    <tr key={lv.id}>
                      <td className="py-3 px-4 font-bold text-slate-700">
                        {LEAVE_LABELS[lv.leave_type]} ({lv.days_count} วัน)
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {lv.start_date} ถึง {lv.end_date}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{lv.reason}</td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-bold ${
                            lv.status === "approved"
                              ? "bg-teal-50 text-teal-700"
                              : lv.status === "rejected"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {lv.status === "approved"
                            ? "อนุมัติแล้ว"
                            : lv.status === "rejected"
                            ? "ไม่อนุมัติ"
                            : "รออนุมัติ"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {myLeaves.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-400">
                        ยังไม่มีประวัติการยื่นลา
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* มุมมอง Manager: อนุมัติลา + สรุปรายวัน/เดือน  */}
      {/* ========================================= */}
      {subTab === "manager" && isManagerLevel && (
        <div className="space-y-6">
          {/* กล่องรายการรออนุมัติ (ใบลา & เช็กอินนอกรัศมี) */}
          {(pendingLeaves.length > 0 || pendingOutRange.length > 0) && (
            <div className="bg-white rounded-2xl border border-amber-200 p-6 shadow-2xs space-y-4">
              <h3 className="text-base font-bold text-slate-800">
                รายการรออนุมัติจากพนักงาน ({pendingBadgeCount} รายการ)
              </h3>

              <div className="space-y-2.5">
                {pendingLeaves.map((lv) => (
                  <div
                    key={`lv-${lv.id}`}
                    className="p-4 rounded-xl bg-sky-50/50 border border-sky-100 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-800">
                        {lv.full_name}{" "}
                        <span className="text-xs font-medium text-[#0076CE]">
                          ({lv.department} · {lv.branch_name})
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        ขอ<strong>{LEAVE_LABELS[lv.leave_type]}</strong> จำนวน{" "}
                        {lv.days_count} วัน ({lv.start_date} ถึง {lv.end_date}) — เหตุผล:{" "}
                        {lv.reason || "-"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleReviewLeave(lv.id, "approved")}
                        className="px-3.5 py-1.5 bg-[#00B8A9] hover:bg-teal-600 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> อนุมัติลา
                      </button>
                      <button
                        onClick={() => handleReviewLeave(lv.id, "rejected")}
                        className="px-3.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> ไม่อนุมัติ
                      </button>
                    </div>
                  </div>
                ))}

                {pendingOutRange.map((or) => (
                  <div
                    key={`or-${or.id}`}
                    className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-800">
                        [เช็กอินนอกพื้นที่] {or.full_name} ({or.department})
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        วันที่ {or.work_date} เวลา {formatTime(or.check_in_at)} น. · ห่างสาขา{" "}
                        {or.distance_meters.toLocaleString()} ม. · เหตุผล: {or.note || "-"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleReviewOutRange(or.id, true)}
                        className="px-3.5 py-1.5 bg-[#00B8A9] text-white rounded-lg text-xs font-bold cursor-pointer"
                      >
                        อนุมัติเข้างาน
                      </button>
                      <button
                        onClick={() => handleReviewOutRange(or.id, false)}
                        className="px-3.5 py-1.5 bg-rose-50 text-rose-600 border border-rose-200 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        ปฏิเสธ
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ตารางภาพรวมรายวัน + สรุปรายเดือน */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
            <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  ตารางเช็กชื่อรายวัน &amp; สรุปวันทำงานสะสมรายเดือน
                </h3>
                <p className="text-xs text-slate-500">
                  เปรียบเทียบสถานะเข้างานรายวันและยอดรวมประจำเดือนในตารางเดียว
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <label className="flex items-center gap-1.5 font-semibold text-slate-600">
                  ดูรายวัน:
                  <input
                    type="date"
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
                  />
                </label>
                <label className="flex items-center gap-1.5 font-semibold text-slate-600">
                  สรุปเดือน:
                  <input
                    type="month"
                    value={filterMonth}
                    onChange={(e) => setFilterMonth(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-200 rounded-lg"
                  />
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-sky-50/70 text-[#0076CE] text-xs uppercase border-b border-sky-100">
                    <th className="py-3.5 px-4">พนักงาน</th>
                    <th className="py-3.5 px-4">แผนก / สาขา</th>
                    <th className="py-3.5 px-4 text-center">
                      สถานะวันที่ {filterDate}
                    </th>
                    <th className="py-3.5 px-4 text-center">เวลาเข้า - ออก</th>
                    <th className="py-3.5 px-4 text-center">มาทำงาน (เดือน)</th>
                    <th className="py-3.5 px-4 text-center">สาย (ครั้ง)</th>
                    <th className="py-3.5 px-4 text-center">ลา (วัน)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffSummary.map((s) => (
                    <tr key={s.user_id} className="hover:bg-sky-50/30">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">
                          {s.full_name}
                        </div>
                        <div className="text-xs font-mono text-slate-400">
                          {s.employee_code}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {s.department} · {s.branch_name || "-"}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            s.today_status === "present"
                              ? "bg-teal-50 text-teal-700"
                              : s.today_status === "late"
                              ? "bg-amber-50 text-amber-700"
                              : s.today_status === "leave"
                              ? "bg-sky-50 text-[#0076CE]"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {s.today_status === "present"
                            ? "มาทำงาน"
                            : s.today_status === "late"
                            ? "มาสาย"
                            : s.today_status === "leave"
                            ? "ลางาน (อนุมัติแล้ว)"
                            : "ยังไม่เช็กอิน"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center font-mono text-xs">
                        {formatTime(s.today_check_in)} -{" "}
                        {formatTime(s.today_check_out)}
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold text-teal-700">
                        {Number(s.present_days)} วัน
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold text-amber-600">
                        {Number(s.late_days)}
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold text-[#0076CE]">
                        {Number(s.leave_days)} วัน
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