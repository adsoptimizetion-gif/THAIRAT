"use client";

import { FormEvent, useState } from "react";

export default function ChangePasswordPage() {
  const [currentPassword,setCurrentPassword]=useState("");
  const [newPassword,setNewPassword]=useState("");
  const [confirmPassword,setConfirmPassword]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response=await fetch("/api/auth/change-password",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({currentPassword,newPassword,confirmPassword}),
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok){setError(result.error||"เปลี่ยนรหัสผ่านไม่สำเร็จ");return;}
      window.location.assign("/");
    } catch { setError("เชื่อมต่อระบบไม่สำเร็จ กรุณาลองอีกครั้ง"); }
    finally { setBusy(false); }
  }

  return <main className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10 text-slate-900">
    <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
      <div className="mb-7"><div className="grid h-11 w-11 place-items-center rounded-xl bg-slate-900 text-lg font-bold text-white">R</div>
        <h1 className="mt-4 text-2xl font-bold">ตั้งรหัสผ่านใหม่</h1>
        <p className="mt-1 text-sm text-slate-500">เพื่อความปลอดภัย กรุณาเปลี่ยนรหัสผ่านเริ่มต้นก่อนใช้งานเมนู RepairOps</p>
      </div>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium">รหัสผ่านปัจจุบัน
          <input autoComplete="current-password" type="password" required value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"/>
        </label>
        <label className="block text-sm font-medium">รหัสผ่านใหม่ (อย่างน้อย 10 ตัวอักษร)
          <input autoComplete="new-password" type="password" minLength={10} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"/>
        </label>
        <label className="block text-sm font-medium">ยืนยันรหัสผ่านใหม่
          <input autoComplete="new-password" type="password" minLength={10} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"/>
        </label>
        {error&&<p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60">{busy?"กำลังบันทึก...":"บันทึกรหัสผ่านใหม่"}</button>
      </form>
    </section>
  </main>;
}
