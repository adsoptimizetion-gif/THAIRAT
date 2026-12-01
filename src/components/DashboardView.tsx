"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Copy,
  CarFront,
  Wrench,
  CheckCircle2,
  Layers,
  Users,
  RotateCcw,
  AlertTriangle,
  BarChart3,
  Award,
  ClipboardList,
  X,
  RefreshCw,
} from "lucide-react";
import { Branch, STATIONS_12, getBangkokDate } from "@/lib/helpers";

interface JobPartItem {
  id: number;
  station_code: string;
  part_category: "main" | "sub";
  part_name: string;
  qty: number;
  assigned_user_id: number | null;
  assigned_user_name?: string | null;
  share_weight: number;
  part_status: "pending" | "in_progress" | "rework" | "completed";
  is_rework?: boolean;
  work_date: string | null;
}

interface VehicleJobRow {
  id: number;
  erp_job_id: string;
  branch_id: number;
  branch_name: string | null;
  license_plate: string;
  brand: string | null;
  model: string | null;
  color: string | null;
  sa_name: string | null;
  check_in_date: string | null;
  target_finish_date: string | null;
  actual_finish_date: string | null;
  delivered_date: string | null;
  current_station: string;
  job_status: string;
  is_managed: boolean;
  is_delivered: boolean;
  parts: JobPartItem[];
}

interface StaffPerfRow {
  id: number;
  employee_code: string;
  full_name: string;
  department: string;
  branch_name: string;
  today_status: "present" | "late" | "leave" | "absent";
  check_in_time: string | null;
  days_present: number;
  days_late: number;
  days_leave: number;
  active_parts: number;
  completed_parts_weighted: number;
  rework_count: number;
  history: {
    id: number;
    date: string;
    license_plate: string;
    part_name: string;
    station: string;
    weight: number;
    status: string;
  }[];
}

interface LowStockRow {
  stock_qty: number;
  min_stock_qty: number;
}

interface Props {
  branches: Branch[];
  selectedBranch: string;
  onNavigate: (menu: "operations" | "hr" | "stock") => void;
  notify: (msg: string) => void;
}

