import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isGlobalAdmin, isManagerOrHR } from "@/lib/auth";
import { sql } from "@/lib/db";
import { getBangkokDate } from "@/lib/helpers";

const error = (message: string, status: number) => NextResponse.json({error:message},{status});
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;

async function ready() {
  const [row] = await sql`SELECT to_regclass('public.hr_employment') IS NOT NULL AS ready`;
  return row.ready;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !isManagerOrHR(user.role)) return error("ไม่มีสิทธิ์ดูรายงาน HR",403);
    if (!await ready()) return error("ยังไม่ได้ติดตั้งตารางประวัติการจ้าง",503);
    const all = isGlobalAdmin(user.role);
    const year = req.nextUrl.searchParams.get("year") || "";
    const today = getBangkokDate();
    if (!/^20\d{2}$/.test(year)) return error("ปีไม่ถูกต้อง",400);
    const start = year+"-01-01", end = (Number(year)+1)+"-01-01";
    const staff = await sql`SELECT u.id,u.full_name,u.branch_id,b.branch_name,e.started_on::text,e.ended_on::text,e.employment_type,
      e.licence_expires_on::text,e.document_expires_on::text
      FROM users u LEFT JOIN branches b ON b.id=u.branch_id LEFT JOIN hr_employment e ON e.user_id=u.id
      WHERE ${all} OR u.branch_id=${user.branch_id} ORDER BY u.full_name`;
    const records = await sql`
      SELECT a.user_id,u.full_name,a.branch_id,b.branch_name,a.work_date::text AS date,a.status,a.check_in_at,a.check_out_at
      FROM attendance a JOIN users u ON u.id=a.user_id LEFT JOIN branches b ON b.id=a.branch_id
      LEFT JOIN hr_employment e ON e.user_id=a.user_id
      WHERE (${all} OR a.branch_id=${user.branch_id}) AND a.work_date>=${start}::date AND a.work_date<${end}::date AND a.work_date<=${today}::date
        AND (e.started_on IS NULL OR a.work_date>=e.started_on) AND (e.ended_on IS NULL OR a.work_date<=e.ended_on)
        AND NOT EXISTS (SELECT 1 FROM holidays h WHERE h.holiday_date=a.work_date AND (h.branch_id IS NULL OR h.branch_id=a.branch_id))
        AND a.status IN ('absent','leave','late')
      ORDER BY a.work_date DESC,u.full_name
    `;
    return NextResponse.json({staff,records,canEdit:all});
  } catch(cause) { console.error("Read employment:",cause);return error("โหลดข้อมูล HR ไม่สำเร็จ",500); }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await getSessionUser();
    if (!actor || !isGlobalAdmin(actor.role)) return error("ไม่มีสิทธิ์แก้ประวัติการจ้าง",403);
    if (!await ready()) return error("ยังไม่ได้ติดตั้งตารางประวัติการจ้าง",503);
    const body = await req.json();
    const id = Number(body.id), start=String(body.start || ""), end=String(body.end || "");
    const licence=String(body.licence || ""), document=String(body.document || ""), type=String(body.type || "");
    if (!Number.isSafeInteger(id) || id<=0 || !date(start) || (end && (!date(end) || end<start)) ||
        (licence && !date(licence)) || (document && !date(document)) || !["monthly","daily","other"].includes(type)) return error("กรุณาตรวจข้อมูลการจ้าง",400);
    const [row] = await sql`INSERT INTO hr_employment (user_id,started_on,ended_on,employment_type,licence_expires_on,document_expires_on)
      SELECT id,${start}::date,${end || null}::date,${type},${licence || null}::date,${document || null}::date FROM users WHERE id=${id}
      ON CONFLICT (user_id) DO UPDATE SET started_on=EXCLUDED.started_on,ended_on=EXCLUDED.ended_on,employment_type=EXCLUDED.employment_type,
        licence_expires_on=EXCLUDED.licence_expires_on,document_expires_on=EXCLUDED.document_expires_on RETURNING user_id`;
    return row ? NextResponse.json({ok:true}) : error("ไม่พบพนักงาน",404);
  } catch(cause){console.error("Write employment:",cause);return error("บันทึกประวัติการจ้างไม่สำเร็จ",500);}
}
