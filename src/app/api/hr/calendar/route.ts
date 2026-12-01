import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isGlobalAdmin, isManagerOrHR } from "@/lib/auth";
import { sql } from "@/lib/db";

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return error("กรุณาเข้าสู่ระบบ", 401);
    const month = req.nextUrl.searchParams.get("month") || "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return error("กรุณาเลือกเดือน", 400);
    const start = month + "-01";
    const management = req.nextUrl.searchParams.get("view") === "management";
    if (management && !isManagerOrHR(user.role)) return error("ไม่มีสิทธิ์จัดการปฏิทิน", 403);
    const all = management && isGlobalAdmin(user.role);
    const branches = await sql`SELECT id, branch_name FROM branches WHERE ${all} OR id=${user.branch_id} ORDER BY branch_name`;
    const holidays = await sql`
      SELECT h.id, h.holiday_date::text AS date, h.title, h.branch_id, b.branch_name
      FROM holidays h LEFT JOIN branches b ON b.id=h.branch_id
      WHERE (${all} OR h.branch_id IS NULL OR h.branch_id=${user.branch_id})
        AND h.holiday_date>=${start}::date AND h.holiday_date<${start}::date+INTERVAL '1 month'
      ORDER BY h.holiday_date, h.branch_id NULLS FIRST, h.id
    `;
    const attendance = management ? [] : await sql`
      SELECT work_date::text AS date, status, check_in_at, check_out_at
      FROM attendance WHERE user_id=${user.id} AND work_date>=${start}::date AND work_date<${start}::date+INTERVAL '1 month'
    `;
    const totals = management ? await sql`
      SELECT a.work_date::text AS date, a.branch_id,
        COUNT(*) FILTER (WHERE a.status='present')::int AS present,
        COUNT(*) FILTER (WHERE a.status='leave')::int AS leave,
        COUNT(*) FILTER (WHERE a.status='late')::int AS late
      FROM attendance a
      WHERE (${all} OR a.branch_id=${user.branch_id})
        AND a.work_date>=${start}::date AND a.work_date<${start}::date+INTERVAL '1 month'
        AND a.location_status IS DISTINCT FROM 'out_of_range_pending'
        AND a.status IN ('present','leave','late')
      GROUP BY a.work_date,a.branch_id
    ` : [];
    return NextResponse.json({ holidays, branches, attendance, all, totals });
  } catch (cause) {
    console.error("Read HR calendar:", cause);
    return error("โหลดปฏิทินไม่สำเร็จ", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return error("กรุณาเข้าสู่ระบบ", 401);
    if (!isManagerOrHR(user.role)) return error("ไม่มีสิทธิ์จัดการประกาศ", 403);
    const all = isGlobalAdmin(user.role);
    const body = await req.json();
    const id = Number(body.id || 0);
    if (!Number.isSafeInteger(id) || id < 0) return error("เลขประกาศไม่ถูกต้อง", 400);
    if (body.action === "remove") {
      const [row] = await sql`DELETE FROM holidays WHERE id=${id} AND (${all} OR branch_id=${user.branch_id}) RETURNING id`;
      return row ? NextResponse.json({ ok:true }) : error("ไม่พบประกาศที่แก้ไขได้", 404);
    }
    if (body.action !== "save") return error("ไม่รองรับคำสั่งนี้", 400);
    const branch = body.branch === "" ? null : Number(body.branch);
    const date = String(body.date || "");
    const title = String(body.title || "").trim();
    if ((branch !== null && (!Number.isSafeInteger(branch) || branch <= 0)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date ||
      !title || title.length > 150) return error("กรุณาตรวจวันที่ สาขา และชื่อประกาศ", 400);
    if (!all && (branch === null || branch !== user.branch_id)) return error("จัดการได้เฉพาะสาขาตนเอง", 403);
    if (branch !== null) {
      const [exists] = await sql`SELECT id FROM branches WHERE id=${branch}`;
      if (!exists) return error("ไม่พบสาขา", 404);
    }
    const [row] = id
      ? await sql`UPDATE holidays SET title=${title},holiday_date=${date}::date,branch_id=${branch}
          WHERE id=${id} AND (${all} OR branch_id=${user.branch_id}) RETURNING id`
      : await sql`INSERT INTO holidays (title,holiday_date,branch_id) VALUES (${title},${date}::date,${branch}) RETURNING id`;
    return row ? NextResponse.json({ ok:true }) : error("ไม่พบประกาศที่แก้ไขได้", 404);
  } catch (cause) {
    if ((cause as {code?:string}).code === "23505") return error("สาขานี้มีวันหยุดในวันที่เลือกแล้ว", 409);
    console.error("Write HR calendar:", cause);
    return error("บันทึกประกาศไม่สำเร็จ", 500);
  }
}
