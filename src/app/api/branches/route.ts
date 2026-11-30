import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  try {
    const branches = await sql`
      SELECT b.id,b.branch_code,
        CASE b.branch_code WHEN 'NAWAMIN' THEN 'นวมินทร์' WHEN 'RANGSIT' THEN 'รังสิต' ELSE b.branch_name END AS branch_name,
        b.latitude,b.longitude,b.attendance_radius_m,b.attendance_late_after::text,b.is_active,
        COUNT(DISTINCT e.id)::int AS employee_count
      FROM repair_ops_branches b
      LEFT JOIN employees e ON e.branch_id=b.id AND e.is_active=TRUE
      GROUP BY b.id ORDER BY b.branch_code
    `;
    return NextResponse.json({ branches });
  } catch (error) {
    console.error("GET /api/branches failed", error);
    return NextResponse.json({ error: "โหลดข้อมูลสาขาไม่สำเร็จ" }, { status: 503 });
  }
}

export async function PUT(request: NextRequest) {
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (!["OWNER","ADMIN"].includes(session.role)) return NextResponse.json({ error: "เฉพาะเจ้าของหรือแอดมินส่วนกลางตั้งค่าสาขาได้" }, { status: 403 });
  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  const latitude = body?.latitude === null || body?.latitude === "" ? null : Number(body?.latitude);
  const longitude = body?.longitude === null || body?.longitude === "" ? null : Number(body?.longitude);
  const radius = Number(body?.attendance_radius_m);
  const lateAfter = body?.attendance_late_after ? String(body.attendance_late_after) : null;
  if(lateAfter && !/^([01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?$/.test(lateAfter)) return NextResponse.json({ error: "เวลาเริ่มนับสายไม่ถูกต้อง" }, { status: 400 });
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(radius) || radius < 50 || radius > 10000) {
    return NextResponse.json({ error: "กรุณาระบุสาขาและรัศมี 50–10,000 เมตร" }, { status: 400 });
  }
  if ((latitude === null) !== (longitude === null) ||
      (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    return NextResponse.json({ error: "พิกัด GPS ไม่ถูกต้อง" }, { status: 400 });
  }
  try {
    const rows = await sql`
      UPDATE repair_ops_branches
      SET latitude=${latitude},longitude=${longitude},attendance_radius_m=${radius},attendance_late_after=COALESCE(${lateAfter}::time,attendance_late_after)
      WHERE id=${id} AND is_active=TRUE
      RETURNING id,branch_code,latitude,longitude,attendance_radius_m,attendance_late_after::text
    `;
    if (!rows.length) return NextResponse.json({ error: "ไม่พบสาขา" }, { status: 404 });
    return NextResponse.json({ branch: rows[0] });
  } catch (error) {
    console.error("PUT /api/branches failed", error);
    return NextResponse.json({ error: "บันทึกพิกัดสาขาไม่สำเร็จ" }, { status: 503 });
  }
}
