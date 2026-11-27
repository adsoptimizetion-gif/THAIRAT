import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const workDate =
      req.nextUrl.searchParams.get("date") || new Date().toISOString().slice(0, 10);

    const employees = await sql`
      SELECT id, employee_code, full_name, role, department, base_salary, commission_per_part, is_active
      FROM employees
      WHERE is_active = TRUE
      ORDER BY id ASC
    `;

    const records = await sql`
      SELECT
        a.id,
        a.work_date::text,
        a.employee_id,
        e.full_name,
        e.department,
        e.role,
        a.status,
        a.deduction_amount
      FROM attendance a
      JOIN employees e ON e.id = a.employee_id
      WHERE a.work_date = ${workDate}::date
      ORDER BY e.id ASC
    `;

    return NextResponse.json({ date: workDate, employees, records });
  } catch (err) {
    console.error("GET /api/attendance error:", err);
    return NextResponse.json({ error: "Failed to fetch attendance" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // สร้างพนักงานใหม่ (หากส่ง action = create_employee)
    if (body.action === "create_employee") {
      const { employee_code, full_name, role, department, base_salary, commission_per_part } = body;
      if (!employee_code || !full_name || !department) {
        return NextResponse.json({ error: "กรอกรหัส ชื่อ และแผนกให้ครบ" }, { status: 400 });
      }
      const [created] = await sql`
        INSERT INTO employees (employee_code, full_name, role, department, base_salary, commission_per_part)
        VALUES (
          ${employee_code.trim()},
          ${full_name.trim()},
          ${role || "technician"},
          ${department.trim()},
          ${Number(base_salary || 0)},
          ${Number(commission_per_part || 0)}
        )
        ON CONFLICT (employee_code) DO UPDATE SET
          full_name = EXCLUDED.full_name,
          role = EXCLUDED.role,
          department = EXCLUDED.department,
          base_salary = EXCLUDED.base_salary,
          commission_per_part = EXCLUDED.commission_per_part
        RETURNING *
      `;
      return NextResponse.json({ employee: created });
    }

    // บันทึกการลงเวลา
    const workDate = body.work_date || new Date().toISOString().slice(0, 10);
    const employeeId = Number(body.employee_id);
    const status = body.status as "present" | "late" | "leave" | "absent";
    const deductionAmount = Number(body.deduction_amount ?? 0);

    if (!employeeId || !["present", "late", "leave", "absent"].includes(status)) {
      return NextResponse.json({ error: "ข้อมูลการลงเวลาไม่ถูกต้อง" }, { status: 400 });
    }

    const [saved] = await sql`
      INSERT INTO attendance (work_date, employee_id, check_in_at, status, deduction_amount)
      VALUES (${workDate}::date, ${employeeId}, NOW(), ${status}, ${deductionAmount})
      ON CONFLICT (work_date, employee_id) DO UPDATE SET
        status = EXCLUDED.status,
        deduction_amount = EXCLUDED.deduction_amount,
        check_in_at = COALESCE(attendance.check_in_at, NOW())
      RETURNING *
    `;

    return NextResponse.json({ record: saved });
  } catch (err) {
    console.error("POST /api/attendance error:", err);
    return NextResponse.json({ error: "Failed to save attendance" }, { status: 500 });
  }
}