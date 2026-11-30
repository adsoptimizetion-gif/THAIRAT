import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, getUser, hasRole, routeError } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await getUser(request);
  if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  try {
    const rows = await getSql()`SELECT branch_name,latitude,longitude,attendance_radius_m,is_active FROM repair_ops_branches WHERE is_active=TRUE ORDER BY branch_name`;
    return NextResponse.json(rows.filter((row) => canAccessBranch(user, String(row.branch_name))));
  } catch (error) { return routeError(error); }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!hasRole(user, ["OWNER", "MANAGER"])) return NextResponse.json({ error: "ไม่มีสิทธิ์ตั้งค่าสาขา" }, { status: 403 });
    const body = await request.json();
    const branch = String(body.branch_name ?? "").trim();
    const lat = body.latitude === "" || body.latitude == null ? null : Number(body.latitude);
    const lng = body.longitude === "" || body.longitude == null ? null : Number(body.longitude);
    const radius = Number(body.attendance_radius_m ?? 1000);
    if (!branch || !canAccessBranch(user, branch)) return NextResponse.json({ error: "เลือกสาขาที่คุณมีสิทธิ์ดูแล" }, { status: 403 });
    if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) || !Number.isInteger(radius) || radius < 50 || radius > 10000) return NextResponse.json({ error: "พิกัดหรือรัศมีไม่ถูกต้อง" }, { status: 400 });
    const rows = await getSql()`UPDATE repair_ops_branches SET latitude=${lat},longitude=${lng},attendance_radius_m=${radius},updated_at=NOW() WHERE branch_name=${branch} RETURNING branch_name,latitude,longitude,attendance_radius_m,is_active`;
    if (!rows.length) return NextResponse.json({ error: "ไม่พบสาขาใน RepairOps" }, { status: 404 });
    return NextResponse.json(rows[0]);
  } catch (error) { return routeError(error); }
}
