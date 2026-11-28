"use client";
import { useCallback,useEffect,useMemo,useState } from "react";

type Branch={id:number;branch_name:string};
type Station={id:number;station_code:string;station_name:string;sort_order:number};
type Employee={id:number;employee_code:string;full_name:string;department:string;branch_id:number|null};
type Part={id:number;part_name:string;part_category:string;qty:number};
type Job={id:number;job_no:string;license_plate:string;brand:string|null;model:string|null;target_date:string|null;branch_id:number|null;branch_name:string|null;parts:Part[]};
type Assignment={employee_id:number;name:string;department:string;share_percent:number};
type Task={id:number;repair_job_id:number;job_part_item_id:number;branch_id:number;station_id:number;visit_no:number;status:string;note:string|null;job_no:string;license_plate:string;brand:string|null;model:string|null;target_date:string|null;part_name:string;qty:number;station_name:string;sort_order:number;assignments:Assignment[];events:Array<{event_type:string;created_at:string;note:string|null;employee_name:string|null;actor_name:string|null}>};
const card="rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const input="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
function ChatBox({jobId}:{jobId:number}){
 const [messages,setMessages]=useState<any[]>([]),[value,setValue]=useState(""),[error,setError]=useState("");
 const refresh=useCallback(async()=>{const r=await fetch("/api/jobs/"+jobId+"/messages",{cache:"no-store"});const d=await r.json();if(r.ok)setMessages(d.messages||[]);},[jobId]);
 useEffect(()=>{void refresh();},[refresh]);
 async function send(e:React.FormEvent){e.preventDefault();setError("");const r=await fetch("/api/jobs/"+jobId+"/messages",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:value})});const d=await r.json();if(!r.ok){setError(d.error);return;}setValue("");await refresh();}
 return <div className="mt-3 rounded-lg bg-slate-50 p-3"><h4 className="mb-2 text-sm font-semibold">แชทของรถคันนี้</h4><div className="max-h-44 space-y-2 overflow-y-auto">{messages.map(m=><div key={m.id} className="rounded bg-white p-2 text-sm"><span className="font-semibold">{m.sender_name}</span><span className="ml-2 text-xs text-slate-400">{new Date(m.created_at).toLocaleString("th-TH")}</span><p>{m.message}</p></div>)}{!messages.length&&<p className="text-xs text-slate-500">ยังไม่มีข้อความ</p>}</div><form onSubmit={send} className="mt-2 flex gap-2"><input className={input} value={value} onChange={e=>setValue(e.target.value)} maxLength={4000} placeholder="พิมพ์ข้อความฝากไว้กับใบงาน"/><button className="rounded-lg bg-slate-900 px-3 text-sm font-medium text-white">ส่ง</button></form>{error&&<p className="mt-1 text-xs text-rose-600">{error}</p>}</div>;
}
export default function WorkBoardPage(){
 const [data,setData]=useState<{branches:Branch[];stations:Station[];employees:Employee[];jobs:Job[];tasks:Task[]}>({branches:[],stations:[],employees:[],jobs:[],tasks:[]});
 const [branchId,setBranchId]=useState(""),[jobId,setJobId]=useState(""),[partId,setPartId]=useState(""),[stationId,setStationId]=useState(""),[employeeId,setEmployeeId]=useState(""),[share,setShare]=useState("100"),[secondId,setSecondId]=useState(""),[secondShare,setSecondShare]=useState("0");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{const url="/api/workflow"+(branchId?"?branch_id="+branchId:"");const r=await fetch(url,{cache:"no-store"});const d=await r.json();if(r.ok){setData(d);if(!branchId&&d.branches?.length)setBranchId(String(d.branches[0].id));}else setError(d.error||"โหลดข้อมูลไม่ได้");},[branchId]);
 useEffect(()=>{void refresh();},[refresh]);
 const selectedJob=data.jobs.find(j=>String(j.id)===jobId);
 const employees=data.employees.filter(e=>!branchId||!e.branch_id||String(e.branch_id)===branchId);
 const groups=useMemo(()=>data.stations.map(s=>({station:s,tasks:data.tasks.filter(t=>t.station_id===s.id)})),[data]);
 async function act(action:string,task:Task,extra:Record<string,unknown>={}){
  setBusy(true);setError("");setNotice("");
  const reason=(action==="block"||action==="skip")?window.prompt(action==="block"?"สาเหตุที่งานติดขัด":"เหตุผลที่ข้ามสถานี"):null;
  if((action==="block"||action==="skip")&&!reason){setBusy(false);return;}
  const body={action,task_id:task.id,note:reason||"",...extra};
  const r=await fetch("/api/workflow",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const d=await r.json();if(!r.ok)setError(d.error||"บันทึกไม่สำเร็จ");else{setNotice("บันทึกสถานะงานแล้ว");await refresh();}
  setBusy(false);
 }
 async function assign(task:Task){
  if(!employeeId){setError("เลือกผู้รับผิดชอบก่อน");return;}
  const assignments=[{employee_id:Number(employeeId),share_percent:Number(secondId?share:100)}];
  if(secondId)assignments.push({employee_id:Number(secondId),share_percent:Number(secondShare)});
  setBusy(true);const r=await fetch("/api/workflow",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"assign",task_id:task.id,assignments})});const d=await r.json();if(!r.ok)setError(d.error);else{setNotice("บันทึกผู้รับผิดชอบและสัดส่วนผลงานแล้ว");await refresh();}setBusy(false);
 }
 async function createTask(e:React.FormEvent){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  const assignments=employeeId?[{employee_id:Number(employeeId),share_percent:secondId?Number(share):100},...(secondId?[{employee_id:Number(secondId),share_percent:Number(secondShare)}]:[])]:[];
  const r=await fetch("/api/workflow",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"create",job_part_item_id:Number(partId),station_id:Number(stationId),branch_id:Number(branchId),assignments})});const d=await r.json();if(!r.ok)setError(d.error);else{setNotice("เพิ่มชิ้นงานเข้าสถานีแล้ว");setPartId("");await refresh();}setBusy(false);
 }
 return <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 sm:px-8"><div className="mx-auto max-w-[1600px] space-y-5">
  <header className="flex flex-wrap items-end justify-between gap-3"><div><a href="/" className="text-sm text-blue-700 hover:underline">← หน้าหลัก</a><h1 className="mt-2 text-2xl font-bold">บอร์ดสายพานงานซ่อม</h1><p className="text-sm text-slate-500">แยกติดตามรถและชิ้นงานในแต่ละสถานี</p></div><label className="w-56 text-sm">สาขา<select className={input+" mt-1"} value={branchId} onChange={e=>setBranchId(e.target.value)}>{data.branches.map(b=><option key={b.id} value={b.id}>{b.branch_name}</option>)}</select></label></header>
  {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}{error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
  <section className={card}><h2 className="mb-3 font-semibold">เพิ่มชิ้นงานเข้าสายพาน</h2><form onSubmit={createTask} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
   <label className="text-sm">รถ<select className={input+" mt-1"} value={jobId} onChange={e=>{setJobId(e.target.value);setPartId("");}} required><option value="">เลือกใบงาน</option>{data.jobs.filter(j=>!branchId||String(j.branch_id)===branchId).map(j=><option key={j.id} value={j.id}>{j.job_no} · {j.license_plate}</option>)}</select></label>
   <label className="text-sm">ชิ้นส่วน<select className={input+" mt-1"} value={partId} onChange={e=>setPartId(e.target.value)} required><option value="">เลือกชิ้นส่วน</option>{selectedJob?.parts.map(p=><option key={p.id} value={p.id}>{p.part_name} × {p.qty}</option>)}</select></label>
   <label className="text-sm">สถานี<select className={input+" mt-1"} value={stationId} onChange={e=>setStationId(e.target.value)} required><option value="">เลือกสถานี</option>{data.stations.map(s=><option key={s.id} value={s.id}>{s.station_name}</option>)}</select></label>
   <label className="text-sm">ผู้รับผิดชอบ<select className={input+" mt-1"} value={employeeId} onChange={e=>setEmployeeId(e.target.value)}><option value="">ยังไม่กำหนด</option>{employees.map(e=><option key={e.id} value={e.id}>{e.full_name} · {e.department}</option>)}</select></label>
   <label className="text-sm">ผลงานคนแรก (%)<input className={input+" mt-1"} type="number" min="1" max="100" value={secondId?share:"100"} onChange={e=>setShare(e.target.value)} disabled={!secondId}/></label>
   <div className="flex items-end gap-2"><button type="submit" disabled={busy} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">เพิ่มเข้าคิว</button></div>
   <label className="text-sm">ผู้ช่วยอีกคน (ถ้ามี)<select className={input+" mt-1"} value={secondId} onChange={e=>{setSecondId(e.target.value);if(!e.target.value){setShare("100");setSecondShare("0");}else{setShare("50");setSecondShare("50");}}}><option value="">ไม่แบ่งงาน</option>{employees.filter(e=>String(e.id)!==employeeId).map(e=><option key={e.id} value={e.id}>{e.full_name}</option>)}</select></label>
   {secondId&&<label className="text-sm">ผลงานคนที่สอง (%)<input className={input+" mt-1"} type="number" min="1" max="99" value={secondShare} onChange={e=>setSecondShare(e.target.value)}/><span className="text-xs text-slate-500">รวมสัดส่วนสองคนให้ได้ 100%</span></label>}
  </form></section>
  <div className="flex gap-3 overflow-x-auto pb-3">{groups.map(({station,tasks})=>{
   const jobsByCar=new Map<string,Task[]>();for(const t of tasks){jobsByCar.set(t.job_no,[...(jobsByCar.get(t.job_no)||[]),t]);}
   const done=tasks.filter(t=>t.status==="DONE").length,blocked=tasks.filter(t=>t.status==="BLOCKED").length,open=tasks.filter(t=>!["DONE","CANCELLED"].includes(t.status)).length;
   const total=Math.max(1,tasks.length),g=done/total*100,b=(done+blocked)/total*100;
   return <section key={station.id} className="w-[320px] shrink-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
    <div className="mb-3 flex items-center justify-between gap-2"><div><h2 className="font-bold">{station.station_name}</h2><p className="text-xs text-slate-500">{jobsByCar.size} คัน · {tasks.length} ชิ้น</p></div><div title={"เสร็จ "+done+" / ติดขัด "+blocked+" / คิว "+open} className="h-11 w-11 rounded-full" style={{background:"conic-gradient(#10b981 0% "+g+"%, #f59e0b "+g+"% "+b+"%, #cbd5e1 "+b+"% 100%)"}}/></div>
    <div className="space-y-3">{[...jobsByCar.entries()].map(([jobNo,carTasks])=><article key={jobNo} className="rounded-lg border border-slate-200 p-3">
     <div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{carTasks[0].license_plate}</p><p className="text-xs text-slate-500">{jobNo} · {[carTasks[0].brand,carTasks[0].model].filter(Boolean).join(" ")}</p></div><span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{carTasks[0].target_date||"ไม่กำหนด"}</span></div>
     <div className="mt-2 space-y-2">{carTasks.map(t=><div key={t.id} className="rounded-md bg-slate-50 p-2">
      <div className="flex items-start justify-between"><div><p className="text-sm font-medium">{t.part_name} <span className="text-xs text-slate-500">×{t.qty}</span></p><p className="text-xs text-slate-500">{t.status==="QUEUED"?"รอคิว":t.status==="IN_PROGRESS"?"กำลังซ่อม":t.status==="DONE"?"ช่างแจ้งเสร็จ รอส่งต่อ":t.status==="BLOCKED"?"พักซ่อม":t.status==="REWORK"?"งานแก้":"ยกเลิก"}{t.visit_no>1?" · แก้รอบ "+t.visit_no:""}</p></div></div>
      <p className="mt-1 text-xs">{t.assignments?.length?t.assignments.map(a=>a.name+" "+a.share_percent+"%").join(" / "):"ยังไม่กำหนดช่าง"}</p>
      {t.note&&<p className="mt-1 text-xs text-amber-700">หมายเหตุ: {t.note}</p>}
      <div className="mt-2 flex flex-wrap gap-1">{t.status==="QUEUED"&&<button disabled={busy} onClick={()=>act("start",t)} className="rounded bg-blue-700 px-2 py-1 text-xs text-white">เริ่มงาน</button>}
       {["QUEUED","IN_PROGRESS","REWORK"].includes(t.status)&&<><button disabled={busy} onClick={()=>act("complete",t)} className="rounded bg-emerald-700 px-2 py-1 text-xs text-white">ชิ้นงานเสร็จ</button><button disabled={busy} onClick={()=>act("block",t)} className="rounded bg-amber-500 px-2 py-1 text-xs text-white">พักซ่อม</button><button disabled={busy} onClick={()=>act("skip",t)} className="rounded bg-slate-500 px-2 py-1 text-xs text-white">ข้ามสถานี</button></>}
       {t.status==="BLOCKED"&&<button disabled={busy} onClick={()=>act("resume",t)} className="rounded bg-blue-700 px-2 py-1 text-xs text-white">ทำงานต่อ</button>}
       {t.status==="DONE"&&<><select id={"next-"+t.id} className="max-w-32 rounded border px-1 py-1 text-xs">{data.stations.filter(s=>s.sort_order>t.sort_order).map(s=><option key={s.id} value={s.id}>{s.station_name}</option>)}</select><button disabled={busy} onClick={()=>{const el=document.getElementById("next-"+t.id) as HTMLSelectElement;void act("handoff",t,{next_station_id:Number(el?.value)});}} className="rounded bg-purple-700 px-2 py-1 text-xs text-white">หัวหน้าส่งต่อ</button><button disabled={busy} onClick={()=>act("rework",t,{note:window.prompt("เหตุผลที่ต้องแก้งาน")||"ส่งแก้"})} className="rounded bg-rose-600 px-2 py-1 text-xs text-white">ตีกลับแก้</button></>}
      </div>
      <details className="mt-2"><summary className="cursor-pointer text-xs text-blue-700">แก้ผู้รับผิดชอบ</summary><div className="mt-2 grid grid-cols-2 gap-1"><select className="rounded border p-1 text-xs" value={employeeId} onChange={e=>setEmployeeId(e.target.value)}><option value="">เลือกช่าง</option>{employees.map(e=><option key={e.id} value={e.id}>{e.full_name}</option>)}</select><select className="rounded border p-1 text-xs" value={secondId} onChange={e=>setSecondId(e.target.value)}><option value="">คนเดียว 100%</option>{employees.filter(e=>String(e.id)!==employeeId).map(e=><option key={e.id} value={e.id}>{e.full_name}</option>)}</select><input className="rounded border p-1 text-xs" type="number" value={secondId?share:"100"} onChange={e=>setShare(e.target.value)} disabled={!secondId} placeholder="คนแรก %"/><input className="rounded border p-1 text-xs" type="number" value={secondId?secondShare:"0"} onChange={e=>setSecondShare(e.target.value)} disabled={!secondId} placeholder="คนสอง %"/><button onClick={()=>void assign(t)} className="col-span-2 rounded bg-slate-800 px-2 py-1 text-xs text-white">บันทึกสัดส่วน</button></div></details>
      <details className="mt-2"><summary className="cursor-pointer text-xs text-slate-600">ประวัติสถานี ({t.events?.length||0})</summary><div className="mt-1 space-y-1">{t.events?.map((ev,i)=><p key={i} className="text-xs text-slate-500">{new Date(ev.created_at).toLocaleString("th-TH")} · {ev.event_type} · {ev.employee_name||ev.actor_name||""} {ev.note||""}</p>)}</div></details>
     </div>)}<ChatBox jobId={carTasks[0].repair_job_id}/></div></article>)}</div>
    {tasks.length===0&&<p className="rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-500">ยังไม่มีชิ้นงานในสถานีนี้</p>}
   </section>;
  })}</div>
 </div></main>;
}
