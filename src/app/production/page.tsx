"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Branch = { id: number; branch_name: string };
type Station = { id: number; station_code: string; station_name: string; sort_order: number };
type Employee = { id: number; full_name: string; department: string | null; branch_id: number | null };
type Job = { id: number; job_no: string; license_plate: string; brand: string | null; model: string | null; check_in_date: string | null; target_date: string | null; branch_id: number; branch_name: string };
type Part = { id: number; repair_job_id: number; part_name: string; part_category: string; qty: number; part_status: string };
type Task = { id: number; repair_job_id: number; job_part_item_id: number; station_id: number; station_name: string; station_code: string; visit_no: number; status: string; note: string | null; completed_at: string | null; assignments: { employee_id: number; name: string; share_percent: number }[] };
type Payload = { branches: Branch[]; stations: Station[]; employees: Employee[]; jobs: Job[]; parts: Part[]; tasks: Task[]; selectedBranchId: number | null };
const input = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const statusLabel: Record<string, string> = { QUEUED: "รอทำ", IN_PROGRESS: "กำลังทำ", BLOCKED: "ติดขัด", DONE: "เสร็จแล้ว", REWORK: "แก้งาน", CANCELLED: "ยกเลิก" };

export default function ProductionWorkPage() {
  const [data, setData] = useState<Payload>({ branches: [], stations: [], employees: [], jobs: [], parts: [], tasks: [], selectedBranchId: null });
  const [branch, setBranch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [monthRows, setMonthRows] = useState<any[]>([]);
  const [performancePeriod, setPerformancePeriod] = useState<"day" | "month">("month");

  const refresh = useCallback(async (branchId: string) => {
    setLoading(true);
    const query = branchId ? "?branch_id=" + encodeURIComponent(branchId) : "";
    const response = await fetch("/api/production-work" + query, { cache: "no-store" });
    const body = await response.json();
    if (response.ok) {
      setData(body);
      if (!branchId && body.branches?.length) { const next = String(body.selectedBranchId || body.branches[0].id); setBranch(next); const scoped = await fetch("/api/production-work?branch_id=" + next, { cache: "no-store" }); const scopedData = await scoped.json(); if (scoped.ok) setData(scopedData); else setError(scopedData.error || "โหลดข้อมูลสาขาไม่สำเร็จ"); }
    } else setError(body.error || "โหลดข้อมูลไม่สำเร็จ");
    setLoading(false);
  }, []);

  useEffect(() => { void refresh(""); }, [refresh]);

  useEffect(() => {
    if (!branch) return;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const from = performancePeriod === "day" ? today : today.slice(0, 7) + "-01";
    fetch("/api/analytics?period=" + performancePeriod + "&from=" + from + "&to=" + today + "&branch_id=" + branch, { cache: "no-store" })
      .then(r => r.ok ? r.json() : null).then(v => setMonthRows(v?.employees || [])).catch(() => setMonthRows([]));
  }, [branch, performancePeriod]);

  const jobParts = useMemo(() => {
    const map = new Map<number, Part[]>();
    for (const part of data.parts) map.set(part.repair_job_id, [...(map.get(part.repair_job_id) || []), part]);
    return map;
  }, [data.parts]);
  const taskFor = (partId: number, stationId: number) => data.tasks.filter(t => t.job_part_item_id === partId && t.station_id === stationId).sort((a, b) => b.visit_no - a.visit_no)[0];

  async function mutate(payload: Record<string, unknown>) {
    setSaving(true); setError(""); setNotice("");
    const response = await fetch("/api/production-work", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const body = await response.json();
    if (!response.ok) setError(body.error || "บันทึกไม่สำเร็จ");
    else { setNotice("บันทึกแล้ว"); await refresh(branch); }
    setSaving(false);
  }

  async function importFile(event: React.FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    if (!file || !branch) { setError("เลือกสาขาและไฟล์ Excel ก่อนนำเข้า"); return; }
    setSaving(true);
    const form = new FormData(); form.set("file", file); form.set("branch_id", branch);
    const response = await fetch("/api/jobs/import", { method: "POST", body: form });
    const body = await response.json();
    if (!response.ok) setError([body.error, ...(body.details || [])].filter(Boolean).join(" · "));
    else { setNotice(`นำเข้าแล้ว ${body.insertedRows} คันใหม่, ปรับปรุง ${body.updatedRows} คัน`); setFile(null); await refresh(branch); }
    setSaving(false);
  }

  async function transition(action: string, task: Task) {
    let note = "";
    if (action === "block") { note = window.prompt("ระบุสาเหตุที่งานติดขัด") || ""; if (!note.trim()) return; }
    await mutate({ action, task_id: task.id, note });
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 sm:px-8">
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><a href="/" className="text-sm text-blue-700 hover:underline">← หน้าหลัก</a><h1 className="mt-2 text-2xl font-bold">งานช่างรายชิ้น</h1><p className="mt-1 text-sm text-slate-600">นำเข้ารถจากไฟล์เว็บหลัก แล้วระบุช่างผู้รับผิดชอบแยกตามชิ้นส่วนและขั้นตอนซ่อม</p></div>
        <label className="text-sm">สาขา<select className={input + " ml-2 min-w-44"} value={branch} onChange={e => { setBranch(e.target.value); void refresh(e.target.value); }}>{data.branches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}</select></label>
      </header>

      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <section className="rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="font-semibold">นำเข้ารถจากไฟล์เว็บหลัก</h2>
        <p className="mt-1 text-sm text-slate-600">เลือกไฟล์ Excel ที่มี worksheet <code>Selected_Repair_Jobs</code> ระบบอ่านคอลัมน์ทะเบียนรถ วันที่รถเข้า เป้าเสร็จ ยี่ห้อ รุ่น ชิ้นหลัก และชิ้นรอง</p>
        <form onSubmit={importFile} className="mt-3 flex flex-wrap items-center gap-3">
          <input className="max-w-full text-sm" type="file" accept=".xlsx,.xls,.csv" onChange={e => setFile(e.target.files?.[0] || null)} />
          <button disabled={saving || !file || !branch} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">นำเข้าไฟล์</button>
        </form>
      </section>

      <section className="rounded-xl border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="font-semibold">ผลงานช่าง{performancePeriod === "day" ? "วันนี้" : "เดือนนี้"}</h2><p className="text-xs text-slate-500">นับรถแบบไม่ซ้ำ และนับเครดิตจำนวนชิ้นตามสัดส่วนผู้รับผิดชอบที่ปิดงาน</p></div><div className="flex items-center gap-2"><button type="button" onClick={() => setPerformancePeriod("day")} className={performancePeriod === "day" ? "rounded-lg bg-blue-700 px-3 py-2 text-sm text-white" : "rounded-lg border bg-white px-3 py-2 text-sm"}>วันนี้</button><button type="button" onClick={() => setPerformancePeriod("month")} className={performancePeriod === "month" ? "rounded-lg bg-blue-700 px-3 py-2 text-sm text-white" : "rounded-lg border bg-white px-3 py-2 text-sm"}>เดือนนี้</button><span className="text-sm text-slate-600">{performancePeriod === "day" ? new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" }).format(new Date()) : new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date())}</span></div></div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{monthRows.map((person: any) => <div key={person.employee_id} className="rounded-lg bg-slate-50 p-3"><b>{person.full_name}</b><p className="text-sm">ร่วมซ่อม {Number(person.cars_contributed)} คัน</p><p className="text-sm">ผลงาน {Number(person.completed_piece_credit).toLocaleString("th-TH")} ชิ้น</p></div>)}{!monthRows.length && <p className="text-sm text-slate-500">ยังไม่มีผลงานปิดในช่วงนี้</p>}</div>
      </section>

      {loading ? <p className="rounded-xl border bg-white p-8 text-center">กำลังโหลด…</p> : <section className="space-y-3">
        <h2 className="font-semibold">รถในสาขา ({data.jobs.length})</h2>
        {!data.jobs.length && <div className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500">ไม่มีรถค้างซ่อมในสาขานี้</div>}
        {data.jobs.map(job => <article key={job.id} className="rounded-xl border bg-white p-4 shadow-sm">
          <header className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold">{job.license_plate}</h3><p className="text-sm text-slate-600">{job.job_no} · {[job.brand, job.model].filter(Boolean).join(" ")} · {job.branch_name}</p></div><div className="text-right text-xs text-slate-500">รับรถ {job.check_in_date || "—"}<br/>กำหนดเสร็จ {job.target_date || "—"}</div></header>
          <div className="mt-3 space-y-3">{(jobParts.get(Number(job.id)) || []).map(part => <div key={part.id} className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><b>{part.part_name} × {part.qty}</b><span className="text-xs text-slate-500">{part.part_category === "main" ? "ชิ้นหลัก" : "ชิ้นรอง"}</span></div>
            <div className="mt-2 grid gap-2">
              {data.stations.map(station => { const task = taskFor(Number(part.id), Number(station.id)); return <div key={station.id} className="flex flex-wrap items-center gap-2 rounded-md bg-slate-50 p-2">
                <span className="min-w-24 text-sm font-medium">{station.station_name}</span>
                {task ? <><span className="rounded-full bg-white px-2 py-1 text-xs">{statusLabel[task.status] || task.status}</span><span className="min-w-32 text-xs text-slate-600">{task.assignments.map(a => a.name + " " + a.share_percent + "%").join(", ") || "ยังไม่ระบุช่าง"}</span>
                  {task.note && <span className="text-xs text-amber-700">{task.note}</span>}
                  {["QUEUED", "REWORK"].includes(task.status) && <button disabled={saving} onClick={() => void transition("start", task)} className="rounded bg-blue-700 px-2 py-1 text-xs text-white disabled:opacity-40">เริ่มงาน</button>}
                  {["QUEUED", "IN_PROGRESS", "REWORK"].includes(task.status) && <button disabled={saving} onClick={() => void transition("complete", task)} className="rounded bg-emerald-700 px-2 py-1 text-xs text-white disabled:opacity-40">เสร็จแล้ว</button>}
                  {task.status === "IN_PROGRESS" && <button disabled={saving} onClick={() => void transition("block", task)} className="rounded bg-amber-600 px-2 py-1 text-xs text-white disabled:opacity-40">ติดขัด</button>}
                </> : <span className="text-xs text-slate-500">ยังไม่มีงานในขั้นตอนนี้</span>}
                <details className="ml-auto"><summary className="cursor-pointer text-xs text-blue-700">{task ? "เปลี่ยนผู้รับผิดชอบ" : "กำหนดช่าง"}</summary><div className="mt-2 flex flex-wrap gap-2">
                  <select id={`stage-${part.id}-${station.id}`} className={input}><option value="">เลือกช่าง</option>{data.employees.map(employee => <option key={employee.id} value={employee.id}>{employee.full_name}{employee.department ? " · " + employee.department : ""}</option>)}</select>
                  <button disabled={saving} onClick={() => { const element = document.getElementById(`stage-${part.id}-${station.id}`) as HTMLSelectElement; if (!element?.value) { setError("เลือกพนักงานก่อนมอบหมาย"); return; } void mutate({ action: "assign", job_id: job.id, part_id: part.id, station_id: station.id, employee_id: Number(element.value) }); }} className="rounded bg-slate-800 px-3 py-2 text-xs text-white disabled:opacity-40">บันทึกผู้รับผิดชอบ</button>
                </div></details>
              </div>; })}
            </div>
          </div>)}</div>
        </article>)}
      </section>}
    </div>
  </main>;
}
