"use client";

import React, { useEffect, useState } from "react";

interface StationItem {
  id: number;
  station_code: string;
  station_name: string;
  sort_order: number;
}

interface TechItem {
  id: number;
  employee_code: string;
  full_name: string;
  department: string;
  role: string;
  today_status: string | null;
}

interface AssigneeItem {
  id: number;
  user_id: number;
  full_name: string;
  department: string;
  share_percent: number;
}

interface PartStepItem {
  id: number;
  station_id: number;
  station_code: string;
  station_name: string;
  sort_order: number;
  step_status: "pending" | "in_progress" | "done" | "rework";
  rework_count: number;
  assignees: AssigneeItem[];
}

interface JobPartItem {
  id: number;
  part_category: string;
  part_name: string;
  qty: number;
  steps: PartStepItem[];
}

interface JobItem {
  id: number;
  erp_job_id: string | null;
  job_no: string;
  license_plate: string;
  customer_name: string | null;
  brand: string | null;
  model: string | null;
  color: string | null;
  station_progress: string;
  job_status: string;
  parts: JobPartItem[];
}

interface TechSummaryItem {
  user_id: number;
  employee_code: string;
  full_name: string;
  department: string;
  today_status: string | null;
  active_steps: number;
  completed_units: number;
  rework_count: number;
  estimated_commission: number;
  details: Array<{
    step_id: number;
    license_plate: string;
    job_no: string;
    part_name: string;
    station_name: string;
    share_percent: number;
    weighted_units: number;
    step_status: string;
  }>;
}

