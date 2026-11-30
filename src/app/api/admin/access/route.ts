import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getUser, hasRole, routeError } from "@/lib/auth";

export const runtime = "nodejs";
const modules = ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "INVENTORY", "HR", "ADMIN"] as const;
const roles = ["OWNER", "MANAGER", "DISPATCHER", "TECHNICIAN", "HR", "INVENTORY", "QC"] as const;

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!hasRole(user, ["OWNER"])) return NextResponse.json({ error: "เฉพาะเจ้าของระบบที่จัดการสิทธิ์ได้" }, { status: 403 });
    const sql = getSql();
    const [employees, branches] = await Promise.all([
      sql`SELECT e.employee_id::text AS employee_id,e.employee_code::text AS employee_code,e.employee_name,e.employee_role,e.branch_name,e.is_active,ua.role AS repair_ops_role,COALESCE((SELECT array_agg(ub.branch_name ORDER BY ub.branch_name) FROM repair_ops_user_branches ub WHERE ub.employee_id=e.employee_id),ARRAY[e.branch_name]) AS allowed_branches,COALESCE((SELECT array_agg(p.module_code ORDER BY p.module_code) FROM repair_ops_user_permissions p WHERE p.employee_id=e.employee_id AND p.can_access=TRUE),ARRAY[]::text[]) AS permissions,EXISTS(SELECT 1 FROM repair_ops_user_permissions p WHERE p.employee_id=e.employee_id) AS custom_permissions FROM rizenicemployeemaster e LEFT JOIN repair_ops_user_access ua ON ua.employee_id=e.employee_id WHERE e.is_active=TRUE ORDER BY e.branch_name,e.employee_name`,
      sql`SELECT branch_name FROM repair_ops_branches WHERE is_active=TRUE ORDER BY branch_name`,
    ]);
    const defaults: Record<string, string[]> = {
      OWNER: [...modules], MANAGER: modules.filter((v) => v !== "ADMIN"),
      DISPATCHER: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "HR"],
      TECHNICIAN: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "HR"],
      HR: ["OVERVIEW", "CALENDAR", "HR"], INVENTORY: ["OVERVIEW", "INVENTORY", "HR"],
      QC: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "HR"],
    };
    const normalized = employees.map((employee) => ({ ...employee, permissions: employee.custom_permissions ? employee.permissions : defaults[String(employee.repair_ops_role || "TECHNICIAN")] }));
    return NextResponse.json({ employees: normalized, branches, modules, roles });
  } catch (error) { return routeError(error); }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!hasRole(user, ["OWNER"])) return NextResponse.json({ error: "เฉพาะเจ้าของระบบที่จัดการสิทธิ์ได้" }, { status: 403 });
    const body = await request.json();
    const employeeId = String(body.employee_id ?? "");
    const role = String(body.role ?? "");
    const branches: string[] = Array.isArray(body.branches) ? [...new Set<string>((body.branches as unknown[]).map((v) => String(v).trim()).filter(Boolean))] : [];
    const permissions = Array.isArray(body.permissions) ? [...new Set(body.permissions.map((v: unknown) => String(v).trim()).filter((v: string) => modules.includes(v as (typeof modules)[number])))] : [];
    if (!/^\d+$/.test(employeeId) || !roles.includes(role as (typeof roles)[number]) || branches.length === 0) return NextResponse.json({ error: "เลือกพนักงาน บทบาท และอย่างน้อยหนึ่งสาขา" }, { status: 400 });
    const sql = getSql();
    const staff = await sql`SELECT employee_id,branch_name FROM rizenicemployeemaster WHERE employee_id=${employeeId}::bigint AND is_active=TRUE LIMIT 1`;
    if (!staff.length) return NextResponse.json({ error: "ไม่พบพนักงานที่ยังปฏิบัติงาน" }, { status: 404 });
    const knownBranches = await sql`SELECT branch_name FROM repair_ops_branches WHERE is_active=TRUE AND branch_name=ANY(${branches}::text[])`;
    if (knownBranches.length !== branches.length) return NextResponse.json({ error: "มีสาขาที่ไม่พบในระบบ" }, { status: 400 });
    if (role === "OWNER" && employeeId === user.employeeId) return NextResponse.json({ error: "ไม่สามารถเปลี่ยนหรือล็อกสิทธิ์เจ้าของที่กำลังใช้งานอยู่ได้" }, { status: 409 });
    const queries = [
      sql`INSERT INTO repair_ops_user_access (employee_id,role,is_active) VALUES (${employeeId}::bigint,${role},TRUE) ON CONFLICT (employee_id) DO UPDATE SET role=EXCLUDED.role,is_active=TRUE,updated_at=clock_timestamp()`,
      sql`DELETE FROM repair_ops_user_branches WHERE employee_id=${employeeId}::bigint`,
      ...branches.map((branch: string) => sql`INSERT INTO repair_ops_user_branches (employee_id,branch_name) VALUES (${employeeId}::bigint,${branch}) ON CONFLICT DO NOTHING`),
      sql`DELETE FROM repair_ops_user_permissions WHERE employee_id=${employeeId}::bigint`,
      ...modules.map((module) => sql`INSERT INTO repair_ops_user_permissions (employee_id,module_code,can_access,updated_by) VALUES (${employeeId}::bigint,${module},${permissions.includes(module)},${user.employeeId})`),
      sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${String(staff[0].branch_name)},'UPDATE_ACCESS','USER_ACCESS',${employeeId},${JSON.stringify({ role, branches, permissions })}::jsonb)`,
    ];
    await sql.transaction(queries);
    return NextResponse.json({ success: true });
  } catch (error) { return routeError(error); }
}
