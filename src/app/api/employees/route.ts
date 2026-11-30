import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await getUser(request);
  if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (!canAccessModule(user, "TECHNICIANS") && !canAccessModule(user, "HR")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูรายชื่อพนักงาน" }, { status: 403 });
  try {
    const result = await getSql()`SELECT e.employee_id::text AS employee_id,e.employee_code,e.employee_name,e.employee_role,e.branch_name,e.is_active,ua.role AS repair_ops_role FROM rizenicemployeemaster e LEFT JOIN repair_ops_user_access ua ON ua.employee_id=e.employee_id WHERE e.is_active=TRUE ORDER BY e.branch_name,e.employee_name`;
    return NextResponse.json(result.filter((row) => canAccessBranch(user, String(row.branch_name || ""))).map((row) => ({ employee_id: row.employee_id, employee_code: row.employee_code, employee_name: row.employee_name, employee_role: row.employee_role, branch_name: row.branch_name, is_active: row.is_active, repair_ops_role: row.repair_ops_role })));
  } catch (error) {
    console.error("employees list failed", error);
    return NextResponse.json({ error: "โหลดรายชื่อพนักงานไม่สำเร็จ" }, { status: 500 });
  }
}
