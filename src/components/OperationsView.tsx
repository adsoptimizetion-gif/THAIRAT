"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  TableProperties,
  ChevronLeft,
  ChevronRight,
  Search,
  FileSpreadsheet,
  Plus,
  X,
  Trash2,
  ClipboardList,
} from "lucide-react";
import { AuthUser, STATIONS_12, getBangkokDate } from "@/lib/helpers";

type PartStatus = "pending" | "in_progress" | "rework" | "completed";

interface JobPartItem {
  id?: number;
  station_code: string;
  part_category: "main" | "sub";
  part_name: string;
  qty: number;
  assigned_user_id: number | null;
  assigned_user_name?: string | null;
  share_weight: number;
  part_status: PartStatus;
  work_date: string | null;
}

interface VehicleJob {
  id: number;
  erp_job_id: string;
  branch_id: number;
  branch_name: string | null;
  license_plate: string;
  brand: string | null;
  model: string | null;
  color: string | null;
  vin_no: string | null;
  sa_name: string | null;
  check_in_date: string | null;
  target_finish_date: string | null;
  actual_finish_date: string | null;
  delivered_date: string | null;
  job_status: string;
  remarks: string | null;
  is_managed: boolean;
  is_delivered: boolean;
  parts: JobPartItem[];
}

interface TechOption {
  id: number;
  employee_code: string;
  full_name: string;
  department: string;
}

interface Props {
  initialTab?: "calendar" | "board";
  user: AuthUser;
  selectedBranch: string;
  notify: (msg: string) => void;
}

