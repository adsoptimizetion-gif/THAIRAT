import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, routeError } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "TECHNICIANS")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูสรุปผลงานช่าง" }, { status: 403 });
    const branch = request.nextUrl.searchParams.get("branch") || "";
    const from = request.nextUrl.searchParams.get("from") || "";
    const to = request.nextUrl.searchParams.get("to") || "";
    if (branch && !canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูสาขานี้" }, { status: 403 });
    if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) return NextResponse.json({ error: "รูปแบบวันที่ต้องเป็น YYYY-MM-DD" }, { status: 400 });
    const sql = getSql();
    const records = await sql`SELECT a.id,a.station_code,s.station_name,a.employee_id::text AS employee_id,e.employee_name,e.employee_code::text AS employee_code,p.id AS job_part_id,p.part_group,p.part_name,p.quantity,j.erp_report_id::text AS erp_report_id,j.job_no,j.plate_number,j.branch_name,a.created_at FROM repair_ops_part_station_assignments a JOIN repair_ops_job_parts p ON p.id=a.job_part_id JOIN repair_ops_jobs j ON j.erp_report_id=p.erp_report_id JOIN repair_ops_stations s ON s.station_code=a.station_code LEFT JOIN rizenicemployeemaster e ON e.employee_id=a.employee_id WHERE a.employee_id IS NOT NULL AND (${branch || null}::text IS NULL OR j.branch_name=${branch}) AND (${user.role === "OWNER"} OR j.branch_name=ANY(${user.branches}::text[])) AND (${from || null}::date IS NULL OR a.created_at >= ${from || null}::date) AND (${to || null}::date IS NULL OR a.created_at < (${to || null}::date + INTERVAL '1 day')) ORDER BY a.created_at DESC LIMIT 2000`;
    const summary = await sql`WITH assigned_parts AS (SELECT DISTINCT a.employee_id,e.employee_code,e.employee_name,j.branch_name,p.id AS job_part_id,p.quantity,j.erp_report_id FROM repair_ops_part_station_assignments a JOIN repair_ops_job_parts p ON p.id=a.job_part_id JOIN repair_ops_jobs j ON j.erp_report_id=p.erp_report_id JOIN rizenicemployeemaster e ON e.employee_id=a.employee_id WHERE a.employee_id IS NOT NULL AND (${branch || null}::text IS NULL OR j.branch_name=${branch}) AND (${user.role === "OWNER"} OR j.branch_name=ANY(${user.branches}::text[])) AND (${from || null}::date IS NULL OR a.created_at >= ${from || null}::date) AND (${to || null}::date IS NULL OR a.created_at < (${to || null}::date + INTERVAL '1 day'))), station_counts AS (SELECT a.employee_id,j.branch_name,COUNT(DISTINCT a.station_code)::int AS stations FROM repair_ops_part_station_assignments a JOIN repair_ops_job_parts p ON p.id=a.job_part_id JOIN repair_ops_jobs j ON j.erp_report_id=p.erp_report_id WHERE a.employee_id IS NOT NULL AND (${branch || null}::text IS NULL OR j.branch_name=${branch}) AND (${user.role === "OWNER"} OR j.branch_name=ANY(${user.branches}::text[])) AND (${from || null}::date IS NULL OR a.created_at >= ${from || null}::date) AND (${to || null}::date IS NULL OR a.created_at < (${to || null}::date + INTERVAL '1 day')) GROUP BY a.employee_id,j.branch_name) SELECT ap.employee_id::text AS employee_id,ap.employee_code::text AS employee_code,ap.employee_name,ap.branch_name,COUNT(DISTINCT ap.job_part_id)::int AS part_records,COALESCE(SUM(ap.quantity),0)::float8 AS pieces,COUNT(DISTINCT ap.erp_report_id)::int AS cars,COALESCE(MAX(sc.stations),0)::int AS stations FROM assigned_parts ap LEFT JOIN station_counts sc ON sc.employee_id=ap.employee_id AND sc.branch_name=ap.branch_name GROUP BY ap.employee_id,ap.employee_code,ap.employee_name,ap.branch_name ORDER BY pieces DESC,cars DESC,ap.employee_name`;
    return NextResponse.json({ records: records.filter((r) => canAccessBranch(user, String(r.branch_name))), summary: summary.filter((r) => canAccessBranch(user, String(r.branch_name))) });
  } catch (error) { return routeError(error); }
}