export default function DashboardView({
  branches,
  selectedBranch,
  onNavigate,
  notify,
}: Props) {
  const today = getBangkokDate();
  const firstDayOfMonth = `${today.slice(0, 7)}-01`;

  const [startDate, setStartDate] = useState(firstDayOfMonth);
  const [endDate, setEndDate] = useState(today);
  const [loading, setLoading] = useState(false);

  const [jobs, setJobs] = useState<VehicleJobRow[]>([]);
  const [staffPerf, setStaffPerf] = useState<StaffPerfRow[]>([]);
  const [lowStockCount, setLowStockCount] = useState(0);

  const [drillModal, setDrillModal] = useState<{
    title: string;
    jobs: VehicleJobRow[];
  } | null>(null);
  const [staffModal, setStaffModal] = useState<StaffPerfRow | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({
        branch_id: selectedBranch,
        start_date: startDate,
        end_date: endDate,
      });
      const [jobsRes, stockRes] = await Promise.all([
        fetch(`/api/jobs?${q.toString()}`),
        fetch(`/api/stock?branch_id=${encodeURIComponent(selectedBranch)}`),
      ]);

      if (jobsRes.ok) {
        const jData = await jobsRes.json();
        setJobs(jData.jobs || []);
        setStaffPerf(jData.staffPerformance || []);
      }
      if (stockRes.ok) {
        const sData = await stockRes.json();
        const items: LowStockRow[] = sData.items || [];
        setLowStockCount(
          items.filter((i) => i.stock_qty <= i.min_stock_qty).length
        );
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [selectedBranch, startDate, endDate]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const inRange = (d: string | null) =>
      Boolean(d && d >= startDate && d <= endDate);

    const arrivedJobs = jobs.filter((j) => inRange(j.check_in_date));
    const completedJobs = jobs.filter(
      (j) =>
        inRange(j.actual_finish_date) ||
        j.current_station === "12.รอส่งมอบ" ||
        (j.is_delivered && inRange(j.delivered_date))
    );
    const deliveredJobs = jobs.filter(
      (j) => j.is_delivered && (inRange(j.delivered_date) || !j.delivered_date)
    );
    const overdueJobs = jobs.filter(
      (j) =>
        !j.is_delivered &&
        !j.actual_finish_date &&
        Boolean(j.target_finish_date && j.target_finish_date < today)
    );

    let totalMain = 0;
    let totalSub = 0;
    let doneParts = 0;
    let reworkParts = 0;

    jobs.forEach((j) => {
      j.parts.forEach((p) => {
        if (p.part_category === "main") totalMain++;
        else totalSub++;
        if (p.part_status === "completed") doneParts++;
        if (p.part_status === "rework" || p.is_rework) reworkParts++;
      });
    });

    const stationCounts: Record<string, number> = {};
    STATIONS_12.forEach((st) => (stationCounts[st] = 0));
    jobs
      .filter((j) => !j.is_delivered)
      .forEach((j) => {
        if (stationCounts[j.current_station] !== undefined) {
          stationCounts[j.current_station]++;
        }
      });

    const presentToday = staffPerf.filter(
      (s) => s.today_status === "present" || s.today_status === "late"
    ).length;
    const lateToday = staffPerf.filter((s) => s.today_status === "late").length;
    const leaveToday = staffPerf.filter(
      (s) => s.today_status === "leave"
    ).length;

    return {
      arrivedJobs,
      completedJobs,
      deliveredJobs,
      overdueJobs,
      totalParts: totalMain + totalSub,
      totalMain,
      totalSub,
      doneParts,
      reworkParts,
      stationCounts,
      presentToday,
      lateToday,
      leaveToday,
    };
  }, [jobs, staffPerf, startDate, endDate, today]);

  // สร้างแกนวันที่สำหรับกราฟแนวโน้ม (แสดงสูงสุด 10 วันล่าสุดในช่วงที่เลือก)
  const dailyBars = useMemo(() => {
    const list: string[] = [];
    const cur = new Date(`${startDate}T00:00:00Z`);
    const end = new Date(`${endDate}T00:00:00Z`);
    let guard = 0;
    while (cur <= end && guard < 60) {
      list.push(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
      guard++;
    }
    const sliced = list.slice(-10);
    return sliced.map((d) => ({
      date: d,
      label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
      arrived: jobs.filter((j) => j.check_in_date === d).length,
      target: jobs.filter((j) => j.target_finish_date === d).length,
      delivered: jobs.filter((j) => j.delivered_date === d).length,
    }));
  }, [jobs, startDate, endDate]);

  const maxBarVal = useMemo(() => {
    let m = 1;
    dailyBars.forEach((r) => {
      m = Math.max(m, r.arrived, r.target, r.delivered);
    });
    return m;
  }, [dailyBars]);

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

  function handleCopyLineReport() {
    const branchLabel =
      selectedBranch === "ALL"
        ? "รวมทุกสาขา"
        : branches.find((b) => String(b.id) === selectedBranch)?.branch_name ||
          "สำนักงานใหญ่";

    const topStaff = [...staffPerf].sort(
      (a, b) => b.completed_parts_weighted - a.completed_parts_weighted
    )[0];

    const text = [
      `📋 รายงานสรุป RepairOps (${branchLabel})`,
      `📅 ช่วงวันที่: ${startDate} ถึง ${endDate}`,
      `🚗 รถเข้า: ${metrics.arrivedJobs.length} คัน | ซ่อมเสร็จ: ${metrics.completedJobs.length} คัน | ส่งมอบ: ${metrics.deliveredJobs.length} คัน`,
      `🔧 ชิ้นงานเสร็จ: ${metrics.doneParts}/${metrics.totalParts} ชิ้น (หลัก ${metrics.totalMain} / รอง ${metrics.totalSub})`,
      `⚠️ รถเกินกำหนด: ${metrics.overdueJobs.length} คัน | งานแก้: ${metrics.reworkParts} ชิ้น`,
      `👷 กำลังคนวันนี้: มา ${metrics.presentToday} คน (สาย ${metrics.lateToday} / ลา ${metrics.leaveToday})`,
      topStaff && topStaff.completed_parts_weighted > 0
        ? `🏆 ยอดชิ้นงานสูงสุด: ${topStaff.full_name} (${topStaff.completed_parts_weighted} ชิ้น)`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    navigator.clipboard.writeText(text);
    notify("คัดลอกข้อความสรุปรายงานสำหรับส่ง LINE เรียบร้อย");
  }

  return (
    <div className="space-y-6">
      {/* แบนเนอร์หัวหน้าแดชบอร์ด โทนฟ้าใสสบายตา */}
      <div className="bg-gradient-to-r from-[#122546] to-sky-500 rounded-2xl p-6 text-white shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider bg-white/20 px-3 py-1 rounded-full">
            Executive Overview
          </span>
          <h2 className="text-2xl font-bold mt-2">
            สรุปภาพรวมงานซ่อม &amp; ประวัติผลงานพนักงาน
          </h2>
          <p className="text-xs text-sky-100 mt-1">
            คลิกที่การ์ดตัวเลขหรือสถานีช่างเพื่อเปิดดูรายชื่อรถข้างในได้ทันที
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-white/95 text-slate-800 p-2 rounded-xl shadow-xs">
          <CalendarDays className="w-4 h-4 text-[#122546] ml-1.5" />
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none"
          />
          <span className="text-slate-400 font-bold">-</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none"
          />
          <button
            onClick={loadDashboard}
            className="p-2 rounded-lg bg-sky-50 text-[#122546] hover:bg-sky-100 transition cursor-pointer"
            title="รีเฟรชข้อมูล"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
          </button>
          <button
            onClick={handleCopyLineReport}
            className="px-3.5 py-1.5 bg-[#2c4874] hover:bg-[#20385e] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            คัดลอกส่ง LINE
          </button>
        </div>
      </div>

      {/* แถวที่ 1: การ์ดสรุปยอดหลัก 4 ใบ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onClick={() =>
            setDrillModal({
              title: `รถเข้าซ่อมตามช่วงเวลา (${metrics.arrivedJobs.length} คัน)`,
              jobs: metrics.arrivedJobs,
            })
          }
          className="bg-white rounded-2xl border border-slate-200/80 p-5 flex items-center justify-between shadow-2xs hover:border-[#122546] transition cursor-pointer"
        >
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase">
              1. ยอดรถเข้าซ่อม
            </p>
            <h3 className="text-3xl font-bold text-[#122546] mt-1">
              {metrics.arrivedJobs.length}
            </h3>
            <p className="text-[11px] text-slate-400 mt-1">คลิกดูทะเบียนรถ</p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#122546] flex items-center justify-center">
            <CarFront className="w-6 h-6" />
          </div>
        </div>

        <div
          onClick={() =>
            setDrillModal({
              title: `รถซ่อมเสร็จ / รอส่งมอบ (${metrics.completedJobs.length} คัน)`,
              jobs: metrics.completedJobs,
            })
          }
          className="bg-white rounded-2xl border border-slate-200/80 p-5 flex items-center justify-between shadow-2xs hover:border-[#2c4874] transition cursor-pointer"
        >
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase">
              2. ยอดซ่อมเสร็จ
            </p>
            <h3 className="text-3xl font-bold text-[#2c4874] mt-1">
              {metrics.completedJobs.length}
            </h3>
            <p className="text-[11px] text-slate-400 mt-1">
              ถึงสถานีรอส่งมอบ/เสร็จจริง
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-teal-50 text-[#2c4874] flex items-center justify-center">
            <Wrench className="w-6 h-6" />
          </div>
        </div>

        <div
          onClick={() =>
            setDrillModal({
              title: `รถส่งมอบลูกค้าแล้ว (${metrics.deliveredJobs.length} คัน)`,
              jobs: metrics.deliveredJobs,
            })
          }
          className="bg-white rounded-2xl border border-slate-200/80 p-5 flex items-center justify-between shadow-2xs hover:border-indigo-400 transition cursor-pointer"
        >
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase">
              3. ยอดส่งมอบลูกค้า
            </p>
            <h3 className="text-3xl font-bold text-indigo-600 mt-1">
              {metrics.deliveredJobs.length}
            </h3>
            <p className="text-[11px] text-slate-400 mt-1">
              ปิดจบงานเรียบร้อย
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 flex items-center justify-between shadow-2xs">
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase">
              4. จำนวนชิ้นงาน (เสร็จ/รวม)
            </p>
            <h3 className="text-3xl font-bold text-slate-800 mt-1">
              {metrics.doneParts}
              <span className="text-lg text-slate-400 font-medium">
                /{metrics.totalParts}
              </span>
            </h3>
            <p className="text-[11px] text-[#122546] font-semibold mt-1">
              ชิ้นหลัก {metrics.totalMain} · ชิ้นรอง {metrics.totalSub}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center">
            <Layers className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* แถวที่ 2: การ์ดเสริม (กำลังคนวันนี้ · รถล่าช้า/งานแก้ · สต๊อกใกล้หมด) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          onClick={() => onNavigate("hr")}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-[#122546] transition cursor-pointer"
        >
          <div>
            <p className="text-xs font-bold text-[#122546] uppercase">
              กำลังคนเข้างานวันนี้
            </p>
            <p className="text-xl font-bold text-slate-800 mt-1">
              มาทำงาน {metrics.presentToday} คน{" "}
              <span className="text-xs font-normal text-slate-500">
                (สาย {metrics.lateToday} · ลา {metrics.leaveToday})
              </span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-[#122546] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div
          onClick={() =>
            setDrillModal({
              title: `รถเกินกำหนดเสร็จ Overdue (${metrics.overdueJobs.length} คัน)`,
              jobs: metrics.overdueJobs,
            })
          }
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-rose-300 transition cursor-pointer"
        >
          <div>
            <p className="text-xs font-bold text-rose-600 uppercase">
              รถเกินกำหนด &amp; งานแก้ (Rework)
            </p>
            <p className="text-xl font-bold text-rose-600 mt-1">
              ล่าช้า {metrics.overdueJobs.length} คัน{" "}
              <span className="text-xs font-normal text-slate-500">
                · งานแก้ {metrics.reworkParts} ชิ้น
              </span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-500 flex items-center justify-center">
            <RotateCcw className="w-5 h-5" />
          </div>
        </div>

        <div
          onClick={() => onNavigate("stock")}
          className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-amber-300 transition cursor-pointer"
        >
          <div>
            <p className="text-xs font-bold text-amber-600 uppercase">
              อะไหล่/วัสดุใกล้หมดสต๊อก
            </p>
            <p className="text-xl font-bold text-amber-600 mt-1">
              {lowStockCount} รายการ{" "}
              <span className="text-xs font-normal text-slate-400">
                (คลิกตรวจคลัง)
              </span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-500 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* แถวที่ 3: กราฟแนวโน้มรายวัน + ปริมาณงานแยก 12 สถานี */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#122546]" />
              แนวโน้มรายวัน (รถเข้า / เป้าเสร็จ / ส่งมอบ)
            </h3>
            <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#122546] inline-block" />
                รถเข้า
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
                เป้าเสร็จ
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#2c4874] inline-block" />
                ส่งมอบ
              </span>
            </div>
          </div>

          <div className="h-[210px] flex items-end justify-around gap-2 pt-6 px-2 border-b border-slate-100">
            {dailyBars.map((row) => (
              <div
                key={row.date}
                className="flex flex-col items-center flex-1 h-full justify-end"
              >
                <div className="flex items-end gap-1 h-[155px] w-full justify-center">
                  <div
                    style={{
                      height: `${Math.max(8, (row.arrived / maxBarVal) * 100)}%`,
                    }}
                    className="w-3 bg-[#122546] rounded-t-xs relative"
                    title={`รถเข้า ${row.arrived} คัน`}
                  >
                    {row.arrived > 0 && (
                      <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-bold text-[#122546]">
                        {row.arrived}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      height: `${Math.max(8, (row.target / maxBarVal) * 100)}%`,
                    }}
                    className="w-3 bg-amber-400 rounded-t-xs relative"
                    title={`เป้าเสร็จ ${row.target} คัน`}
                  >
                    {row.target > 0 && (
                      <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-bold text-amber-600">
                        {row.target}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      height: `${Math.max(
                        8,
                        (row.delivered / maxBarVal) * 100
                      )}%`,
                    }}
                    className="w-3 bg-[#2c4874] rounded-t-xs relative"
                    title={`ส่งมอบ ${row.delivered} คัน`}
                  >
                    {row.delivered > 0 && (
                      <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-bold text-teal-700">
                        {row.delivered}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-slate-500 mt-2">
                  {row.label}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* ปริมาณรถแยก 12 สถานี */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#2c4874]" />
              ปริมาณรถค้างแยกตาม 12 สถานีช่าง
            </h3>
            <span className="text-xs font-semibold text-[#122546] bg-sky-50 px-2.5 py-1 rounded-full">
              คลิกดูรายสถานี
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {STATIONS_12.map((st) => {
              const cnt = metrics.stationCounts[st] || 0;
              return (
                <button
                  key={st}
                  onClick={() =>
                    setDrillModal({
                      title: `รถในสถานี ${st} (${cnt} คัน)`,
                      jobs: jobs.filter(
                        (j) => !j.is_delivered && j.current_station === st
                      ),
                    })
                  }
                  className={`flex items-center justify-between p-3 rounded-xl border text-left transition cursor-pointer ${
                    cnt > 0
                      ? "bg-sky-50/70 border-sky-200 hover:bg-sky-100/70"
                      : "bg-slate-50/60 border-slate-200/70 hover:bg-slate-100"
                  }`}
                >
                  <span className="text-xs font-semibold text-slate-700 truncate">
                    {st}
                  </span>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      cnt > 0
                        ? "bg-[#122546] text-white"
                        : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* แถวที่ 4: ตารางสรุปยอดงานต่อคน & ประวัติการทำงาน */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-[#122546] flex items-center justify-center">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">
                สรุปยอดงานต่อคน &amp; ประวัติการทำงานพนักงาน
              </h3>
              <p className="text-xs text-slate-500">
                รวมสถิติเข้างาน ชิ้นงานค้าง และยอดชิ้นงานสำเร็จตามสัดส่วนจริง
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-sky-50/70 text-[#122546] text-xs uppercase border-b border-sky-100">
                <th className="py-3.5 px-4">พนักงาน</th>
                <th className="py-3.5 px-4">แผนก / สาขา</th>
                <th className="py-3.5 px-4 text-center">สถานะวันนี้</th>
                <th className="py-3.5 px-4 text-center">มา / สาย / ลา</th>
                <th className="py-3.5 px-4 text-center">ชิ้นงานค้าง</th>
                <th className="py-3.5 px-4 text-center">
                  ยอดชิ้นงานเสร็จ (สัดส่วน)
                </th>
                <th className="py-3.5 px-4 text-center">งานแก้</th>
                <th className="py-3.5 px-4 text-center">ประวัติงาน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffPerf.map((sp) => (
                <tr key={sp.id} className="hover:bg-sky-50/30 transition">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-800">
                      {sp.full_name}
                    </div>
                    <div className="text-xs font-mono text-slate-400">
                      {sp.employee_code}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600">
                    {sp.department} · {sp.branch_name}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        sp.today_status === "present"
                          ? "bg-teal-50 text-teal-700"
                          : sp.today_status === "late"
                          ? "bg-amber-50 text-amber-700"
                          : sp.today_status === "leave"
                          ? "bg-sky-50 text-[#122546]"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {sp.today_status === "present" &&
                        `มา (${formatTime(sp.check_in_time)})`}
                      {sp.today_status === "late" &&
                        `สาย (${formatTime(sp.check_in_time)})`}
                      {sp.today_status === "leave" && "ลางาน"}
                      {sp.today_status === "absent" && "ยังไม่เช็กอิน"}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-center font-mono text-xs font-semibold">
                    <span className="text-teal-700">{sp.days_present}</span> /{" "}
                    <span className="text-amber-600">{sp.days_late}</span> /{" "}
                    <span className="text-[#122546]">{sp.days_leave}</span>
                  </td>
                  <td className="py-3.5 px-4 text-center font-semibold text-slate-700">
                    {sp.active_parts} ชิ้น
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <span className="px-3 py-1 rounded-full bg-sky-50 text-[#122546] font-bold text-xs">
                      {sp.completed_parts_weighted} ชิ้น
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-center font-bold text-rose-500">
                    {sp.rework_count}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <button
                      onClick={() => setStaffModal(sp)}
                      className="px-3.5 py-1.5 bg-[#2c4874] hover:bg-[#20385e] text-white rounded-lg text-xs font-semibold transition cursor-pointer"
                    >
                      ดูประวัติ
                    </button>
                  </td>
                </tr>
              ))}
              {staffPerf.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    ยังไม่มีข้อมูลพนักงานในระบบ
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal รายการรถเมื่อคลิกการ์ด KPI หรือคลิกสถานี */}
      {drillModal && (
        <div
          onClick={() => setDrillModal(null)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden"
          >
            <div className="bg-[#122546] text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <ClipboardList className="w-5 h-5" />
                {drillModal.title}
              </h3>
              <button
                onClick={() => setDrillModal(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {drillModal.jobs.length === 0 ? (
                <div className="py-10 text-center text-slate-400 text-sm">
                  ไม่มีรายการรถในหมวดนี้
                </div>
              ) : (
                drillModal.jobs.map((j) => (
                  <div
                    key={j.id}
                    className="p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 hover:border-[#122546] transition"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#122546] bg-sky-50 px-2.5 py-0.5 rounded-lg border border-sky-200">
                          {j.license_plate}
                        </span>
                        <span className="font-semibold text-slate-800">
                          {j.brand} {j.model}
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          ({j.erp_job_id})
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        SA: {j.sa_name || "-"} · เข้า: {j.check_in_date || "-"} ·
                        เป้าเสร็จ: {j.target_finish_date || "-"} · สถานี:{" "}
                        <strong className="text-[#122546]">
                          {j.current_station}
                        </strong>
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setDrillModal(null);
                        onNavigate("operations");
                      }}
                      className="px-3.5 py-1.5 bg-[#122546] hover:bg-sky-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      ไปหน้าจัดการรถ
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal ประวัติการทำงานรายบุคคล */}
      {staffModal && (
        <div
          onClick={() => setStaffModal(null)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[86vh] flex flex-col overflow-hidden"
          >
            <div className="bg-[#122546] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">
                  ประวัติชิ้นงานของ: {staffModal.full_name}
                </h3>
                <p className="text-xs text-sky-100">
                  แผนก {staffModal.department} · ยอดสำเร็จรวม{" "}
                  {staffModal.completed_parts_weighted} ชิ้น
                </p>
              </div>
              <button
                onClick={() => setStaffModal(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-sky-50/70 text-[#122546] uppercase">
                    <th className="py-2.5 px-3">วันที่</th>
                    <th className="py-2.5 px-3">ทะเบียนรถ</th>
                    <th className="py-2.5 px-3">ชิ้นงาน</th>
                    <th className="py-2.5 px-3">สถานี</th>
                    <th className="py-2.5 px-3 text-center">สัดส่วน</th>
                    <th className="py-2.5 px-3 text-center">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffModal.history.map((h) => (
                    <tr key={h.id}>
                      <td className="py-3 px-3 font-mono">{h.date}</td>
                      <td className="py-3 px-3 font-mono font-bold text-[#122546]">
                        {h.license_plate}
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-800">
                        {h.part_name}
                      </td>
                      <td className="py-3 px-3">{h.station}</td>
                      <td className="py-3 px-3 text-center font-mono">
                        {h.weight}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            h.status === "completed"
                              ? "bg-teal-50 text-teal-700"
                              : h.status === "rework"
                              ? "bg-rose-50 text-rose-600"
                              : "bg-sky-50 text-[#122546]"
                          }`}
                        >
                          {h.status === "completed"
                            ? "เสร็จสมบูรณ์"
                            : h.status === "rework"
                            ? "งานแก้"
                            : "กำลังทำ"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {staffModal.history.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-slate-400"
                      >
                        ยังไม่มีประวัติการทำชิ้นงานในช่วงเวลานี้
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}