"use client";

import { useEffect, useState } from "react";
import { getBangkokDate } from "@/lib/helpers";

type Work = { id: number; job_id: number; qty: number; date: string; license_plate: string; part_name: string; station: string; weight: number; status: string };
type Staff = { id: number; full_name: string; department: string; branch_name: string; history: Work[] };

const button = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";

export default function TechnicianReport({ branch }: { branch: string }) {
  const today = getBangkokDate();
  const [start, setStart] = useState(today.slice(0, 7) + "-01");
  const [end, setEnd] = useState(today);
  const [department, setDepartment] = useState("");
  const [staff, setStaff] = useState<Staff[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [exportError, setExportError] = useState("");
  const [detail, setDetail] = useState<number | null>(null);

  useEffect(() => {
    if (!start || !end || start > end) return;
    const abort = new AbortController();
    const query = new URLSearchParams({ branch_id: branch, start_date: start, end_date: end });
    fetch("/api/jobs?" + query, { signal: abort.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!abort.signal.aborted) {
        setStaff(data.staffPerformance || []);
        setState("ready");
      }
    }).catch(() => { if (!abort.signal.aborted) setState("error"); });
    return () => abort.abort();
  }, [branch, start, end]);

  const departments = [...new Set(staff.map((person) => person.department).filter(Boolean))];
  const rows = staff.filter((person) => !department || person.department === department).map((person) => {
    const work = person.history.filter((entry) => entry.status === "completed");
    return { ...person, work, jobs: new Set(work.map((entry) => entry.job_id)), pieces: work.reduce((sum, entry) => sum + entry.qty * entry.weight, 0) };
  });
  const totals = new Map<string, { pieces: number; jobs: Set<number> }>();
  for (const row of rows) {
    const name = row.department || "ไม่ระบุแผนก";
    const total = totals.get(name) ?? { pieces: 0, jobs: new Set<number>() };
    total.pieces += row.pieces;
    row.jobs.forEach((job) => total.jobs.add(job));
    totals.set(name, total);
  }
  const rounded = (value: number) => Number(value.toFixed(2));

  async function exportExcel() {
    try {
      setExportError("");
      const xlsx = await import("xlsx");
      const book = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([
        ["ช่าง", "แผนก", "สาขา", "ชิ้นตามสัดส่วน", "จำนวนรถ"],
        ...rows.map((row) => [row.full_name, row.department, row.branch_name, rounded(row.pieces), row.jobs.size]),
      ]), "รายช่าง");
      xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([
        ["แผนก", "ชิ้นตามสัดส่วน", "จำนวนรถ"],
        ...Array.from(totals, ([name, total]) => [name, rounded(total.pieces), total.jobs.size]),
      ]), "รายแผนก");
      xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([
        ["วันที่", "ช่าง", "แผนก", "รหัสใบงาน", "ทะเบียน", "ชิ้นงาน", "สถานี", "จำนวน", "สัดส่วน", "ชิ้นตามสัดส่วน"],
        ...rows.flatMap((row) => row.work.map((entry) => [entry.date, row.full_name, row.department, entry.job_id,
          entry.license_plate, entry.part_name, entry.station, entry.qty, entry.weight, rounded(entry.qty * entry.weight)])),
      ]), "รายละเอียด");
      xlsx.writeFile(book, `repair-ops-${start}-${end}.xlsx`);
    } catch {
      setExportError("ส่งออก Excel ไม่สำเร็จ กรุณาลองอีกครั้ง");
    }
  }

  return <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="text-xl font-bold text-[#122546]">สรุปผลงานช่าง</h2>
    <div className="flex flex-wrap items-center gap-2">
      <button className={button} onClick={() => { if (start !== today || end !== today) setState("loading"); setStart(today); setEnd(today); }}>วันนี้</button>
      <button className={button} onClick={() => { if (start !== today.slice(0, 7) + "-01" || end !== today) setState("loading"); setStart(today.slice(0, 7) + "-01"); setEnd(today); }}>เดือนนี้</button>
      <input className={button} aria-label="วันเริ่มต้น" type="date" value={start} onChange={(e) => { setState("loading"); setStart(e.target.value); }} />
      <input className={button} aria-label="วันสิ้นสุด" type="date" value={end} onChange={(e) => { setState("loading"); setEnd(e.target.value); }} />
      <select className={button} aria-label="แผนก" value={department} onChange={(e) => setDepartment(e.target.value)}>
        <option value="">ทุกแผนก</option>{departments.map((name) => <option key={name}>{name}</option>)}
      </select>
      <button className="rounded-lg bg-[#122546] px-4 py-2 text-sm text-white disabled:opacity-50"
        disabled={state !== "ready" || !start || !end || start > end} onClick={exportExcel}>ส่งออก Excel</button>
    </div>
    {exportError && <p role="alert">{exportError}</p>}
    {!start || !end || start > end ? <p>กรุณาเลือกช่วงวันที่ให้ถูกต้อง</p> : state === "loading" ? <p>กำลังโหลดผลงาน…</p> : state === "error" ? <p>โหลดผลงานไม่สำเร็จ</p> :
      <>
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from(totals, ([name, total]) => <div className="rounded-xl bg-slate-50 p-4 text-sm" key={name}>
            <h3 className="font-semibold">{name}</h3><p>{rounded(total.pieces)} ชิ้น · {total.jobs.size} คัน</p>
          </div>)}
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm">
          <thead><tr><th>ช่าง</th><th>แผนก / สาขา</th><th>ชิ้นที่เสร็จ</th><th>รถที่มีส่วนร่วม</th><th>รายละเอียด</th></tr></thead>
          <tbody>{rows.map((row) => <ReportRow key={row.id} row={row} open={detail === row.id}
            onToggle={() => setDetail(detail === row.id ? null : row.id)} />)}</tbody>
        </table></div>
        {!rows.length && <p className="text-sm text-slate-500">ไม่มีผลงานในช่วงที่เลือก</p>}
      </>}
  </section>;
}

function ReportRow({ row, open, onToggle }: {
  row: Staff & { work: Work[]; pieces: number; jobs: Set<number> };
  open: boolean; onToggle: () => void;
}) {
  return <>
    <tr className="border-t border-slate-100">
      <td className="py-3 font-semibold">{row.full_name}</td><td>{row.department} · {row.branch_name}</td>
      <td>{Number(row.pieces.toFixed(2))}</td><td>{row.jobs.size} คัน</td>
      <td><button className={button} aria-expanded={open} onClick={onToggle}>{open ? "ซ่อน" : "ดูงาน"}</button></td>
    </tr>
    {open && <tr><td colSpan={5} className="bg-slate-50 p-3">
      {row.work.length ? <ul className="space-y-1">{row.work.map((entry) => <li key={entry.id}>
        {entry.date} · ใบงาน {entry.job_id} · {entry.license_plate} · {entry.part_name} · {entry.station} ({entry.weight * 100}%)
      </li>)}</ul> : "ยังไม่มีชิ้นงานที่เสร็จในช่วงนี้"}
    </td></tr>}
  </>;
}
