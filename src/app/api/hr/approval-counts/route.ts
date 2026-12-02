import { NextResponse } from "next/server";
import { getSessionUser, isGlobalAdmin, isManagerOrHR } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบก่อน" }, { status: 401 });
    if (!isManagerOrHR(user.role)) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูคำขออนุมัติ" }, { status: 403 });

    const all = isGlobalAdmin(user.role);
    const [leave] = await sql`SELECT COUNT(*)::int AS count FROM leave_requests
      WHERE status='pending' AND (${all} OR branch_id=${user.branch_id})`;

    const [outsideSchema] = await sql`SELECT to_regclass('public.outside_checkin_requests') IS NOT NULL AS available`;
    let outsideCount = 0;
    if (outsideSchema.available) {
      const [row] = await sql`SELECT COUNT(*)::int AS count FROM outside_checkin_requests
        WHERE state='pending' AND (${all} OR branch_id=${user.branch_id})`;
      outsideCount = Number(row.count) || 0;
    }

    const [overtimeSchema] = await sql`SELECT to_regclass('public.hr_overtime') IS NOT NULL AS available`;
    let overtimeCount = 0;
    if (overtimeSchema.available) {
      const [row] = await sql`SELECT COUNT(*)::int AS count FROM hr_overtime
        WHERE state='pending' AND (${all} OR branch_id=${user.branch_id})`;
      overtimeCount = Number(row.count) || 0;
    }
    return NextResponse.json({ leave: Number(leave.count) || 0, outside: outsideCount, overtime: overtimeCount });
  } catch (error) {
    console.error("GET /api/hr/approval-counts error:", error);
    return NextResponse.json({ error: "โหลดจำนวนคำขออนุมัติไม่สำเร็จ" }, { status: 500 });
  }
}
