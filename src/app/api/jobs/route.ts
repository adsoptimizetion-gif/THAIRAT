import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, hasRole, routeError } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "JOBS") && !canAccessModule(user, "HISTORY") && !canAccessModule(user, "CALENDAR")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูรายการรถ" }, { status: 403 });
    const branch = request.nextUrl.searchParams.get("branch") || "";
    if (branch && !canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูสาขานี้" }, { status: 403 });
    const sql = getSql();
    const rows = branch
      ? await sql`SELECT j.*, (SELECT COUNT(*)::int FROM repair_ops_job_parts p WHERE p.erp_report_id=j.erp_report_id) AS part_count, (SELECT COUNT(DISTINCT a.job_part_id)::int FROM repair_ops_part_station_assignments a JOIN repair_ops_job_parts p ON p.id=a.job_part_id WHERE p.erp_report_id=j.erp_report_id) AS parts_with_assignments FROM repair_ops_jobs j WHERE j.branch_name=${branch} ORDER BY j.received_at DESC NULLS LAST,j.erp_report_id DESC LIMIT 1000`
      : await sql`SELECT j.*, (SELECT COUNT(*)::int FROM repair_ops_job_parts p WHERE p.erp_report_id=j.erp_report_id) AS part_count, (SELECT COUNT(DISTINCT a.job_part_id)::int FROM repair_ops_part_station_assignments a JOIN repair_ops_job_parts p ON p.id=a.job_part_id WHERE p.erp_report_id=j.erp_report_id) AS parts_with_assignments FROM repair_ops_jobs j WHERE j.branch_name=ANY(${user.branches}::text[]) OR ${user.role === "OWNER"} ORDER BY j.received_at DESC NULLS LAST,j.erp_report_id DESC LIMIT 1000`;
    return NextResponse.json(rows.filter((row) => canAccessBranch(user, String(row.branch_name || ""))));
  } catch (error) { return routeError(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "JOBS") || !hasRole(user, ["OWNER", "MANAGER", "DISPATCHER"])) return NextResponse.json({ error: "ไม่มีสิทธิ์บันทึกประวัติการจัดช่าง" }, { status: 403 });
    const body = await request.json();
    const erpId = String(body.erp_report_id ?? "");
    if (!/^\d+$/.test(erpId) || body.assignment_complete !== true) return NextResponse.json({ error: "ข้อมูลการปิดรายการไม่ถูกต้อง" }, { status: 400 });
    const sql = getSql();
    const job = await sql`SELECT branch_name FROM repair_ops_jobs WHERE erp_report_id=${erpId}::bigint LIMIT 1`;
    if (!job.length) return NextResponse.json({ error: "ไม่พบใบงานที่นำเข้า" }, { status: 404 });
    if (!canAccessBranch(user, String(job[0].branch_name))) return NextResponse.json({ error: "ไม่มีสิทธิ์จัดการรถสาขานี้" }, { status: 403 });
    const completeness = await sql`SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM repair_ops_part_station_assignments a WHERE a.job_part_id=p.id))::int AS incomplete FROM repair_ops_job_parts p WHERE p.erp_report_id=${erpId}::bigint`;
    if (Number(completeness[0]?.total || 0) === 0) return NextResponse.json({ error: "ใบงานนี้ยังไม่มีชิ้นส่วนที่นำเข้า จึงยังปิดรายการไม่ได้" }, { status: 409 });
    const incomplete = Number(completeness[0]?.incomplete || 0);
    if (incomplete > 0) return NextResponse.json({ error: "ยังมีชิ้นส่วนที่ไม่ได้กำหนดสถานีหรือผู้รับผิดชอบ" }, { status: 409 });
    const rows = await sql`UPDATE repair_ops_jobs SET assignment_completed_at=clock_timestamp(),assignment_completed_by=${user.employeeId},updated_at=clock_timestamp() WHERE erp_report_id=${erpId}::bigint RETURNING assignment_completed_at`;
    await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${String(job[0].branch_name)},'ASSIGNMENT_COMPLETED','JOB',${erpId},${JSON.stringify({ assignment_completed_at: rows[0].assignment_completed_at })}::jsonb)`;
    return NextResponse.json({ erp_report_id: erpId, assignment_completed_at: rows[0].assignment_completed_at });
  } catch (error) { return routeError(error); }
}
