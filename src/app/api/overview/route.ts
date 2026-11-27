import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const today = new Date().toISOString().slice(0, 10);

    const [jobsStats] = await sql`
      SELECT
        COUNT(*) FILTER (WHERE check_in_date = ${today}::date) AS cars_in_today,
        COUNT(*) FILTER (WHERE delivered_date = ${today}::date) AS cars_out_today,
        COUNT(*) FILTER (WHERE delivered_date IS NULL) AS active_jobs
      FROM repair_jobs
    `;

    const [partsStats] = await sql`
      SELECT
        COALESCE(SUM(qty), 0) AS total_parts,
        COALESCE(SUM(qty) FILTER (WHERE part_status = 'done'), 0) AS completed_parts
      FROM job_part_items
    `;

    const [hrStats] = await sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'present') AS present_count,
        COUNT(*) FILTER (WHERE status = 'late') AS late_count,
        COUNT(*) FILTER (WHERE status IN ('leave', 'absent')) AS off_count
      FROM attendance
      WHERE work_date = ${today}::date
    `;

    const [stockStats] = await sql`
      SELECT
        COUNT(*) AS total_skus,
        COUNT(*) FILTER (WHERE stock_qty <= min_stock_qty) AS low_stock_count
      FROM inventory_items
    `;

    const recentBatches = await sql`
      SELECT id, file_name, imported_at, total_rows, inserted_rows, updated_rows
      FROM excel_import_batches
      ORDER BY imported_at DESC
      LIMIT 5
    `;

    return NextResponse.json({
      date: today,
      carsInToday: Number(jobsStats?.cars_in_today ?? 0),
      carsOutToday: Number(jobsStats?.cars_out_today ?? 0),
      activeJobs: Number(jobsStats?.active_jobs ?? 0),
      totalParts: Number(partsStats?.total_parts ?? 0),
      completedParts: Number(partsStats?.completed_parts ?? 0),
      presentCount: Number(hrStats?.present_count ?? 0),
      lateCount: Number(hrStats?.late_count ?? 0),
      offCount: Number(hrStats?.off_count ?? 0),
      totalSkus: Number(stockStats?.total_skus ?? 0),
      lowStockCount: Number(stockStats?.low_stock_count ?? 0),
      recentBatches,
    });
  } catch (err) {
    console.error("GET /api/overview error:", err);
    return NextResponse.json({ error: "Failed to load overview" }, { status: 500 });
  }
}