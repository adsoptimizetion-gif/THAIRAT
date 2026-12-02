"use client";
import { useEffect, useState } from "react";
import { getBangkokDate } from "@/lib/helpers";

type Holiday = { id:number; date:string; title:string; branch_id:number | null; branch_name:string | null };
type WorkSchedule = { id:number; branch_id:number; user_id:number|null; effective_from:string; starts_at:string; ends_at:string; weekdays:number[]; break_minutes:number; late_grace_minutes:number; full_name:string|null; branch_name:string|null };
type Staff = { id:number; employee_code:string; full_name:string; branch_id:number };
type Shift = { id:number; branch_id:number; user_id:number; work_date:string; starts_at:string; ends_at:string; ends_next_day:boolean; break_minutes:number; late_grace_minutes:number; full_name:string; branch_name:string };
type CalendarData = { totals: {date:string;branch_id:number|null;present:number;leave:number;late:number}[]; holidays:Holiday[]; branches:{id:number;branch_name:string}[]; attendance:{date:string;status:string;check_in_at:string | null;check_out_at:string | null}[]; schedules:WorkSchedule[]; shifts:Shift[]; staff:Staff[]; currentUserId:number; all:boolean };
const field = "rounded-lg border border-slate-300 px-3 py-2 text-sm";
const labels: Record<string,string> = {present:"มาทำงาน",late:"มาสาย",leave:"ลา",absent:"ขาดงาน",holiday:"วันหยุด"};
const show = (time: string | null) => time ? new Date(time).toLocaleTimeString("th-TH",{timeZone:"Asia/Bangkok",hour:"2-digit",minute:"2-digit"}) : "—";

