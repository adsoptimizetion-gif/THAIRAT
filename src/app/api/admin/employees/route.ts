import { NextRequest, NextResponse } from "next/server";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";
const allowedRoles = new Set(["BRANCH_MANAGER","OFFICE","TECHNICIAN","INVENTORY","ADMIN"]);

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return fail("กรุณาเข้าสู่ระบบ", 401);
  try {
    const [employees, branches, roles, permissions] = await Promise.all([
      sql`
        SELECT e.id,e.employee_code,e.full_name,e.role AS employee_role,e.department,
          e.base_salary,e.commission_per_part,e.is_active,e.branch_id,
          b.branch_code,CASE b.branch_code WHEN 'NAWAMIN' THEN 'นวมินทร์' WHEN 'RANGSIT' THEN 'รังสิต' ELSE b.branch_name END AS branch_name,
          a.id::text AS user_id,a.username,a.role_code,a.is_active AS account_active,
          ARRAY(SELECT p.permission_code FROM repair_ops_permissions p
            WHERE COALESCE(
              (SELECT o.is_granted FROM repair_ops_user_permission_overrides o WHERE o.user_id=a.id AND o.permission_code=p.permission_code),
              EXISTS(SELECT 1 FROM repair_ops_role_permissions rp WHERE rp.role_code=a.role_code AND rp.permission_code=p.permission_code),
              FALSE
            )) AS permission_codes
        FROM employees e LEFT JOIN repair_ops_branches b ON b.id=e.branch_id
        LEFT JOIN repair_ops_user_accounts a ON a.employee_id=e.id
        ORDER BY e.employee_code
      `,
      sql`SELECT id,branch_code,CASE branch_code WHEN 'NAWAMIN' THEN 'นวมินทร์' WHEN 'RANGSIT' THEN 'รังสิต' ELSE branch_name END AS branch_name FROM repair_ops_branches WHERE is_active=TRUE ORDER BY branch_code`,
      sql`SELECT role_code,role_name FROM repair_ops_roles WHERE role_code<>'OWNER' ORDER BY role_code`,
      sql`SELECT permission_code,menu_name,action_name FROM repair_ops_permissions ORDER BY menu_name,permission_code`,
    ]);
    return NextResponse.json({ employees, branches, roles, permissions });
  } catch (error) {
    console.error("GET /api/admin/employees failed", error);
    return fail("โหลดข้อมูลพนักงานไม่สำเร็จ", 503);
  }
}

