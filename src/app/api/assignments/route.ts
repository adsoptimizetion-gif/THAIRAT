import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, hasRole, routeError } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "JOBS") && !canAccessModule(user, "HISTORY") && !canAccessModule(user, "TECHNICIANS")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูการจัดช่าง" }, { status: 403 });
    const reportId = request.nextUrl.searchParams.get("erp_report_id");
    if (!reportId || !/^\d+$/.test(reportId)) return NextResponse.json({ error: "รหัสใบงานไม่ถูกต้อง" }, { status: 400 });
    const sql = getSql();
    const job = await sql`SELECT branch_name FROM repair_ops_jobs WHERE erp_report_id=${reportId}::bigint`;
    if (job.length && !canAccessBranch(user, String(job[0].branch_name))) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูรถสาขานี้" }, { status: 403 });
    if (!job.length) return NextResponse.json({ error: "ไม่พบใบงาน" }, { status: 404 });
    const [parts, rows] = await Promise.all([
      sql`SELECT id,erp_report_id,part_group,source_position,part_name,quantity FROM repair_ops_job_parts WHERE erp_report_id=${reportId}::bigint ORDER BY part_group,source_position`,
      sql`SELECT a.id,a.job_part_id,a.station_code,s.station_name,a.employee_id::text AS employee_id,a.skip_reason,a.updated_at,p.erp_report_id,p.part_group,p.part_name,p.quantity,e.employee_name,e.employee_code::text AS employee_code FROM repair_ops_part_station_assignments a JOIN repair_ops_job_parts p ON p.id=a.job_part_id JOIN repair_ops_stations s ON s.station_code=a.station_code LEFT JOIN rizenicemployeemaster e ON e.employee_id=a.employee_id WHERE p.erp_report_id=${reportId}::bigint ORDER BY p.part_group,p.source_position,s.sort_order`,
    ]);
    return NextResponse.json({ parts, assignments: rows });
  } catch (error) { return routeError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "JOBS") || !hasRole(user, ["OWNER", "MANAGER", "DISPATCHER"])) return NextResponse.json({ error: "ไม่มีสิทธิ์จัดผู้รับผิดชอบ" }, { status: 403 });
    const body = await request.json();
    const partId = Number(body.job_part_id);
    const stationCode = String(body.station_code ?? "").trim();
    const employeeId = body.employee_id == null || body.employee_id === "" ? null : String(body.employee_id);
    const skipReason = String(body.skip_reason ?? "").trim();
    if (!Number.isSafeInteger(partId) || !stationCode || (!!employeeId === !!skipReason) || (employeeId && !/^\d+$/.test(employeeId))) return NextResponse.json({ error: "เลือกช่างหรือระบุเหตุผลข้ามสถานีอย่างใดอย่างหนึ่ง" }, { status: 400 });
    const sql = getSql();
    const context = await sql`SELECT p.erp_report_id,j.branch_name FROM repair_ops_job_parts p JOIN repair_ops_jobs j ON j.erp_report_id=p.erp_report_id WHERE p.id=${partId} LIMIT 1`;
    if (!context.length) return NextResponse.json({ error: "ไม่พบชิ้นส่วนของใบงาน" }, { status: 404 });
    const branch = String(context[0].branch_name);
    if (!canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์จัดการรถสาขานี้" }, { status: 403 });
    const station = await sql`SELECT station_code FROM repair_ops_stations WHERE station_code=${stationCode} AND is_active=TRUE AND station_code<>'SEND' LIMIT 1`;
    if (!station.length) return NextResponse.json({ error: "ไม่พบสถานีช่างที่เลือก" }, { status: 400 });
    if (employeeId) {
      const employee = await sql`SELECT employee_id FROM rizenicemployeemaster WHERE employee_id=${employeeId}::bigint AND branch_name=${branch} AND is_active=TRUE LIMIT 1`;
      if (!employee.length) return NextResponse.json({ error: "พนักงานต้องอยู่สาขาเดียวกับใบงานและยังปฏิบัติงานอยู่" }, { status: 400 });
    }
    const rows = await sql`INSERT INTO repair_ops_part_station_assignments (job_part_id,station_code,employee_id,skip_reason,assigned_by) VALUES (${partId},${stationCode},${employeeId}::bigint,${skipReason || null},${user.employeeId}) ON CONFLICT (job_part_id,station_code) DO UPDATE SET employee_id=EXCLUDED.employee_id,skip_reason=EXCLUDED.skip_reason,assigned_by=EXCLUDED.assigned_by,updated_at=clock_timestamp() RETURNING *`;
    await sql`UPDATE repair_ops_jobs SET assignment_completed_at=NULL,assignment_completed_by=NULL,updated_at=clock_timestamp() WHERE erp_report_id=${context[0].erp_report_id}`;
    await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${branch},${employeeId ? 'ASSIGN_TECHNICIAN' : 'SKIP_PART_STATION'},'JOB_PART_STATION',${String(rows[0].id)},${JSON.stringify({ erp_report_id: context[0].erp_report_id, job_part_id: partId, station_code: stationCode, employee_id: employeeId, skip_reason: skipReason || null })}::jsonb)`;
    return NextResponse.json(rows[0]);
  } catch (error) { return routeError(error); }
}
