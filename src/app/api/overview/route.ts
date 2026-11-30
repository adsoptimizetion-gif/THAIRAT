import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";
const dateInBangkok = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function GET(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const branchParam = req.nextUrl.searchParams.get("branch_id");
  const branchId = branchParam ? Number(branchParam) : null;
  if (branchParam && (!Number.isInteger(branchId) || Number(branchId) < 1)) return NextResponse.json({ error: "สาขาไม่ถูกต้อง" }, { status: 400 });
  const wide = session.role === "OWNER" || session.role === "ADMIN";
  const today = dateInBangkok();
  try {
    if (branchId && !wide) {
      const access = await sql`SELECT EXISTS(SELECT 1 FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint AND branch_id=${branchId}
        UNION ALL SELECT 1 FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint AND branch_id=${branchId}) AS allowed`;
      if (!access[0]?.allowed) return NextResponse.json({ error: "ไม่มีสิทธิ์เข้าถึงสาขานี้" }, { status: 403 });
    }
    const scope = `AND (${branchId}::bigint IS NULL OR branch_id=${branchId})`;
    const [jobsStats] = await sql`
      SELECT COUNT(*) FILTER (WHERE j.check_in_date=${today}::date) AS cars_in_today,
        COUNT(*) FILTER (WHERE j.delivered_date=${today}::date) AS cars_out_today,
        COUNT(*) FILTER (WHERE j.delivered_date IS NULL) AS active_jobs
      FROM repair_jobs j
      WHERE (${branchId}::bigint IS NULL OR j.branch_id=${branchId})
        AND (${wide} OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
          OR j.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
    `;
    const [partsStats] = await sql`
      SELECT COALESCE(SUM(p.qty),0) AS total_parts,
        COALESCE(SUM(p.qty) FILTER (WHERE p.part_status='done'),0) AS completed_parts
      FROM job_part_items p JOIN repair_jobs j ON j.id=p.repair_job_id
      WHERE (${branchId}::bigint IS NULL OR j.branch_id=${branchId})
        AND (${wide} OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
          OR j.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
    `;
    const [hrStats] = await sql`
      SELECT COUNT(*) FILTER (WHERE a.status='present') AS present_count,
        COUNT(*) FILTER (WHERE a.status='late') AS late_count,
        COUNT(*) FILTER (WHERE a.status IN('leave','absent')) AS off_count
      FROM attendance a JOIN employees e ON e.id=a.employee_id
      WHERE a.work_date=${today}::date
        AND (${branchId}::bigint IS NULL OR e.branch_id=${branchId})
        AND (${wide} OR e.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
          OR e.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
    `;
    const [stockStats] = await sql`
      SELECT COUNT(DISTINCT i.id) AS total_skus,
        COUNT(*) FILTER (WHERE COALESCE(bs.quantity,0)<=i.min_stock_qty) AS low_stock_count
      FROM inventory_items i JOIN repair_ops_branch_stock bs ON bs.inventory_item_id=i.id
      JOIN repair_ops_branches b ON b.id=bs.branch_id AND b.is_active=TRUE
      WHERE (${branchId}::bigint IS NULL OR b.id=${branchId})
        AND (${wide} OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
          OR b.id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
    `;
    const recentBatches = await sql`
      SELECT DISTINCT eb.id,eb.file_name,eb.imported_at,eb.total_rows,eb.inserted_rows,eb.updated_rows
      FROM excel_import_batches eb JOIN repair_jobs j ON j.import_batch_id=eb.id
      WHERE (${branchId}::bigint IS NULL OR j.branch_id=${branchId})
        AND (${wide} OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
          OR j.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
      ORDER BY eb.imported_at DESC LIMIT 5
    `;
    const branches = await sql`SELECT id,branch_code,branch_name FROM repair_ops_branches b WHERE b.is_active=TRUE
      AND (${branchId}::bigint IS NULL OR b.id=${branchId})
      AND (${wide} OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
        OR b.id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
      ORDER BY branch_name`;
    return NextResponse.json({
      date: today, branches,
      carsInToday: Number(jobsStats?.cars_in_today ?? 0), carsOutToday: Number(jobsStats?.cars_out_today ?? 0),
      activeJobs: Number(jobsStats?.active_jobs ?? 0), totalParts: Number(partsStats?.total_parts ?? 0),
      completedParts: Number(partsStats?.completed_parts ?? 0), presentCount: Number(hrStats?.present_count ?? 0),
      lateCount: Number(hrStats?.late_count ?? 0), offCount: Number(hrStats?.off_count ?? 0),
      totalSkus: Number(stockStats?.total_skus ?? 0), lowStockCount: Number(stockStats?.low_stock_count ?? 0), recentBatches,
    });
  } catch (err) {
    console.error("GET /api/overview error:", err);
    return NextResponse.json({ error: "โหลดภาพรวมไม่สำเร็จ" }, { status: 500 });
  }
}
