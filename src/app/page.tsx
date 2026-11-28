"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Car,
  Wrench,
  Package,
  UserCheck,
  LayoutDashboard,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import type {
  AttendanceRecord,
  AttendanceStatus,
  Employee,
  InventoryItem,
  JobPartItem,
  PartStatus,
  RepairJob,
  StockTransaction,
  StockTxType,
  TechKpiSummary,
} from "@/lib/types";

type ActiveTab = "overview" | "queue" | "parts" | "inventory" | "hr";

export default function RepairOpsPage() {
  const [tab, setTab] = useState<ActiveTab>("overview");
  const [sessionPermissions, setSessionPermissions] = useState<string[]>([]);
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.ok ? r.json() : null)
      .then((data) => setSessionPermissions(data?.user?.permissions ?? []))
      .catch(() => setSessionPermissions([]));
  }, []);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Overview state
  const [overview, setOverview] = useState<{
    date: string;
    carsInToday: number;
    carsOutToday: number;
    activeJobs: number;
    totalParts: number;
    completedParts: number;
    presentCount: number;
    lateCount: number;
    offCount: number;
    totalSkus: number;
    lowStockCount: number;
    recentBatches: Array<{
      id: number;
      file_name: string;
      imported_at: string;
      total_rows: number;
      inserted_rows: number;
      updated_rows: number;
    }>;
  } | null>(null);

  // Queue & Excel Import state
  const [jobs, setJobs] = useState<RepairJob[]>([]);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [newCar, setNewCar] = useState({
    license_plate: "",
    brand: "",
    model: "",
    color: "",
    station_progress: "01.รับรถ",
    job_status: "รอคิว",
    forward_department: "ซ่อม",
    main_parts: "",
    remarks: "",
  });

  // Parts & KPI state
  const [parts, setParts] = useState<JobPartItem[]>([]);
  const [kpi, setKpi] = useState<TechKpiSummary[]>([]);

  // Inventory state
  const [stockItems, setStockItems] = useState<InventoryItem[]>([]);
  const [stockTx, setStockTx] = useState<StockTransaction[]>([]);
  const [newStockItem, setNewStockItem] = useState({
    part_code: "",
    part_name: "",
    stock_qty: "0",
    min_stock_qty: "5",
    unit_price: "0",
  });
  const [txForm, setTxForm] = useState({
    inventory_id: "",
    tx_type: "out" as StockTxType,
    qty: "1",
    job_order_id: "",
    employee_id: "",
    note: "",
  });

  // HR Attendance state
  const [workDate, setWorkDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [newEmp, setNewEmp] = useState({
    employee_code: "",
    full_name: "",
    role: "technician",
    department: "เคาะ",
    base_salary: "15000",
    commission_per_part: "300",
  });

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const refreshAll = useCallback(
    async (targetDate = workDate) => {
      setLoading(true);
      try {
        const [ovRes, jobsRes, partsRes, invRes, hrRes] = await Promise.all([
          fetch("/api/overview", { cache: "no-store" }),
          fetch("/api/jobs", { cache: "no-store" }),
          fetch("/api/parts", { cache: "no-store" }),
          fetch("/api/inventory", { cache: "no-store" }),
          fetch(`/api/attendance?date=${encodeURIComponent(targetDate)}`, { cache: "no-store" }),
        ]);

        if (ovRes.ok) setOverview(await ovRes.json());
        if (jobsRes.ok) {
          const jData = await jobsRes.json();
          setJobs(jData.jobs ?? []);
        }
        if (partsRes.ok) {
          const pData = await partsRes.json();
          setParts(pData.items ?? []);
          setKpi(pData.kpi ?? []);
        }
        if (invRes.ok) {
          const iData = await invRes.json();
          setStockItems(iData.items ?? []);
          setStockTx(iData.transactions ?? []);
        }
        if (hrRes.ok) {
          const hData = await hrRes.json();
          setEmployees(hData.employees ?? []);
          setAttendanceRecords(hData.records ?? []);
        }
      } catch {
        notify("โหลดข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อ Neon");
      } finally {
        setLoading(false);
      }
    },
    [workDate]
  );

  useEffect(() => {
    refreshAll(workDate);
  }, [refreshAll, workDate]);

  const handleImportExcel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!excelFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", excelFile);
      const res = await fetch("/api/jobs/import", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Import Excel ไม่สำเร็จ");
      } else {
        notify(
          `Import สำเร็จ: เพิ่มใหม่ ${data.insertedRows} คัน, อัปเดต ${data.updatedRows} คัน`
        );
        setExcelFile(null);
        await refreshAll();
      }
    } finally {
      setImporting(false);
    }
  };

  const handleAddCar = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newCar),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "บันทึกใบงานไม่สำเร็จ");
    notify(`รับรถเข้าเรียบร้อย (${data.job.license_plate})`);
    setNewCar({
      license_plate: "",
      brand: "",
      model: "",
      color: "",
      station_progress: "01.รับรถ",
      job_status: "รอคิว",
      forward_department: "ซ่อม",
      main_parts: "",
      remarks: "",
    });
    await refreshAll();
  };

  const handleAutoDispatch = async () => {
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "auto_dispatch", work_date: workDate }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "จ่ายคิวอัตโนมัติไม่สำเร็จ");
    notify(`จ่ายชิ้นงานอัตโนมัติแล้ว ${data.assignedCount} รายการ (ช่างพร้อม ${data.availableTechnicians} คน)`);
    await refreshAll();
  };

  const handleJobStatusUpdate = async (id: number, job_status: string) => {
    const delivered_date =
      job_status.includes("ส่งมอบ") || job_status.includes("เสร็จ")
        ? new Date().toISOString().slice(0, 10)
        : undefined;
    const res = await fetch("/api/jobs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, job_status, delivered_date }),
    });
    if (res.ok) {
      notify("อัปเดตสถานะใบงานแล้ว");
      await refreshAll();
    }
  };

  const handlePartPatch = async (
    id: number,
    patch: { part_status?: PartStatus; assigned_tech_id?: string; split_weight?: number }
  ) => {
    const res = await fetch("/api/parts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    if (res.ok) {
      notify("อัปเดตข้อมูลชิ้นงาน/สัดส่วนแล้ว");
      await refreshAll();
    }
  };

  const handleCreateStockItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_item", ...newStockItem }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "เพิ่มรายการอะไหล่ไม่สำเร็จ");
    notify("บันทึกรายการอะไหล่แล้ว");
    setNewStockItem({
      part_code: "",
      part_name: "",
      stock_qty: "0",
      min_stock_qty: "5",
      unit_price: "0",
    });
    await refreshAll();
  };

  const handleStockTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(txForm),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "บันทึกรับเข้า/เบิกออกไม่สำเร็จ");
    notify(`บันทึกสำเร็จ ยอดคงเหลือใหม่: ${data.stock_qty}`);
    setTxForm({ ...txForm, qty: "1", note: "" });
    await refreshAll();
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_employee", ...newEmp }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "เพิ่มพนักงานไม่สำเร็จ");
    notify(`บันทึกพนักงาน ${data.employee.full_name} แล้ว`);
    setNewEmp({
      employee_code: "",
      full_name: "",
      role: "technician",
      department: "เคาะ",
      base_salary: "15000",
      commission_per_part: "300",
    });
    await refreshAll();
  };

  const handleMarkAttendance = async (
    employee_id: number,
    status: AttendanceStatus,
    deduction_amount = 0
  ) => {
    const res = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ work_date: workDate, employee_id, status, deduction_amount }),
    });
    if (res.ok) {
      notify("บันทึกการลงเวลาแล้ว");
      await refreshAll();
    }
  };

  const attendanceMap = new Map<number, AttendanceRecord>();
  for (const r of attendanceRecords) attendanceMap.set(r.employee_id, r);

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: "ภาพรวม (Overview)", icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: "queue", label: "คิวรถ & จ่ายงาน", icon: <Car className="w-4 h-4" /> },
    { id: "parts", label: "ชิ้นงาน & KPI ช่าง", icon: <Wrench className="w-4 h-4" /> },
    { id: "inventory", label: "คลังอะไหล่ / สต๊อก", icon: <Package className="w-4 h-4" /> },
    { id: "hr", label: "ลงเวลาทำงาน (HR)", icon: <UserCheck className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-slate-900 text-slate-100 p-4 flex flex-col justify-between shrink-0">
        <div>
          <div className="px-2 py-3 border-b border-slate-800">
            <div className="text-lg font-bold tracking-tight text-white">RepairOps</div>
            <div className="text-xs text-slate-400">Repair &amp; Technician Operations</div>
          </div>
          <nav className="mt-4 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  tab === item.id
                    ? "bg-blue-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
            {sessionPermissions.includes("attendance.view") && <><a href="/attendance" className="block w-full rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">เช็คอินพนักงาน</a><a href="/hr" className="block w-full rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">HR / ปฏิทินลา</a></>}
            {sessionPermissions.includes("employees.manage") && <a href="/admin" className="block w-full rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">แอดมิน / สิทธิ์ / สาขา</a>}
            {sessionPermissions.includes("jobs.view") && <a href="/work" className="block w-full rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">สายพานสถานี / ชิ้นงาน</a>}
            {sessionPermissions.includes("inventory.view") && <a href="/inventory" className="block w-full rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">คลังอะไหล่</a>}
            {sessionPermissions.includes("analytics.view") && <a href="/reports" className="block w-full rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white">ภาพรวม / รายงาน</a>}
          </nav>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-800 space-y-2">
          <button
            onClick={() => refreshAll()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>รีเฟรชข้อมูล Neon</span>
          </button>
          <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.assign("/login"); }}
            className="w-full px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-200">ออกจากระบบ</button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 md:p-8 overflow-x-auto">
        {toast && (
          <div className="mb-4 flex items-center gap-2 bg-emerald-600 text-white px-4 py-2.5 rounded-lg text-sm shadow">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {/* 1. OVERVIEW */}
        {tab === "overview" && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">ภาพรวมการดำเนินงาน (RepairOps)</h1>
              <p className="text-sm text-slate-500">วันที่ {overview?.date ?? workDate}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">รถเข้า / รถออก วันนี้</div>
                <div className="mt-2 text-2xl font-bold text-slate-900">
                  {overview?.carsInToday ?? 0} / {overview?.carsOutToday ?? 0} คัน
                </div>
                <div className="mt-1 text-xs text-blue-600">งานค้างในระบบ {overview?.activeJobs ?? 0} คัน</div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">ชิ้นงานเสร็จ / ทั้งหมด</div>
                <div className="mt-2 text-2xl font-bold text-slate-900">
                  {overview?.completedParts ?? 0} / {overview?.totalParts ?? 0} ชิ้น
                </div>
                <div className="mt-1 text-xs text-slate-500">นับรวมชิ้นหลักและชิ้นรอง</div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">กำลังคนพร้อมจ่ายคิววันนี้</div>
                <div className="mt-2 text-2xl font-bold text-emerald-600">
                  {overview?.presentCount ?? 0} คน
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  สาย {overview?.lateCount ?? 0} · ลา/ขาด {overview?.offCount ?? 0}
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">คลังอะไหล่ใกล้หมด (Min Stock)</div>
                <div className="mt-2 text-2xl font-bold text-amber-600">
                  {overview?.lowStockCount ?? 0} รายการ
                </div>
                <div className="mt-1 text-xs text-slate-500">จากทั้งหมด {overview?.totalSkus ?? 0} รายการ</div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
              <h2 className="text-base font-semibold mb-3">ประวัติการ Import ไฟล์ Excel ล่าสุด</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-100 text-slate-600">
                    <tr>
                      <th className="py-2 px-3">ชื่อไฟล์</th>
                      <th className="py-2 px-3">แถวทั้งหมด</th>
                      <th className="py-2 px-3">เพิ่มใหม่</th>
                      <th className="py-2 px-3">อัปเดต</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(overview?.recentBatches ?? []).map((b) => (
                      <tr key={b.id}>
                        <td className="py-2 px-3 font-medium">{b.file_name}</td>
                        <td className="py-2 px-3">{b.total_rows}</td>
                        <td className="py-2 px-3 text-emerald-600">{b.inserted_rows}</td>
                        <td className="py-2 px-3 text-blue-600">{b.updated_rows}</td>
                      </tr>
                    ))}
                    {(overview?.recentBatches ?? []).length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-4 px-3 text-center text-slate-400">
                          ยังไม่มีประวัติการ Import Excel
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 2. QUEUE & CAR TRACKING + EXCEL IMPORT */}
        {tab === "queue" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold">จัดการคิวรถ ติดตามสถานะ &amp; จ่ายงานอัตโนมัติ</h1>
                <p className="text-sm text-slate-500">Import ไฟล์คิวรถซ่อม และจ่ายคิวให้ช่างที่มาทำงาน</p>
              </div>
              <button
                onClick={handleAutoDispatch}
                className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-lg text-sm font-medium shadow-xs"
              >
                <Sparkles className="w-4 h-4" />
                <span>จ่ายคิวอัตโนมัติ (ตามกำลังคน HR)</span>
              </button>
            </div>

            {/* Import Excel Box */}
            <form
              onSubmit={handleImportExcel}
              className="bg-white p-5 rounded-xl border border-slate-200 flex flex-wrap items-center gap-4"
            >
              <div className="flex-1 min-w-[240px]">
                <label className="block text-sm font-semibold mb-1">
                  Import ไฟล์ Excel คิวรถซ่อมเข้าหน้าบริหารงานช่าง
                </label>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => setExcelFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                />
              </div>
              <button
                type="submit"
                disabled={!excelFile || importing}
                className="flex items-center gap-2 bg-blue-600 disabled:bg-slate-300 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg text-sm font-medium"
              >
                <Upload className="w-4 h-4" />
                <span>{importing ? "กำลัง Import..." : "อัปโหลดเข้าฐานข้อมูล"}</span>
              </button>
            </form>

            {/* Quick Add Car */}
            <form
              onSubmit={handleAddCar}
              className="bg-white p-5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
            >
              <div className="sm:col-span-2 lg:col-span-4 text-sm font-semibold">
                บันทึกรถเข้าใหม่ / เปิดใบงาน
              </div>
              <input
                required
                placeholder="ทะเบียนรถ เช่น ศก556"
                value={newCar.license_plate}
                onChange={(e) => setNewCar({ ...newCar, license_plate: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                placeholder="ยี่ห้อ เช่น Tesla"
                value={newCar.brand}
                onChange={(e) => setNewCar({ ...newCar, brand: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                placeholder="รุ่น เช่น Model Y"
                value={newCar.model}
                onChange={(e) => setNewCar({ ...newCar, model: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                placeholder="ชิ้นหลัก (คั่นด้วยจุลภาค) เช่น กันชนหน้า, ฝากระโปรงหน้า"
                value={newCar.main_parts}
                onChange={(e) => setNewCar({ ...newCar, main_parts: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                <button
                  type="submit"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-medium"
                >
                  บันทึกรถเข้า
                </button>
              </div>
            </form>

            {/* Jobs Table */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="py-2.5 px-3">ทะเบียน</th>
                    <th className="py-2.5 px-3">รถ</th>
                    <th className="py-2.5 px-3">วันเข้า / ส่งมอบ</th>
                    <th className="py-2.5 px-3">ชิ้นหลัก / รอง</th>
                    <th className="py-2.5 px-3">สถานี</th>
                    <th className="py-2.5 px-3">สเตตัส</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jobs.map((job) => (
                    <tr key={job.id}>
                      <td className="py-2.5 px-3 font-semibold">{job.license_plate}</td>
                      <td className="py-2.5 px-3">
                        {[job.brand, job.model, job.color].filter(Boolean).join(" ") || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        เข้า: {job.check_in_date || "-"}
                        <br />
                        ออก: {job.delivered_date || "-"}
                      </td>
                      <td className="py-2.5 px-3">
                        หลัก {job.main_parts_count} / รอง {job.sub_parts_count}
                      </td>
                      <td className="py-2.5 px-3">{job.station_progress || "-"}</td>
                      <td className="py-2.5 px-3">
                        <select
                          value={job.job_status}
                          onChange={(e) => handleJobStatusUpdate(job.id, e.target.value)}
                          className="border border-slate-300 rounded-md px-2 py-1 text-xs bg-white"
                        >
                          <option value="รอคิว">รอคิว</option>
                          <option value="09.จอดรอเข้าซ่อม">09.จอดรอเข้าซ่อม</option>
                          <option value="10.กำลังซ่อม">10.กำลังซ่อม</option>
                          <option value="12.รอส่งมอบ">12.รอส่งมอบ</option>
                          <option value="เสร็จสิ้น / ส่งมอบแล้ว">เสร็จสิ้น / ส่งมอบแล้ว</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                  {jobs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        ยังไม่มีข้อมูลคิวรถ ลอง Import ไฟล์ Excel หรือบันทึกรถเข้าด้านบน
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. PARTS & KPI */}
        {tab === "parts" && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold">จัดการชิ้นงาน สัดส่วนงาน &amp; KPI ค่าคอมมิชชัน</h1>
              <p className="text-sm text-slate-500">
                รองรับการหารสัดส่วนงาน (เช่น ช่าง 2 คนทำ 1 ชิ้น = 0.5) และสรุปยอดผลงานต่อช่าง
              </p>
            </div>

            {/* KPI Summary Table */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 overflow-x-auto">
              <h2 className="text-base font-semibold mb-3">สรุปยอดผลงานและรายได้ช่าง</h2>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="py-2 px-3">ช่าง / พนักงาน</th>
                    <th className="py-2 px-3">แผนก</th>
                    <th className="py-2 px-3">ชิ้นงานค้าง</th>
                    <th className="py-2 px-3">ชิ้นงานเสร็จ (คิดสัดส่วน)</th>
                    <th className="py-2 px-3">คอมมิชชัน/ชิ้น</th>
                    <th className="py-2 px-3">เงินเดือน - หัก</th>
                    <th className="py-2 px-3">ยอดรวมโดยประมาณ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {kpi.map((row) => (
                    <tr key={row.employee_id}>
                      <td className="py-2 px-3 font-medium">{row.full_name}</td>
                      <td className="py-2 px-3">{row.department}</td>
                      <td className="py-2 px-3">{row.active_parts_count}</td>
                      <td className="py-2 px-3 font-semibold text-blue-600">
                        {row.completed_parts_weighted}
                      </td>
                      <td className="py-2 px-3">฿{row.commission_per_part.toLocaleString()}</td>
                      <td className="py-2 px-3">
                        ฿{(row.base_salary - row.deduction_total).toLocaleString()}
                      </td>
                      <td className="py-2 px-3 font-bold text-emerald-700">
                        ฿{row.estimated_income.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Part Items Table */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 overflow-x-auto">
              <h2 className="text-base font-semibold mb-3">รายการชิ้นงานเข้า-ออก และสัดส่วนผู้รับผิดชอบ</h2>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="py-2 px-3">ทะเบียน</th>
                    <th className="py-2 px-3">ชิ้นงาน</th>
                    <th className="py-2 px-3">ประเภท</th>
                    <th className="py-2 px-3">ช่างผู้รับผิดชอบ</th>
                    <th className="py-2 px-3">สัดส่วน (Weight)</th>
                    <th className="py-2 px-3">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 px-3 font-medium">{p.license_plate}</td>
                      <td className="py-2 px-3">{p.part_name}</td>
                      <td className="py-2 px-3">{p.part_category === "main" ? "ชิ้นหลัก" : "ชิ้นรอง"}</td>
                      <td className="py-2 px-3">
                        <select
                          value={p.assigned_tech_id ?? ""}
                          onChange={(e) =>
                            handlePartPatch(p.id, { assigned_tech_id: e.target.value })
                          }
                          className="border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                        >
                          <option value="">-- ยังไม่จ่าย --</option>
                          {employees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.full_name} ({emp.department})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          step="0.25"
                          min="0.1"
                          max="10"
                          value={p.split_weight}
                          onChange={(e) =>
                            handlePartPatch(p.id, { split_weight: Number(e.target.value) })
                          }
                          className="w-20 border border-slate-300 rounded px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <select
                          value={p.part_status}
                          onChange={(e) =>
                            handlePartPatch(p.id, { part_status: e.target.value as PartStatus })
                          }
                          className="border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                        >
                          <option value="pending">รอทำ</option>
                          <option value="in_progress">กำลังทำ</option>
                          <option value="done">เสร็จสิ้น</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. INVENTORY / STOCK */}
        {tab === "inventory" && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold">คลังอะไหล่และวัสดุ (Inventory / Stock)</h1>
              <p className="text-sm text-slate-500">บันทึกรับเข้า - เบิกออก และเช็กยอดคงเหลือในสต๊อก</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Stock In / Out */}
              <form
                onSubmit={handleStockTx}
                className="bg-white p-5 rounded-xl border border-slate-200 space-y-3"
              >
                <h2 className="text-base font-semibold">บันทึกรับเข้า / เบิกออกอะไหล่</h2>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={txForm.tx_type}
                    onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value as StockTxType })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="out">เบิกออก (-)</option>
                    <option value="in">รับเข้า (+)</option>
                  </select>
                  <select
                    required
                    value={txForm.inventory_id}
                    onChange={(e) => setTxForm({ ...txForm, inventory_id: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">เลือกรายการอะไหล่</option>
                    {stockItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.part_code} - {it.part_name} (คงเหลือ {it.stock_qty})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="จำนวน"
                    value={txForm.qty}
                    onChange={(e) => setTxForm({ ...txForm, qty: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                  <select
                    value={txForm.job_order_id}
                    onChange={(e) => setTxForm({ ...txForm, job_order_id: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">ผูกใบงานรถ (ถ้ามี)</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.license_plate} ({j.job_no})
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  placeholder="หมายเหตุ เช่น เบิกสีรองพื้น / รับของล็อตใหม่"
                  value={txForm.note}
                  onChange={(e) => setTxForm({ ...txForm, note: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium"
                >
                  บันทึกรายการสต๊อก
                </button>
              </form>

              {/* Add Stock SKU */}
              <form
                onSubmit={handleCreateStockItem}
                className="bg-white p-5 rounded-xl border border-slate-200 space-y-3"
              >
                <h2 className="text-base font-semibold">เพิ่มรายการอะไหล่/วัสดุใหม่</h2>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="รหัสอะไหล่ เช่น PRT-001"
                    value={newStockItem.part_code}
                    onChange={(e) => setNewStockItem({ ...newStockItem, part_code: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="ชื่ออะไหล่/วัสดุ"
                    value={newStockItem.part_name}
                    onChange={(e) => setNewStockItem({ ...newStockItem, part_name: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <input
                    type="number"
                    placeholder="ยอดเริ่มต้น"
                    value={newStockItem.stock_qty}
                    onChange={(e) => setNewStockItem({ ...newStockItem, stock_qty: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                  <input
                    type="number"
                    placeholder="จุดสั่งซื้อขั้นต่ำ"
                    value={newStockItem.min_stock_qty}
                    onChange={(e) =>
                      setNewStockItem({ ...newStockItem, min_stock_qty: e.target.value })
                    }
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                  <input
                    type="number"
                    placeholder="ราคา/หน่วย"
                    value={newStockItem.unit_price}
                    onChange={(e) => setNewStockItem({ ...newStockItem, unit_price: e.target.value })}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-medium"
                >
                  เพิ่มรายการเข้าคลัง
                </button>
              </form>
            </div>

            {/* Stock Balances */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 overflow-x-auto">
              <h2 className="text-base font-semibold mb-3">ยอดคงเหลือในสต๊อก</h2>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="py-2 px-3">รหัส</th>
                    <th className="py-2 px-3">รายการ</th>
                    <th className="py-2 px-3">คงเหลือ</th>
                    <th className="py-2 px-3">ขั้นต่ำ (Min)</th>
                    <th className="py-2 px-3">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockItems.map((it) => {
                    const isLow = it.stock_qty <= it.min_stock_qty;
                    return (
                      <tr key={it.id}>
                        <td className="py-2 px-3 font-mono text-xs">{it.part_code}</td>
                        <td className="py-2 px-3 font-medium">{it.part_name}</td>
                        <td className="py-2 px-3 font-semibold">{it.stock_qty}</td>
                        <td className="py-2 px-3">{it.min_stock_qty}</td>
                        <td className="py-2 px-3">
                          {isLow ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 bg-amber-100 px-2 py-0.5 rounded">
                              <AlertTriangle className="w-3.5 h-3.5" /> ใกล้หมด/ต้องสั่งเพิ่ม
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                              ปกติ
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Recent Stock Logs */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 overflow-x-auto">
              <h2 className="text-base font-semibold mb-3">ประวัติรับเข้า - เบิกออกล่าสุด</h2>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="py-2 px-3">ประเภท</th>
                    <th className="py-2 px-3">รายการ</th>
                    <th className="py-2 px-3">จำนวน</th>
                    <th className="py-2 px-3">ทะเบียนรถ</th>
                    <th className="py-2 px-3">หมายเหตุ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockTx.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 px-3">
                        <span
                          className={`text-xs font-semibold px-2 py-0.5 rounded ${
                            t.tx_type === "in"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {t.tx_type === "in" ? "รับเข้า" : "เบิกออก"}
                        </span>
                      </td>
                      <td className="py-2 px-3">{t.part_name}</td>
                      <td className="py-2 px-3">{t.qty}</td>
                      <td className="py-2 px-3">{t.license_plate || "-"}</td>
                      <td className="py-2 px-3">{t.note || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. HR ATTENDANCE */}
        {tab === "hr" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold">ระบบลงเวลาทำงาน (HR Attendance)</h1>
                <p className="text-sm text-slate-500">
                  บันทึกการเข้างาน ขาด ลา มาสาย เพื่อใช้เช็กกำลังคนก่อนจ่ายคิวงาน
                </p>
              </div>
              <input
                type="date"
                value={workDate}
                onChange={(e) => setWorkDate(e.target.value)}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
              />
            </div>

            {/* Add Employee */}
            <form
              onSubmit={handleCreateEmployee}
              className="bg-white p-5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
            >
              <div className="sm:col-span-2 lg:col-span-6 text-sm font-semibold">
                เพิ่มรายชื่อช่าง / พนักงาน
              </div>
              <input
                required
                placeholder="รหัส เช่น EMP01"
                value={newEmp.employee_code}
                onChange={(e) => setNewEmp({ ...newEmp, employee_code: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="ชื่อ-สกุล"
                value={newEmp.full_name}
                onChange={(e) => setNewEmp({ ...newEmp, full_name: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="แผนก เช่น เคาะ / พ่นสี"
                value={newEmp.department}
                onChange={(e) => setNewEmp({ ...newEmp, department: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <select
                value={newEmp.role}
                onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="technician">ช่าง (Technician)</option>
                <option value="sa">SA</option>
                <option value="admin">แอดมิน</option>
              </select>
              <input
                type="number"
                placeholder="ค่าคอมฯ/ชิ้น"
                value={newEmp.commission_per_part}
                onChange={(e) => setNewEmp({ ...newEmp, commission_per_part: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium"
              >
                เพิ่มพนักงาน
              </button>
            </form>

            {/* Daily Attendance List */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 overflow-x-auto">
              <h2 className="text-base font-semibold mb-3">เช็กชื่อประจำวันที่ {workDate}</h2>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="py-2 px-3">รหัส</th>
                    <th className="py-2 px-3">ชื่อ-สกุล</th>
                    <th className="py-2 px-3">แผนก</th>
                    <th className="py-2 px-3">สถานะวันนี้</th>
                    <th className="py-2 px-3">กดลงเวลา</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((emp) => {
                    const rec = attendanceMap.get(emp.id);
                    const currentStatus = rec?.status ?? "absent";
                    return (
                      <tr key={emp.id}>
                        <td className="py-2 px-3 font-mono text-xs">{emp.employee_code}</td>
                        <td className="py-2 px-3 font-medium">{emp.full_name}</td>
                        <td className="py-2 px-3">{emp.department}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded ${
                              currentStatus === "present"
                                ? "bg-emerald-100 text-emerald-700"
                                : currentStatus === "late"
                                ? "bg-amber-100 text-amber-700"
                                : "bg-rose-100 text-rose-700"
                            }`}
                          >
                            {currentStatus === "present"
                              ? "มาทำงาน (พร้อมรับคิว)"
                              : currentStatus === "late"
                              ? "มาสาย"
                              : currentStatus === "leave"
                              ? "ลา"
                              : "ขาด / ยังไม่ลงเวลา"}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              onClick={() => handleMarkAttendance(emp.id, "present", 0)}
                              className="px-2.5 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              มาทำงาน
                            </button>
                            <button
                              onClick={() => handleMarkAttendance(emp.id, "late", 0)}
                              className="px-2.5 py-1 text-xs rounded bg-amber-500 text-white hover:bg-amber-600"
                            >
                              มาสาย
                            </button>
                            <button
                              onClick={() => handleMarkAttendance(emp.id, "leave", 0)}
                              className="px-2.5 py-1 text-xs rounded bg-slate-600 text-white hover:bg-slate-700"
                            >
                              ลา
                            </button>
                            <button
                              onClick={() => handleMarkAttendance(emp.id, "absent", 0)}
                              className="px-2.5 py-1 text-xs rounded bg-rose-600 text-white hover:bg-rose-700"
                            >
                              ขาด
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {employees.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        ยังไม่มีรายชื่อพนักงาน เพิ่มพนักงานด้านบนเพื่อเริ่มลงเวลา
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}