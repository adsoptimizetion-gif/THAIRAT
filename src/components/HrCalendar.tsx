"use client";
import { useEffect, useState } from "react";
import { getBangkokDate } from "@/lib/helpers";

type Holiday = { id:number; date:string; title:string; branch_id:number | null; branch_name:string | null };
type WorkSchedule = { id:number; branch_id:number; user_id:number|null; effective_from:string; starts_at:string; ends_at:string; weekdays:number[]; break_minutes:number; late_grace_minutes:number; full_name:string|null; branch_name:string|null };
type Staff = { id:number; employee_code:string; full_name:string; branch_id:number };
type Shift = { id:number; branch_id:number; user_id:number; work_date:string; starts_at:string; ends_at:string; ends_next_day:boolean; is_day_off:boolean; late_grace_minutes:number; break_minutes:number; late_grace_minutes:number; full_name:string; branch_name:string };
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
  const [pattern, setPattern] = useState("shift");
  const [shiftDraft,setShiftDraft] = useState({branch:"",user_id:"",starts_at:"08:30",ends_at:"17:30",fullDay:false,break_minutes:"60",late_grace_minutes:"5"});
  const [active,setActive] = useState(today);
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const [editor, setEditor] = useState<{person:Staff; date:string|null} | null>(null);
  const [followHolidays, setFollowHolidays] = useState(true);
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
      const response = await fetch("/api/hr/calendar", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) { setNotice(result.error); return; }
      if ("action" in body && ["assign_shift","fill_month","day_off"].includes(String(body.action))) setEditor(null);
      setNotice(result.saved === undefined ? "บันทึกปฏิทินแล้ว" : `เพิ่มตาราง ${result.saved} วัน โดยเก็บวันที่จัดไว้เดิม`);
      setDraft((previous) => ({...previous,id:0,title:""}));
    } catch { setNotice("เชื่อมต่อระบบไม่สำเร็จ"); }
    finally { refresh((x) => x+1); setBusy(false); }
  }

  function openEditor(person: Staff, date: string | null) {
    const existing = data?.shifts.find((item) => item.user_id === person.id && item.work_date === date);
    const rules = data?.schedules.filter((item) => item.branch_id === person.branch_id && item.effective_from <= (date ?? month + "-01")) ?? [];
    const source = (existing?.is_day_off ? undefined : existing) ?? rules.find((item) => item.user_id === person.id) ?? rules.find((item) => item.user_id === null);
    const start = source?.starts_at.slice(0,5) ?? "08:30", end = source?.ends_at.slice(0,5) ?? "17:30";
    setShiftDraft({branch:String(person.branch_id),user_id:String(person.id),starts_at:start,ends_at:end,
      fullDay:!!existing?.ends_next_day && start === end,break_minutes:String(source?.break_minutes ?? 60),late_grace_minutes:String(source?.late_grace_minutes ?? 5)});
    setPattern("sunday");
    setFollowHolidays(true);
    setNotice("");
    setEditor({person,date});
  }
  function saveEditor(action: string) {
    if (!editor) return;
    void save({action,branch:Number(shiftDraft.branch),user_id:Number(shiftDraft.user_id),work_date:editor.date ?? month+"-01",
      starts_at:shiftDraft.starts_at,ends_at:shiftDraft.ends_at,ends_next_day:action !== "day_off" && (shiftDraft.fullDay || shiftDraft.ends_at < shiftDraft.starts_at),
      break_minutes:Number(shiftDraft.break_minutes),late_grace_minutes:Number(shiftDraft.late_grace_minutes),pattern,followHolidays});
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
  const personalPlan = (day: string) => {
    const shift = data?.shifts.find((item) => item.user_id === data.currentUserId && item.work_date === day);
    if (shift) return shift.is_day_off ? undefined : shift;
    if (holidays.some((holiday) => holiday.date === day)) return undefined;
    const rules = data?.schedules.filter((rule) => rule.effective_from <= day) ?? [];
    const rule = rules.find((item) => item.user_id === data?.currentUserId) ?? rules.find((item) => item.user_id === null);
    return rule?.weekdays.includes(new Date(day + "T00:00:00Z").getUTCDay() || 7) ? rule : undefined;
  };
  const plans = !management ? Array.from({ length: count }, (_, index) =>
    personalPlan(month + "-" + String(index + 1).padStart(2, "0"))).filter((plan) => plan !== undefined) : [];
  const minutes = plans.reduce((sum, plan) => {
    const clock = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    const start = clock(plan.starts_at), end = clock(plan.ends_at);
    const overnight = "ends_next_day" in plan ? plan.ends_next_day : end < start;
    return sum + Math.max(0, end - start + (overnight ? 1440 : 0) - plan.break_minutes);
  }, 0);
  return <section className="space-y-4 rounded-xl border bg-white p-4 sm:p-5">
    <h2 className="text-lg font-semibold">ปฏิทินวันหยุดและการทำงาน</h2>
    <div className="flex flex-wrap gap-2">
      <input className={field} aria-label="เดือนปฏิทิน" type="month" value={month} onChange={(e) => {
        if (e.target.value && e.target.value!==month) {setEditor(null);setData(null);setNotice("");setMonth(e.target.value);setActive(e.target.value+"-01");}
      }} />
      {management && data?.all && <select className={field} aria-label="กรองสาขา" value={branch} onChange={(e) => setBranch(e.target.value)}>
        <option value="">ทุกสาขา</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
      </select>}
    </div>
    {management && <p className="text-sm text-slate-600">มา = ลงเวลาปกติ · ลา = บันทึกเป็นวันลา · สาย = ลงเวลาสาย</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {!data && !notice && <p>กำลังโหลดปฏิทิน…</p>}
    {data && <>
      {!management && <p className="text-sm font-semibold">ตามตารางเดือนนี้ {plans.length} วัน · {Math.floor(minutes / 60)} ชม. {minutes % 60} นาที</p>}
      {management && <section className="space-y-3">
        <h3 className="font-semibold">ตารางเวรทั้งเดือน</h3>
        <p className="text-xs text-slate-600">กดชื่อเพื่อตั้งทั้งเดือน หรือกดช่องวันที่เพื่อแก้เฉพาะวัน</p>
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
              <th scope="row" className="sticky left-0 z-10 border-b bg-white p-2 text-left"><button type="button" className="text-left underline" draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", String(person.id))} onClick={() => openEditor(person,null)}>{person.full_name}<span className="block text-xs">ตั้งวันทำงานอัตโนมัติ</span></button></th>
              {Array.from({ length: count }, (_, index) => {
                const date = month + "-" + String(index + 1).padStart(2, "0");
                const shift = data.shifts.find((item) => item.work_date === date && item.user_id === person.id && item.branch_id === person.branch_id);
                const rule = data.schedules.find((item) => item.user_id === person.id && item.branch_id === person.branch_id && item.effective_from <= date)
                  ?? data.schedules.find((item) => item.user_id === null && item.branch_id === person.branch_id && item.effective_from <= date);
                const holiday = holidays.some((item) => item.date === date && (item.branch_id === null || item.branch_id === person.branch_id));
                const day = new Date(date + "T00:00:00Z").getUTCDay() || 7;
                const working = rule?.weekdays.includes(day) && !holiday;
                return <td key={date} className="border-b border-l p-1">
                  <button type="button" className="w-full rounded px-1 py-2 hover:bg-indigo-50"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      const dragged = data.staff.find((item) => String(item.id) === event.dataTransfer.getData("text/plain"));
                      if (dragged) openEditor(dragged,date);
                    }}
                    onClick={() => openEditor(person,date)}>
                    {shift?.is_day_off ? "วันหยุด" : shift ? `${shift.starts_at.slice(0,5)}–${shift.ends_at.slice(0,5)}${shift.ends_next_day ? " +1" : ""}` :
                      working && rule ? `${rule.starts_at.slice(0,5)}–${rule.ends_at.slice(0,5)}` :
                      holiday ? "วันหยุดบริษัท" : rule ? "วันหยุดประจำ" : "รอกำหนดกะ"}
                    {shift && !shift.is_day_off && holiday && <span className="block text-indigo-800">ทำงานวันหยุด</span>}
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
          const plan = management ? undefined : personalPlan(date);
          const log = data.attendance.find((r) => r.date===date);
          const shifts = (data.shifts ?? []).filter((item) => item.work_date===date && (!branch || String(item.branch_id)===branch));
          return <button key={date} className={`min-h-24 rounded border px-1 py-1 text-left ${active===date ? "ring-2 ring-[#122546]" : ""} ${events.length ? "bg-indigo-50 text-indigo-900" : "bg-white"}`}
            type="button" aria-pressed={active===date}
            onClick={() => {setActive(date);setDraft((p) => ({...p,id:0,date,title:""}));}}>
            <span className="font-semibold">{index+1}</span>
            {events.length > 0 && <span className="block truncate">วันหยุด {events.length>1 ? events.length : ""}</span>}
            {management && <span className="block tabular-nums"><span className="block text-emerald-800">มา {total.present}</span><span className="block text-indigo-800">ลา {total.leave}</span><span className="block text-amber-900">สาย {total.late}</span><span className="block text-slate-600">จัดกะ {shifts.filter((item) => !item.is_day_off).length}</span></span>}
            {plan && !shifts.length && <span className="block">{plan.starts_at.slice(0,5)}–{plan.ends_at.slice(0,5)}</span>}
            {log && <span className="block truncate">{labels[log.status] ?? log.status}</span>}
            {log?.check_in_at && <span className="block whitespace-nowrap tabular-nums">เข้า {show(log.check_in_at)}</span>}
            {log?.check_out_at && <span className="block whitespace-nowrap tabular-nums">ออก {show(log.check_out_at)}</span>}
            {shifts.slice(0,2).map((item) => <span key={item.id} className="mt-1 block truncate rounded bg-sky-100 px-1 text-[9px] text-sky-950">{item.full_name} {item.is_day_off ? "วันหยุด" : item.starts_at.slice(0,5)+"–"+item.ends_at.slice(0,5)}{item.ends_next_day?" +1":""}</span>)}
            {shifts.length>2 && <span className="block text-[9px]">+{shifts.length-2} กะ</span>}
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
            <span><b>{item.full_name}</b> · {item.branch_name} · {item.is_day_off ? "วันหยุด" : item.starts_at.slice(0,5)+"–"+item.ends_at.slice(0,5)}{item.ends_next_day?" (ข้ามวัน)":""}{item.starts_at===item.ends_at&&item.ends_next_day?" (24 ชม.)":""}</span>
            {management && <button type="button" disabled={busy} className="text-rose-700 underline" onClick={() => void removeShift(item)}>ลบกะ</button>}
          </div>)}
          {!activeShifts.length && <p className="text-xs text-slate-500">ยังไม่มีกะที่จัดไว้วันนี้ </p>}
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
          return <p>ตารางงาน: {!daily && holidays.some((holiday) => holiday.date === active) ? "วันหยุดบริษัท" : daily?.is_day_off ? "วันหยุด" : daily ? `กะ ${daily.starts_at.slice(0,5)}–${daily.ends_at.slice(0,5)}${daily.ends_next_day?" (ข้ามวัน)":""}` : mine ? (works ? `เข้างาน ${mine.starts_at.slice(0,5)}–${mine.ends_at.slice(0,5)}` : "วันหยุดประจำสัปดาห์") : "ยังไม่มีตารางงาน"}</p>;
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
      {management && editor && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
        <form role="dialog" aria-modal="true" aria-label="จัดตารางพนักงาน" className="w-full max-w-lg space-y-4 rounded-xl bg-white p-5" onSubmit={(event) => {
          event.preventDefault();
          saveEditor(editor.date ? "assign_shift" : "fill_month");
        }}>
          <h3 className="font-semibold">{editor.person.full_name} · {editor.date ?? month}</h3>
          {!editor.date && <div className="space-y-2">
            <label className="block">รูปแบบ <select className={field} value={pattern} onChange={(event) => setPattern(event.target.value)}>
              <option value="sunday">หยุดวันอาทิตย์</option><option value="weekend">หยุดเสาร์–อาทิตย์</option>
            </select></label>
            <label className="flex gap-2"><input type="checkbox" checked={followHolidays} onChange={(event) => setFollowHolidays(event.target.checked)} />หยุดตามวันหยุดบริษัทในปฏิทิน</label>
            <p className="text-xs text-slate-600">เติมเฉพาะวันที่ยังไม่ได้จัดกะหรือกำหนดวันหยุด</p>
          </div>}
          <div className="grid grid-cols-2 gap-2">
            <label>เวลาเข้า<input required type="time" className={field+" block w-full"} value={shiftDraft.starts_at} onChange={(event) => setShiftDraft({...shiftDraft,starts_at:event.target.value,fullDay:false})}/></label>
            <label>เวลาออก<input required type="time" className={field+" block w-full"} value={shiftDraft.ends_at} onChange={(event) => setShiftDraft({...shiftDraft,ends_at:event.target.value,fullDay:false})}/></label>
            <label>พัก (นาที)<input required type="number" min={0} max={720} className={field+" block w-full"} value={shiftDraft.break_minutes} onChange={(event) => setShiftDraft({...shiftDraft,break_minutes:event.target.value})}/></label>
            <label>ผ่อนผันสาย (นาที)<input required type="number" min={0} max={120} className={field+" block w-full"} value={shiftDraft.late_grace_minutes} onChange={(event) => setShiftDraft({...shiftDraft,late_grace_minutes:event.target.value})}/></label>
          </div>
          {editor.date && shiftDraft.starts_at === shiftDraft.ends_at && <label className="flex gap-2"><input type="checkbox" checked={shiftDraft.fullDay} onChange={(event) => setShiftDraft({...shiftDraft,fullDay:event.target.checked})}/>กะ 24 ชั่วโมง</label>}
          {notice && <p role="status" className="text-sm">{notice}</p>}
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className="rounded-lg bg-[#122546] px-4 py-2 text-white">{editor.date ? "บันทึกเวลา" : "เติมตารางทั้งเดือน"}</button>
            {editor.date && <button type="button" disabled={busy} className={field} onClick={() => saveEditor("day_off")}>กำหนดเป็นวันหยุด</button>}
            <button type="button" disabled={busy} className={field} onClick={() => setEditor(null)}>ยกเลิก</button>
          </div>
        </form>
      </div>}
    </>}
  </section>;
}
