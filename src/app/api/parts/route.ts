import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";



export async function GET(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const allBranches = session.role === "OWNER" || session.role === "ADMIN";
  try {
    const items = await sql`
      SELECT
        p.id,
        p.repair_job_id,
        r.job_no,
        r.license_plate,
        p.part_category,
        p.part_name,
        p.qty,
        p.assigned_tech_id,
        e.full_name AS assigned_tech_name,
        p.split_weight,
        p.part_status,
        p.completed_at::text
      FROM job_part_items p
      JOIN repair_jobs r ON r.id = p.repair_job_id
      LEFT JOIN employees e ON e.id = p.assigned_tech_id
      WHERE (${allBranches} OR r.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
        OR r.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
      ORDER BY p.id DESC
    `;

    const kpiRows = await sql`
      SELECT
        e.id AS employee_id,
        e.employee_code,
        e.full_name,
        e.department,
        COALESCE(SUM(p.qty * p.split_weight) FILTER (WHERE p.part_status = 'done'), 0) AS completed_parts_weighted,
        COALESCE(SUM(p.qty) FILTER (WHERE p.part_status IN ('pending', 'in_progress')), 0) AS active_parts_count,
        e.commission_per_part,
        e.base_salary,
        COALESCE((SELECT SUM(a.deduction_amount) FROM attendance a WHERE a.employee_id = e.id), 0) AS deduction_total
      FROM employees e
      LEFT JOIN job_part_items p ON p.assigned_tech_id = e.id
      WHERE e.is_active = TRUE AND (${allBranches} OR e.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
        OR e.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
      GROUP BY e.id
      ORDER BY completed_parts_weighted DESC, e.id ASC
    `;

    const kpi = kpiRows.map((row) => {
      const completedWeighted = Number(row.completed_parts_weighted ?? 0);
      const commRate = Number(row.commission_per_part ?? 0);
      const baseSalary = Number(row.base_salary ?? 0);
      const deduction = Number(row.deduction_total ?? 0);
      return {
        employee_id: Number(row.employee_id),
        employee_code: String(row.employee_code),
        full_name: String(row.full_name),
        department: String(row.department),
        completed_parts_weighted: Number(completedWeighted.toFixed(2)),
        active_parts_count: Number(row.active_parts_count ?? 0),
        commission_per_part: commRate,
        base_salary: baseSalary,
        deduction_total: deduction,
        estimated_income: Number((baseSalary + completedWeighted * commRate - deduction).toFixed(2)),
      };
    });

    return NextResponse.json({
      items: items.map((i) => ({
        ...i,
        qty: Number(i.qty ?? 1),
        split_weight: Number(i.split_weight ?? 1),
      })),
      kpi,
    });
  } catch (err) {
    console.error("GET /api/parts error:", err);
    return NextResponse.json({ error: "Failed to load parts & KPI" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const allBranches = session.role === "OWNER" || session.role === "ADMIN";
  try {
    const body = await req.json();
    const id = Number(body.id);
    if (!id) return NextResponse.json({ error: "Missing part item id" }, { status: 400 });

    const partStatus = body.part_status as "pending" | "in_progress" | "done" | undefined;
    const assignedTechId =
      body.assigned_tech_id === "" || body.assigned_tech_id === null
        ? null
        : body.assigned_tech_id !== undefined
        ? Number(body.assigned_tech_id)
        : undefined;
    const splitWeight = body.split_weight !== undefined ? Number(body.split_weight) : undefined;

    const [updated] = await sql`
      UPDATE job_part_items
      SET
        part_status = COALESCE(${partStatus ?? null}, part_status),
        completed_at = CASE
          WHEN ${partStatus ?? null} = 'done' THEN NOW()
          WHEN ${partStatus ?? null} IN ('pending', 'in_progress') THEN NULL
          ELSE completed_at
        END,
        assigned_tech_id = CASE
          WHEN ${assignedTechId === undefined ? "skip" : "set"} = 'set' THEN ${assignedTechId ?? null}
          ELSE assigned_tech_id
        END,
        split_weight = COALESCE(${splitWeight ?? null}, split_weight)
      WHERE id = ${id} AND EXISTS(SELECT 1 FROM repair_jobs r WHERE r.id=job_part_items.repair_job_id AND (
        ${allBranches} OR r.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
        OR r.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint)))
      RETURNING *
    `;

    if (!updated) return NextResponse.json({ error: "ไม่พบชิ้นงานในสาขาที่คุณเข้าถึงได้" }, { status: 404 });
    return NextResponse.json({ item: updated });
  } catch (err) {
    console.error("PATCH /api/parts error:", err);
    return NextResponse.json({ error: "Failed to update part item" }, { status: 500 });
  }
}