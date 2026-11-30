import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, routeError } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "JOBS") && !canAccessModule(user, "HISTORY")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูข้อความใบงาน" }, { status: 403 });
    const reportId = request.nextUrl.searchParams.get("erp_report_id") || "";
    if (!/^\d+$/.test(reportId)) return NextResponse.json({ error: "รหัสใบงานไม่ถูกต้อง" }, { status: 400 });
    const sql = getSql();
    const job = await sql`SELECT branch_name FROM repair_ops_jobs WHERE erp_report_id=${reportId}::bigint LIMIT 1`;
    if (!job.length) return NextResponse.json({ error: "ไม่พบใบงาน" }, { status: 404 });
    if (!canAccessBranch(user, String(job[0].branch_name))) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูรถสาขานี้" }, { status: 403 });
    const messages = await sql`SELECT m.id,m.erp_report_id,m.employee_id::text AS employee_id,m.message,m.created_at,e.employee_name,e.employee_code::text AS employee_code FROM repair_ops_job_messages m JOIN rizenicemployeemaster e ON e.employee_id=m.employee_id WHERE m.erp_report_id=${reportId}::bigint ORDER BY m.created_at ASC,m.id ASC LIMIT 500`;
    return NextResponse.json(messages);
  } catch (error) { return routeError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "JOBS")) return NextResponse.json({ error: "ไม่มีสิทธิ์ส่งข้อความใบงาน" }, { status: 403 });
    const body = await request.json();
    const reportId = String(body.erp_report_id ?? "");
    const message = String(body.message ?? "").trim();
    if (!/^\d+$/.test(reportId) || !message || message.length > 4000) return NextResponse.json({ error: "กรุณากรอกรหัสใบงานและข้อความไม่เกิน 4,000 ตัวอักษร" }, { status: 400 });
    const sql = getSql();
    const job = await sql`SELECT branch_name FROM repair_ops_jobs WHERE erp_report_id=${reportId}::bigint LIMIT 1`;
    if (!job.length) return NextResponse.json({ error: "ไม่พบใบงาน" }, { status: 404 });
    const branch = String(job[0].branch_name);
    if (!canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์ส่งข้อความในรถสาขานี้" }, { status: 403 });
    const rows = await sql`INSERT INTO repair_ops_job_messages (erp_report_id,employee_id,message) VALUES (${reportId}::bigint,${user.employeeId}::bigint,${message}) RETURNING id,erp_report_id,employee_id::text AS employee_id,message,created_at`;
    await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${branch},'POST_JOB_MESSAGE','JOB',${reportId},${JSON.stringify({ message_id: rows[0].id })}::jsonb)`;
    return NextResponse.json({ ...rows[0], employee_name: user.employeeName, employee_code: user.employeeCode }, { status: 201 });
  } catch (error) { return routeError(error); }
}
