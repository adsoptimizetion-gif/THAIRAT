"use client";
import { useCallback, useEffect, useState } from "react";
import { getBangkokDate } from "@/lib/helpers";

type Row = {
  id: number; user_id: number; full_name: string; branch_id: number; branch_name: string;
  requested_start: string; requested_end: string; shift_start: string | null; shift_end: string | null;
  approved_start: string | null; approved_end: string | null; break_minutes: number;
  check_in_at: string | null; check_out_at: string | null; work_date: string;
  state: string; reason: string; review_note: string | null; reviewer_name: string | null; reviewed_at: string | null;
};
type Schedule = { id: number; branch_name: string; full_name: string | null; effective_from: string; starts_at: string; ends_at: string; weekdays: number[]; break_minutes: number; late_grace_minutes: number };
type Data = { rows: Row[]; schedules: Schedule[]; branches: {id:number; branch_name:string}[]; staff: {id:number; full_name:string; branch_id:number}[] };
type Segment = [number, number];
const minute = 60_000, day = 86_400_000;
const field = "rounded-lg border border-slate-300 px-3 py-2 text-sm";
const primary = "rounded-lg bg-[#122546] px-4 py-2 text-sm text-white disabled:opacity-50";
const weekdays = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const labels: Record<string,string> = { pending:"รอพิจารณา", approved:"อนุมัติแล้ว", rejected:"ไม่อนุมัติ", canceled:"ยกเลิก" };
const fmt = (n: number) => Math.floor(n / 60) + " ชม. " + (n % 60) + " นาที";
const show = (value: string) => new Date(value).toLocaleString("th-TH", {timeZone:"Asia/Bangkok",dateStyle:"short",timeStyle:"short"});
const localStamp = (value: string) => new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0,16);
const duration = (start: string | null, end: string | null) => start && end ? Math.max(0,Math.floor((Date.parse(end)-Date.parse(start))/minute)) : 0;

function actualByDay(row: Row) {
  const totals = new Map<string, number>();
  if (row.state !== "approved" || !row.approved_start || !row.approved_end || !row.check_in_at || !row.check_out_at) return totals;
  const from = Math.max(Date.parse(row.approved_start), Date.parse(row.check_in_at));
  const to = Math.min(Date.parse(row.approved_end), Date.parse(row.check_out_at));
  const windows: Segment[] = row.shift_start && row.shift_end
    ? [[from, Math.min(to, Date.parse(row.shift_start))], [Math.max(from, Date.parse(row.shift_end)), to]]
    : [[from, to]];
  let remainingBreak = row.break_minutes * minute;
  // A break given as minutes only is deducted from the end of eligible OT.
  for (const [start, end] of windows.reverse()) {
    if (end <= start) continue;
    const deducted = Math.min(remainingBreak, end - start);
    remainingBreak -= deducted;
    const finish = end - deducted;
    for (let cursor = start; cursor < finish;) {
      const date = getBangkokDate(new Date(cursor));
      const boundary = Date.parse(date + "T00:00:00+07:00") + day;
      const next = Math.min(finish, boundary);
      if (next <= cursor) break;
      totals.set(date, (totals.get(date) ?? 0) + next - cursor);
      cursor = next;
    }
  }
  return new Map([...totals].map(([date, ms]) => [date, Math.floor(ms / minute)]));
}

