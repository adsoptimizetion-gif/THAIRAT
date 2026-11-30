import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { issueSession, setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    if (!username || !password) return NextResponse.json({ error: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" }, { status: 400 });

    // Reuses existing ERP credentials. Password is only compared in SQL and never returned or stored here.
    const rows = await getSql()`SELECT e.employee_id::text AS employee_id,e.employee_code,e.employee_name,e.employee_role,e.branch_name,ua.role FROM rizenicemployeemaster e JOIN repair_ops_user_access ua ON ua.employee_id=e.employee_id WHERE e.username=${username} AND e.password=${password} AND e.is_active=TRUE AND ua.is_active=TRUE LIMIT 1`;
    if (!rows.length) return NextResponse.json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หรือยังไม่ได้เปิดสิทธิ์ RepairOps" }, { status: 401 });

    const employeeId = String(rows[0].employee_id);
    const token = await issueSession(employeeId);
    const response = NextResponse.json({
      user: { employeeId, employeeCode: rows[0].employee_code, employeeName: rows[0].employee_name, employeeRole: rows[0].employee_role, branchName: rows[0].branch_name, role: rows[0].role },
    });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    console.error("RepairOps login failed", error);
    return NextResponse.json({ error: "เข้าสู่ระบบไม่ได้ ตรวจสอบการเชื่อมต่อและตารางสิทธิ์" }, { status: 500 });
  }
}
