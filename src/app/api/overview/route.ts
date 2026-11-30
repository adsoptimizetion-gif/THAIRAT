import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, routeError } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "OVERVIEW") && !canAccessModule(user, "CALENDAR")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูภาพรวม" }, { status: 403 });
    const month = request.nextUrl.searchParams.get("month") || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit" }).format(new Date());
    const branch = request.nextUrl.searchParams.get("branch") || "";
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "รูปแบบเดือนต้องเป็น YYYY-MM" }, { status: 400 });
    if (branch && !canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูสาขานี้" }, { status: 403 });
    const monthStart = `${month}-01`;
    const sql = getSql();
    const branchArray = user.branches;
    const [today, days, stock, attendance, employees, technicians] = await Promise.all([
      sql`SELECT COUNT(*) FILTER (WHERE received_at=(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date)::int AS received_today,COUNT(*) FILTER (WHERE repair_finished_at=(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date)::int AS repaired_today,COUNT(*) FILTER (WHERE delivered_at=(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date)::int AS delivered_today,COUNT(*) FILTER (WHERE received_at<=(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date AND (delivered_at IS NULL OR delivered_at>(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date))::int AS backlog FROM repair_ops_jobs WHERE (${branch || null}::text IS NULL OR branch_name=${branch}) AND (${user.role === "OWNER"} OR branch_name=ANY(${branchArray}::text[]))`,
      sql`WITH dates AS (SELECT generate_series(${monthStart}::date,((${monthStart}::date + interval '1 month') - interval '1 day')::date,interval '1 day')::date AS day), events AS (SELECT received_at AS day,COUNT(*) FILTER (WHERE received_at IS NOT NULL)::int AS received,0::int AS repaired,0::int AS delivered FROM repair_ops_jobs WHERE received_at>=${monthStart}::date AND received_at<((${monthStart}::date + interval '1 month')) AND (${branch || null}::text IS NULL OR branch_name=${branch}) AND (${user.role === "OWNER"} OR branch_name=ANY(${branchArray}::text[])) GROUP BY received_at UNION ALL SELECT repair_finished_at,0,COUNT(*)::int,0 FROM repair_ops_jobs WHERE repair_finished_at>=${monthStart}::date AND repair_finished_at<((${monthStart}::date + interval '1 month')) AND (${branch || null}::text IS NULL OR branch_name=${branch}) AND (${user.role === "OWNER"} OR branch_name=ANY(${branchArray}::text[])) GROUP BY repair_finished_at UNION ALL SELECT delivered_at,0,0,COUNT(*)::int FROM repair_ops_jobs WHERE delivered_at>=${monthStart}::date AND delivered_at<((${monthStart}::date + interval '1 month')) AND (${branch || null}::text IS NULL OR branch_name=${branch}) AND (${user.role === "OWNER"} OR branch_name=ANY(${branchArray}::text[])) GROUP BY delivered_at), grouped AS (SELECT day,SUM(received)::int AS received,SUM(repaired)::int AS repaired,SUM(delivered)::int AS delivered FROM events GROUP BY day) SELECT dates.day::text,COALESCE(grouped.received,0)::int AS received,COALESCE(grouped.repaired,0)::int AS repaired,COALESCE(grouped.delivered,0)::int AS delivered,(SELECT COUNT(*)::int FROM repair_ops_jobs j WHERE j.received_at<=dates.day AND (j.delivered_at IS NULL OR j.delivered_at>dates.day) AND (${branch || null}::text IS NULL OR j.branch_name=${branch}) AND (${user.role === "OWNER"} OR j.branch_name=ANY(${branchArray}::text[]))) AS backlog FROM dates LEFT JOIN grouped USING(day) ORDER BY dates.day`,
      sql`SELECT COUNT(*)::int AS items,COUNT(*) FILTER (WHERE quantity_on_hand<=reorder_level)::int AS low_stock FROM repair_ops_inventory_items WHERE is_active=TRUE AND (${branch || null}::text IS NULL OR branch_name=${branch}) AND (${user.role === "OWNER"} OR branch_name=ANY(${branchArray}::text[]))`,
      sql`SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE check_in_at IS NOT NULL)::int AS checked_in FROM repair_ops_attendance WHERE work_date=(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date AND (${branch || null}::text IS NULL OR branch_name=${branch}) AND (${user.role === "OWNER"} OR branch_name=ANY(${branchArray}::text[]))`,
      sql`SELECT COUNT(*)::int AS total FROM rizenicemployeemaster WHERE is_active=TRUE AND (${branch || null}::text IS NULL OR branch_name=${branch}) AND (${user.role === "OWNER"} OR branch_name=ANY(${branchArray}::text[]))`,
      sql`SELECT e.employee_id::text AS employee_id,e.employee_name,e.employee_code::text AS employee_code,COUNT(DISTINCT a.job_part_id)::int AS assigned_parts,COUNT(DISTINCT p.erp_report_id)::int AS assigned_cars FROM rizenicemployeemaster e LEFT JOIN repair_ops_part_station_assignments a ON a.employee_id=e.employee_id LEFT JOIN repair_ops_job_parts p ON p.id=a.job_part_id LEFT JOIN repair_ops_jobs j ON j.erp_report_id=p.erp_report_id WHERE e.is_active=TRUE AND (${branch || null}::text IS NULL OR e.branch_name=${branch}) AND (${user.role === "OWNER"} OR e.branch_name=ANY(${branchArray}::text[])) GROUP BY e.employee_id,e.employee_name,e.employee_code ORDER BY assigned_parts DESC,e.employee_name`,
    ]);
    if (branch && !canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูสาขานี้" }, { status: 403 });
    return NextResponse.json({ month, branch: branch || null, today: today[0], calendar: days, inventory: stock[0], attendance: attendance[0], employees: employees[0], technicians });
  } catch (error) { return routeError(error); }
}
