import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, hasRole, routeError } from "@/lib/auth";

export const runtime = "nodejs";

function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "HR")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูข้อมูลลงเวลา" }, { status: 403 });
    const date = request.nextUrl.searchParams.get("date") || "";
    const branch = request.nextUrl.searchParams.get("branch") || "";
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "รูปแบบวันที่ต้องเป็น YYYY-MM-DD" }, { status: 400 });
    if (branch && !canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูสาขานี้" }, { status: 403 });
    const sql = getSql();
    const canViewBranch = hasRole(user, ["OWNER", "MANAGER", "HR"]);
    const targetDate = date || null;
    const rows = canViewBranch
      ? await sql`SELECT a.id,e.employee_id::text AS employee_id,e.employee_code::text AS employee_code,e.employee_name,e.employee_role,e.branch_name,COALESCE(a.work_date,COALESCE(${targetDate}::date,(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date)) AS work_date,COALESCE(a.status,CASE WHEN EXISTS(SELECT 1 FROM repair_ops_leave_requests l WHERE l.employee_id=e.employee_id AND l.status='APPROVED' AND COALESCE(${targetDate}::date,(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date) BETWEEN l.start_date AND l.end_date) THEN 'LEAVE' ELSE 'ABSENT' END) AS status,a.check_in_at,a.check_out_at,a.check_in_lat,a.check_in_lng,a.check_in_accuracy_m,a.check_out_lat,a.check_out_lng,a.check_out_accuracy_m,a.note FROM rizenicemployeemaster e LEFT JOIN repair_ops_attendance a ON a.employee_id=e.employee_id AND a.work_date=COALESCE(${targetDate}::date,(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date) WHERE e.is_active=TRUE AND (${branch || null}::text IS NULL OR e.branch_name=${branch}) AND (${user.role === "OWNER"} OR e.branch_name=ANY(${user.branches}::text[])) ORDER BY e.branch_name,e.employee_name`
      : await sql`SELECT a.id,e.employee_id::text AS employee_id,e.employee_code::text AS employee_code,e.employee_name,e.employee_role,a.branch_name,a.work_date,a.status,a.check_in_at,a.check_out_at,a.check_in_lat,a.check_in_lng,a.check_in_accuracy_m,a.check_out_lat,a.check_out_lng,a.check_out_accuracy_m,a.note FROM repair_ops_attendance a JOIN rizenicemployeemaster e ON e.employee_id=a.employee_id WHERE a.employee_id=${user.employeeId} AND a.work_date=COALESCE(${targetDate}::date,(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date) ORDER BY a.work_date DESC`;
    return NextResponse.json(rows.filter((row) => canAccessBranch(user, String(row.branch_name || ""))));
  } catch (error) { return routeError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    const body = await request.json();
    const action = String(body.action ?? "");
    const sql = getSql();
    if (action === "SET_STATUS") {
      if (!canAccessModule(user, "HR") || !hasRole(user, ["OWNER", "MANAGER", "HR"])) return NextResponse.json({ error: "ไม่มีสิทธิ์แก้สถานะการมาทำงาน" }, { status: 403 });
      const employeeId = String(body.employee_id ?? "");
      const status = String(body.status ?? "");
      const branch = String(body.branch_name ?? "");
      if (!/^\d+$/.test(employeeId) || !["PRESENT", "LATE", "LEAVE", "ABSENT"].includes(status) || !canAccessBranch(user, branch)) return NextResponse.json({ error: "ข้อมูลสถานะหรือสาขาไม่ถูกต้อง" }, { status: 400 });
      const staff = await sql`SELECT employee_id FROM rizenicemployeemaster WHERE employee_id=${employeeId}::bigint AND branch_name=${branch} AND is_active=TRUE LIMIT 1`;
      if (!staff.length) return NextResponse.json({ error: "ไม่พบพนักงานในสาขานี้" }, { status: 404 });
      const rows = await sql`INSERT INTO repair_ops_attendance (employee_id,branch_name,work_date,status,note) VALUES (${employeeId}::bigint,${branch},(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date,${status},${String(body.note ?? "").trim() || null}) ON CONFLICT (employee_id,work_date) DO UPDATE SET status=EXCLUDED.status,note=EXCLUDED.note,updated_at=clock_timestamp() RETURNING *`;
      return NextResponse.json(rows[0]);
    }
    if (!["CHECK_IN", "CHECK_OUT"].includes(action)) return NextResponse.json({ error: "ระบุ action ไม่ถูกต้อง" }, { status: 400 });
    const latitude = Number(body.latitude), longitude = Number(body.longitude), accuracy = Number(body.accuracy_m);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 150) return NextResponse.json({ error: "ตำแหน่งไม่แม่นพอ กรุณาเปิด GPS แล้วลองใหม่ในบริเวณกลางแจ้ง" }, { status: 400 });
    const branch = user.branchName;
    if (!branch || !canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่พบสาขาของบัญชีพนักงาน" }, { status: 403 });
    const branchRows = await sql`SELECT latitude,longitude,attendance_radius_m FROM repair_ops_branches WHERE branch_name=${branch} AND is_active=TRUE LIMIT 1`;
    if (!branchRows.length || branchRows[0].latitude == null || branchRows[0].longitude == null) return NextResponse.json({ error: "ยังไม่ได้ตั้งพิกัดเช็คอินของสาขา กรุณาติดต่อผู้ดูแล" }, { status: 409 });
    const site = branchRows[0];
    const distance = distanceMeters(Number(site.latitude), Number(site.longitude), latitude, longitude);
    if (distance > Number(site.attendance_radius_m)) return NextResponse.json({ error: `อยู่นอกพื้นที่เช็คอินของสาขา (${Math.round(distance)} เมตร)` }, { status: 403 });
    const rows = action === "CHECK_IN"
      ? await sql`INSERT INTO repair_ops_attendance (employee_id,branch_name,work_date,status,check_in_at,check_in_lat,check_in_lng,check_in_accuracy_m) VALUES (${user.employeeId}::bigint,${branch},(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date,'PRESENT',clock_timestamp(),${latitude},${longitude},${accuracy}) ON CONFLICT (employee_id,work_date) DO UPDATE SET check_in_at=COALESCE(repair_ops_attendance.check_in_at,clock_timestamp()),check_in_lat=COALESCE(repair_ops_attendance.check_in_lat,EXCLUDED.check_in_lat),check_in_lng=COALESCE(repair_ops_attendance.check_in_lng,EXCLUDED.check_in_lng),check_in_accuracy_m=COALESCE(repair_ops_attendance.check_in_accuracy_m,EXCLUDED.check_in_accuracy_m),updated_at=clock_timestamp() WHERE repair_ops_attendance.check_in_at IS NULL RETURNING *`
      : await sql`UPDATE repair_ops_attendance SET check_out_at=clock_timestamp(),check_out_lat=${latitude},check_out_lng=${longitude},check_out_accuracy_m=${accuracy},updated_at=clock_timestamp() WHERE employee_id=${user.employeeId}::bigint AND work_date=(clock_timestamp() AT TIME ZONE 'Asia/Bangkok')::date AND check_in_at IS NOT NULL AND check_out_at IS NULL RETURNING *`;
    if (!rows.length) return NextResponse.json({ error: action === "CHECK_IN" ? "เช็คอินวันนี้แล้ว" : "ไม่พบรายการเช็คอินที่ยังไม่เลิกงาน" }, { status: 409 });
    await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${branch},${action},'ATTENDANCE',${String(rows[0].id)},${JSON.stringify({ latitude, longitude, accuracy_m: accuracy, distance_m: Math.round(distance) })}::jsonb)`;
    return NextResponse.json(rows[0]);
  } catch (error) { return routeError(error); }
}
