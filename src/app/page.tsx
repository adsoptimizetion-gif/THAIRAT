"use client";

import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";

type Module = "overview" | "calendar" | "jobs" | "history" | "technicians" | "inventory" | "hr" | "admin";
type Row = Record<string, any>;
type OpsUser = { employeeId: string; employeeCode: string; employeeName: string; employeeRole: string; branchName: string; role: string; branches: string[]; permissions: string[] };
type Notice = { text: string; error?: boolean } | null;

const nav: { id: Module; permission: string; label: string; short: string }[] = [
  { id: "overview", permission: "OVERVIEW", label: "ภาพรวม", short: "OVERVIEW" },
  { id: "calendar", permission: "CALENDAR", label: "ปฏิทินรถ", short: "CALENDAR" },
  { id: "jobs", permission: "JOBS", label: "รายการรถ / จัดช่าง", short: "JOBS & TECHNICIAN ASSIGNMENTS" },
  { id: "history", permission: "HISTORY", label: "ประวัติลงข้อมูลครบ", short: "ASSIGNMENT HISTORY" },
  { id: "technicians", permission: "TECHNICIANS", label: "สรุปผลงานช่าง", short: "TECHNICIAN SUMMARY" },
  { id: "inventory", permission: "INVENTORY", label: "สต๊อกอะไหล่และวัสดุ", short: "INVENTORY / STOCK" },
  { id: "hr", permission: "HR", label: "HR / เช็คอิน / ลา", short: "HR & ATTENDANCE" },
  { id: "admin", permission: "ADMIN", label: "ตั้งค่าสิทธิ์", short: "ADMIN SETTINGS" },
];

const roleLabels: Record<string, string> = { OWNER: "เจ้าของระบบ", MANAGER: "ผู้จัดการสาขา", DISPATCHER: "ผู้จัดงาน", TECHNICIAN: "ช่าง", HR: "HR", INVENTORY: "คลังสินค้า", QC: "ตรวจคุณภาพ" };
const moduleLabels: Record<string, string> = { OVERVIEW: "ภาพรวม", CALENDAR: "ปฏิทินรถ", JOBS: "รายการรถ / จัดช่าง", HISTORY: "ประวัติ", TECHNICIANS: "สรุปผลงานช่าง", INVENTORY: "สต๊อก", HR: "HR / เช็คอิน / ลา" };

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const details = Array.isArray(payload.details) ? payload.details.join("\n") : "";
    throw new Error([payload.error || `Request failed (${response.status})`, details].filter(Boolean).join("\n"));
  }
  return payload as T;
}

function Panel({ title, description, children, className = "" }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 ${className}`}><div className="mb-5"><h2 className="text-lg font-semibold text-slate-900">{title}</h2>{description && <p className="mt-1 text-sm text-slate-500">{description}</p>}</div>{children}</section>;
}

function Metric({ label, value, tone = "teal", hint, onClick }: { label: string; value: unknown; tone?: string; hint?: string; onClick?: () => void }) {
  const colors: Record<string, string> = { blue: "border-l-blue-500", amber: "border-l-amber-500", green: "border-l-emerald-500", rose: "border-l-rose-500", teal: "border-l-teal-700" };
  return <button type="button" onClick={onClick} className={`rounded-2xl border border-slate-200 border-l-4 ${colors[tone] || colors.teal} bg-white p-5 text-left shadow-sm ${onClick ? "transition hover:-translate-y-0.5 hover:shadow-md" : "cursor-default"}`}><p className="text-sm font-medium text-slate-500">{label}</p><p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value == null ? "—" : String(value)}</p>{hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}</button>;
}

function Input({ label, name, type = "text", required = false, placeholder = "", step, value, onChange, min }: { label: string; name: string; type?: string; required?: boolean; placeholder?: string; step?: string; value?: string | number; onChange?: (value: string) => void; min?: string | number }) {
  return <label className="block text-sm font-medium text-slate-700">{label}<input name={name} type={type} required={required} placeholder={placeholder} step={step} min={min} value={onChange ? value : undefined} defaultValue={onChange ? undefined : value} onChange={onChange ? (event) => onChange(event.target.value) : undefined} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-700 focus:ring-2 focus:ring-teal-100" /></label>;
}

function Select({ label, name, options, required = false, value, onChange }: { label: string; name: string; options: [string, string][]; required?: boolean; value?: string; onChange?: (value: string) => void }) {
  return <label className="block text-sm font-medium text-slate-700">{label}<select name={name} required={required} value={value} onChange={onChange ? (event) => onChange(event.target.value) : undefined} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100">{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
}

function Submit({ children = "บันทึก", busy = false }: { children?: ReactNode; busy?: boolean }) {
  return <button disabled={busy} className="rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-900 disabled:cursor-wait disabled:opacity-60">{busy ? "กำลังบันทึก…" : children}</button>;
}

function DataTable({ rows, columns, empty = "ยังไม่มีข้อมูล" }: { rows: Row[]; columns: [string, (row: Row) => ReactNode][]; empty?: string }) {
  if (!rows.length) return <div className="rounded-xl border border-dashed border-slate-200 px-5 py-10 text-center text-sm text-slate-500">{empty}</div>;
  return <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="min-w-full divide-y divide-slate-200 text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{columns.map(([heading]) => <th key={heading} className="whitespace-nowrap px-4 py-3 font-semibold">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100 bg-white">{rows.map((row, index) => <tr key={String(row.id ?? row.erp_report_id ?? row.employee_id ?? index)} className="hover:bg-slate-50">{columns.map(([heading, render]) => <td key={heading} className="whitespace-nowrap px-4 py-3 text-slate-700">{render(row)}</td>)}</tr>)}</tbody></table></div>;
}

function cleanText(value: unknown, fallback = "—") { return value == null || value === "" ? fallback : String(value); }
function dateText(value: unknown) {
  if (!value) return "—";
  const text = String(value).slice(0, 10);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${Number(match[3])}/${Number(match[2])}/${Number(match[1]) + 543}` : text;
}
function stampText(value: unknown) { return value ? new Date(String(value)).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "—"; }
function numberText(value: unknown) { return Number(value || 0).toLocaleString("th-TH"); }
function bangkokDate() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
function bangkokMonth() { return bangkokDate().slice(0, 7); }
function queryBranch(branch: string) { return branch ? `&branch=${encodeURIComponent(branch)}` : ""; }

