"use client";
import { useCallback,useEffect,useState } from "react";
type EventRow={id:number;event_type:string;occurred_at:string;outside_radius:boolean;approval_status:string;note:string|null};
type CheckinData={account:Record<string,any>;events:EventRow[];can_check_in:boolean;reason?:string};
export default function AttendancePage(){
 const [data,setData]=useState<CheckinData|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 const refresh=useCallback(async()=>{try{const r=await fetch("/api/attendance/check-in",{cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error);setData(d);}catch(e){setError((e as Error).message||"โหลดข้อมูลไม่สำเร็จ");}},[]);
 useEffect(()=>{void refresh();},[refresh]);
 const last=data?.events?.at(-1),action=last?.event_type==="CHECK_IN"?"CHECK_OUT":"CHECK_IN";
 async function submit(){
  if(!navigator.geolocation){setError("อุปกรณ์นี้ไม่รองรับ GPS");return;}
  setBusy(true);setError("");setMessage("");
  navigator.geolocation.getCurrentPosition(async p=>{
   try{const r=await fetch("/api/attendance/check-in",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({event_type:action,latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy_m:p.coords.accuracy})});const d=await r.json();if(!r.ok)throw new Error(d.error);setMessage(d.message+(d.distance_m!=null?" ระยะจากสาขา "+d.distance_m+" เมตร":""));await refresh();}
   catch(e){setError((e as Error).message||"บันทึกเวลาไม่สำเร็จ");}finally{setBusy(false);}
  },()=>{setBusy(false);setError("อ่าน GPS ไม่ได้ กรุณาอนุญาตตำแหน่งบนมือถือ");},{enableHighAccuracy:true,timeout:15000,maximumAge:0});
 }
 const label=(e:EventRow)=>e.event_type==="CHECK_IN"?"เข้างาน":"เลิกงาน";
 return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8"><div className="mx-auto max-w-2xl space-y-5">
  <header><a href="/" className="text-sm text-blue-700 hover:underline">← กลับหน้าหลัก</a><h1 className="mt-2 text-2xl font-bold">เช็คอินพนักงาน</h1><p className="text-sm text-slate-500">ใช้ GPS มือถือตรวจระยะจากสาขาที่กำหนด</p></header>
  {message&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}{error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
  {data&&<section className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">พนักงาน</p><p className="text-lg font-semibold">{data.account.full_name||data.account.username}</p><p className="text-sm text-slate-600">{data.account.department||"บัญชีเจ้าของระบบ"} · {data.account.branch_name||"ยังไม่กำหนดสาขา"}</p>
   {!data.account.employee_id?<div className="mt-5 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">{data.reason||"บัญชีนี้ยังไม่ได้ผูกกับพนักงาน"} <a className="font-semibold underline" href="/admin">สร้างบัญชีพนักงานทดสอบ</a></div>
   :data.account.latitude==null?<div className="mt-5 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">ยังไม่ได้ตั้งพิกัดสาขา <a className="font-semibold underline" href="/admin">ไปตั้งค่าพิกัด</a></div>
   :<div className="mt-5 rounded-xl bg-slate-50 p-4"><p className="text-sm">รัศมีเช็คอิน <strong>{data.account.attendance_radius_m} เมตร</strong></p><p className="mt-1 text-xs text-slate-500">อยู่นอกวงรัศมีจะส่งให้หัวหน้างานอนุมัติ</p><button disabled={busy} onClick={()=>void submit()} className="mt-4 w-full rounded-xl bg-blue-700 px-5 py-3 font-semibold text-white disabled:opacity-60">{busy?"กำลังอ่าน GPS...":action==="CHECK_IN"?"เช็คอินเข้างาน":"เช็คเอาต์เลิกงาน"}</button></div>}
  </section>}
  <section className="rounded-2xl border bg-white p-5 shadow-sm"><h2 className="mb-3 font-semibold">ประวัติวันนี้</h2>{!data?.events?.length?<p className="text-sm text-slate-500">ยังไม่มีรายการลงเวลา</p>:<ol className="space-y-3">{data.events.map(e=><li key={e.id} className="flex items-start justify-between gap-3 border-b pb-3"><div><p className="font-medium">{label(e)}{e.outside_radius?" · นอกพื้นที่":""}</p><p className="text-xs text-slate-500">{new Date(e.occurred_at).toLocaleString("th-TH")}{e.note?" · "+e.note:""}</p></div><span className={e.approval_status==="APPROVED"?"text-xs text-emerald-700":"text-xs text-amber-700"}>{e.approval_status==="APPROVED"?"อนุมัติแล้ว":e.approval_status==="PENDING"?"รออนุมัติ":"ปฏิเสธ"}</span></li>)}</ol>}</section>
 </div></main>;
}
