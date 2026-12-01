"use client";
import { useEffect, useState } from "react";
import { getBangkokDate } from "@/lib/helpers";

type Holiday = { id:number; date:string; title:string; branch_id:number | null; branch_name:string | null };
type CalendarData = { totals: {date:string;branch_id:number|null;present:number;leave:number;late:number}[]; holidays:Holiday[]; branches:{id:number;branch_name:string}[]; attendance:{date:string;status:string;check_in_at:string | null;check_out_at:string | null}[]; all:boolean };
const field = "rounded-lg border border-slate-300 px-3 py-2 text-sm";
const labels: Record<string,string> = {present:"มาทำงาน",late:"มาสาย",leave:"ลา",absent:"ขาดงาน",holiday:"วันหยุด"};
const show = (time: string | null) => time ? new Date(time).toLocaleTimeString("th-TH",{timeZone:"Asia/Bangkok",hour:"2-digit",minute:"2-digit"}) : "—";

export default function HrCalendar({ management, attendanceRevision = 0 }: { management:boolean; attendanceRevision?:number }) {
  const today = getBangkokDate();
  const [month,setMonth] = useState(today.slice(0,7));
  const [data,setData] = useState<CalendarData | null>(null);
  const [branch,setBranch] = useState("");
  const [draft,setDraft] = useState({id:0,date:today,title:"",branch:""});
  const [active,setActive] = useState(today);
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const [revision,refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/hr/calendar?month=${month}&view=${management ? "management" : "personal"}`,{signal:controller.signal,cache:"no-store"})
      .then(async (response) => {
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(result.error);
        setData(result);
      }).catch((err) => { if (!controller.signal.aborted) { setData(null); setNotice(err.message || "โหลดปฏิทินไม่สำเร็จ"); } });
    return () => controller.abort();
  },[month,management,revision,attendanceRevision]);

  async function save(body: object) {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/hr/calendar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result = await response.json();
      if (!response.ok) { setNotice(result.error); return; }
      setNotice("บันทึกปฏิทินแล้ว");
      setDraft((previous) => ({...previous,id:0,title:""}));
      refresh((x) => x+1);
    } catch { setNotice("เชื่อมต่อระบบไม่สำเร็จ"); }
    finally { setBusy(false); }
  }

  const holidays = (data?.holidays ?? []).filter((h) => !branch || h.branch_id === null || String(h.branch_id) === branch);
  const totals = new Map<string, { present:number; leave:number; late:number }>();
  for (const row of data?.totals ?? []) {
    if (branch && String(row.branch_id) !== branch) continue;
    const count = totals.get(row.date) ?? { present:0, leave:0, late:0 };
    count.present += row.present;
    count.leave += row.leave;
    count.late += row.late;
    totals.set(row.date, count);
  }
  const [year,m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year,m-1,1)).getUTCDay();
  const count = new Date(Date.UTC(year,m,0)).getUTCDate();
  const selected = data?.attendance.find((r) => r.date === active);
  const scope = draft.branch || (!data?.all ? String(data?.branches[0]?.id ?? "") : "");
  return <section className="space-y-4 rounded-xl border bg-white p-4 sm:p-5">
    <h2 className="text-lg font-semibold">ปฏิทินวันหยุดและการทำงาน</h2>
    <div className="flex flex-wrap gap-2">
      <input className={field} aria-label="เดือนปฏิทิน" type="month" value={month} onChange={(e) => {
        if (e.target.value && e.target.value!==month) {setData(null);setNotice("");setMonth(e.target.value);setActive(e.target.value+"-01");}
      }} />
      {management && data?.all && <select className={field} aria-label="กรองสาขา" value={branch} onChange={(e) => setBranch(e.target.value)}>
        <option value="">ทุกสาขา</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
      </select>}
    </div>
    {management && <p className="text-sm text-slate-600">มา = ลงเวลาปกติ · ลา = บันทึกเป็นวันลา · สาย = ลงเวลาสาย</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {!data && !notice && <p>กำลังโหลดปฏิทิน…</p>}
    {data && <>
      <div className="grid grid-cols-7 gap-1 text-[10px] sm:text-xs">
        {["อา.","จ.","อ.","พ.","พฤ.","ศ.","ส."].map((d) => <div className="p-1 text-center font-semibold" key={d}>{d}</div>)}
        {Array.from({length:start},(_,index) => <span key={"blank"+index}/>)}
        {Array.from({length:count},(_,index) => {
          const date = month + "-" + String(index+1).padStart(2,"0");
          const events = holidays.filter((h) => h.date===date);
          const total = totals.get(date) ?? { present:0, leave:0, late:0 };
          const log = data.attendance.find((r) => r.date===date);
          return <button key={date} className={`min-h-12 rounded border px-1 py-1 text-left ${active===date ? "ring-2 ring-[#122546]" : ""} ${events.length ? "bg-indigo-50 text-indigo-900" : "bg-white"}`}
            type="button" aria-pressed={active===date} onClick={() => {setActive(date);setDraft((p) => ({...p,id:0,date,title:""}));}}>
            <span className="font-semibold">{index+1}</span>
            {events.length > 0 && <span className="block truncate">วันหยุด {events.length>1 ? events.length : ""}</span>}
            {management && <span className="block tabular-nums"><span className="block text-emerald-800">มา {total.present}</span><span className="block text-indigo-800">ลา {total.leave}</span><span className="block text-amber-900">สาย {total.late}</span></span>}
            {log && <span className="block truncate">{labels[log.status] ?? log.status}</span>}
            {log?.check_in_at && <span className="block whitespace-nowrap tabular-nums">เข้า {show(log.check_in_at)}</span>}
            {log?.check_out_at && <span className="block whitespace-nowrap tabular-nums">ออก {show(log.check_out_at)}</span>}
          </button>;
        })}
      </div>
      <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
        <strong>{active}</strong>
        {!management && !selected && <p>ไม่มีรายการลงเวลา</p>}
        {!management && selected && <p>{labels[selected.status] ?? selected.status} · เข้า {show(selected.check_in_at)} · ออก {show(selected.check_out_at)}</p>}
        {holidays.filter((h) => h.date===active).map((h) => <div className="flex flex-wrap items-center gap-2" key={h.id}>
          <span>{h.title} · {h.branch_name || "ทุกสาขา"}</span>
          {management && (data.all || h.branch_id !== null) && <>
            <button className="underline" type="button" onClick={() => setDraft({id:h.id,date:h.date,title:h.title,branch:String(h.branch_id ?? "")})}>แก้ประกาศ</button>
            <button className="text-red-800 underline" type="button" disabled={busy} onClick={() => {
              if (window.confirm("ลบประกาศวันหยุดนี้?")) void save({action:"remove",id:h.id});
            }}>ลบ</button>
          </>}
        </div>)}
        {!holidays.some((h) => h.date===active) && <p>ไม่มีประกาศวันหยุด</p>}
      </div>
      {management && <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
        e.preventDefault(); void save({action:"save",...draft,branch:scope});
      }}>
        <label>วันที่ <input className={field} type="date" required value={draft.date} onChange={(e) => setDraft({...draft,date:e.target.value})}/></label>
        <label>สาขา <select className={field} value={scope} onChange={(e) => setDraft({...draft,branch:e.target.value})}>
          {data.all && <option value="">ทุกสาขา</option>}{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
        </select></label>
        <label>ชื่อวันหยุด <input className={field} required maxLength={150} value={draft.title} onChange={(e) => setDraft({...draft,title:e.target.value})}/></label>
        <button className="rounded-lg bg-[#122546] px-4 py-2 text-sm text-white disabled:opacity-50" disabled={busy || (!data.all && !scope)}>{draft.id ? "บันทึกการแก้ไข" : "ประกาศวันหยุด"}</button>
      </form>}
    </>}
  </section>;
}
