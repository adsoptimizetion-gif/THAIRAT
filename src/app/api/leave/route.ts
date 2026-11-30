import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, hasRole, routeError } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "HR")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูข้อมูลลา" }, { status: 403 });
    const manager = hasRole(user, ["OWNER", "MANAGER", "HR"]);
    const sql = getSql();
    const rows = await sql`SELECT l.*,e.employee_code::text AS employee_code,e.employee_name FROM repair_ops_leave_requests l JOIN rizenicemployeemaster e ON e.employee_id=l.employee_id WHERE (${manager} OR l.employee_id=${user.employeeId}) AND (${user.role === "OWNER"} OR l.branch_name=ANY(${user.branches}::text[])) ORDER BY (l.status='PENDING') DESC,l.start_date DESC LIMIT 500`;
    return NextResponse.json(rows.filter((row) => canAccessBranch(user, String(row.branch_name || ""))));
  } catch (error) { return routeError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "HR")) return NextResponse.json({ error: "ไม่มีสิทธิ์ยื่นลา" }, { status: 403 });
    const body = await request.json();
    const start = String(body.start_date ?? ""), end = String(body.end_date ?? ""), type = String(body.leave_type ?? "").trim(), reason = String(body.reason ?? "").trim();
    const branch = user.branchName;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start || !type || !reason || !canAccessBranch(user, branch)) return NextResponse.json({ error: "ระบุประเภทลา วันที่ และเหตุผลให้ถูกต้อง" }, { status: 400 });
    const sql = getSql();
    const rows = await sql`INSERT INTO repair_ops_leave_requests (employee_id,branch_name,leave_type,start_date,end_date,reason) VALUES (${user.employeeId}::bigint,${branch},${type},${start}::date,${end}::date,${reason}) RETURNING *`;
    await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${branch},'REQUEST_LEAVE','LEAVE_REQUEST',${String(rows[0].id)},${JSON.stringify({ leave_type: type, start_date: start, end_date: end })}::jsonb)`;
    return NextResponse.json(rows[0], { status: 201 });
  } catch (error) { return routeError(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "HR") || !hasRole(user, ["OWNER", "MANAGER", "HR"])) return NextResponse.json({ error: "ไม่มีสิทธิ์อนุมัติคำขอลา" }, { status: 403 });
    const body = await request.json();
    const id = Number(body.id), status = String(body.status ?? ""), note = String(body.decision_note ?? "").trim();
    if (!Number.isSafeInteger(id) || !["APPROVED", "REJECTED"].includes(status)) return NextResponse.json({ error: "คำขอหรือผลอนุมัติไม่ถูกต้อง" }, { status: 400 });
    const sql = getSql();
    const requestRow = await sql`SELECT branch_name FROM repair_ops_leave_requests WHERE id=${id} AND status='PENDING' LIMIT 1`;
    if (!requestRow.length || !canAccessBranch(user, String(requestRow[0].branch_name))) return NextResponse.json({ error: "ไม่พบคำขอรออนุมัติในสาขาที่ดูแล" }, { status: 404 });
    const rows = await sql`UPDATE repair_ops_leave_requests SET status=${status},decided_by=${user.employeeId}::bigint,decided_at=clock_timestamp(),decision_note=${note || null} WHERE id=${id} AND status='PENDING' RETURNING *`;
    await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${String(requestRow[0].branch_name)},${status},'LEAVE_REQUEST',${String(id)},${JSON.stringify({ decision_note: note || null })}::jsonb)`;
    return NextResponse.json(rows[0]);
  } catch (error) { return routeError(error); }
}
