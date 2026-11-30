import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";
const dateInBangkok = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function GET(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const params = req.nextUrl.searchParams;
  const period = params.get("period") === "month" ? "month" : "day";
  const today = dateInBangkok();
  const monthStart = today.slice(0, 7) + "-01";
  const from = params.get("from") || (period === "month" ? monthStart : today.slice(0, 7) + "-01");
  const to = params.get("to") || today;
  const branchId = params.get("branch_id") ? Number(params.get("branch_id")) : null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return NextResponse.json({ error: "ช่วงวันที่ไม่ถูกต้อง" }, { status: 400 });
  }
  try {
    const [series, employees, stock, jobs, branches] = await Promise.all([
      sql`
        WITH dates AS (
          SELECT generate_series(${from}::date,${to}::date,'1 day'::interval)::date AS d
        ), scoped AS (
          SELECT j.* FROM repair_jobs j
          WHERE (${branchId}::bigint IS NULL OR j.branch_id=${branchId})
            AND (
              ${session.role === "OWNER" || session.role === "ADMIN"}
              OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
              OR j.branch_id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint)
            )
        )
        SELECT d.d::text AS date,
          COUNT(s.id) FILTER (WHERE s.check_in_date=d.d) AS vehicles_in,
          COUNT(s.id) FILTER (WHERE s.completed_date=d.d) AS vehicles_completed,
          COUNT(s.id) FILTER (WHERE s.delivered_date=d.d) AS vehicles_delivered,
          COUNT(s.id) FILTER (WHERE s.check_in_date<=d.d AND (s.delivered_date IS NULL OR s.delivered_date>d.d)) AS active_end
        FROM dates d LEFT JOIN scoped s ON
          s.check_in_date=d.d OR s.completed_date=d.d OR s.delivered_date=d.d
          OR (s.check_in_date<=d.d AND (s.delivered_date IS NULL OR s.delivered_date>d.d))
        GROUP BY d.d ORDER BY d.d
      `,
      sql`
        SELECT e.id AS employee_id,e.employee_code,e.full_name,e.department,
          COUNT(DISTINCT t.repair_job_id) FILTER (WHERE t.status='DONE') AS cars_contributed,
          COALESCE(SUM(p.qty * a.share_percent/100.0) FILTER (WHERE t.status='DONE'),0) AS completed_piece_credit
        FROM repair_ops_station_task_assignments a
        JOIN repair_ops_job_part_station_tasks t ON t.id=a.station_task_id
        JOIN job_part_items p ON p.id=t.job_part_item_id
        JOIN employees e ON e.id=a.employee_id
        JOIN repair_jobs j ON j.id=t.repair_job_id
        WHERE t.status='DONE' AND (t.completed_at AT TIME ZONE 'Asia/Bangkok')::date BETWEEN ${from}::date AND ${to}::date
          AND (${branchId}::bigint IS NULL OR t.branch_id=${branchId})
          AND (${session.role === "OWNER" || session.role === "ADMIN"}
            OR t.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
            OR t.branch_id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
        GROUP BY e.id ORDER BY completed_piece_credit DESC,e.full_name
      `,
      sql`
        SELECT b.id AS branch_id,b.branch_name,i.id AS inventory_item_id,i.part_code,i.part_name,i.unit_price,i.is_demo,
          COALESCE(bs.quantity,0) AS quantity
        FROM inventory_items i CROSS JOIN repair_ops_branches b
        LEFT JOIN repair_ops_branch_stock bs ON bs.inventory_item_id=i.id AND bs.branch_id=b.id
        WHERE b.is_active=TRUE
          AND (${branchId}::bigint IS NULL OR b.id=${branchId})
          AND (${session.role === "OWNER" || session.role === "ADMIN"}
            OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
            OR b.id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
        ORDER BY b.branch_name,i.part_name LIMIT 500
      `,
      sql`
        SELECT j.id,j.job_no,j.license_plate,j.brand,j.model,j.check_in_date::text,j.completed_date::text,j.delivered_date::text,
          j.labor_revenue,COALESCE((SELECT SUM(x.estimated_amount) FROM repair_ops_labor_cost_allocations x WHERE x.repair_job_id=j.id),0) AS estimated_staff_cost,j.branch_id,b.branch_name
        FROM repair_jobs j LEFT JOIN repair_ops_branches b ON b.id=j.branch_id
        WHERE (j.check_in_date BETWEEN ${from}::date AND ${to}::date
            OR j.completed_date BETWEEN ${from}::date AND ${to}::date
            OR j.delivered_date BETWEEN ${from}::date AND ${to}::date)
          AND (${branchId}::bigint IS NULL OR j.branch_id=${branchId})
          AND (${session.role === "OWNER" || session.role === "ADMIN"}
            OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
            OR j.branch_id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
        ORDER BY j.check_in_date DESC,j.id DESC LIMIT 500
      `,
      sql`SELECT id,branch_code,branch_name FROM repair_ops_branches b WHERE is_active=TRUE AND (${session.role === "OWNER" || session.role === "ADMIN"} OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint) OR b.id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint)) ORDER BY branch_name`
    ]);
    const totals = series.reduce((a, r) => ({
      vehicles_in: a.vehicles_in + Number(r.vehicles_in || 0),
      vehicles_completed: a.vehicles_completed + Number(r.vehicles_completed || 0),
      vehicles_delivered: a.vehicles_delivered + Number(r.vehicles_delivered || 0),
      labor_revenue: a.labor_revenue
    }), { vehicles_in: 0, vehicles_completed: 0, vehicles_delivered: 0, labor_revenue: 0 });
    totals.labor_revenue = jobs.reduce((a, r) => a + Number(r.labor_revenue || 0), 0);
    return NextResponse.json({
      period, from, to, series, totals, employees, stock, jobs, branches,
      note: "ยอดรับรถ/ซ่อมเสร็จ/ส่งมอบนับจากวันที่เกิดเหตุการณ์ รถคงค้างนับ ณ สิ้นวัน; ผลงานเป็นเครดิตชิ้นงานตามสัดส่วนผู้รับผิดชอบ"
    });
  } catch (err) {
    console.error("GET /api/analytics failed", err);
    return NextResponse.json({ error: "โหลดรายงานไม่สำเร็จ" }, { status: 500 });
  }
}