export default function HomePage() {
  const [user, setUser] = useState<OpsUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [active, setActive] = useState<Module>("overview");
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [branch, setBranch] = useState("");
  const [branches, setBranches] = useState<Row[]>([]);
  const [overview, setOverview] = useState<Row | null>(null);
  const [month, setMonth] = useState(bangkokMonth());
  const [selectedDay, setSelectedDay] = useState("");
  const [jobs, setJobs] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [selectedJobId, setSelectedJobId] = useState("");
  const [stations, setStations] = useState<Row[]>([]);
  const [employees, setEmployees] = useState<Row[]>([]);
  const [jobParts, setJobParts] = useState<Row[]>([]);
  const [assignments, setAssignments] = useState<Row[]>([]);
  const [jobMessages, setJobMessages] = useState<Row[]>([]);
  const [techReport, setTechReport] = useState<Row>({ records: [], summary: [] });
  const [techFrom, setTechFrom] = useState(`${bangkokMonth()}-01`);
  const [techTo, setTechTo] = useState(bangkokDate());
  const [inventory, setInventory] = useState<Row[]>([]);
  const [attendance, setAttendance] = useState<Row[]>([]);
  const [workDate, setWorkDate] = useState(bangkokDate());
  const [leaveRequests, setLeaveRequests] = useState<Row[]>([]);
  const [adminData, setAdminData] = useState<Row | null>(null);
  const [adminEmployeeId, setAdminEmployeeId] = useState("");
  const [adminRole, setAdminRole] = useState("TECHNICIAN");
  const [adminBranches, setAdminBranches] = useState<string[]>([]);
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const [branchSettings, setBranchSettings] = useState<Row[]>([]);

  const allowed = (permission: string) => user?.role === "OWNER" || Boolean(user?.permissions?.includes(permission));
  const visibleNav = nav.filter((item) => item.id === "admin" ? user?.role === "OWNER" : allowed(item.permission));
  const currentHeader = nav.find((item) => item.id === active) || nav[0];
  const selectedJob = jobs.find((job) => String(job.erp_report_id) === selectedJobId) || null;
  const visibleJobs = useMemo(() => jobs.filter((job) => [job.job_no, job.plate_number, job.make, job.model, job.vin_no].some((value) => String(value || "").toLowerCase().includes(search.toLowerCase()))), [jobs, search]);

  useEffect(() => {
    api<{ user: OpsUser }>("/api/auth/me").then((result) => setUser(result.user)).catch(() => setUser(null)).finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    if (user.role !== "OWNER" && user.branches.length === 1) setBranch(user.branches[0]);
    Promise.all([
      api<Row[]>("/api/branches").then(setBranches).catch(() => setBranches([])),
      allowed("OVERVIEW") || allowed("CALENDAR") ? api<Row>(`/api/overview?month=${month}${queryBranch(branch)}`).then(setOverview).catch((error) => setNotice({ text: error.message, error: true })) : Promise.resolve(),
      allowed("JOBS") || allowed("HISTORY") || allowed("CALENDAR") ? api<Row[]>(`/api/jobs?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`).then(setJobs).catch((error) => setNotice({ text: error.message, error: true })) : Promise.resolve(),
      allowed("JOBS") || allowed("TECHNICIANS") ? api<Row[]>("/api/stations").then(setStations).catch(() => setStations([])) : Promise.resolve(),
      allowed("JOBS") || allowed("TECHNICIANS") || allowed("HR") ? api<Row[]>("/api/employees").then(setEmployees).catch(() => setEmployees([])) : Promise.resolve(),
    ]);
  }, [user, branch, month]);

  useEffect(() => {
    if (!user) return;
    if (active === "overview" || active === "calendar") {
      if (allowed("OVERVIEW") || allowed("CALENDAR")) api<Row>(`/api/overview?month=${month}${queryBranch(branch)}`).then(setOverview).catch((error) => setNotice({ text: error.message, error: true }));
      if (allowed("JOBS") || allowed("CALENDAR")) api<Row[]>(`/api/jobs?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`).then(setJobs).catch(() => undefined);
    }
    if (active === "jobs" || active === "history") {
      setLoading(true);
      api<Row[]>(`/api/jobs?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`).then(setJobs).catch((error) => setNotice({ text: error.message, error: true })).finally(() => setLoading(false));
      api<Row[]>("/api/stations").then(setStations).catch(() => undefined);
      api<Row[]>("/api/employees").then(setEmployees).catch(() => undefined);
    }
    if (active === "technicians") {
      setLoading(true);
      api<Row>(`/api/parts?from=${techFrom}&to=${techTo}${queryBranch(branch)}`).then(setTechReport).catch((error) => setNotice({ text: error.message, error: true })).finally(() => setLoading(false));
    }
    if (active === "inventory") {
      setLoading(true);
      api<Row[]>(`/api/inventory?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`).then(setInventory).catch((error) => setNotice({ text: error.message, error: true })).finally(() => setLoading(false));
    }
    if (active === "hr") {
      setLoading(true);
      Promise.all([
        api<Row[]>(`/api/attendance?date=${workDate}${queryBranch(branch)}`).then(setAttendance),
        api<Row[]>("/api/leave").then(setLeaveRequests),
      ]).catch((error) => setNotice({ text: error.message, error: true })).finally(() => setLoading(false));
    }
    if (active === "admin") {
      setLoading(true);
      Promise.all([api<Row>("/api/admin/access").then(setAdminData), api<Row[]>("/api/branches").then(setBranchSettings)])
        .catch((error) => setNotice({ text: error.message, error: true })).finally(() => setLoading(false));
    }
  }, [user, active, branch, month, workDate, techFrom, techTo]);

  useEffect(() => {
    const staff = adminData?.employees?.find((item: Row) => String(item.employee_id) === adminEmployeeId);
    if (staff) { setAdminRole(staff.repair_ops_role || "TECHNICIAN"); setAdminBranches(staff.allowed_branches || [staff.branch_name].filter(Boolean)); setAdminPermissions(staff.permissions || []); }
  }, [adminData, adminEmployeeId]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try { await api("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) }); const session = await api<{ user: OpsUser }>("/api/auth/me"); setUser(session.user); setActive("overview"); setPassword(""); }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null); setAdminData(null); setNotice(null);
  }

  async function postForm(event: FormEvent<HTMLFormElement>, url: string, success = "บันทึกข้อมูลเรียบร้อย") {
    event.preventDefault(); setBusy(true); setNotice(null);
    const formElement = event.currentTarget;
    const body = Object.fromEntries(new FormData(formElement).entries());
    try {
      await api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setNotice({ text: success }); formElement.reset();
      if (url === "/api/inventory") setInventory(await api<Row[]>(`/api/inventory?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`));
      if (url === "/api/leave") setLeaveRequests(await api<Row[]>("/api/leave"));
    }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function importExcel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); setBusy(true); setNotice(null);
    try { const result = await api<{ imported: number }>("/api/jobs/import", { method: "POST", body: form }); setNotice({ text: `นำเข้าและปรับปรุงข้อมูลแล้ว ${result.imported} ใบงาน` }); const rows = await api<Row[]>(`/api/jobs?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`); setJobs(rows); }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function openJob(job: Row) {
    setSelectedJobId(String(job.erp_report_id)); setNotice(null);
    try {
      const [data, messages] = await Promise.all([
        api<{ parts: Row[]; assignments: Row[] }>(`/api/assignments?erp_report_id=${job.erp_report_id}`),
        api<Row[]>(`/api/job-messages?erp_report_id=${job.erp_report_id}`),
      ]);
      setJobParts(data.parts); setAssignments(data.assignments); setJobMessages(messages);
    }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
  }

  async function sendJobMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedJob) return;
    const form = new FormData(event.currentTarget);
    const message = String(form.get("message") ?? "").trim();
    if (!message) return;
    setBusy(true); setNotice(null);
    try {
      const formElement = event.currentTarget;
      const saved = await api<Row>("/api/job-messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ erp_report_id: selectedJob.erp_report_id, message }) });
      setJobMessages((current) => [...current, saved]); formElement.reset();
    } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedJob) return;
    const form = Object.fromEntries(new FormData(event.currentTarget).entries()); setBusy(true); setNotice(null);
    try {
      await api("/api/assignments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      setNotice({ text: "บันทึกผู้รับผิดชอบชิ้นงานแล้ว" });
      await openJob(selectedJob);
      const rows = await api<Row[]>(`/api/jobs?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`); setJobs(rows);
    } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function completeAssignmentRecord(job: Row) {
    setBusy(true); setNotice(null);
    try { await api("/api/jobs", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ erp_report_id: job.erp_report_id, assignment_complete: true }) }); setNotice({ text: "บันทึกใบงานลงประวัติเรียบร้อย" }); const rows = await api<Row[]>(`/api/jobs?${branch ? `branch=${encodeURIComponent(branch)}` : ""}`); setJobs(rows); }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function attendanceAction(action: "CHECK_IN" | "CHECK_OUT") {
    if (!navigator.geolocation) { setNotice({ text: "เบราว์เซอร์นี้ไม่รองรับการระบุตำแหน่ง", error: true }); return; }
    setBusy(true); setNotice({ text: "กำลังอ่านตำแหน่ง GPS…" });
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        await api("/api/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy_m: position.coords.accuracy }) });
        setNotice({ text: action === "CHECK_IN" ? "บันทึกเวลาเข้างานแล้ว" : "บันทึกเวลาเลิกงานแล้ว" });
        const records = await api<Row[]>(`/api/attendance?date=${workDate}${queryBranch(branch)}`); setAttendance(records);
      } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
      finally { setBusy(false); }
    }, () => { setBusy(false); setNotice({ text: "อ่านตำแหน่งไม่ได้ กรุณาอนุญาต Location และเปิด GPS แล้วลองอีกครั้ง", error: true }); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }

  async function decideLeave(id: number, status: "APPROVED" | "REJECTED") {
    setBusy(true); setNotice(null);
    try { await api("/api/leave", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status }) }); setLeaveRequests(await api<Row[]>("/api/leave")); setNotice({ text: status === "APPROVED" ? "อนุมัติคำขอลาแล้ว" : "ปฏิเสธคำขอลาแล้ว" }); }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function setAttendanceStatus(row: Row, status: string) {
    setBusy(true); setNotice(null);
    try {
      await api("/api/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "SET_STATUS", employee_id: row.employee_id, branch_name: row.branch_name, status }) });
      setAttendance(await api<Row[]>(`/api/attendance?date=${workDate}${queryBranch(branch)}`));
      setNotice({ text: `ปรับสถานะ ${row.employee_name} แล้ว` });
    } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function saveAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!adminEmployeeId) return;
    setBusy(true); setNotice(null);
    try {
      await api("/api/admin/access", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ employee_id: adminEmployeeId, role: adminRole, branches: adminBranches, permissions: adminPermissions }) });
      setNotice({ text: "บันทึกบทบาท สาขา และสิทธิ์เมนูเรียบร้อย" }); setAdminData(await api<Row>("/api/admin/access"));
    } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  async function saveBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const body = Object.fromEntries(new FormData(event.currentTarget).entries()); setBusy(true); setNotice(null);
    try { await api("/api/branches", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); setNotice({ text: "บันทึกพิกัดและรัศมีสาขาแล้ว" }); setBranchSettings(await api<Row[]>("/api/branches")); }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }

  function setMonthOffset(offset: number) {
    const current = new Date(`${month}-01T12:00:00`); current.setMonth(current.getMonth() + offset);
    setMonth(`${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, "0")}`); setSelectedDay("");
  }

  if (authLoading) return <main className="grid min-h-screen place-items-center bg-slate-50 text-slate-500">กำลังตรวจสอบบัญชี…</main>;
  if (!user) return <main className="grid min-h-screen place-items-center bg-[#f5f7f6] p-4"><section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-xl"><div className="mb-6 flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-teal-800 text-lg font-bold text-white">R</div><div><p className="text-lg font-bold">RepairOps</p><p className="text-sm text-slate-500">เข้าสู่ระบบด้วยบัญชีพนักงาน RIZENIC</p></div></div>{notice && <p role="alert" className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{notice.text}</p>}<form onSubmit={login} className="space-y-4"><Input label="ชื่อผู้ใช้" name="username" required value={username} onChange={setUsername} /><Input label="รหัสผ่าน" name="password" type="password" required value={password} onChange={setPassword} /><Submit busy={busy}>เข้าสู่ระบบ</Submit></form></section></main>;

  const attendanceSelf = attendance.find((row) => String(row.employee_id) === user.employeeId);
  const monthData = new Map<string, Row>((overview?.calendar || []).map((day: Row) => [String(day.day).slice(0, 10), day] as [string, Row]));
  const monthlyTotals = (overview?.calendar || []).reduce((totals: Row, day: Row) => ({ received: totals.received + Number(day.received || 0), repaired: totals.repaired + Number(day.repaired || 0), delivered: totals.delivered + Number(day.delivered || 0) }), { received: 0, repaired: 0, delivered: 0 });
  const leaveByDay = new Map<string, { approved: number; pending: number }>();
  const monthStartKey = `${month}-01`, monthEndKey = `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, "0")}`;
  for (const leave of leaveRequests) {
    const start = String(leave.start_date).slice(0, 10), end = String(leave.end_date).slice(0, 10);
    const from = start < monthStartKey ? monthStartKey : start, to = end > monthEndKey ? monthEndKey : end;
    for (let cursor = new Date(`${from}T12:00:00Z`), last = new Date(`${to}T12:00:00Z`); cursor <= last; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const key = cursor.toISOString().slice(0, 10), count = leaveByDay.get(key) || { approved: 0, pending: 0 };
      if (leave.status === "APPROVED") count.approved++; else if (leave.status === "PENDING") count.pending++;
      leaveByDay.set(key, count);
    }
  }
  const firstDate = new Date(`${month}-01T12:00:00`);
  const daysInMonth = new Date(firstDate.getFullYear(), firstDate.getMonth() + 1, 0).getDate();
  const mondayOffset = (firstDate.getDay() + 6) % 7;
  const calendarSlots: (number | null)[] = [...Array(mondayOffset).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
  const monthTitle = firstDate.toLocaleDateString("th-TH", { month: "long", year: "numeric" });
  const maxDaily = Math.max(1, ...(overview?.calendar || []).flatMap((day: Row) => [Number(day.received), Number(day.repaired), Number(day.delivered)]));
  const selectedDayJobs = selectedDay ? jobs.filter((job) => job.received_at?.slice(0, 10) === selectedDay || job.repair_finished_at?.slice(0, 10) === selectedDay || job.delivered_at?.slice(0, 10) === selectedDay) : [];
  const historyJobs = jobs.filter((job) => job.assignment_completed_at);
  const branchOptions: [string, string][] = [["", user.role === "OWNER" ? "ทุกสาขา" : "เลือกสาขา"], ...branches.map((item) => [String(item.branch_name), String(item.branch_name)] as [string, string])];

  return <main className="min-h-screen bg-[#f5f7f6] text-slate-900"><div className="mx-auto flex min-h-screen max-w-[1680px]">
    <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white p-5 lg:block"><div className="mb-8 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-teal-800 text-sm font-bold text-white">R</div><div><p className="font-bold tracking-wide">RepairOps</p><p className="text-xs text-slate-500">Body & Paint Operations</p></div></div><p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">เมนูระบบ</p><nav className="space-y-1">{visibleNav.map((item) => <button key={item.id} onClick={() => { setActive(item.id); setNotice(null); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${active === item.id ? "bg-teal-50 font-semibold text-teal-900" : "text-slate-600 hover:bg-slate-50"}`}><span className="grid h-7 w-7 place-items-center rounded-lg bg-slate-50 text-xs font-bold text-teal-800">{item.id === "overview" ? "⌂" : item.id === "calendar" ? "▦" : item.id === "jobs" ? "▤" : item.id === "history" ? "◷" : item.id === "technicians" ? "♙" : item.id === "inventory" ? "▣" : item.id === "hr" ? "◉" : "⚙"}</span>{item.label}</button>)}</nav><div className="mt-8 rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-700">ผู้ใช้งาน</p><p className="mt-1 text-sm font-medium">{user.employeeName}</p><p className="text-xs text-slate-500">{roleLabels[user.role] || user.role} · {user.branchName}</p><button onClick={() => void logout()} className="mt-3 text-xs font-semibold text-rose-700 hover:underline">ออกจากระบบ</button></div></aside>

    <div className="min-w-0 flex-1"><header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-8"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-teal-800">{currentHeader.short}</p><h1 className="text-lg font-semibold sm:text-xl">{currentHeader.label}</h1><p className="text-xs text-slate-500">{user.employeeName} · {roleLabels[user.role] || user.role}</p></div><div className="flex items-center gap-2">{(user.role === "OWNER" || user.branches.length > 1) && <select aria-label="เลือกสาขา" value={branch} onChange={(event) => setBranch(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">{branchOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}<button onClick={() => void logout()} className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 lg:hidden">ออก</button></div></div><nav className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:hidden">{visibleNav.map((item) => <button key={item.id} onClick={() => setActive(item.id)} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium ${active === item.id ? "bg-teal-800 text-white" : "bg-slate-100 text-slate-600"}`}>{item.label}</button>)}</nav></header>

    <div className="space-y-6 p-4 sm:p-8">{notice && <div role="status" className={`whitespace-pre-line rounded-xl px-4 py-3 text-sm ${notice.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{notice.text}</div>}{loading && <p className="text-sm text-slate-500">กำลังโหลดข้อมูล…</p>}

      {(active === "overview" || active === "calendar") && <>
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-semibold tracking-tight">{active === "overview" ? "ภาพรวมงานซ่อม" : "ปฏิทินรถ"}</h2><p className="mt-1 text-sm text-slate-500">ยอดรถอ้างอิงวันรับรถ วันซ่อมเสร็จ และวันส่งมอบจากข้อมูลที่นำเข้า</p></div><div className="flex items-center gap-2"><button onClick={() => setMonthOffset(-1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2">‹</button><span className="min-w-36 text-center font-semibold">{monthTitle}</span><button onClick={() => setMonthOffset(1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2">›</button></div></div>
        {active === "overview" && <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric label="รถเข้า · วันนี้" value={overview?.today?.received_today} tone="blue" onClick={() => { setActive("calendar"); setSelectedDay(bangkokDate()); }} /><Metric label="ซ่อมเสร็จ · วันนี้" value={overview?.today?.repaired_today} tone="amber" onClick={() => { setActive("calendar"); setSelectedDay(bangkokDate()); }} /><Metric label="ส่งมอบ · วันนี้" value={overview?.today?.delivered_today} tone="green" onClick={() => { setActive("calendar"); setSelectedDay(bangkokDate()); }} /><Metric label="รถคงค้าง" value={overview?.today?.backlog} tone="rose" hint="รับรถแล้ว แต่ยังไม่มีวันที่ส่งมอบ" /></div><div className="grid gap-4 sm:grid-cols-3"><Metric label="รถเข้า · สะสมเดือนนี้" value={monthlyTotals.received} tone="blue" /><Metric label="ซ่อมเสร็จ · สะสมเดือนนี้" value={monthlyTotals.repaired} tone="amber" /><Metric label="ส่งมอบ · สะสมเดือนนี้" value={monthlyTotals.delivered} tone="green" /></div><div className="grid gap-4 sm:grid-cols-3"><Metric label="รายการสต๊อก" value={overview?.inventory?.items} hint={`ต่ำกว่าจุดเตือน ${overview?.inventory?.low_stock ?? 0} รายการ`} /><Metric label="พนักงานเช็คอินวันนี้" value={overview?.attendance?.checked_in} hint={`พนักงานในขอบเขต ${overview?.employees?.total ?? 0} คน`} /><Metric label="ช่างที่มีรายการรับผิดชอบ" value={(overview?.technicians || []).filter((r: Row) => Number(r.assigned_parts) > 0).length} hint="จำนวนรถและชิ้นงานดูในสรุปผลงานช่าง" /></div><Panel title="แนวโน้มรายวันในเดือนนี้" description="จำนวนรถรับเข้า · ซ่อมเสร็จ · ส่งมอบ กดวันเพื่อเปิดรายการรถ"><div className="overflow-x-auto"><div className="flex min-w-[720px] items-end gap-1 border-b border-slate-200 px-1 pb-2 pt-5">{(overview?.calendar || []).map((day: Row) => <button key={day.day} title={`${dateText(day.day)} · เข้า ${day.received} · เสร็จ ${day.repaired} · ส่งมอบ ${day.delivered}`} onClick={() => { setActive("calendar"); setSelectedDay(String(day.day).slice(0, 10)); }} className="group flex min-w-4 flex-1 flex-col items-center justify-end gap-1"><div className="flex h-28 items-end gap-[2px]"><i className="w-1.5 rounded-t bg-blue-500" style={{ height: `${Math.max(2, Number(day.received) / maxDaily * 100)}%` }} /><i className="w-1.5 rounded-t bg-amber-500" style={{ height: `${Math.max(2, Number(day.repaired) / maxDaily * 100)}%` }} /><i className="w-1.5 rounded-t bg-emerald-500" style={{ height: `${Math.max(2, Number(day.delivered) / maxDaily * 100)}%` }} /></div><span className="text-[10px] text-slate-500 group-hover:text-slate-900">{Number(String(day.day).slice(8, 10))}</span></button>)}</div><div className="mt-3 flex gap-4 text-xs text-slate-600"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-blue-500" />รถเข้า</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-500" />ซ่อมเสร็จ</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />ส่งมอบ</span></div></div></Panel></>}
        <Panel title="ปฏิทินสรุปจำนวนรถ" description="ยอดของแต่ละวันและรถคงค้าง ณ วันนั้น · กดวันที่เพื่อดูรายชื่อรถ"><div className="mb-2 grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-500">{["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."].map((d) => <div key={d} className="py-2">{d}</div>)}</div><div className="grid grid-cols-7 gap-1">{calendarSlots.map((day, index) => { if (!day) return <div key={`blank-${index}`} />; const date = `${month}-${String(day).padStart(2, "0")}`; const data = monthData.get(date) || {}; return <button key={date} onClick={() => setSelectedDay(date)} className={`min-h-24 rounded-xl border p-2 text-left transition hover:border-teal-500 ${selectedDay === date ? "border-teal-700 bg-teal-50" : "border-slate-200 bg-white"}`}><span className="text-xs font-bold text-slate-700">{day}</span><div className="mt-1 space-y-0.5 text-[10px]"><p className="text-blue-700">เข้า {data.received ?? 0}</p><p className="text-amber-700">เสร็จ {data.repaired ?? 0}</p><p className="text-emerald-700">ส่ง {data.delivered ?? 0}</p><p className="text-slate-500">ค้าง {data.backlog ?? 0}</p></div></button>; })}</div></Panel>
        {selectedDay && <Panel title={`รถประจำวันที่ ${dateText(selectedDay)}`} description="รถจะแสดงตามเหตุการณ์ที่เกิดในวันนั้น"><DataTable rows={selectedDayJobs} columns={[["เลขใบงาน", (r) => cleanText(r.job_no)], ["ทะเบียน", (r) => cleanText(r.plate_number)], ["รถ", (r) => [r.make, r.model].filter(Boolean).join(" ") || "—"], ["เหตุการณ์", (r) => [r.received_at?.slice(0, 10) === selectedDay && "รับรถ", r.repair_finished_at?.slice(0, 10) === selectedDay && "ซ่อมเสร็จ", r.delivered_at?.slice(0, 10) === selectedDay && "ส่งมอบ"].filter(Boolean).join(" / ")], ["สาขา", (r) => cleanText(r.branch_name)]]} empty="วันนี้ไม่มีเหตุการณ์รถเข้า ซ่อมเสร็จ หรือส่งมอบ" /></Panel>}
      </>}

      {(active === "jobs" || active === "history") && <>
        {active === "jobs" && <Panel title="นำเข้ารายการจาก Excel" description="ต้องมี ID ใบงานจากระบบหลักและทะเบียนรถ · ทะเบียนซ้ำได้ หาก ID ต่างกัน"><form onSubmit={importExcel} className="flex flex-wrap items-end gap-4"><label className="min-w-64 flex-1 text-sm font-medium text-slate-700">ไฟล์ Excel<input name="file" type="file" required accept=".xlsx,.xls,.csv" className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white p-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-teal-900" /></label><Submit busy={busy}>นำเข้ารถ</Submit></form><p className="mt-3 text-xs leading-5 text-slate-500">รองรับ worksheet `Selected_Repair_Jobs` หรือ worksheet แรก และคอลัมน์ ID/erp_report_id, job_no, car_plate/plate_number, branch_name, arrived_date, repair_finish_date, delivery_date, main_part_name, sub_part_name</p></Panel>}
        <Panel title={active === "jobs" ? "รายการรถที่นำเข้า" : "ประวัติรายการที่ลงข้อมูลครบ"} description={active === "jobs" ? "กดรถเพื่อกำหนดผู้รับผิดชอบชิ้นส่วนรายสถานี · สถานะรถยังมาจากระบบหลัก" : "รายการจะเข้าประวัติเมื่อผู้จัดงานบันทึกว่าจัดช่างและสถานีครบแล้ว"}><div className="mb-4 flex flex-wrap items-center gap-3"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ค้นเลขงาน ทะเบียน ยี่ห้อ รุ่น หรือ VIN" className="w-full max-w-md rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-700" /><span className="text-sm text-slate-500">{active === "jobs" ? visibleJobs.filter((job) => !job.assignment_completed_at).length : visibleJobs.filter((job) => job.assignment_completed_at).length} รายการ</span></div><DataTable rows={visibleJobs.filter((job) => active === "history" ? Boolean(job.assignment_completed_at) : !job.assignment_completed_at)} columns={[["ใบงาน / ทะเบียน", (r) => <button onClick={() => void openJob(r)} className="text-left font-semibold text-teal-800 hover:underline">{cleanText(r.job_no)} · {cleanText(r.plate_number)}</button>],["รถ",(r)=>[r.make,r.model].filter(Boolean).join(" ")||"—"],["สาขา",(r)=>cleanText(r.branch_name)],["รับรถ",(r)=>dateText(r.received_at)],["ซ่อมเสร็จ",(r)=>dateText(r.repair_finished_at)],["ส่งมอบ",(r)=>dateText(r.delivered_at)],["ชิ้นส่วน",(r)=>`${r.parts_with_assignments ?? 0}/${r.part_count ?? 0}`],["ข้อมูลจัดช่าง",(r)=>r.assignment_completed_at?"ครบแล้ว":"ยังไม่ปิดรายการ"]]} empty={active === "history" ? "ยังไม่มีใบงานที่ปิดข้อมูลจัดช่าง" : "ยังไม่มีรถในรายการ ลองนำเข้าไฟล์ Excel"} /></Panel>
        {(active === "jobs" || active === "history") && selectedJob && <Panel title={`จัดช่าง · ${selectedJob.job_no} · ${selectedJob.plate_number}`} description={`${selectedJob.make || ""} ${selectedJob.model || ""} · ${selectedJob.branch_name} · ข้อมูลสถานะรถจากระบบหลัก: ${selectedJob.erp_status || "—"}`}><div className="mb-5 grid gap-3 sm:grid-cols-4"><div className="rounded-xl bg-slate-50 p-3 text-sm">รับรถ <b className="block">{dateText(selectedJob.received_at)}</b></div><div className="rounded-xl bg-slate-50 p-3 text-sm">กำหนดเสร็จ <b className="block">{dateText(selectedJob.estimated_completion)}</b></div><div className="rounded-xl bg-slate-50 p-3 text-sm">ซ่อมเสร็จ <b className="block">{dateText(selectedJob.repair_finished_at)}</b></div><div className="rounded-xl bg-slate-50 p-3 text-sm">ส่งมอบ <b className="block">{dateText(selectedJob.delivered_at)}</b></div></div><div className="grid gap-5 xl:grid-cols-[.85fr_1.15fr]"><div><h3 className="mb-2 font-semibold">ชิ้นส่วนในใบงาน</h3>{jobParts.length ? <div className="space-y-2">{jobParts.map((part) => <div key={part.id} className="rounded-xl border border-slate-200 p-3"><div className="flex justify-between gap-3"><b>{part.part_name}</b><span className="text-xs text-slate-500">{part.part_group === "MAIN" ? "ชิ้นหลัก" : "ชิ้นรอง"} · {part.quantity}</span></div><div className="mt-2 flex flex-wrap gap-1">{assignments.filter((a) => Number(a.job_part_id) === Number(part.id)).map((a) => <span key={a.id} className={`rounded-full px-2 py-1 text-[11px] ${a.skip_reason ? "bg-slate-100 text-slate-600" : "bg-teal-50 text-teal-800"}`}>{a.station_name}: {a.skip_reason ? `ข้าม (${a.skip_reason})` : a.employee_name}</span>)}</div></div>)}</div> : <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">ไฟล์นี้ไม่มีรายชื่อชิ้นส่วน ต้องตรวจหัวคอลัมน์ main_part_name / sub_part_name</p>}</div><div><h3 className="mb-2 font-semibold">กำหนดผู้รับผิดชอบสถานี</h3>{active === "jobs" && allowed("JOBS") && <form onSubmit={saveAssignment} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2"><input type="hidden" name="erp_report_id" value={selectedJob.erp_report_id} /><Select label="ชิ้นส่วน" name="job_part_id" required options={[["", "เลือกชิ้นส่วน"], ...jobParts.map((part) => [String(part.id), `${part.part_name} (${part.part_group === "MAIN" ? "หลัก" : "รอง"})`] as [string, string])]} /><Select label="สถานี" name="station_code" required options={[["", "เลือกสถานี"], ...stations.filter((s) => s.station_code !== "SEND").map((s) => [String(s.station_code), String(s.station_name)] as [string, string])]} /><Select label="ช่างผู้รับผิดชอบ" name="employee_id" options={[["", "เลือกช่าง หรือใช้เหตุผลข้าม"], ...employees.filter((e) => e.branch_name === selectedJob.branch_name && e.is_active).map((e) => [String(e.employee_id), `${e.employee_code} · ${e.employee_name}`] as [string, string])]} /><Input label="เหตุผลที่ข้ามสถานี (ถ้ามี)" name="skip_reason" placeholder="เช่น ชิ้นส่วนไม่ต้องทำสี" /><div className="sm:col-span-2"><Submit busy={busy}>บันทึกสถานีและผู้รับผิดชอบ</Submit></div></form>}<p className="mt-2 text-xs text-slate-500">เลือกช่างหรือกรอกเหตุผลข้ามสถานีอย่างใดอย่างหนึ่ง ระบบจะเก็บประวัติผู้บันทึกและเวลา</p><div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600">{assignments.length} รายการสถานีที่จัดแล้ว</p>{active === "jobs" && allowed("JOBS") && <button onClick={() => void completeAssignmentRecord(selectedJob)} disabled={busy || Boolean(selectedJob.assignment_completed_at)} className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 disabled:opacity-50">{selectedJob.assignment_completed_at ? "ลงประวัติครบแล้ว" : "บันทึกว่าจัดช่างครบ"}</button>}</div><DataTable rows={assignments} columns={[["ชิ้นส่วน",(r)=>cleanText(r.part_name)],["สถานี",(r)=>cleanText(r.station_name)],["ผู้รับผิดชอบ",(r)=>r.skip_reason?`ข้าม: ${r.skip_reason}`:cleanText(r.employee_name)],["แก้ไขล่าสุด",(r)=>stampText(r.updated_at)]]} empty="ยังไม่ได้กำหนดสถานีให้ชิ้นส่วน" /></div></div><Panel title="แชทของรถคันนี้" description="ฝากข้อความแจ้งปัญหา ขออะไหล่ หรือประสานงาน โดยเก็บเวลาและผู้ส่ง"><div className="mb-3 max-h-72 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3">{jobMessages.length ? jobMessages.map((message: Row)=><div key={message.id} className="rounded-xl border border-slate-200 bg-white p-3"><div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500"><b className="text-slate-700">{message.employee_name || user.employeeName}</b><span>{stampText(message.created_at)}</span></div><p className="mt-1 whitespace-pre-wrap text-sm">{message.message}</p></div>):<p className="py-6 text-center text-sm text-slate-500">ยังไม่มีข้อความในใบงานนี้</p>}</div>{allowed("JOBS") && <form onSubmit={sendJobMessage} className="flex gap-2"><input name="message" maxLength={4000} required placeholder="พิมพ์ข้อความถึงทีมในใบงานนี้" className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/><Submit busy={busy}>ส่งข้อความ</Submit></form>}</Panel></Panel>}
      </>}

      {active === "technicians" && <><div className="grid gap-4 sm:grid-cols-2"><Metric label="ช่างที่มีรายการรับผิดชอบ" value={(techReport.summary || []).length} /><Metric label="รายการมอบหมายสถานี" value={(techReport.records || []).length} /></div><Panel title="ภาพรวมช่าง" description="จำนวนชิ้นส่วนและรถที่มีส่วนร่วมจากการกำหนดผู้รับผิดชอบ · ไม่มีข้อมูลเงินเดือน"><div className="mb-4 grid max-w-xl gap-3 sm:grid-cols-2"><Input label="ตั้งแต่วันที่" name="tech_from" type="date" value={techFrom} onChange={setTechFrom} /><Input label="ถึงวันที่" name="tech_to" type="date" value={techTo} onChange={setTechTo} /></div><DataTable rows={techReport.summary || []} columns={[["พนักงาน",(r)=>`${r.employee_name} (${r.employee_code})`],["สาขา",(r)=>cleanText(r.branch_name)],["จำนวนชิ้น",(r)=>numberText(r.pieces)],["จำนวนรายการชิ้น",(r)=>numberText(r.part_records)],["จำนวนรถที่มีส่วนร่วม",(r)=>numberText(r.cars)],["จำนวนสถานี",(r)=>numberText(r.stations)]]} empty="ยังไม่มีรายการกำหนดช่าง" /></Panel><Panel title="กระดานผู้รับผิดชอบตามสถานี" description="แสดงการจัดคนตามสถานีโดยไม่เปลี่ยนสถานะหรือย้ายรถในระบบหลัก">{stations.filter((s) => s.station_code !== "SEND").map((station) => { const assigned = (techReport.records || []).filter((r: Row) => r.station_code === station.station_code); return <details key={station.station_code} className="mb-2 rounded-xl border border-slate-200 bg-slate-50"><summary className="cursor-pointer list-none px-4 py-3 font-semibold text-slate-800">{station.station_name}<span className="ml-3 rounded-full bg-white px-2 py-1 text-xs text-slate-500">{assigned.length} รายการ</span></summary><div className="border-t border-slate-200"><DataTable rows={assigned} columns={[["ใบงาน / ทะเบียน",(r)=>`${r.job_no} · ${r.plate_number}`],["ชิ้นส่วน",(r)=>cleanText(r.part_name)],["ช่าง",(r)=>cleanText(r.employee_name)],["สัดส่วน",()=>"100% · ผู้รับผิดชอบหลัก"]]} empty="ยังไม่มีผู้รับผิดชอบในสถานีนี้" /></div></details>; })}</Panel></>}

      {active === "inventory" && <><div className="grid gap-5 xl:grid-cols-2"><Panel title="เพิ่มรายการสต๊อก" description="ทะเบียนอะไหล่และวัสดุแยกตามสาขา"><form onSubmit={(event) => postForm(event, "/api/inventory", "เพิ่มรายการเข้าคลังแล้ว")} className="grid gap-3 sm:grid-cols-2"><Input label="SKU" name="sku" required /><Input label="ชื่ออะไหล่ / วัสดุ" name="item_name" required /><Input label="หน่วย" name="unit" placeholder="ชิ้น / ลิตร / กล่อง" /><Input label="จุดเตือนสต๊อกต่ำ" name="reorder_level" type="number" step="0.01" min="0" /><Input label="ที่เก็บ" name="location" /><Select label="สาขาคลัง" name="branch_name" required value={branch || (user.role !== "OWNER" ? user.branchName : "")} onChange={(value) => setBranch(value)} options={[["", "เลือกสาขา"], ...branches.map((b) => [String(b.branch_name), String(b.branch_name)] as [string, string])]} /><input type="hidden" name="action" value="CREATE_ITEM" /><div className="sm:col-span-2"><Submit busy={busy}>เพิ่มสินค้า</Submit></div></form></Panel><Panel title="รับเข้า / เบิกออก" description="เบิกได้โดยระบุใบงาน หรือเว้นว่างเพื่อเบิกใช้ทั่วไป"><form onSubmit={(event) => postForm(event, "/api/inventory", "บันทึกรายการสต๊อกแล้ว")} className="grid gap-3 sm:grid-cols-2"><Select label="สินค้า" name="item_id" required options={[["", "เลือกสินค้า"], ...inventory.map((item) => [String(item.id), `${item.sku} · ${item.item_name} (${item.branch_name})`] as [string, string])]} /><Select label="รายการ" name="movement_type" options={[["RECEIVE", "รับเข้า"], ["ISSUE", "เบิกออก"]]} /><Input label="จำนวน" name="quantity" type="number" required step="0.01" min="0.01" /><Input label="ID ใบงาน (เว้นว่างได้)" name="erp_report_id" type="number" /><Input label="เลขที่เอกสาร" name="reference_no" /><Input label="หมายเหตุ" name="note" /><div className="sm:col-span-2"><Submit busy={busy}>บันทึกรับเข้า / เบิกออก</Submit></div></form></Panel></div><Panel title="ยอดคงเหลือแยกสาขา" description="รายการเคลื่อนไหวเก็บประวัติพร้อมผู้บันทึก"><DataTable rows={inventory} columns={[["สาขา",(r)=>cleanText(r.branch_name)],["SKU",(r)=>cleanText(r.sku)],["อะไหล่ / วัสดุ",(r)=>cleanText(r.item_name)],["คงเหลือ",(r)=>`${numberText(r.quantity_on_hand)} ${r.unit || ""}`],["จุดเตือน",(r)=>numberText(r.reorder_level)],["สถานะ",(r)=>Number(r.quantity_on_hand)<=Number(r.reorder_level)?<span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">ต่ำกว่าจุดเตือน</span>:<span className="text-emerald-700">ปกติ</span>]]} empty="ยังไม่มีสินค้าในคลังสาขานี้" /></Panel><Panel title="ประวัติรับเข้า / เบิกออก" description="แสดงรายการล่าสุดแยกตามสินค้าและสาขา"><DataTable rows={inventory.flatMap((item: Row) => (item.recent_movements || []).map((movement: Row) => ({ ...movement, sku: item.sku, item_name: item.item_name, branch_name: item.branch_name })))} columns={[["วันที่",(r)=>stampText(r.created_at)],["สาขา",(r)=>cleanText(r.branch_name)],["สินค้า",(r)=>`${r.sku} · ${r.item_name}`],["รายการ",(r)=>r.movement_type==="RECEIVE"?"รับเข้า":"เบิกออก"],["จำนวน",(r)=>numberText(r.quantity)],["ID ใบงาน",(r)=>cleanText(r.erp_report_id,"เบิกทั่วไป")],["เอกสาร",(r)=>cleanText(r.reference_no)]]} empty="ยังไม่มีประวัติการเคลื่อนไหว" /></Panel></>}

      {active === "hr" && <><Panel title="เช็คอิน / เลิกงานของฉัน" description={`ใช้เวลาและตำแหน่งจากเซิร์ฟเวอร์กับ GPS ขณะกด · บัญชี ${user.employeeCode} · ${user.branchName}`}><div className="flex flex-wrap items-center gap-3"><button disabled={busy} onClick={() => void attendanceAction("CHECK_IN")} className="rounded-xl bg-teal-800 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">เช็คอินเข้างาน</button><button disabled={busy} onClick={() => void attendanceAction("CHECK_OUT")} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50">เช็คเอาต์เลิกงาน</button><span className="text-xs text-slate-500">ต้องอนุญาต Location และอยู่ภายในรัศมีสาขา</span></div><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-3 text-sm">เข้างาน <b className="mt-1 block">{stampText(attendanceSelf?.check_in_at)}</b></div><div className="rounded-xl bg-slate-50 p-3 text-sm">เลิกงาน <b className="mt-1 block">{stampText(attendanceSelf?.check_out_at)}</b></div><div className="rounded-xl bg-slate-50 p-3 text-sm">สถานะ <b className="mt-1 block">{cleanText(attendanceSelf?.status, "ยังไม่มีรายการ")}</b></div></div></Panel><div className="grid gap-5 xl:grid-cols-2"><Panel title="ยื่นคำขอลา" description="ติดตามผลอนุมัติได้จากรายการด้านล่าง"><form onSubmit={(event) => postForm(event, "/api/leave", "ส่งคำขอลาแล้ว")} className="grid gap-3 sm:grid-cols-2"><Select label="ประเภทลา" name="leave_type" options={[["SICK", "ลาป่วย"], ["PERSONAL", "ลากิจ"], ["VACATION", "ลาพักร้อน"], ["OTHER", "อื่น ๆ"]]} /><Input label="ตั้งแต่วันที่" name="start_date" type="date" required /><Input label="ถึงวันที่" name="end_date" type="date" required /><Input label="เหตุผล" name="reason" required /><div className="sm:col-span-2"><Submit busy={busy}>ส่งคำขอลา</Submit></div></form></Panel><Panel title="ปฏิทินและประวัติลงเวลา" description="เลือกวันที่เพื่อดูเวลาของตัวเอง หรือให้ HR ตรวจสาขา"><div className="mb-4 max-w-xs"><Input label="วันที่" name="work_date" type="date" value={workDate} onChange={setWorkDate} /></div><DataTable rows={attendance} columns={[["พนักงาน",(r)=>r.employee_name || user.employeeName],["วันที่",(r)=>dateText(r.work_date)],["เข้างาน",(r)=>stampText(r.check_in_at)],["เลิกงาน",(r)=>stampText(r.check_out_at)],["สถานะ",(r)=>["OWNER","MANAGER","HR"].includes(user.role) ? <select value={r.status} disabled={busy} onChange={(event)=>void setAttendanceStatus(r,event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs">{[["PRESENT","มาทำงาน"],["LATE","มาสาย"],["LEAVE","ลา"],["ABSENT","ขาด"]].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select> : cleanText(r.status)],["สาขา",(r)=>cleanText(r.branch_name)]]} empty="ยังไม่มีรายการลงเวลาในวันที่เลือก" /></Panel></div><Panel title="ปฏิทินวันลา" description="ดูวันลาที่อนุมัติแล้วและคำขอที่รออนุมัติ แยกตามเดือน"><div className="mb-4 flex items-center justify-between gap-3"><b className="capitalize">{monthTitle}</b><Input label="เดือน" name="leave_month" type="month" value={month} onChange={setMonth} /></div><div className="grid grid-cols-7 gap-1 text-center text-xs"><div className="p-2 font-semibold text-slate-500">จ.</div><div className="p-2 font-semibold text-slate-500">อ.</div><div className="p-2 font-semibold text-slate-500">พ.</div><div className="p-2 font-semibold text-slate-500">พฤ.</div><div className="p-2 font-semibold text-slate-500">ศ.</div><div className="p-2 font-semibold text-slate-500">ส.</div><div className="p-2 font-semibold text-slate-500">อา.</div>{calendarSlots.map((day,index)=>{if(!day)return <div key={`empty-${index}`} className="min-h-16 rounded-lg bg-slate-50"/>;const key=`${month}-${String(day).padStart(2,"0")}`;const count=leaveByDay.get(key);return <div key={key} className="min-h-16 rounded-lg border border-slate-200 p-1.5"><span className="font-medium">{day}</span>{count&&<div className="mt-1 space-y-1">{count.approved>0&&<div className="rounded bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-800">อนุมัติ {count.approved}</div>}{count.pending>0&&<div className="rounded bg-amber-50 px-1 py-0.5 text-[10px] text-amber-800">รอ {count.pending}</div>}</div>}</div>;})}</div></Panel><Panel title="คำขอลาและการอนุมัติ" description="ผู้มีสิทธิ์ HR / ผู้จัดการสามารถอนุมัติหรือปฏิเสธได้"><DataTable rows={leaveRequests} columns={[["พนักงาน",(r)=>`${r.employee_name} (${r.employee_code})`],["ประเภท",(r)=>cleanText(r.leave_type)],["ช่วงวันลา",(r)=>`${dateText(r.start_date)} – ${dateText(r.end_date)}`],["เหตุผล",(r)=>cleanText(r.reason)],["ผล",(r)=>cleanText(r.status)],["จัดการ",(r)=>r.status==="PENDING" && ["OWNER","MANAGER","HR"].includes(user.role) ? <div className="flex gap-2"><button disabled={busy} onClick={()=>void decideLeave(r.id,"APPROVED")} className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">อนุมัติ</button><button disabled={busy} onClick={()=>void decideLeave(r.id,"REJECTED")} className="rounded-lg bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-800">ปฏิเสธ</button></div> : cleanText(r.decision_note)]]} empty="ยังไม่มีคำขอลา" /></Panel></>}

      {active === "admin" && <><Panel title="ผู้ใช้และสิทธิ์เมนู" description="บัญชีและข้อมูลพนักงานมาจาก ERP · หน้านี้กำหนดบทบาท สาขาที่เข้าถึง และเมนู RepairOps"><form onSubmit={saveAccess} className="space-y-5"><Select label="พนักงาน" name="employee_id" value={adminEmployeeId} onChange={setAdminEmployeeId} options={[["", "เลือกพนักงาน"], ...(adminData?.employees || []).map((e: Row) => [String(e.employee_id), `${e.employee_code} · ${e.employee_name} (${e.branch_name})`] as [string, string])]} /><Select label="บทบาท RepairOps" name="role" value={adminRole} onChange={setAdminRole} options={[["OWNER","เจ้าของระบบ"],["MANAGER","ผู้จัดการสาขา"],["DISPATCHER","ผู้จัดงาน"],["TECHNICIAN","ช่าง"],["HR","HR"],["INVENTORY","คลังสินค้า"],["QC","ตรวจคุณภาพ"]]} /><div><p className="mb-2 text-sm font-semibold">สาขาที่เข้าถึงได้</p><div className="flex flex-wrap gap-3">{(adminData?.branches || []).map((b: Row) => <label key={b.branch_name} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"><input type="checkbox" checked={adminBranches.includes(b.branch_name)} onChange={(event) => setAdminBranches(event.target.checked ? [...adminBranches, b.branch_name] : adminBranches.filter((v) => v !== b.branch_name))} />{b.branch_name}</label>)}</div></div><div><p className="mb-2 text-sm font-semibold">สิทธิ์เข้าเมนู</p><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(moduleLabels).map(([code,label])=><label key={code} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"><input type="checkbox" checked={adminPermissions.includes(code)} onChange={(event)=>setAdminPermissions(event.target.checked?[...adminPermissions,code]:adminPermissions.filter((v)=>v!==code))} />{label}</label>)}</div></div><Submit busy={busy}>บันทึกสิทธิ์</Submit></form></Panel><Panel title="ตั้งค่าพิกัดเช็คอินสาขา" description="พิกัดสาขาแก้ไขได้โดยผู้ดูแล · พนักงานลากหมุดหรือแก้พิกัดตอนเช็คอินไม่ได้">{branchSettings.map((b: Row)=><form key={b.branch_name} onSubmit={saveBranch} className="mb-4 grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-5"><input type="hidden" name="branch_name" value={b.branch_name} /><div className="flex items-end font-semibold">{b.branch_name}</div><Input label="Latitude" name="latitude" type="number" step="any" value={b.latitude ?? ""} /><Input label="Longitude" name="longitude" type="number" step="any" value={b.longitude ?? ""} /><Input label="รัศมี (เมตร)" name="attendance_radius_m" type="number" min="50" value={b.attendance_radius_m ?? 1000} /><div className="flex items-end"><Submit busy={busy}>บันทึกสาขา</Submit></div></form>)}</Panel></>}
    </div></div></div></main>;
}