export async function POST(request: NextRequest) {
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return fail("กรุณาเข้าสู่ระบบ", 401);
  if (!["OWNER","ADMIN"].includes(session.role)) return fail("ไม่มีสิทธิ์เพิ่มพนักงาน", 403);
  const body = await request.json().catch(() => null);
  const employeeCode = String(body?.employee_code ?? "").trim();
  const fullName = String(body?.full_name ?? "").trim();
  const department = String(body?.department ?? "").trim();
  const branchId = Number(body?.branch_id);
  const username = String(body?.username ?? "").trim();
  const password = String(body?.temporary_password ?? "");
  const roleCode = String(body?.role_code ?? "TECHNICIAN").toUpperCase();
  const salary = Number(body?.monthly_salary ?? 0);
  const commission = Number(body?.commission_per_part ?? 0);
  if (!employeeCode || employeeCode.length > 50 || !fullName || fullName.length > 200 ||
      !department || department.length > 100 || !Number.isInteger(branchId) || branchId <= 0 ||
      !/^[A-Za-z0-9._-]{3,50}$/.test(username) || password.length < 10 || password.length > 200 ||
      !Number.isFinite(salary) || salary < 0 || !Number.isFinite(commission) || commission < 0 ||
      !allowedRoles.has(roleCode)) {
    return fail("ตรวจรหัสพนักงาน ชื่อ แผนก สาขา บัญชี บทบาท และรหัสผ่านชั่วคราว (อย่างน้อย 10 ตัวอักษร)");
  }
  if (roleCode === "ADMIN" && session.role !== "OWNER") return fail("เฉพาะเจ้าของระบบเท่านั้นที่แต่งตั้งแอดมินได้", 403);
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 310000, 32, "sha256");
  try {
    const result = await sql`
      WITH new_employee AS (
        INSERT INTO employees(employee_code,full_name,role,department,base_salary,commission_per_part,is_active,branch_id)
        VALUES (${employeeCode},${fullName},${roleCode === "ADMIN" ? "admin" : "technician"},${department},${salary},${commission},TRUE,${branchId})
        RETURNING id
      ), new_account AS (
        INSERT INTO repair_ops_user_accounts(username,display_name,password_salt,password_hash,password_iterations,role_code,employee_id,branch_id,must_change_password,is_active)
        SELECT ${username},${fullName},${salt.toString("base64")},${hash.toString("base64")},310000,${roleCode},id,${branchId},TRUE,TRUE FROM new_employee
        RETURNING id,employee_id,branch_id
      ), branch_link AS (
        INSERT INTO repair_ops_employee_branch_assignments(employee_id,branch_id,valid_from)
        SELECT employee_id,branch_id,CURRENT_DATE FROM new_account RETURNING id
      )
      SELECT employee_id FROM new_account
    `;
    if (!result.length) return fail("เพิ่มบัญชีไม่สำเร็จ");
    return NextResponse.json({ ok: true, employee_id: result[0].employee_id, username, must_change_password: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/employees failed", error);
    return fail("บันทึกไม่สำเร็จ อาจมีรหัสพนักงานหรือชื่อผู้ใช้ซ้ำ", 409);
  }
}

export async function PUT(request: NextRequest) {
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return fail("กรุณาเข้าสู่ระบบ", 401);
  if (!["OWNER","ADMIN"].includes(session.role)) return fail("ไม่มีสิทธิ์แก้สิทธิ์พนักงาน", 403);
  const body = await request.json().catch(() => null);
  const userId = String(body?.user_id ?? "");
  const roleCode = String(body?.role_code ?? "").toUpperCase();
  const branchId = Number(body?.branch_id);
  const permissionCodes = Array.isArray(body?.permission_codes) ? body.permission_codes.map(String) : [];
  const requestedOverrides = Boolean(body?.customize_permissions);
  if (!/^\d+$/.test(userId) || !allowedRoles.has(roleCode) || !Number.isInteger(branchId) || branchId <= 0 ||
      permissionCodes.some((code: string) => !/^[a-z_.]+$/.test(code))) return fail("ข้อมูลสิทธิ์ไม่ถูกต้อง");
  if (roleCode === "ADMIN" && session.role !== "OWNER") return fail("เฉพาะเจ้าของระบบแต่งตั้งแอดมินได้", 403);
  try {
    const [roleRow] = await sql`SELECT role_code FROM repair_ops_roles WHERE role_code=${roleCode}`;
    if (!roleRow) return fail("ไม่พบบทบาทนี้", 400);
    if (requestedOverrides) {
      await sql`
        WITH target AS (
          UPDATE repair_ops_user_accounts SET role_code=${roleCode},branch_id=${branchId},updated_at=NOW()
          WHERE id=${userId} AND is_active=TRUE RETURNING id
        ), seed AS (SELECT id FROM target)
        INSERT INTO repair_ops_user_permission_overrides(user_id,permission_code,is_granted)
        SELECT seed.id,p.permission_code,p.permission_code=ANY(${permissionCodes}::text[])
        FROM seed CROSS JOIN repair_ops_permissions p
        ON CONFLICT(user_id,permission_code) DO UPDATE SET is_granted=EXCLUDED.is_granted
      `;
    } else {
      await sql`UPDATE repair_ops_user_accounts SET role_code=${roleCode},branch_id=${branchId},updated_at=NOW() WHERE id=${userId} AND is_active=TRUE`;
    }
    return NextResponse.json({ ok: true, must_sign_in_again: true });
  } catch (error) {
    console.error("PUT /api/admin/employees failed", error);
    return fail("บันทึกสิทธิ์ไม่สำเร็จ", 503);
  }
}