export default function StationBoard() {
  const [stations, setStations] = useState<StationItem[]>([]);
  const [technicians, setTechnicians] = useState<TechItem[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [techSummary, setTechSummary] = useState<TechSummaryItem[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<number | null>(null);
  const [expandedTechId, setExpandedTechId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");

  // ฟอร์มเปิดใบงานรถ + คัดกรอง ERP ID ซ้ำ
  const [erpJobId, setErpJobId] = useState("");
  const [licensePlate, setLicensePlate] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [brandModel, setBrandModel] = useState("");
  const [partsCsv, setPartsCsv] = useState("กันชนหน้า, ฝากระโปรงหน้า, ประตูหน้าซ้าย");

  // ฟอร์มเพิ่มชิ้นงานรายชิ้น
  const [newPartName, setNewPartName] = useState("");

  // โหมดแบ่ง 2 ช่างต่อสถานี (เก็บตาม step_id)
  const [splitEditStepId, setSplitEditStepId] = useState<number | null>(null);
  const [splitTech1, setSplitTech1] = useState("");
  const [splitPct1, setSplitPct1] = useState("50");
  const [splitTech2, setSplitTech2] = useState("");
  const [splitPct2, setSplitPct2] = useState("50");

  async function loadBoard() {
    const res = await fetch("/api/station-board", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setStations(data.stations || []);
    setTechnicians(data.technicians || []);
    setJobs(data.jobs || []);
    setTechSummary(data.techSummary || []);

    if (data.jobs?.length > 0) {
      const currentJob =
        data.jobs.find((j: JobItem) => j.id === selectedJobId) || data.jobs[0];
      setSelectedJobId(currentJob.id);
      if (currentJob.parts?.length > 0) {
        const currentPart =
          currentJob.parts.find((p: JobPartItem) => p.id === selectedPartId) ||
          currentJob.parts[0];
        setSelectedPartId(currentPart.id);
      } else {
        setSelectedPartId(null);
      }
    }
  }

  useEffect(() => {
    loadBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeJob = jobs.find((j) => j.id === selectedJobId) || null;
  const activePart = activeJob?.parts.find((p) => p.id === selectedPartId) || null;
  const selectedStationIds = new Set((activePart?.steps || []).map((s) => s.station_id));

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    setNotice("");
    const [brand, ...restModel] = brandModel.trim().split(" ");
    const res = await fetch("/api/station-board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_job",
        erp_job_id: erpJobId,
        license_plate: licensePlate,
        customer_name: customerName,
        brand: brand || "",
        model: restModel.join(" "),
        parts_csv: partsCsv,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "บันทึกใบงานไม่สำเร็จ");
      return;
    }
    setNotice(
      data.is_duplicate_updated
        ? `พบเลขงาน ERP ซ้ำ (${erpJobId}) — อัปเดตข้อมูลรถโดยไม่ทับสถานีและผู้รับผิดชอบเดิมแล้ว`
        : "เปิดใบงานและแยกชิ้นงานเรียบร้อย"
    );
    setErpJobId("");
    setLicensePlate("");
    setCustomerName("");
    setSelectedJobId(data.job_id);
    await loadBoard();
  }

  async function handleAddPart(e: React.FormEvent) {
    e.preventDefault();
    if (!activeJob || !newPartName.trim()) return;
    setNotice("");
    const res = await fetch("/api/station-board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_part",
        repair_job_id: activeJob.id,
        part_name: newPartName.trim(),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewPartName("");
      setSelectedPartId(data.part.id);
      await loadBoard();
    } else {
      setNotice(data.error || "เพิ่มชิ้นงานไม่สำเร็จ");
    }
  }

  async function savePartStations(nextStationIds: number[], copyToAll = false) {
    if (!activePart) return;
    setNotice("");
    const res = await fetch("/api/station-board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_part_stations",
        part_id: activePart.id,
        station_ids: nextStationIds,
        copy_to_all_parts: copyToAll,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "บันทึกสถานีไม่สำเร็จ");
      return;
    }
    if (copyToAll) {
      setNotice(`คัดลอกเส้นทางสถานีไปให้ทุกชิ้นในคัน ${activeJob?.license_plate} เรียบร้อย`);
    }
    await loadBoard();
  }

  function toggleSingleStation(stationId: number) {
    const next = new Set(selectedStationIds);
    if (next.has(stationId)) {
      next.delete(stationId);
    } else {
      next.add(stationId);
    }
    savePartStations(Array.from(next));
  }

  function applyPresetCodes(codes: string[]) {
    const ids = stations
      .filter((s) => codes.includes(s.station_code))
      .map((s) => s.id);
    savePartStations(ids);
  }

  async function handleAssignSingleTech(stepId: number, userIdStr: string) {
    setNotice("");
    const assignees = userIdStr
      ? [{ user_id: Number(userIdStr), share_percent: 100 }]
      : [];
    const res = await fetch("/api/station-board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_step_assignees",
        step_id: stepId,
        assignees,
      }),
    });
    const data = await res.json();
    if (!res.ok) setNotice(data.error || "เลือกผู้รับผิดชอบไม่สำเร็จ");
    await loadBoard();
  }

  async function handleSaveSplitAssignees(stepId: number) {
    setNotice("");
    const list: Array<{ user_id: number; share_percent: number }> = [];
    if (splitTech1) list.push({ user_id: Number(splitTech1), share_percent: Number(splitPct1) });
    if (splitTech2) list.push({ user_id: Number(splitTech2), share_percent: Number(splitPct2) });

    const res = await fetch("/api/station-board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_step_assignees",
        step_id: stepId,
        assignees: list,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || "แบ่งสัดส่วนไม่สำเร็จ");
      return;
    }
    setSplitEditStepId(null);
    await loadBoard();
  }

  async function handleStatusChange(
    stepId: number,
    status: "pending" | "in_progress" | "done" | "rework"
  ) {
    setNotice("");
    const res = await fetch("/api/station-board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_step_status",
        step_id: stepId,
        step_status: status,
      }),
    });
    const data = await res.json();
    if (!res.ok) setNotice(data.error || "อัปเดตสถานะไม่สำเร็จ");
    await loadBoard();
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-2.5 rounded-xl text-sm">
          {notice}
        </div>
      )}

      {/* เปิดใบงานรถ / เช็กเลข ERP กันซ้ำ */}
      <form
        onSubmit={handleCreateJob}
        className="bg-white p-4 md:p-5 rounded-xl shadow-sm border border-slate-200 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-800">
            รับรถเข้ากระดาน / อัปเดตตามเลขงาน ERP (ไม่ทับงานเดิม)
          </h2>
        </div>
        <div className="grid md:grid-cols-5 gap-2.5">
          <input
            placeholder="เลขงาน ERP (เช่น ERP-1001)"
            value={erpJobId}
            onChange={(e) => setErpJobId(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="ทะเบียนรถ * (เช่น ศก556)"
            value={licensePlate}
            onChange={(e) => setLicensePlate(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <input
            placeholder="ชื่อลูกค้า"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <input
            placeholder="ยี่ห้อ รุ่น (เช่น Tesla Model 3)"
            value={brandModel}
            onChange={(e) => setBrandModel(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <button className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg px-4 py-2 text-sm font-medium">
            + บันทึกรถ & ชิ้นงาน
          </button>
        </div>
        <input
          placeholder="รายการชิ้นงานคั่นด้วยลูกน้ำ (เช่น กันชนหน้า, ฝากระโปรงหน้า, ประตูหน้าขวา)"
          value={partsCsv}
          onChange={(e) => setPartsCsv(e.target.value)}
          className="w-full border rounded-lg px-3 py-2 text-sm"
        />
      </form>

      {/* เลือกรถและชิ้นงาน */}
      <section className="grid lg:grid-cols-12 gap-6">
        {/* ซ้าย: รายการรถ + รายการชิ้นงานในรถคันนั้น */}
        <div className="lg:col-span-4 bg-white p-4 rounded-xl shadow-sm border border-slate-200 space-y-4">
          <div>
            <h3 className="font-bold text-slate-800 mb-2">1) เลือกรถในคิวซ่อม</h3>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {jobs.length === 0 && (
                <p className="text-xs text-slate-400">ยังไม่มีใบงานรถ กรุณาเพิ่มด้านบน</p>
              )}
              {jobs.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => {
                    setSelectedJobId(j.id);
                    setSelectedPartId(j.parts[0]?.id ?? null);
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition ${
                    j.id === activeJob?.id
                      ? "border-emerald-600 bg-emerald-50/60"
                      : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-900">{j.license_plate}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {j.erp_job_id || j.job_no}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {[j.brand, j.model, j.customer_name].filter(Boolean).join(" · ") || "ไม่ระบุรุ่น"}
                  </div>
                  <div className="text-xs font-medium text-emerald-700 mt-1">
                    {j.station_progress} ({j.parts.length} ชิ้น)
                  </div>
                </button>
              ))}
            </div>
          </div>

          {activeJob && (
            <div className="border-t pt-4 space-y-2.5">
              <h3 className="font-bold text-slate-800">
                ชิ้นงานของคัน {activeJob.license_plate}
              </h3>
              <div className="space-y-1.5">
                {activeJob.parts.map((p) => {
                  const doneCount = p.steps.filter((s) => s.step_status === "done").length;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPartId(p.id)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm border ${
                        p.id === activePart?.id
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <span>{p.part_name}</span>
                      <span className="text-xs opacity-80">
                        {p.steps.length > 0 ? `${doneCount}/${p.steps.length} สถานี` : "ยังไม่เลือกสถานี"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleAddPart} className="flex gap-2 pt-1">
                <input
                  placeholder="เพิ่มชิ้นงาน เช่น กันชนหลัง"
                  value={newPartName}
                  onChange={(e) => setNewPartName(e.target.value)}
                  className="border rounded-lg px-2.5 py-1.5 text-sm flex-1"
                />
                <button className="bg-slate-800 text-white px-3 py-1.5 rounded-lg text-xs">
                  + เพิ่มชิ้น
                </button>
              </form>
            </div>
          )}
        </div>

        {/* ขวา: ขั้นที่ 1 เลือกสถานีของชิ้นงาน + ขั้นที่ 2 เลือกผู้รับผิดชอบแต่ละสถานี */}
        <div className="lg:col-span-8 space-y-5">
          {!activePart ? (
            <div className="bg-white p-8 rounded-xl border border-slate-200 text-center text-slate-500 text-sm">
              เลือกรถและชิ้นงานทางด้านซ้ายเพื่อกำหนดสถานีและผู้รับผิดชอบ
            </div>
          ) : (
            <>
              {/* ขั้นที่ 1: เลือกสถานีของชิ้นนี้ */}
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                      ขั้นที่ 1
                    </span>
                    <h3 className="font-bold text-slate-800 mt-1">
                      เลือกสถานีที่ชิ้น &ldquo;{activePart.part_name}&rdquo; ต้องเข้าทำ
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyPresetCodes(["01", "02", "03", "04", "05", "06", "07"])}
                      className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-lg"
                    >
                      Preset: เคาะ+สีครบชุด (01–07)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPresetCodes(["03", "04", "05", "06", "07"])}
                      className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-lg"
                    >
                      Preset: ทำสีชิ้นใหม่ (03–07)
                    </button>
                    <button
                      type="button"
                      onClick={() => savePartStations(Array.from(selectedStationIds), true)}
                      className="text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-medium px-2.5 py-1.5 rounded-lg"
                    >
                      คัดลอกสถานีชุดนี้ไปทุกชิ้นในคันนี้
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pt-1">
                  {stations.map((st) => {
                    const checked = selectedStationIds.has(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => toggleSingleStation(st.id)}
                        className={`px-3 py-2 rounded-lg text-xs font-medium border text-left transition ${
                          checked
                            ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                            : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {checked ? "✓ " : "+ "}
                        {st.station_name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* ขั้นที่ 2: เลือกผู้รับผิดชอบและอัปเดตสถานะในแต่ละสถานี */}
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 space-y-3">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-sky-700 bg-sky-50 px-2 py-0.5 rounded">
                    ขั้นที่ 2
                  </span>
                  <h3 className="font-bold text-slate-800 mt-1">
                    เลือกช่างผู้รับผิดชอบแต่ละสถานี — ชิ้น &ldquo;{activePart.part_name}&rdquo;
                  </h3>
                </div>

                {activePart.steps.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4">
                    ยังไม่ได้เลือกสถานีในขั้นที่ 1 กรุณากดเลือกสถานีด้านบนก่อนครับ
                  </p>
                ) : (
                  <div className="space-y-3">
                    {activePart.steps.map((step) => {
                      const primaryAssignee =
                        step.assignees.length === 1 ? String(step.assignees[0].user_id) : "";
                      const isMulti = step.assignees.length > 1;

                      return (
                        <div
                          key={step.id}
                          className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-800 text-sm">
                                {step.station_name}
                              </span>
                              {step.rework_count > 0 && (
                                <span className="text-xs bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full">
                                  แก้แล้ว {step.rework_count} ครั้ง
                                </span>
                              )}
                            </div>

                            {/* ปุ่มสถานะสถานี */}
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  ["pending", "รอทำ"],
                                  ["in_progress", "กำลังทำ"],
                                  ["done", "เสร็จสิ้น (นับยอด)"],
                                  ["rework", "ส่งแก้"],
                                ] as const
                              ).map(([code, label]) => (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => handleStatusChange(step.id, code)}
                                  className={`px-2.5 py-1 rounded text-xs font-medium ${
                                    step.step_status === code
                                      ? code === "done"
                                        ? "bg-emerald-600 text-white"
                                        : code === "rework"
                                        ? "bg-rose-600 text-white"
                                        : code === "in_progress"
                                        ? "bg-amber-500 text-white"
                                        : "bg-slate-700 text-white"
                                      : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* เลือกช่างคนเดียว 100% หรือกดแบ่ง 2 คน */}
                          <div className="flex flex-wrap items-center gap-2">
                            {!isMulti ? (
                              <select
                                value={primaryAssignee}
                                onChange={(e) => handleAssignSingleTech(step.id, e.target.value)}
                                className="border bg-white rounded-lg px-3 py-1.5 text-sm flex-1 min-w-[220px]"
                              >
                                <option value="">-- เลือกช่างผู้รับผิดชอบ (100%) --</option>
                                {technicians.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.today_status === "present" ? "🟢 " : "⚪ "}
                                    {t.full_name} ({t.department})
                                    {t.today_status === "present" ? " - มาทำงาน" : ""}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <div className="flex flex-wrap gap-1.5 flex-1">
                                {step.assignees.map((a) => (
                                  <span
                                    key={a.id}
                                    className="text-xs bg-indigo-50 border border-indigo-200 text-indigo-900 px-2.5 py-1 rounded-lg"
                                  >
                                    {a.full_name} ({a.share_percent}%)
                                  </span>
                                ))}
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                if (splitEditStepId === step.id) {
                                  setSplitEditStepId(null);
                                } else {
                                  setSplitEditStepId(step.id);
                                  setSplitTech1(
                                    step.assignees[0] ? String(step.assignees[0].user_id) : ""
                                  );
                                  setSplitPct1(
                                    step.assignees[0] ? String(step.assignees[0].share_percent) : "50"
                                  );
                                  setSplitTech2(
                                    step.assignees[1] ? String(step.assignees[1].user_id) : ""
                                  );
                                  setSplitPct2(
                                    step.assignees[1] ? String(step.assignees[1].share_percent) : "50"
                                  );
                                }
                              }}
                              className="text-xs text-indigo-700 hover:underline px-2 py-1"
                            >
                              {splitEditStepId === step.id ? "ปิดโหมดหารสัดส่วน" : "หาร 2 คน (%)"}
                            </button>
                          </div>

                          {splitEditStepId === step.id && (
                            <div className="bg-white p-3 rounded-lg border border-indigo-100 grid sm:grid-cols-5 gap-2 items-center">
                              <select
                                value={splitTech1}
                                onChange={(e) => setSplitTech1(e.target.value)}
                                className="border rounded px-2 py-1.5 text-xs sm:col-span-2"
                              >
                                <option value="">-- ช่างคนที่ 1 --</option>
                                {technicians.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.full_name} ({t.department})
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={splitPct1}
                                onChange={(e) => setSplitPct1(e.target.value)}
                                className="border rounded px-2 py-1.5 text-xs"
                                placeholder="% คนที่ 1"
                              />
                              <select
                                value={splitTech2}
                                onChange={(e) => setSplitTech2(e.target.value)}
                                className="border rounded px-2 py-1.5 text-xs"
                              >
                                <option value="">-- ช่างคนที่ 2 --</option>
                                {technicians.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.full_name} ({t.department})
                                  </option>
                                ))}
                              </select>
                              <div className="flex gap-1">
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  value={splitPct2}
                                  onChange={(e) => setSplitPct2(e.target.value)}
                                  className="border rounded px-2 py-1.5 text-xs w-16"
                                  placeholder="%"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveSplitAssignees(step.id)}
                                  className="bg-indigo-600 text-white px-2.5 py-1.5 rounded text-xs"
                                >
                                  บันทึก
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* ขั้นที่ 3: ตารางสรุปยอดรวมผู้รับผิดชอบ (KPI / จำนวนชิ้นตามสัดส่วน) */}
      <section className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 space-y-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-purple-700 bg-purple-50 px-2 py-0.5 rounded">
            ขั้นที่ 3
          </span>
          <h2 className="font-bold text-slate-800 mt-1">
            สรุปยอดรวมผู้รับผิดชอบรายคน (นับเฉพาะสถานีที่เสร็จสิ้น · คิดตามสัดส่วนจริง)
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b text-slate-500">
                <th className="py-2.5">รหัส / ชื่อผู้รับผิดชอบ</th>
                <th>แผนก</th>
                <th>สถานะวันนี้</th>
                <th>ค้างในมือ (จุดสถานี)</th>
                <th>ยอดทำเสร็จสะสม (ชิ้นสถานี)</th>
                <th>งานแก้สะสม</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              {techSummary.map((row) => (
                <React.Fragment key={row.user_id}>
                  <tr className="border-b hover:bg-slate-50">
                    <td className="py-2.5 font-medium text-slate-900">
                      {row.employee_code} — {row.full_name}
                    </td>
                    <td>{row.department}</td>
                    <td>
                      {row.today_status === "present" ? (
                        <span className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">
                          มาทำงาน
                        </span>
                      ) : (
                        <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                          {row.today_status || "ยังไม่เช็กอิน"}
                        </span>
                      )}
                    </td>
                    <td>{row.active_steps}</td>
                    <td className="font-bold text-emerald-700">{row.completed_units} ชิ้น</td>
                    <td>{row.rework_count}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTechId(expandedTechId === row.user_id ? null : row.user_id)
                        }
                        className="text-xs text-sky-700 hover:underline"
                      >
                        {expandedTechId === row.user_id
                          ? "ซ่อนรายการ"
                          : `ดูไส้ใน (${row.details.length})`}
                      </button>
                    </td>
                  </tr>
                  {expandedTechId === row.user_id && (
                    <tr className="bg-slate-50 border-b">
                      <td colSpan={7} className="p-3">
                        {row.details.length === 0 ? (
                          <span className="text-xs text-slate-400">ยังไม่มีรายการชิ้นงานที่ผูกไว้</span>
                        ) : (
                          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-2">
                            {row.details.map((d) => (
                              <div
                                key={`${d.step_id}-${row.user_id}`}
                                className="bg-white p-2.5 rounded border text-xs space-y-0.5"
                              >
                                <div className="font-bold text-slate-800">
                                  {d.license_plate} ({d.job_no})
                                </div>
                                <div>
                                  ชิ้น: <strong>{d.part_name}</strong> → {d.station_name}
                                </div>
                                <div className="text-slate-500">
                                  สัดส่วน {d.share_percent}% ({d.weighted_units} ชิ้น) · สถานะ:{" "}
                                  <strong>{d.step_status}</strong>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}