export default function OvertimePanel({ management }: { management: boolean }) {
  const today = getBangkokDate();
  const [month, setMonth] = useState(today.slice(0,7));
  const [data, setData] = useState<Data | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [filterBranch, setFilterBranch] = useState("");
  const [filterStaff, setFilterStaff] = useState("");
  const [request, setRequest] = useState({date:today, starts:"17:30", ends:"20:00", reason:""});
  const [schedule, setSchedule] = useState({branch:"", staff:"", date:today, starts:"08:30", ends:"17:30", pause:60, grace:0, days:[1,2,3,4,5,6]});
  const [review, setReview] = useState<{row:Row; start:string; end:string; pause:number; note:string; partial:boolean} | null>(null);
  const fetchData = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/hr/overtime?month=${encodeURIComponent(month)}&view=${management ? "management" : "personal"}`, {signal,cache:"no-store"});
      const value = await response.json();
      if (signal?.aborted) return;
      setData(response.ok ? value : null);
      if (!response.ok) setMessage(value.error || "โหลด OT ไม่สำเร็จ");
    } catch {
      if (!signal?.aborted) { setData(null); setMessage("เชื่อมต่อระบบ OT ไม่สำเร็จ"); }
    }
  },[month,management]);
  useEffect(() => { const controller = new AbortController(); void fetchData(controller.signal); return () => controller.abort(); },[fetchData]);

  async function save(value: object) {
    if (busy) return false;
    setBusy(true);
    try {
      const response = await fetch("/api/hr/overtime",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)});
      const result = await response.json();
      setMessage(response.ok ? "บันทึกเรียบร้อย" : result.error || "บันทึกไม่สำเร็จ");
      if (response.ok) await fetchData();
      return response.ok;
    } catch { setMessage("เชื่อมต่อระบบไม่สำเร็จ"); return false; }
    finally { setBusy(false); }
  }

  const rows = (data?.rows ?? []).filter((r) => (!filterBranch || String(r.branch_id) === filterBranch) && (!filterStaff || String(r.user_id) === filterStaff));
  const daily = rows.flatMap((r) => Array.from(actualByDay(r), ([date, minutes]) => ({r,date,minutes}))).filter((d) => d.date.startsWith(month));
  const minutes = daily.reduce((sum,d) => sum + d.minutes, 0);
  async function exportExcel() {
    try {
      const xlsx = await import("xlsx");
      const book = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([["วัน","พนักงาน","สาขา","ประเภทวัน","OT จริง (นาที)"],
        ...daily.map(({r,date,minutes}) => [date,r.full_name,r.branch_name,r.shift_start ? "วันทำงาน" : "วันหยุด",minutes])]),"รายวัน");
      xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([["เดือน","OT จริงรวม (นาที)"],[month,minutes],[],
        ["วันยื่น","พนักงาน","สาขา","ขอ (นาที)","อนุมัติ (นาที)","OT จริงในเดือน (นาที)","สถานะ","เหตุผล"],
        ...rows.map((r) => [r.work_date,r.full_name,r.branch_name,duration(r.requested_start,r.requested_end),duration(r.approved_start,r.approved_end),
          daily.filter((d) => d.r.id === r.id).reduce((sum,d) => sum + d.minutes,0),labels[r.state],r.reason])]),"รายเดือน");
      xlsx.writeFile(book,`repair-ops-overtime-${month}.xlsx`);
    } catch { setMessage("ส่งออก Excel ไม่สำเร็จ"); }
  }

  const branch = schedule.branch || String(data?.branches[0]?.id || "");
  return <section className="space-y-4 rounded-xl border bg-white p-5">
    <h2 className="text-lg font-bold text-[#122546]">เวลาทำงานและ OT</h2>
    {message && <p role="status" className="rounded-lg bg-slate-100 p-3 text-sm">{message}</p>}
    {!data && !message && <p>กำลังโหลดข้อมูล…</p>}
    {data && <>
      {management ? <details className="rounded border p-3">
        <summary className="cursor-pointer font-semibold">ตั้งค่ากะทำงาน</summary>
        <form className="mt-3 flex flex-wrap gap-3" onSubmit={(e) => { e.preventDefault(); void save({ action:"schedule", ...schedule, branch }); }}>
          <label>สาขา <select className={field} value={branch} onChange={(e) => setSchedule({...schedule,branch:e.target.value,staff:""})}>
            {data.branches.map((item) => <option key={item.id} value={item.id}>{item.branch_name}</option>)}
          </select></label>
          <label>ใช้กับ <select className={field} value={schedule.staff} onChange={(e) => setSchedule({...schedule,staff:e.target.value})}>
            <option value="">กะหลักของสาขา</option>{data.staff.filter((item) => String(item.branch_id) === branch).map((item) => <option key={item.id} value={item.id}>{item.full_name}</option>)}
          </select></label>
          <label>เริ่มใช้ <input className={field} type="date" required value={schedule.date} onChange={(e) => setSchedule({...schedule,date:e.target.value})} /></label>
          <label>เริ่มงาน <input className={field} type="time" required value={schedule.starts} onChange={(e) => setSchedule({...schedule,starts:e.target.value})} /></label>
          <label>เลิกงาน <input className={field} type="time" required value={schedule.ends} onChange={(e) => setSchedule({...schedule,ends:e.target.value})} /></label>
          <label>พัก (นาที) <input className={field} type="number" min={0} max={720} required value={schedule.pause} onChange={(e) => setSchedule({...schedule,pause:Number(e.target.value)})} /></label>
          <label>ผ่อนผันมาสาย (นาที) <input className={field} type="number" min={0} max={120} required value={schedule.grace} onChange={(e) => setSchedule({...schedule,grace:Number(e.target.value)})} /></label>
          <fieldset className="flex w-full flex-wrap gap-3"><legend className="mb-2 font-semibold">วันทำงาน</legend>
            {weekdays.map((name,index) => <label key={name}><input type="checkbox" checked={schedule.days.includes(index+1)}
              onChange={(e) => setSchedule({...schedule,days:e.target.checked ? [...schedule.days,index+1] : schedule.days.filter((d) => d !== index+1)})} /> {name}</label>)}
          </fieldset>
          <button className={primary} disabled={busy || !branch}>บันทึกกะ</button>
        </form>
        <ul className="mt-3 space-y-1 text-sm">{data.schedules.map((s) => <li key={s.id}>{s.branch_name} · {s.full_name || "ทุกคนในสาขา"} · เริ่ม {s.effective_from} · {s.starts_at.slice(0,5)}–{s.ends_at.slice(0,5)} · {s.weekdays.map((d) => weekdays[d-1]).join(" ")} · พัก {s.break_minutes} นาที · ผ่อนผัน {s.late_grace_minutes} นาที</li>)}</ul>
      </details> : <form className="flex flex-wrap gap-3" onSubmit={async (e) => {
        e.preventDefault(); if (await save({action:"request",...request})) { setRequest({...request,reason:""}); setMonth(request.date.slice(0,7)); }
      }}>
        <label>วันที่ <input className={field} type="date" required value={request.date} onChange={(e) => setRequest({...request,date:e.target.value})} /></label>
        <label>เริ่ม OT <input className={field} type="time" required value={request.starts} onChange={(e) => setRequest({...request,starts:e.target.value})} /></label>
        <label>สิ้นสุด OT <input className={field} type="time" required value={request.ends} onChange={(e) => setRequest({...request,ends:e.target.value})} /></label>
        <label>เหตุผล <input className={field} required maxLength={500} value={request.reason} onChange={(e) => setRequest({...request,reason:e.target.value})} /></label>
        <button className={primary} disabled={busy}>ส่งคำขอ OT</button>
      </form>}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="เดือนรายงาน OT" className={field} type="month" value={month} onChange={(e) => { if (e.target.value && e.target.value!==month) { setData(null); setMessage(""); setMonth(e.target.value); } }} />
        {management && <>
          <select aria-label="สาขา" className={field} value={filterBranch} onChange={(e) => {setFilterBranch(e.target.value);setFilterStaff("");}}>
            <option value="">ทุกสาขาที่ดูแล</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}</select>
          <select aria-label="พนักงาน" className={field} value={filterStaff} onChange={(e) => setFilterStaff(e.target.value)}>
            <option value="">พนักงานทั้งหมด</option>{data.staff.filter((s) => !filterBranch || String(s.branch_id)===filterBranch).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
        </>}
        <button type="button" className={field} onClick={exportExcel}>ส่งออก Excel</button>
        <strong>OT จริงในเดือน {fmt(minutes)}</strong>
      </div>
      <details className="rounded border p-3"><summary className="cursor-pointer font-semibold">ยอดรายวัน</summary>
        {daily.length ? <ul className="mt-2 space-y-1 text-sm">{daily.sort((a,b) => b.date.localeCompare(a.date)).map(({r,date,minutes}) =>
          <li key={r.id + date}>{date} · {r.full_name} · {r.branch_name} · {r.shift_start ? "วันทำงาน" : "วันหยุด"} · {fmt(minutes)}</li>)}</ul> : <p>ยังไม่มี OT ที่นับได้</p>}
      </details>
      {review && <section className="space-y-2 rounded border p-3">
        <strong>พิจารณา OT · {review.row.full_name}</strong>
        <p>ช่วงที่ขอ {show(review.row.requested_start)} – {show(review.row.requested_end)}</p>
        <label><input type="checkbox" checked={review.partial} onChange={(e) => setReview({...review,partial:e.target.checked})} /> อนุมัติบางช่วง</label>
        {review.partial && <div className="flex flex-wrap gap-2"><label>เริ่ม <input className={field} type="datetime-local" value={review.start} onChange={(e) => setReview({...review,start:e.target.value})} /></label>
          <label>สิ้นสุด <input className={field} type="datetime-local" value={review.end} onChange={(e) => setReview({...review,end:e.target.value})} /></label></div>}
        <div className="flex flex-wrap items-center gap-2"><label>พัก OT (นาที) <input className={field} type="number" min={0} value={review.pause} onChange={(e) => setReview({...review,pause:Number(e.target.value)})} /></label>
          <input className={field} aria-label="เหตุผลพิจารณา" placeholder="เหตุผลเมื่อปรับช่วงหรือปฏิเสธ" maxLength={500} value={review.note} onChange={(e) => setReview({...review,note:e.target.value})} />
          <button className={primary} disabled={busy || (review.partial && (!review.note.trim() || !review.start || !review.end))} onClick={async () => {
            if (await save({action:"review",id:review.row.id,state:"approved",note:review.note,pause:review.pause,
              start:review.partial ? review.start + ":00+07:00" : null,end:review.partial ? review.end + ":00+07:00" : null})) setReview(null);
          }}>อนุมัติ</button>
          <button className={field} disabled={busy || !review.note.trim()} onClick={async () => { if (await save({action:"review",id:review.row.id,state:"rejected",note:review.note})) setReview(null); }}>ไม่อนุมัติ</button>
          <button className={field} disabled={busy} onClick={() => setReview(null)}>ปิด</button>
        </div>
      </section>}
      <h3 className="font-semibold">ประวัติคำขอและผลพิจารณา</h3>
      {rows.map((r) => {
        const requested = duration(r.requested_start,r.requested_end);
        const actual = [...actualByDay(r).values()].reduce((sum,value)=>sum+value,0);
        const short = management && r.state==="approved" && !!r.check_in_at && !!r.check_out_at && actual < requested;
        return <article key={r.id} className={`space-y-1 rounded border p-3 text-sm ${short?"border-amber-300 bg-amber-50":""}`}>
        <p><strong>{r.full_name}</strong> · {r.branch_name} · {labels[r.state]}</p>
        {short && <p className="font-semibold text-amber-900">OT จริง {fmt(actual)} น้อยกว่าที่ขอ {fmt(requested)} · ออกจริง {r.check_out_at && show(r.check_out_at)}</p>}
        <p>ขอ {show(r.requested_start)} – {show(r.requested_end)} · {fmt(duration(r.requested_start,r.requested_end))} · {r.reason}</p>
        <p>กะ {r.shift_start && r.shift_end ? show(r.shift_start) + " – " + show(r.shift_end) : "วันหยุด"} · เข้า–ออก {r.check_in_at ? show(r.check_in_at) : "—"} / {r.check_out_at ? show(r.check_out_at) : "—"}</p>
        {r.approved_start && r.approved_end && <p>อนุมัติ {show(r.approved_start)} – {show(r.approved_end)} · พัก {r.break_minutes} นาที · {r.check_in_at && r.check_out_at ? "OT จริงในเดือน " + fmt(daily.filter((d) => d.r.id===r.id).reduce((sum,d) => sum+d.minutes,0)) : "รอตรวจสอบเวลา"}</p>}
        {r.reviewed_at && <p>พิจารณาโดย {r.reviewer_name || "—"} · {show(r.reviewed_at)} {r.review_note && "· " + r.review_note}</p>}
        {r.state === "pending" && (management
          ? <button className={field} onClick={() => setReview({row:r,start:localStamp(r.requested_start),end:localStamp(r.requested_end),note:"",pause:0,partial:false})}>พิจารณาคำขอ</button>
          : <button className={field} disabled={busy} onClick={() => save({action:"cancel",id:r.id})}>ยกเลิกคำขอ</button>)}
      </article>; })}
      {!rows.length && <p className="text-sm text-slate-500">ไม่มีคำขอในเดือนที่เลือก</p>}
    </>}
  </section>;
}