export default function HrCalendar({ management, attendanceRevision = 0 }: { management:boolean; attendanceRevision?:number }) {
  const today = getBangkokDate();
  const [month,setMonth] = useState(today.slice(0,7));
  const [data,setData] = useState<CalendarData | null>(null);
  const [branch,setBranch] = useState("");
  const [draft,setDraft] = useState({id:0,date:today,title:"",branch:""});
  const [schedule,setSchedule] = useState({branch:"",user_id:"",effective_from:today,starts_at:"08:30",ends_at:"17:30",weekdays:[1,2,3,4,5,6] as number[],break_minutes:"60",late_grace_minutes:"5"});
  const [shiftDraft,setShiftDraft] = useState({branch:"",user_id:"",starts_at:"08:30",ends_at:"17:30",fullDay:false,break_minutes:"60",late_grace_minutes:"5"});
  const [active,setActive] = useState(today);
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const [markedDates, setMarkedDates] = useState<string[]>([]);
  const [revision,refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/hr/calendar?month=${month}&view=${management ? "management" : "personal"}`,{signal:controller.signal,cache:"no-store"})
      .then(async (response) => {
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(result.error);
        setData(result);
        setShiftDraft((previous) => ({...previous, branch:previous.branch || String(result.branches?.[0]?.id ?? ""), user_id:previous.user_id || String(result.staff?.[0]?.id ?? "")}));
        setSchedule((previous) => ({...previous, branch:previous.branch || String(result.branches?.[0]?.id ?? ""), user_id:previous.user_id || String(result.staff?.[0]?.id ?? "")}));
      }).catch((err) => { if (!controller.signal.aborted) { setData(null); setNotice(err.message || "โหลดปฏิทินไม่สำเร็จ"); } });
    return () => controller.abort();
  },[month,management,revision,attendanceRevision]);

  async function save(body: object | object[]) {
    if (busy) return;
    setBusy(true);
    try {
      const entries = Array.isArray(body) ? body : [body];
      let saved = 0;
      for (const entry of entries) {
        const response = await fetch("/api/hr/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry) });
        const result = await response.json();
        if (!response.ok) {
          setNotice(`บันทึกแล้ว ${saved}/${entries.length} รายการ · ${result.error}`);
          return;
        }
        saved++;
      }
      if (Array.isArray(body)) setMarkedDates([]);
      setNotice("บันทึกปฏิทินแล้ว");
      setDraft((previous) => ({...previous,id:0,title:""}));
    } catch { setNotice("เชื่อมต่อระบบไม่สำเร็จ"); }
    finally { refresh((x) => x+1); setBusy(false); }
  }

  async function placeShift(date: string | string[]) {
    if (!shiftDraft.branch || !shiftDraft.user_id) { setNotice("เลือกสาขาและพนักงานก่อนลากกะลงปฏิทิน"); return; }
    if (shiftDraft.starts_at===shiftDraft.ends_at && !shiftDraft.fullDay) { setNotice("เวลาเข้าและออกตรงกัน กรุณาเลือกกะ 24 ชั่วโมง"); return; }
    const endsNextDay = shiftDraft.fullDay || shiftDraft.ends_at < shiftDraft.starts_at;
    await save((Array.isArray(date) ? [...date].sort() : [date]).map((workDate) => ({action:"assign_shift",branch:Number(shiftDraft.branch),user_id:Number(shiftDraft.user_id),work_date:workDate,
      starts_at:shiftDraft.starts_at,ends_at:shiftDraft.ends_at,ends_next_day:endsNextDay,
      break_minutes:Number(shiftDraft.break_minutes),late_grace_minutes:Number(shiftDraft.late_grace_minutes)})));
  }
  const removeShift = async (item:Shift) => {
    if (window.confirm(`ลบกะของ ${item.full_name} วันที่ ${item.work_date} หรือไม่?`)) {
      await save({action:"remove_shift",id:item.id,branch:item.branch_id});
    }
  };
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
  const weekday = new Date(active + "T00:00:00Z").getUTCDay() || 7;
  const scheduleFor = (person: Staff) => (data?.schedules ?? [])
    .filter((row) => row.user_id === person.id && row.branch_id === person.branch_id && row.effective_from <= active)
    .sort((a,b) => b.effective_from.localeCompare(a.effective_from))[0];
  const peopleForSchedule = (data?.staff ?? []).filter((person) => !branch || String(person.branch_id) === branch);
  const dateSchedules = peopleForSchedule.map((person) => ({person, rule:scheduleFor(person)}));
  const activeShifts = (data?.shifts ?? []).filter((item) => item.work_date===active && (!management || !branch || String(item.branch_id)===branch));
  const scope = draft.branch || (!data?.all ? String(data?.branches[0]?.id ?? "") : "");
  return <section className="space-y-4 rounded-xl border bg-white p-4 sm:p-5">
    <h2 className="text-lg font-semibold">ปฏิทินวันหยุดและการทำงาน</h2>
    <div className="flex flex-wrap gap-2">
      <input className={field} aria-label="เดือนปฏิทิน" type="month" value={month} onChange={(e) => {
        if (e.target.value && e.target.value!==month) {setMarkedDates([]);setData(null);setNotice("");setMonth(e.target.value);setActive(e.target.value+"-01");}
      }} />
      {management && data?.all && <select className={field} aria-label="กรองสาขา" value={branch} onChange={(e) => setBranch(e.target.value)}>
        <option value="">ทุกสาขา</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
      </select>}
    </div>
    {management && <p className="text-sm text-slate-600">มา = ลงเวลาปกติ · ลา = บันทึกเป็นวันลา · สาย = ลงเวลาสาย</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {!data && !notice && <p>กำลังโหลดปฏิทิน…</p>}
    {data && <>
      {management && <section className="space-y-3">
        <h3 className="font-semibold">ตารางเวรทั้งเดือน</h3>
        <p className="text-xs text-slate-600">เลือกพนักงานและเวลาด้านล่าง แล้วคลิกช่องวันที่ในแถวของพนักงานเพื่อเลือกวัน หรือลากการ์ดกะมาวาง</p>
        <div className="max-h-[60vh] overflow-auto rounded-lg border">
          <table className="border-separate border-spacing-0 text-xs">
            <thead><tr>
              <th scope="col" className="sticky left-0 top-0 z-20 min-w-40 border-b bg-slate-100 p-2 text-left">พนักงาน</th>
              {Array.from({ length: count }, (_, index) => {
                const date = month + "-" + String(index + 1).padStart(2, "0");
                const titles = holidays.filter((holiday) => holiday.date === date).map((holiday) => holiday.title);
                return <th key={date} scope="col" className="sticky top-0 z-10 min-w-28 border-b bg-slate-100 p-2">
                  {index + 1}{titles.map((title, n) => <span key={n} className="block text-indigo-800">{title}</span>)}
                </th>;
              })}
            </tr></thead>
            <tbody>{peopleForSchedule.map((person) => <tr key={person.id}>
              <th scope="row" className="sticky left-0 z-10 border-b bg-white p-2 text-left">{person.full_name}</th>
              {Array.from({ length: count }, (_, index) => {
                const date = month + "-" + String(index + 1).padStart(2, "0");
                const shift = data.shifts.find((item) => item.work_date === date && item.user_id === person.id && item.branch_id === person.branch_id);
                const rule = data.schedules.find((item) => item.user_id === person.id && item.branch_id === person.branch_id && item.effective_from <= date)
                  ?? data.schedules.find((item) => item.user_id === null && item.branch_id === person.branch_id && item.effective_from <= date);
                const holiday = holidays.some((item) => item.date === date && (item.branch_id === null || item.branch_id === person.branch_id));
                const day = new Date(date + "T00:00:00Z").getUTCDay() || 7;
                const working = rule?.weekdays.includes(day) && !holiday;
                const selected = shiftDraft.user_id === String(person.id) && markedDates.includes(date);
                return <td key={date} className="border-b border-l p-1">
                  <button type="button" aria-pressed={selected} className={`w-full rounded px-1 py-2 ${selected ? "bg-indigo-100 ring-1 ring-indigo-500" : shift ? "bg-sky-50" : "bg-white"}`}
                    onDragOver={(event) => { if (shiftDraft.user_id === String(person.id)) event.preventDefault(); }}
                    onDrop={(event) => {
                      if (shiftDraft.user_id !== String(person.id) || event.dataTransfer.getData("text/plain") !== "repairops-shift") return;
                      event.preventDefault();
                      void placeShift(date);
                    }}
                    onClick={() => {
                      setActive(date);
                      setDraft((previous) => ({ ...previous, id: 0, date, title: "" }));
                      if (shiftDraft.user_id !== String(person.id)) {
                        setShiftDraft((previous) => ({ ...previous, user_id: String(person.id), branch: String(person.branch_id) }));
                        setMarkedDates([date]);
                      } else {
                        setMarkedDates((previous) => selected ? previous.filter((item) => item !== date) : [...previous, date]);
                      }
                    }}>
                    {shift ? `${shift.starts_at.slice(0,5)}–${shift.ends_at.slice(0,5)}${shift.ends_next_day ? " +1" : ""}` :
                      working && rule ? `${rule.starts_at.slice(0,5)}–${rule.ends_at.slice(0,5)}` :
                      holiday ? "วันหยุดบริษัท" : rule ? "วันหยุดประจำ" : "รอกำหนดกะ"}
                    {shift && holiday && <span className="block text-indigo-800">ทำงานวันหยุด</span>}
                  </button>
                </td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>
      </section>}
      <div className="grid grid-cols-7 gap-1 text-[10px] sm:text-xs">
        {["อา.","จ.","อ.","พ.","พฤ.","ศ.","ส."].map((d) => <div className="p-1 text-center font-semibold" key={d}>{d}</div>)}
        {Array.from({length:start},(_,index) => <span key={"blank"+index}/>)}
        {Array.from({length:count},(_,index) => {
          const date = month + "-" + String(index+1).padStart(2,"0");
          const events = holidays.filter((h) => h.date===date);
          const total = totals.get(date) ?? { present:0, leave:0, late:0 };
          const log = data.attendance.find((r) => r.date===date);
          const shifts = (data.shifts ?? []).filter((item) => item.work_date===date && (!branch || String(item.branch_id)===branch));
          return <button key={date} className={`min-h-24 rounded border px-1 py-1 text-left ${active===date ? "ring-2 ring-[#122546]" : ""} ${events.length ? "bg-indigo-50 text-indigo-900" : "bg-white"}`}
            type="button" aria-pressed={active===date} onDragOver={(event) => {if(management) event.preventDefault();}}
            onDrop={(event) => {event.preventDefault();if(management && event.dataTransfer.getData("text/plain")==="repairops-shift") void placeShift(date);}}
            onClick={() => {setActive(date);setDraft((p) => ({...p,id:0,date,title:""}));setSchedule((p)=>({...p,effective_from:date}));}}>
            <span className="font-semibold">{index+1}</span>
            {events.length > 0 && <span className="block truncate">วันหยุด {events.length>1 ? events.length : ""}</span>}
            {management && <span className="block tabular-nums"><span className="block text-emerald-800">มา {total.present}</span><span className="block text-indigo-800">ลา {total.leave}</span><span className="block text-amber-900">สาย {total.late}</span><span className="block text-slate-600">จัดกะ {shifts.length}</span></span>}
            {log && <span className="block truncate">{labels[log.status] ?? log.status}</span>}
            {log?.check_in_at && <span className="block whitespace-nowrap tabular-nums">เข้า {show(log.check_in_at)}</span>}
            {log?.check_out_at && <span className="block whitespace-nowrap tabular-nums">ออก {show(log.check_out_at)}</span>}
            {shifts.slice(0,2).map((item) => <span key={item.id} className="mt-1 block truncate rounded bg-sky-100 px-1 text-[9px] text-sky-950">{item.full_name} {item.starts_at.slice(0,5)}–{item.ends_at.slice(0,5)}{item.ends_next_day?" +1":""}</span>)}
            {shifts.length>2 && <span className="block text-[9px]">+{shifts.length-2} กะ</span>}
            {management && <span className="mt-1 block text-[9px] text-indigo-700">ปล่อยกะที่นี่</span>}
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
        <div className="space-y-2 border-t border-slate-200 pt-2">
          <strong>กะที่จัดไว้วันที่ {active}</strong>
          {activeShifts.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-white p-2 text-xs">
            <span><b>{item.full_name}</b> · {item.branch_name} · {item.starts_at.slice(0,5)}–{item.ends_at.slice(0,5)}{item.ends_next_day?" (ข้ามวัน)":""}{item.starts_at===item.ends_at&&item.ends_next_day?" (24 ชม.)":""}</span>
            {management && <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void removeShift(item)}>ลบกะ</button>}
          </div>)}
          {!activeShifts.length && <p className="text-xs text-slate-500">ยังไม่มีกะที่จัดไว้วันนี้ · ลากกะจากกล่องด้านล่างมาวางบนวันที่ต้องการ</p>}
        </div>
        {management && <div className="space-y-1 border-t border-slate-200 pt-2">
          <strong>ตารางประจำสัปดาห์วันที่ {active}</strong>
          {dateSchedules.map(({person,rule}) => {
            const works = Boolean(rule?.weekdays?.includes(weekday));
            return <p key={person.id} className="text-xs">{person.full_name} · {rule ? (works ? `เข้างาน ${rule.starts_at.slice(0,5)}–${rule.ends_at.slice(0,5)}` : "วันหยุดประจำสัปดาห์") : "ยังไม่ได้กำหนดตาราง"} · {rule?.branch_name || ""}</p>;
          })}
          {!dateSchedules.length && <p className="text-xs">ไม่มีพนักงานในสาขาที่เลือก</p>}
        </div>}
        {!management && (() => {
          const daily = activeShifts.find((item) => item.user_id===data.currentUserId);
          const mine = (data.schedules ?? []).filter((row) => row.effective_from <= active && (row.user_id === data.currentUserId || row.user_id === null))
            .sort((a,b) => Number(b.user_id !== null) - Number(a.user_id !== null) || b.effective_from.localeCompare(a.effective_from))[0];
          const works = Boolean(mine?.weekdays?.includes(weekday));
          return <p>ตารางงาน: {daily ? `กะ ${daily.starts_at.slice(0,5)}–${daily.ends_at.slice(0,5)}${daily.ends_next_day?" (ข้ามวัน)":""}` : mine ? (works ? `เข้างาน ${mine.starts_at.slice(0,5)}–${mine.ends_at.slice(0,5)}` : "วันหยุดประจำสัปดาห์") : "ยังไม่มีตารางงาน"}</p>;
        })()}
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
      {management && <section className="space-y-3 rounded-lg border border-sky-200 bg-sky-50 p-3">
        <div><h3 className="font-semibold">จัดกะบนปฏิทิน</h3><p className="text-xs text-slate-600">เลือกพนักงานและเวลา แล้วลากการ์ดกะไปวางบนวันที่ต้องการ · รองรับกะข้ามเที่ยงคืนและกะ 24 ชั่วโมง · วันหยุดที่ประกาศจะแสดงบนวันนั้นด้วย</p></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs">สาขา<select className={field+" mt-1 w-full"} value={shiftDraft.branch} onChange={(e) => {
            const nextBranch=e.target.value, first=data.staff.find((person) => String(person.branch_id)===nextBranch);
            setMarkedDates([]);
            setShiftDraft({...shiftDraft,branch:nextBranch,user_id:first?String(first.id):""});
          }}>{data.branches.map((item)=><option key={item.id} value={item.id}>{item.branch_name}</option>)}</select></label>
          <label className="text-xs">พนักงาน<select className={field+" mt-1 w-full"} value={shiftDraft.user_id} onChange={(e)=>{setMarkedDates([]);setShiftDraft({...shiftDraft,user_id:e.target.value});}}>
            {data.staff.filter((person)=>String(person.branch_id)===shiftDraft.branch).map((person)=><option key={person.id} value={person.id}>{person.employee_code} · {person.full_name}</option>)}
          </select></label>
          <label className="text-xs">เวลาเข้า<input type="time" className={field+" mt-1 w-full"} value={shiftDraft.starts_at} onChange={(e)=>setShiftDraft({...shiftDraft,starts_at:e.target.value,fullDay:e.target.value===shiftDraft.ends_at?shiftDraft.fullDay:false})}/></label>
          <label className="text-xs">เวลาออก<input type="time" className={field+" mt-1 w-full"} value={shiftDraft.ends_at} onChange={(e)=>setShiftDraft({...shiftDraft,ends_at:e.target.value,fullDay:e.target.value===shiftDraft.starts_at?shiftDraft.fullDay:false})}/></label>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2"><input type="checkbox" disabled={shiftDraft.starts_at!==shiftDraft.ends_at} checked={shiftDraft.fullDay} onChange={(e)=>setShiftDraft({...shiftDraft,fullDay:e.target.checked})}/>กะ 24 ชั่วโมง (เมื่อเวลาเข้าและออกตรงกัน)</label>
          <label>พัก (นาที) <input type="number" min={0} max={720} className={field+" ml-1 w-20"} value={shiftDraft.break_minutes} onChange={(e)=>setShiftDraft({...shiftDraft,break_minutes:e.target.value})}/></label>
          <label>ผ่อนผันสาย (นาที) <input type="number" min={0} max={120} className={field+" ml-1 w-20"} value={shiftDraft.late_grace_minutes} onChange={(e)=>setShiftDraft({...shiftDraft,late_grace_minutes:e.target.value})}/></label>
          <div draggable={Boolean(shiftDraft.user_id)} onDragStart={(event)=>{event.dataTransfer.setData("text/plain","repairops-shift");event.dataTransfer.effectAllowed="copy";}}
            className="cursor-grab rounded-lg border border-sky-300 bg-white px-3 py-2 font-semibold text-sky-950 active:cursor-grabbing">
            ⠿ ลากกะ: {data.staff.find((person)=>String(person.id)===shiftDraft.user_id)?.full_name||"เลือกพนักงาน"} · {shiftDraft.starts_at}–{shiftDraft.ends_at}
            {shiftDraft.fullDay?" · 24 ชม.":shiftDraft.ends_at<shiftDraft.starts_at?" · ข้ามวัน":""}
          </div>
          <button type="button" disabled={busy||!shiftDraft.user_id} onClick={()=>void placeShift(markedDates.length ? markedDates : active)}
            className="rounded-lg bg-[#122546] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">จัดกะ {markedDates.length ? `${markedDates.length} วันที่เลือก` : active}</button>
        </div>
      </section>}
      {management && <form className="space-y-3 rounded-lg border border-slate-200 p-3" onSubmit={(event) => {
        event.preventDefault();
        void save({action:"save_schedule",branch:Number(schedule.branch),user_id:Number(schedule.user_id),effective_from:schedule.effective_from,
          starts_at:schedule.starts_at,ends_at:schedule.ends_at,weekdays:schedule.weekdays,
          break_minutes:Number(schedule.break_minutes),late_grace_minutes:Number(schedule.late_grace_minutes)});
      }}>
        <div><h3 className="font-semibold">กำหนดกะและวันหยุดประจำสัปดาห์</h3><p className="text-xs text-slate-600">เลือกวันที่เริ่มใช้กะและวันที่พนักงานต้องทำงาน วันอื่นที่ไม่เลือกจะเป็นวันหยุดประจำสัปดาห์</p></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs">สาขา<select required className={field+" mt-1 w-full"} value={schedule.branch} onChange={(e) => {
            const nextBranch=e.target.value; const first=data.staff.find((person) => String(person.branch_id)===nextBranch);
            setSchedule({...schedule,branch:nextBranch,user_id:first?String(first.id):""});
          }}>
            {data.branches.map((item) => <option key={item.id} value={item.id}>{item.branch_name}</option>)}
          </select></label>
          <label className="text-xs">พนักงาน<select required className={field+" mt-1 w-full"} value={schedule.user_id} onChange={(e) => setSchedule({...schedule,user_id:e.target.value})}>
            {data.staff.filter((person) => String(person.branch_id)===schedule.branch).map((person) => <option key={person.id} value={person.id}>{person.employee_code} · {person.full_name}</option>)}
          </select></label>
          <label className="text-xs">วันที่เริ่มใช้<input required type="date" className={field+" mt-1 w-full"} value={schedule.effective_from} onChange={(e) => setSchedule({...schedule,effective_from:e.target.value})}/></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">เวลาเข้า<input required type="time" className={field+" mt-1 w-full"} value={schedule.starts_at} onChange={(e) => setSchedule({...schedule,starts_at:e.target.value})}/></label>
            <label className="text-xs">เวลาออก<input required type="time" className={field+" mt-1 w-full"} value={schedule.ends_at} onChange={(e) => setSchedule({...schedule,ends_at:e.target.value})}/></label>
          </div>
        </div>
        <fieldset><legend className="mb-1 text-xs font-medium">วันทำงานประจำสัปดาห์ (วันที่ไม่เลือกเป็นวันหยุด)</legend><div className="flex flex-wrap gap-2">
          {[[1,"จ."],[2,"อ."],[3,"พ."],[4,"พฤ."],[5,"ศ."],[6,"ส."],[7,"อา."]].map(([day,label]) => <label key={day} className="flex items-center gap-1 rounded border px-2 py-1 text-xs">
            <input type="checkbox" checked={schedule.weekdays.includes(Number(day))} onChange={(e) => setSchedule({...schedule,weekdays:e.target.checked?[...schedule.weekdays,Number(day)].sort():schedule.weekdays.filter((value) => value!==Number(day))})}/>{label}
          </label>)}
        </div></fieldset>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs">พัก (นาที)<input min={0} max={720} type="number" className={field+" mt-1 w-full"} value={schedule.break_minutes} onChange={(e) => setSchedule({...schedule,break_minutes:e.target.value})}/></label>
          <label className="text-xs">ผ่อนผันก่อนนับสาย (นาที)<input min={0} max={120} type="number" className={field+" mt-1 w-full"} value={schedule.late_grace_minutes} onChange={(e) => setSchedule({...schedule,late_grace_minutes:e.target.value})}/></label>
        </div>
        <button disabled={busy || !schedule.user_id || !schedule.weekdays.length} className="rounded-lg bg-[#122546] px-4 py-2 text-sm text-white disabled:opacity-50">บันทึกตารางพนักงาน</button>
      </form>}
    </>}
  </section>;
}
