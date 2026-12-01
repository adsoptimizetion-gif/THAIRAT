"use client";
import {useEffect,useState} from "react";
import {getBangkokDate} from "@/lib/helpers";
type Staff={id:number;full_name:string;branch_id:number|null;branch_name:string|null;started_on:string|null;ended_on:string|null;employment_type:string|null;licence_expires_on:string|null;document_expires_on:string|null};
type Row={user_id:number;full_name:string;branch_id:number|null;branch_name:string|null;date:string;status:string;check_in_at:string|null;check_out_at:string|null};
type Data={staff:Staff[];records:Row[];canEdit:boolean};
const field="rounded-lg border px-3 py-2 text-sm";
const labels:Record<string,string>={absent:"ขาด",leave:"ลา",late:"มาสาย"};
const time=(value:string|null)=>value ? new Date(value).toLocaleTimeString("th-TH",{timeZone:"Asia/Bangkok",hour:"2-digit",minute:"2-digit"}) : "—";

export default function HrEmployment({report}:{report:boolean}){
  const today=getBangkokDate();
  const [year,setYear]=useState(today.slice(0,4));
  const [data,setData]=useState<Data|null>(null);
  const [branch,setBranch]=useState("");
  const [employee,setEmployee]=useState("");
  const [month,setMonth]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [revision,refresh]=useState(0);
  const [draft,setDraft]=useState({id:0,start:"",end:"",type:"monthly",licence:"",document:""});
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/hr/employment?year="+year,{cache:"no-store",signal:controller.signal}).then(async (response)=>{
      const result=await response.json();
      if(!response.ok) throw new Error(result.error);
      if(!controller.signal.aborted) setData(result);
    }).catch((e)=>{if(!controller.signal.aborted){setData(null);setNotice(e.message);}});
    return ()=>controller.abort();
  },[year,revision]);
  const scoped=(row:{branch_id:number|null})=>!branch || String(row.branch_id)===branch;
  const staff=(data?.staff??[]).filter(scoped);
  const records=(data?.records??[]).filter(scoped).filter((r)=>!employee||String(r.user_id)===employee);
  const people=[...new Map([...staff.map((r)=>[r.id,r.full_name] as const),...records.map((r)=>[r.user_id,r.full_name] as const)]).entries()];
  const scopes=[...new Map([...(data?.staff??[]),...(data?.records??[])].filter((r)=>r.branch_id!=null).map((r)=>[r.branch_id,r.branch_name])).entries()];
  const summary=(period:string,status:string)=>records.filter((r)=>r.date.startsWith(period)&&r.status===status).length;
  const deadline=getBangkokDate(new Date(Date.now()+30*86400000));
  async function save(){
    if(busy) return;setBusy(true);
    try{
      const response=await fetch("/api/hr/employment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(draft)});
      const result=await response.json();setNotice(response.ok?"บันทึกแล้ว":result.error);
      if(response.ok) refresh((n)=>n+1);
    } catch {setNotice("บันทึกไม่สำเร็จ");} finally {setBusy(false);}
  }
  async function download(){
    try{
      const x=await import("xlsx"), book=x.utils.book_new();
      x.utils.book_append_sheet(book,x.utils.aoa_to_sheet([["เดือน","ขาด","ลา","สาย"],...Array.from({length:12},(_,i)=>{
        const period=year+"-"+String(i+1).padStart(2,"0");
        return [period,summary(period,"absent"),summary(period,"leave"),summary(period,"late")];
      })]),"12 เดือน");
      x.utils.book_append_sheet(book,x.utils.aoa_to_sheet([["วัน","ชื่อ","สาขา","สถานะ","เข้า","ออก"],
        ...records.map((r)=>[r.date,r.full_name,r.branch_name,labels[r.status],time(r.check_in_at),time(r.check_out_at)])]),"รายวัน");
      x.writeFile(book,"repair-ops-attendance-"+year+".xlsx");
    }catch{setNotice("ส่งออกไม่สำเร็จ");}
  }
  return <section className="space-y-4 rounded-xl border bg-white p-4">
    <h2 className="font-semibold">{report?"รายงานขาด–ลา–สายประจำปี":"ประวัติการจ้างพนักงาน"}</h2>
    {notice&&<p role="status">{notice}</p>}
    {!data&&!notice&&<p>กำลังโหลด…</p>}
    {data&&<>
    <select className={field} aria-label="กรองสาขา" value={branch} onChange={(e)=>{setBranch(e.target.value);setEmployee("");setDraft({...draft,id:0});}}>
      <option value="">ทุกสาขาที่ดูแล</option>{scopes.map(([id,name])=><option key={id} value={String(id)}>{name}</option>)}
    </select>
    {report?<><select className={field} aria-label="ปี ค.ศ." value={year} onChange={(e)=>{setYear(e.target.value);setMonth("");setData(null);setNotice("");}}>
      {Array.from({length:Math.max(1,Number(today.slice(0,4))-1999)},(_,i)=>Number(today.slice(0,4))-i).map((y)=><option key={y}>{y}</option>)}
    </select>
      <select className={field} aria-label="กรองพนักงาน" value={employee} onChange={(e)=>setEmployee(e.target.value)}>
        <option value="">ทุกคน</option>{people.map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
      <button className={field} type="button" onClick={download}>ส่งออก Excel</button>
      <p className="text-sm text-slate-600">ขาด {summary(year,"absent")} · ลา {summary(year,"leave")} · สาย {summary(year,"late")} คน-วัน (นับสถานะที่บันทึกแล้ว)</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Array.from({length:12},(_,i)=>{
        const period=year+"-"+String(i+1).padStart(2,"0");
        return <button key={period} type="button" aria-pressed={month===period} className={field} onClick={()=>setMonth(month===period?"":period)}>
          {period}<br/>ขาด {summary(period,"absent")} · ลา {summary(period,"leave")} · สาย {summary(period,"late")}
        </button>;
      })}</div>
      {month&&<ul className="space-y-1 text-sm">{records.filter((r)=>r.date.startsWith(month)).map((r)=>
        <li key={r.user_id+"-"+r.date}>{r.date} · {r.full_name} · {r.branch_name} · {labels[r.status]} · {time(r.check_in_at)}–{time(r.check_out_at)}</li>)}
        {!records.some((r)=>r.date.startsWith(month))&&<li>ไม่มีรายการในเดือนนี้</li>}
      </ul>}
    </>:<>
      {staff.map((person)=><article key={person.id} className="rounded border p-3 text-sm">
        <strong>{person.full_name}</strong> · {person.branch_name || "ไม่ระบุสาขา"} · เริ่ม {person.started_on || "ยังไม่ตั้ง"} · พ้นสภาพ {person.ended_on || "—"}
        {([["ใบขับขี่",person.licence_expires_on],["เอกสาร",person.document_expires_on]] as const).filter(([,d])=>d&&d<=deadline).map(([label,d])=>
          <p className="text-amber-900" key={label}>{label} {d!<today?"หมดอายุแล้ว":"ใกล้หมดอายุ"} · {d}</p>)}
        {data.canEdit&&<button type="button" className="ml-2 underline" onClick={()=>setDraft({id:person.id,start:person.started_on||"",end:person.ended_on||"",type:person.employment_type||"monthly",licence:person.licence_expires_on||"",document:person.document_expires_on||""})}>แก้ข้อมูล</button>}
      </article>)}
      {draft.id>0&&data.canEdit&&<form className="flex flex-wrap gap-2" onSubmit={(e)=>{e.preventDefault();void save();}}>
        <strong className="w-full">{staff.find((p)=>p.id===draft.id)?.full_name}</strong>
        {([["start","เริ่มงาน"],["end","พ้นสภาพ"],["licence","ใบขับขี่หมดอายุ"],["document","เอกสารหมดอายุ"]] as const).map(([key,label])=><label key={key}>{label}
          <input className={field} type="date" required={key==="start"} value={draft[key]} onChange={(e)=>setDraft({...draft,[key]:e.target.value})}/></label>)}
        <select className={field} aria-label="ประเภทการจ้าง" value={draft.type} onChange={(e)=>setDraft({...draft,type:e.target.value})}>
          <option value="monthly">รายเดือน</option><option value="daily">รายวัน</option><option value="other">อื่น ๆ</option>
        </select><button className={field} disabled={busy}>บันทึก</button>
      </form>}
    </>}
    </>}
  </section>;
}