export default function OperationsView({
  initialTab = "board",
  user,
  selectedBranch,
  notify,
}: Props) {
  const today = getBangkokDate();
  const nowObj = new Date();

  const [subTab, setSubTab] = useState<"calendar" | "board">(initialTab);
  const [boardMonth, setBoardMonth] = useState(() => getBangkokDate().slice(0, 7));
  const [boardTab, setBoardTab] = useState<
    "in_process" | "delivered"
  >("in_process");
  const [search, setSearch] = useState("");
  const [importing, setImporting] = useState(false);
  const [selectedImport, setSelectedImport] = useState<number[]>([]);
  const [importPreview, setImportPreview] = useState<{
    file: File; branch: string; total: number; rows: { index: number; plate: string; erpId: string; duplicate: boolean; repeated: boolean; blocked: boolean }[];
  } | null>(null);

  const [jobs, setJobs] = useState<VehicleJob[]>([]);
  const [techs, setTechs] = useState<TechOption[]>([]);

  // Calendar month navigation
  const [calYear, setCalYear] = useState(nowObj.getFullYear());
  const [calMonth, setCalMonth] = useState(nowObj.getMonth());
  const [calPopup, setCalPopup] = useState<{
    title: string;
    jobs: VehicleJob[];
  } | null>(null);

  // Quick Create Job Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    erp_job_id: "",
    license_plate: "",
    brand: "",
    model: "",
    color: "",
    sa_name: "",
    check_in_date: today,
    target_finish_date: "",
    main_parts: "",
    remarks: "",
  });

  // Manage Vehicle Modal
  const [workStation, setWorkStation] = useState("");
  const [editingJob, setEditingJob] = useState<VehicleJob | null>(null);
  const [newPartCat, setNewPartCat] = useState<"main" | "sub">("main");
  const [newPartName, setNewPartName] = useState("");
  const [savingManage, setSavingManage] = useState(false);

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/jobs?branch_id=${encodeURIComponent(selectedBranch)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      setJobs(data.jobs || []);
      setTechs(data.technicians || []);
    } catch {
      // ignore
    }
  }, [selectedBranch]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const monthlyJobs = useMemo(() => jobs.filter((job) => {
    if (!boardMonth) return true;
    const date = job.is_delivered ? job.delivered_date : job.check_in_date;
    return date?.slice(0, 7) === boardMonth;
  }), [jobs, boardMonth]);

  const inProcessCount = monthlyJobs.filter((job) => !job.is_delivered).length;
  const deliveredCount = monthlyJobs.length - inProcessCount;

  const filteredJobs = useMemo(() => {
    const query = search.trim().toLowerCase();
    return monthlyJobs.filter((job) => {
      if (job.is_delivered !== (boardTab === "delivered")) return false;
      const text = [job.erp_job_id, job.license_plate, job.brand, job.model, job.sa_name].join(" ").toLowerCase();
      return !query || text.includes(query);
    });
  }, [monthlyJobs, boardTab, search]);

  async function handleImportExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (selectedBranch === "ALL") return notify("เลือกสาขาก่อนนำเข้า Excel");
    await submitExcel(file, selectedBranch, true);
  }

  async function submitExcel(file: File, branch: string, preview: boolean) {
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("branch_id", branch);
      fd.append("mode", preview ? "preview" : "import");
      if (!preview) fd.append("selected_rows", JSON.stringify(selectedImport));

      const res = await fetch("/api/jobs/import", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "นำเข้าไฟล์ Excel ไม่สำเร็จ");
        return;
      }
      if (preview) {
        setSelectedImport([]);
        setImportPreview({ file, branch, total: data.totalRows, rows: data.preview });
        return;
      }
      setImportPreview(null);
      notify(
        `นำเข้าสำเร็จ: เพิ่มรถใหม่ ${data.insertedRows} คัน, อัปเดต ${data.updatedRows} คัน`
      );
      loadJobs();
    } catch {
      notify("เกิดข้อผิดพลาดขณะอัปโหลดไฟล์ Excel");
    } finally {
      setImporting(false);
    }
  }

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_job",
        branch_id:
          selectedBranch !== "ALL" ? selectedBranch : user.branch_id || 1,
        ...createForm,
      }),
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "เปิดใบงานรถไม่สำเร็จ");

    notify(`เปิดใบงานรถทะเบียน ${createForm.license_plate} เรียบร้อย`);
    setShowCreateModal(false);
    setCreateForm({
      erp_job_id: "",
      license_plate: "",
      brand: "",
      model: "",
      color: "",
      sa_name: "",
      check_in_date: today,
      target_finish_date: "",
      main_parts: "",
      remarks: "",
    });
    loadJobs();
  }

  function handleAddPartRow() {
    if (!editingJob || !newPartName.trim()) return;
    const added: JobPartItem = {
      station_code: workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0],
      part_category: newPartCat,
      part_name: newPartName.trim(),
      qty: 1,
      assigned_user_id: null,
      share_weight: 1,
      part_status: "completed",
      work_date: null,
    };
    setEditingJob({
      ...editingJob,
      parts: [...editingJob.parts, added],
    });
    setNewPartName("");
  }

  async function handleSaveManageJob() {
    if (!editingJob) return;
    if (editingJob.is_delivered && (!editingJob.delivered_date || editingJob.delivered_date > today)) {
      return notify("กรุณาเลือกวันที่ส่งมอบ และวันที่ต้องไม่เกินวันนี้");
    }
    setSavingManage(true);
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "manage_job",
          id: editingJob.id,
          check_in_date: editingJob.check_in_date,
          job_status: editingJob.job_status,
          target_finish_date: editingJob.target_finish_date,
          is_delivered: editingJob.is_delivered,
          actual_finish_date: editingJob.actual_finish_date,
          delivered_date: editingJob.delivered_date,
          remarks: editingJob.remarks,
          parts: editingJob.parts,
          changed_by: user.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "บันทึกการจัดการรถไม่สำเร็จ");
        return;
      }
      notify(`บันทึกข้อมูลรถ ${editingJob.license_plate} เรียบร้อย`);
      (setWorkStation(""), setEditingJob(null));
      loadJobs();
    } finally {
      setSavingManage(false);
    }
  }

  const monthNames = [
    "มกราคม",
    "กุมภาพันธ์",
    "มีนาคม",
    "เมษายน",
    "พฤษภาคม",
    "มิถุนายน",
    "กรกฎาคม",
    "สิงหาคม",
    "กันยายน",
    "ตุลาคม",
    "พฤศจิกายน",
    "ธันวาคม",
  ];
  const firstDayOfWeek = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

  return (
    <div className="space-y-6">
      {/* สลับแท็บ 1.1 ปฏิทิน / กระดานข้อมูลรถ */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 inline-flex flex-wrap gap-1.5 shadow-2xs">
          <button
            onClick={() => setSubTab("calendar")}
            className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
              subTab === "calendar"
                ? "bg-[#122546] text-white shadow-xs"
                : "text-slate-600 hover:bg-sky-50 hover:text-[#122546]"
            }`}
          >
            <CalendarDays className="w-4 h-4" />
            ปฏิทินรถ
          </button>
          <button
            onClick={() => setSubTab("board")}
            className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer ${
              subTab === "board"
                ? "bg-[#122546] text-white shadow-xs"
                : "text-slate-600 hover:bg-sky-50 hover:text-[#122546]"
            }`}
          >
            <TableProperties className="w-4 h-4" />
            กระดานข้อมูลรถ &amp; จัดการสถานี/ชิ้นส่วน
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2.5 bg-white hover:bg-sky-50 text-[#122546] border border-sky-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" /> เปิดรับรถใหม่
          </button>

          <label className="px-4 py-2.5 bg-[#2c4874] hover:bg-[#20385e] text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-xs transition cursor-pointer">
            <FileSpreadsheet className="w-4 h-4" />
            <span>
              {importing
                ? "กำลังนำเข้า..."
                : "เพิ่มไฟล์ Excel (รองรับคอลัมน์ ID)"}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls"
              disabled={importing}
              onChange={handleImportExcel}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* ========================================= */}
      {importPreview && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5" aria-label="ตัวอย่างไฟล์ Excel">
          <h3 className="font-semibold">ตรวจข้อมูลก่อนนำเข้า</h3>
          <p className="mt-1 text-sm text-slate-600">{importPreview.file.name} · {importPreview.total} แถว · เลือก {selectedImport.length} แถว</p>
          <button type="button" className="mt-2 rounded border px-2 py-1 text-sm" onClick={() => setSelectedImport(importPreview.rows.filter((r) => !r.blocked && !r.duplicate && !r.repeated).map((r) => r.index))}>เลือกใบงานใหม่ทั้งหมด</button>
          <div className="my-3 max-h-56 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead><tr><th>เลือก</th><th>เลขงาน ERP</th><th>ทะเบียน</th><th>สถานะ</th></tr></thead>
              <tbody>{importPreview.rows.map((row) => (
                <tr key={row.index} className={row.repeated || row.duplicate ? "border-t bg-red-50 text-red-900" : "border-t"}>
                  <td><input type="checkbox" aria-label={`เลือกใบงานแถว ${row.index + 1}`} checked={selectedImport.includes(row.index)}
                    disabled={importing || row.blocked} onChange={(event) => {
                      const checked = event.target.checked;
                      setSelectedImport((current) => checked
                        ? [...current.filter((i) => importPreview.rows[i].erpId !== row.erpId), row.index]
                        : current.filter((i) => i !== row.index));
                    }} /></td>
                  <td className="py-2">{row.erpId || "—"}</td><td>{row.plate || "—"}</td>
                  <td>{row.blocked ? "นำเข้าไม่ได้" : row.repeated ? (row.duplicate ? "ซ้ำในไฟล์และในระบบ · อัปเดต" : "ซ้ำในไฟล์ · เลือกหนึ่งแถว") : row.duplicate ? "มีในระบบ · อัปเดต" : "ใบงานใหม่"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={importing || selectedImport.length === 0} onClick={() => submitExcel(importPreview.file, importPreview.branch, false)}
              className="rounded-lg bg-[#122546] px-4 py-2 text-sm text-white disabled:opacity-50">ยืนยันนำเข้า</button>
            <button type="button" disabled={importing} onClick={() => setImportPreview(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm">ยกเลิก</button>
          </div>
        </section>
      )}

      {/* 1.1 ปฏิทินและกราฟแท่งรายวัน                 */}
      {/* ========================================= */}
      {subTab === "calendar" && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => {
                  if (calMonth === 0) {
                    setCalMonth(11);
                    setCalYear((y) => y - 1);
                  } else setCalMonth((m) => m - 1);
                }}
                className="p-2 rounded-xl border border-slate-200 hover:bg-sky-50 text-[#122546] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h3 className="text-lg font-bold text-slate-800 min-w-[160px] text-center">
                {monthNames[calMonth]} {calYear + 543}
              </h3>
              <button
                onClick={() => {
                  if (calMonth === 11) {
                    setCalMonth(0);
                    setCalYear((y) => y + 1);
                  } else setCalMonth((m) => m + 1);
                }}
                className="p-2 rounded-xl border border-slate-200 hover:bg-sky-50 text-[#122546] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold bg-sky-50/60 px-4 py-2 rounded-xl border border-sky-100">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3.5 rounded-xs bg-[#122546] inline-block" />
                รถเข้าซ่อม (คลิกแท่งเพื่อดูรถ)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3.5 rounded-xs bg-amber-400 inline-block" />
                เป้าซ่อมเสร็จ
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3.5 rounded-xs bg-[#2c4874] inline-block" />
                ส่งมอบแล้ว
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-7 text-center text-xs font-bold uppercase bg-[#122546] text-white py-2.5 rounded-t-xl">
                <div className="text-rose-100">อาทิตย์</div>
                <div>จันทร์</div>
                <div>อังคาร</div>
                <div>พุธ</div>
                <div>พฤหัสฯ</div>
                <div>ศุกร์</div>
                <div className="text-sky-100">เสาร์</div>
              </div>

              <div className="grid grid-cols-7 gap-px bg-slate-200 border border-slate-200 rounded-b-xl overflow-hidden">
                {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
                  <div
                    key={`empty-${idx}`}
                    className="bg-slate-50/70 min-h-[115px]"
                  />
                ))}

                {Array.from({ length: daysInMonth }).map((_, idx) => {
                  const day = idx + 1;
                  const dateStr = `${calYear}-${String(calMonth + 1).padStart(
                    2,
                    "0"
                  )}-${String(day).padStart(2, "0")}`;

                  const inList = jobs.filter((j) => j.check_in_date === dateStr);
                  const targetList = jobs.filter(
                    (j) => j.target_finish_date === dateStr
                  );
                  const outList = jobs.filter(
                    (j) => j.delivered_date === dateStr
                  );
                  const hasAny =
                    inList.length > 0 ||
                    targetList.length > 0 ||
                    outList.length > 0;

                  return (
                    <div
                      key={dateStr}
                      className={`bg-white min-h-[115px] p-2.5 flex flex-col justify-between hover:bg-sky-50/30 transition ${
                        dateStr === today
                          ? "ring-2 ring-inset ring-[#122546]"
                          : ""
                      }`}
                    >
                      <span
                        className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                          dateStr === today
                            ? "bg-[#122546] text-white"
                            : "text-slate-600"
                        }`}
                      >
                        {day}
                      </span>

                      {hasAny ? (
                        <div className="flex items-end justify-center gap-2 h-[66px] pt-2">
                          {inList.length > 0 && (
                            <button
                              onClick={() =>
                                setCalPopup({
                                  title: `รถเข้าวันที่ ${dateStr} (${inList.length} คัน)`,
                                  jobs: inList,
                                })
                              }
                              className="flex flex-col items-center cursor-pointer"
                            >
                              <span className="text-[10px] font-bold bg-[#122546] text-white px-1.5 rounded mb-1">
                                {inList.length}
                              </span>
                              <div className="w-4 h-8 bg-[#122546] rounded-t-xs" />
                            </button>
                          )}
                          {targetList.length > 0 && (
                            <button
                              onClick={() =>
                                setCalPopup({
                                  title: `เป้าซ่อมเสร็จวันที่ ${dateStr} (${targetList.length} คัน)`,
                                  jobs: targetList,
                                })
                              }
                              className="flex flex-col items-center cursor-pointer"
                            >
                              <span className="text-[10px] font-bold bg-amber-500 text-white px-1.5 rounded mb-1">
                                {targetList.length}
                              </span>
                              <div className="w-4 h-8 bg-amber-400 rounded-t-xs" />
                            </button>
                          )}
                          {outList.length > 0 && (
                            <button
                              onClick={() =>
                                setCalPopup({
                                  title: `ส่งมอบรถวันที่ ${dateStr} (${outList.length} คัน)`,
                                  jobs: outList,
                                })
                              }
                              className="flex flex-col items-center cursor-pointer"
                            >
                              <span className="text-[10px] font-bold bg-[#2c4874] text-white px-1.5 rounded mb-1">
                                {outList.length}
                              </span>
                              <div className="w-4 h-8 bg-[#2c4874] rounded-t-xs" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="text-center text-[11px] text-slate-300 py-3">
                          -
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* กระดานตารางข้อมูลรถ (3 แท็บสถานะ)      */}
      {/* ========================================= */}
      {subTab === "board" && (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
          <div className="p-4 md:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => setBoardTab("in_process")}
                className={`px-4 py-2 rounded-xl text-xs font-bold ${boardTab === "in_process" ? "bg-[#122546] text-white" : "bg-slate-50 text-slate-600"}`}>
                อยู่ในกระบวนการ ({inProcessCount})
              </button>
              <button
                onClick={() => setBoardTab("delivered")}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                  boardTab === "delivered"
                    ? "bg-[#2c4874] text-white shadow-xs"
                    : "bg-slate-50 text-slate-600 hover:bg-sky-50"
                }`}
              >
                ส่งมอบแล้ว ({deliveredCount})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                เดือน
                <input type="month" value={boardMonth} onChange={(event) => setBoardMonth(event.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2" />
              </label>
              <button type="button" onClick={() => setBoardMonth("")}
                aria-pressed={!boardMonth} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">ทุกเดือน</button>
              <span className="text-xs text-slate-600">{boardMonth ? (boardTab === "delivered" ? "นับตามวันที่ส่งมอบ" : "นับตามวันที่รถเข้า") : "แสดงทุกเดือน รวมรายการที่ไม่ระบุวันที่"}</span>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหา ทะเบียน / ERP ID / SA..."
                className="pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-[#122546] w-60"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-sky-50/70 text-[#122546] text-xs uppercase border-b border-sky-100">
                  <th className="py-3.5 px-4">จัดการรถ</th>
                  <th className="py-3.5 px-4">ERP ID</th>
                  <th className="py-3.5 px-4">ทะเบียนรถ</th>
                  <th className="py-3.5 px-4">ยี่ห้อ / รุ่น / สี</th>
                  <th className="py-3.5 px-4">SA</th>
                  <th className="py-3.5 px-4">รถเข้า / เป้าเสร็จ</th>
                  <th className="py-3.5 px-4">ชิ้นส่วนซ่อม</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJobs.map((job) => {
                  const doneCnt = job.parts.filter(
                    (p) => p.part_status === "completed"
                  ).length;
                  return (
                    <tr key={job.id} className="hover:bg-sky-50/30 transition">
                      <td className="py-3.5 px-4">
                        <button
                          onClick={() =>
                            setEditingJob(
                              JSON.parse(JSON.stringify(job)) as VehicleJob
                            )
                          }
                          className="px-3.5 py-1.5 bg-[#122546] hover:bg-sky-700 text-white rounded-xl text-xs font-semibold shadow-2xs transition cursor-pointer"
                        >
                          จัดการรถ
                        </button>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#122546]">
                        {job.erp_job_id}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                        {job.license_plate}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700">
                        {job.brand || "-"} {job.model || ""}{" "}
                        {job.color ? `(${job.color})` : ""}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-slate-600">
                        {job.sa_name || "-"}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs">
                        <div>เข้า: {job.check_in_date || "-"}</div>
                        {job.is_delivered && <div className="font-semibold text-teal-800">ส่งมอบ: {job.delivered_date || "ไม่ระบุ"}</div>}
                        <div className="text-amber-600 font-semibold">
                          เป้า: {job.target_finish_date || "-"}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-xs font-semibold text-slate-700 mb-1">
                          เสร็จ {doneCnt}/{job.parts.length} ชิ้น
                        </div>
                        <div className="flex flex-wrap gap-1 max-w-[260px]">
                          {job.parts.slice(0, 4).map((p, idx) => (
                            <span
                              key={p.id ?? idx}
                              className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                p.part_category === "main"
                                  ? "bg-sky-50 text-[#122546]"
                                  : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {p.part_name}
                            </span>
                          ))}
                          {job.parts.length > 4 && (
                            <span className="text-[11px] text-slate-400">
                              +{job.parts.length - 4}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredJobs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      ยังไม่มีข้อมูลรถในหมวดนี้ — กดปุ่ม &ldquo;เพิ่มไฟล์ Excel&rdquo; หรือ &ldquo;เปิดรับรถใหม่&rdquo; ด้านบน
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Popup รายชื่อรถเมื่อคลิกแท่งกราฟในปฏิทิน */}
      {calPopup && (
        <div
          onClick={() => setCalPopup(null)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden"
          >
            <div className="bg-[#122546] text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <ClipboardList className="w-5 h-5" />
                {calPopup.title}
              </h3>
              <button
                onClick={() => setCalPopup(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {calPopup.jobs.map((j) => (
                <div
                  key={j.id}
                  className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                >
                  <div>
                    <span className="font-mono font-bold text-[#122546] mr-2">
                      {j.license_plate}
                    </span>
                    <span className="font-semibold text-slate-800">
                      {j.brand} {j.model}
                    </span>
                    <p className="text-xs text-slate-500 mt-0.5">
                      ERP ID: {j.erp_job_id} · SA: {j.sa_name || "-"}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setCalPopup(null);
                      setEditingJob(JSON.parse(JSON.stringify(j)) as VehicleJob);
                    }}
                    className="px-3.5 py-1.5 bg-[#122546] text-white rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    จัดการรถ
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal เปิดใบงานรถใหม่แบบกรอกมือ */}
      {showCreateModal && (
        <div
          onClick={() => setShowCreateModal(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[130] flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateJob}
            className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden"
          >
            <div className="bg-[#122546] text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-bold text-base">เปิดใบงานรับรถเข้าซ่อมใหม่</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <input
                required
                placeholder="ทะเบียนรถ * เช่น ศก-556"
                value={createForm.license_plate}
                onChange={(e) =>
                  setCreateForm({
                    ...createForm,
                    license_plate: e.target.value,
                  })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
              <input
                placeholder="รหัสใบงาน ERP ID (เว้นว่างให้สร้างอัตโนมัติได้)"
                value={createForm.erp_job_id}
                onChange={(e) =>
                  setCreateForm({ ...createForm, erp_job_id: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
              <input
                placeholder="ยี่ห้อ เช่น Tesla, Honda"
                value={createForm.brand}
                onChange={(e) =>
                  setCreateForm({ ...createForm, brand: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
              <input
                placeholder="รุ่น เช่น Model Y, Civic"
                value={createForm.model}
                onChange={(e) =>
                  setCreateForm({ ...createForm, model: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
              <input
                placeholder="สีรถ"
                value={createForm.color}
                onChange={(e) =>
                  setCreateForm({ ...createForm, color: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
              <input
                placeholder="ชื่อ SA ผู้รับรถ"
                value={createForm.sa_name}
                onChange={(e) =>
                  setCreateForm({ ...createForm, sa_name: e.target.value })
                }
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  วันที่รถเข้า
                </label>
                <input
                  type="date"
                  value={createForm.check_in_date}
                  onChange={(e) =>
                    setCreateForm({
                      ...createForm,
                      check_in_date: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  วันเป้าซ่อมเสร็จ
                </label>
                <input
                  type="date"
                  value={createForm.target_finish_date}
                  onChange={(e) =>
                    setCreateForm({
                      ...createForm,
                      target_finish_date: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm outline-none"
                />
              </div>
              <input
                placeholder="ชิ้นงานหลัก (คั่นด้วยจุลภาค เช่น กันชนหน้า, ฝากระโปรงหน้า)"
                value={createForm.main_parts}
                onChange={(e) =>
                  setCreateForm({ ...createForm, main_parts: e.target.value })
                }
                className="sm:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none"
              />
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#2c4874] hover:bg-[#20385e] text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                บันทึกรถเข้าอู่
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL จัดการรถ: เลือก 12 สถานี + ผูกช่างรายชิ้นส่วน        */}
      {/* ======================================================== */}
      {editingJob && (
        <div
          onClick={() => { setWorkStation(""); setEditingJob(null); }}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[130] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="bg-[#122546] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-lg">
                  จัดการรถ: {editingJob.license_plate} ({editingJob.brand || "-"}{" "}
                  {editingJob.model || ""})
                </h3>
                <p className="text-xs text-sky-100 font-mono">
                  ERP ID: {editingJob.erp_job_id} · SA:{" "}
                  {editingJob.sa_name || "-"}
                </p>
              </div>
              <button
                onClick={() => { setWorkStation(""); setEditingJob(null); }}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 bg-slate-50 flex-1">
              {/* 1. สถานะการส่งมอบ */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h4 className="text-sm font-bold text-slate-800">
                    สถานะรถ: {editingJob.is_delivered ? "ส่งมอบแล้ว" : "อยู่ในกระบวนการ"}
                  </h4>
                  <label className="flex items-center gap-2 text-xs font-bold text-teal-700 bg-teal-50 px-3.5 py-1.5 rounded-xl border border-teal-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingJob.is_delivered}
                      onChange={(e) =>
                        setEditingJob({
                          ...editingJob,
                          is_delivered: e.target.checked,
                          delivered_date: e.target.checked ? editingJob.delivered_date || today : null,
                        })
                      }
                      className="accent-[#2c4874]"
                    />
                    ยืนยัน &ldquo;ส่งมอบรถให้ลูกค้าแล้ว&rdquo;
                  </label>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                      วันที่รถเข้า
                      <input type="date" required value={editingJob.check_in_date ?? ""}
                        onChange={(event) => setEditingJob({ ...editingJob, check_in_date: event.target.value || null })}
                        className="rounded-lg border border-slate-300 px-3 py-2" />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                      วันที่ส่งมอบ
                      <input type="date" required={editingJob.is_delivered} max={today} value={editingJob.delivered_date ?? ""}
                        onChange={(event) => setEditingJob({ ...editingJob, delivered_date: event.target.value || null })}
                        className="rounded-lg border border-slate-300 px-3 py-2" />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                      เป้าหมายเสร็จ
                      <input type="date" value={editingJob.target_finish_date ?? ""}
                        onChange={(event) => setEditingJob({ ...editingJob, target_finish_date: event.target.value || null })}
                        className="rounded-lg border border-slate-300 px-3 py-2" />
                    </label>
                  </div>
                </div>

              </div>

              {/* 2. ตารางชิ้นงานและผูกช่างผู้รับผิดชอบ */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 space-y-3">
                <div role="group" aria-label="เลือกสถานีชิ้นงาน" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {STATIONS_12.map((station, index) => {
                    const active = station === (workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0]);
                    const items = editingJob.parts.filter((part) => part.station_code === station);
                    const unassigned = items.filter((part) => !part.assigned_user_id).length;
                    const color = [
                      "border-indigo-300 bg-indigo-50 text-indigo-950", "border-sky-300 bg-sky-50 text-sky-950",
                      "border-violet-300 bg-violet-50 text-violet-950", "border-teal-300 bg-teal-50 text-teal-950",
                      "border-amber-300 bg-amber-50 text-amber-950", "border-rose-300 bg-rose-50 text-rose-950",
                      "border-emerald-300 bg-emerald-50 text-emerald-950", "border-blue-300 bg-blue-50 text-blue-950",
                      "border-fuchsia-300 bg-fuchsia-50 text-fuchsia-950", "border-orange-300 bg-orange-50 text-orange-950",
                      "border-cyan-300 bg-cyan-50 text-cyan-950", "border-lime-300 bg-lime-50 text-lime-950",
                    ][index] || "border-slate-300 bg-slate-50 text-slate-900";
                    return (
                      <button key={station} type="button" aria-pressed={active} onClick={() => setWorkStation(station)}
                        className={`min-h-14 rounded-lg border px-2 py-2 text-left text-xs ${color} ${active ? "ring-2 ring-[#122546] ring-offset-1" : ""}`}>
                        <strong className="block">{station}</strong>
                        <span className="block">{!items.length ? "○ ยังไม่ได้จัดการ" : unassigned ? `⚠ ยังไม่เลือกช่าง ${unassigned}` : `${items.length} รายการ · มีผู้รับผิดชอบ`}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-slate-600">หากไม่มีงานในสถานีนี้ ให้ข้ามได้ · ชิ้นงานใหม่ตั้งเป็น “เสร็จสิ้น” กรุณาเลือกช่างก่อนบันทึก</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-800">
                    ชิ้นงานสถานี {workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0]}
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">

                    <select aria-label="เพิ่มชิ้นของรถเข้าสถานี" value="" onChange={(event) => {
                      if (!event.target.value) return;
                      const source = editingJob.parts[Number(event.target.value)];
                      const station = workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0];
                      if (editingJob.parts.some((part) => part.station_code === station && part.part_category === source.part_category && part.part_name === source.part_name)) return;
                      setEditingJob({ ...editingJob, parts: [...editingJob.parts, { ...source, id: undefined, station_code: station, assigned_user_id: null, assigned_user_name: null, share_weight: 1, part_status: "completed", work_date: null }] });
                    }} className="rounded-lg border p-2 text-xs">
                      <option value="">เพิ่มจากชิ้นของรถคันนี้</option>
                      {editingJob.parts.map((part, index, parts) => parts.findIndex((item) => item.part_name === part.part_name && item.part_category === part.part_category) === index &&
                        !parts.some((item) => item.station_code === (workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0]) && item.part_name === part.part_name && item.part_category === part.part_category) &&
                        <option key={index} value={index}>{part.part_name} ({part.part_category === "main" ? "หลัก" : "รอง"})</option>)}
                    </select>
                    <details className="rounded-lg border bg-white p-2 text-xs">
                      <summary className="cursor-pointer font-semibold">เลือกหลายชิ้น</summary>
                      <div key={workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0]} className="mt-2 max-h-56 space-y-2 overflow-auto">
                        {editingJob.parts.map((part, index, parts) => parts.findIndex((item) => item.part_name === part.part_name && item.part_category === part.part_category) === index &&
                          !parts.some((item) => item.station_code === (workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0]) && item.part_name === part.part_name && item.part_category === part.part_category) &&
                          <label key={index} className="flex gap-2"><input type="checkbox" value={index} data-bulk-part />{part.part_name} ({part.part_category === "main" ? "หลัก" : "รอง"})</label>)}
                        <button type="button" className="rounded bg-[#122546] px-3 py-2 text-white" onClick={(event) => {
                          const panel = event.currentTarget.closest("details");
                          const checked = Array.from(panel?.querySelectorAll<HTMLInputElement>("input[data-bulk-part]:checked") ?? []);
                          if (!checked.length) return notify("กรุณาเลือกชิ้นงาน");
                          const station = workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0];
                          const additions = checked.map((input): JobPartItem => ({ ...editingJob.parts[Number(input.value)],
                            id: undefined, station_code: station, assigned_user_id: null, assigned_user_name: null, share_weight: 1, part_status: "completed", work_date: null }));
                          setEditingJob({ ...editingJob, parts: [...editingJob.parts, ...additions] });
                          if (panel) panel.open = false;
                        }}>เพิ่มพร้อมกัน</button>
                      </div>
                    </details>
                    <select
                      value={newPartCat}
                      onChange={(e) =>
                        setNewPartCat(e.target.value as "main" | "sub")
                      }
                      className="border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold bg-white"
                    >
                      <option value="main">ชิ้นหลัก</option>
                      <option value="sub">ชิ้นรอง</option>
                    </select>
                    <input
                      type="text"
                      value={newPartName}
                      onChange={(e) => setNewPartName(e.target.value)}
                      placeholder="พิมพ์ชื่อชิ้นส่วนเพิ่มเติม..."
                      className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddPartRow}
                      className="px-3.5 py-1.5 bg-[#122546] text-white rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> เพิ่มชิ้นงาน
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-sky-50/70 text-[#122546] uppercase">
                        <th className="py-2.5 px-3">ชื่อชิ้นส่วน</th>
                        <th className="py-2.5 px-3">ประเภท</th>
                        <th className="py-2.5 px-3">สถานีของชิ้นงาน</th>
                        <th className="py-2.5 px-3">ช่างผู้รับผิดชอบ</th>
                        <th className="py-2.5 px-3 text-center">สัดส่วน</th>
                        <th className="py-2.5 px-3">สถานะ</th>
                        <th className="py-2.5 px-2 text-center">ลบ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {editingJob.parts.map((part, idx) => part.station_code === (workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0]) && (
                        <tr key={part.id ?? `new-${idx}`}>
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            {part.part_name}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded-md font-bold ${
                                part.part_category === "main"
                                  ? "bg-sky-50 text-[#122546]"
                                  : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {part.part_category === "main"
                                ? "ชิ้นหลัก"
                                : "ชิ้นรอง"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {part.station_code}
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              value={part.assigned_user_id ?? ""}
                              onChange={(e) => {
                                const next = [...editingJob.parts];
                                next[idx] = {
                                  ...part,
                                  assigned_user_id: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                };
                                setEditingJob({ ...editingJob, parts: next });
                              }}
                              className="border border-slate-200 rounded-lg px-2 py-1 bg-white min-w-[155px]"
                            >
                              <option value="">-- เลือกช่าง --</option>
                              {techs.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.full_name} ({t.department})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              max="1"
                              value={part.share_weight}
                              onChange={(e) => {
                                const next = [...editingJob.parts];
                                next[idx] = {
                                  ...part,
                                  share_weight: Number(e.target.value),
                                };
                                setEditingJob({ ...editingJob, parts: next });
                              }}
                              className="w-16 border border-slate-200 rounded-lg px-2 py-1 text-center"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              value={part.part_status}
                              onChange={(e) => {
                                const next = [...editingJob.parts];
                                next[idx] = {
                                  ...part,
                                  part_status: e.target.value as PartStatus,
                                };
                                setEditingJob({ ...editingJob, parts: next });
                              }}
                              className="border border-slate-200 rounded-lg px-2 py-1 bg-white font-semibold"
                            >
                              <option value="pending">รอทำ</option>
                              <option value="in_progress">กำลังทำ</option>
                              <option value="rework">งานแก้ (Rework)</option>
                              <option value="completed">เสร็จสิ้น</option>
                            </select>
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            <button type="button" className="rounded border px-2 py-1" onClick={() => setEditingJob({ ...editingJob, parts: [...editingJob.parts, { ...part, id: undefined, assigned_user_id: null, assigned_user_name: null, part_status: "completed", work_date: null }] })}>เพิ่มช่าง</button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = editingJob.parts.filter(
                                  (_, i) => i !== idx
                                );
                                setEditingJob({ ...editingJob, parts: next });
                              }}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {!editingJob.parts.some((part) => part.station_code === (workStation || editingJob.parts.find((part) => STATIONS_12.includes(part.station_code))?.station_code || STATIONS_12[0])) && (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-6 text-center text-slate-400"
                          >
                            ยังไม่มีรายการชิ้นส่วน พิมพ์เพิ่มด้านบนได้เลย
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="bg-white border-t border-slate-200 px-6 py-4 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => { setWorkStation(""); setEditingJob(null); }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={savingManage}
                onClick={handleSaveManageJob}
                className="px-6 py-2 bg-[#2c4874] hover:bg-[#20385e] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
              >
                {savingManage ? "กำลังบันทึก..." : "บันทึกการจัดการรถ"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}