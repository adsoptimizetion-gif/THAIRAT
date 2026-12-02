import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isGlobalAdmin, isManagerOrHR } from "@/lib/auth";
import { sql } from "@/lib/db";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const reply = (error: string, status = 400) => NextResponse.json({ error }, { status });
const validDate = (date: string) => datePattern.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
const at = (date: string, time: string) => new Date(date + "T" + time + ":00+07:00").toISOString();

async function schemaReady() {
  const [row] = await sql`SELECT to_regclass('public.hr_overtime') IS NOT NULL AND to_regclass('public.hr_work_schedules') IS NOT NULL AS ready`;
  return row.ready;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return reply("กรุณาเข้าสู่ระบบ", 401);
    if (!await schemaReady()) return reply("ยังไม่ได้ติดตั้งตารางกะและ OT", 503);
    if (req.nextUrl.searchParams.get("view") === "pending-count") {
      if (!isManagerOrHR(user.role)) return reply("ไม่มีสิทธิ์ดูคำขอ", 403);
      const [entry] = await sql`SELECT COUNT(*)::int AS count FROM hr_overtime
        WHERE state='pending' AND (${isGlobalAdmin(user.role)} OR branch_id=${user.branch_id})`;
      return NextResponse.json({ count: entry.count });
    }
    const month = req.nextUrl.searchParams.get("month") || "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return reply("เดือนที่เลือกไม่ถูกต้อง");
    const start = month + "-01";
    const manage = isManagerOrHR(user.role) && req.nextUrl.searchParams.get("view") === "management";
    const all = isGlobalAdmin(user.role);
    const rows = await sql`
      SELECT o.*, o.work_date::text AS work_date, u.full_name, b.branch_name, reviewer.full_name AS reviewer_name, a.check_in_at, a.check_out_at
      FROM hr_overtime o JOIN users u ON u.id=o.user_id JOIN branches b ON b.id=o.branch_id
      LEFT JOIN users reviewer ON reviewer.id=o.reviewed_by
      LEFT JOIN attendance a ON a.user_id=o.user_id AND a.work_date=o.work_date
        AND a.branch_id=o.branch_id AND a.status IN ('present','late')
        AND a.location_status <> 'out_of_range_pending'
      WHERE (CASE WHEN ${manage} THEN (${all} OR o.branch_id=${user.branch_id}) ELSE o.user_id=${user.id} END)
        AND ((o.requested_end > (${start}::date::timestamp AT TIME ZONE 'Asia/Bangkok')
          AND o.requested_start < ((${start}::date + INTERVAL '1 month') AT TIME ZONE 'Asia/Bangkok'))
          OR (${manage} AND o.state='pending'))
      ORDER BY (o.state='pending') DESC, o.requested_start DESC, o.id DESC
    `;
    const branches = manage ? await sql`SELECT id, branch_name FROM branches WHERE ${all} OR id=${user.branch_id} ORDER BY branch_name` : [];
    const staff = manage ? await sql`SELECT id, full_name, branch_id FROM users WHERE is_active AND (${all} OR branch_id=${user.branch_id}) ORDER BY full_name` : [];
    const schedules = manage ? await sql`SELECT s.*, s.effective_from::text AS effective_from, b.branch_name, u.full_name FROM hr_work_schedules s
      JOIN branches b ON b.id=s.branch_id LEFT JOIN users u ON u.id=s.user_id
      WHERE ${all} OR s.branch_id=${user.branch_id} ORDER BY s.effective_from DESC, s.id DESC` : [];
    return NextResponse.json({ rows, branches, staff, schedules });
  } catch (error) {
    console.error("Read overtime:", error);
    return reply("โหลดข้อมูล OT ไม่สำเร็จ", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return reply("กรุณาเข้าสู่ระบบ",401);
    if (!await schemaReady()) return reply("ยังไม่ได้ติดตั้งตารางกะและ OT",503);
    const body = await req.json();
    const manage = isManagerOrHR(user.role), all = isGlobalAdmin(user.role);

    if (body.action === "schedule") {
      if (!manage) return reply("ไม่มีสิทธิ์ตั้งกะ",403);
      const branch = Number(body.branch), staff = body.staff ? Number(body.staff) : null;
      const starts = String(body.starts), ends = String(body.ends), date = String(body.date);
      const days = Array.isArray(body.days) ? [...new Set<number>(body.days)] : [];
      const pause = Number(body.pause), grace = Number(body.grace);
      if (!Number.isSafeInteger(branch) || branch <= 0 || (staff !== null && (!Number.isSafeInteger(staff) || staff <= 0)) ||
          !validDate(date) || !clock.test(starts) || !clock.test(ends) || starts === ends ||
          !days.length || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7) ||
          !Number.isInteger(pause) || pause < 0 || pause > 720 || !Number.isInteger(grace) || grace < 0 || grace > 120) return reply("กรุณาตรวจการตั้งค่ากะ");
      if (!all && branch !== user.branch_id) return reply("สาขานอกขอบเขต",403);
      const [row] = await sql`INSERT INTO hr_work_schedules (branch_id,user_id,effective_from,starts_at,ends_at,weekdays,break_minutes,late_grace_minutes)
        SELECT b.id,${staff},${date}::date,${starts}::time,${ends}::time,${days}::int[],${pause},${grace} FROM branches b
        WHERE b.id=${branch} AND (${staff}::int IS NULL OR EXISTS (SELECT 1 FROM users WHERE id=${staff} AND branch_id=b.id AND is_active))
        ON CONFLICT (branch_id,user_id,effective_from) DO UPDATE SET starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,
          weekdays=EXCLUDED.weekdays,break_minutes=EXCLUDED.break_minutes,late_grace_minutes=EXCLUDED.late_grace_minutes RETURNING id`;
      return row ? NextResponse.json({ ok:true }) : reply("ไม่พบสาขาหรือพนักงาน");
    }

    if (body.action === "request") {
      if (!user.branch_id) return reply("บัญชียังไม่ได้กำหนดสาขา");
      const date = String(body.date), starts = String(body.starts), ends = String(body.ends);
      const reason = String(body.reason ?? "").trim();
      if (!validDate(date) || !clock.test(starts) || !clock.test(ends) || starts === ends || !reason || reason.length > 500) return reply("กรุณาตรวจวัน เวลา และเหตุผล");
      const start = at(date, starts);
      const end = new Date(Date.parse(at(date, ends)) + (ends < starts ? 86400000 : 0)).toISOString();
      const [dailySchema] = await sql`SELECT to_regclass('public.hr_shift_assignments') IS NOT NULL AS ready`;
      if (dailySchema.ready) {
        const [daily] = await sql`SELECT starts_at::text,ends_at::text,ends_next_day,is_day_off FROM hr_shift_assignments
          WHERE user_id=${user.id} AND branch_id=${user.branch_id} AND work_date=${date}::date`;
        if (daily) {
          const shiftStart = daily.is_day_off ? null : at(date,daily.starts_at.slice(0,5));
          const shiftEnd = shiftStart === null ? null : new Date(Date.parse(shiftStart) + (daily.ends_next_day ? 86400000 : 0)
            + (Date.parse(at(date,daily.ends_at.slice(0,5)))-Date.parse(shiftStart))).toISOString();
          const [, [dailyResult]] = await sql.transaction([
            sql`SELECT id FROM users WHERE id=${user.id} FOR UPDATE`,
            sql`WITH overlaps AS (
              SELECT 1 FROM hr_overtime WHERE user_id=${user.id} AND state IN ('pending','approved')
                AND requested_start<${end}::timestamptz AND requested_end>${start}::timestamptz
            ), saved AS (
              INSERT INTO hr_overtime(user_id,branch_id,work_date,requested_start,requested_end,reason,shift_start,shift_end)
              SELECT ${user.id},${user.branch_id},${date}::date,${start}::timestamptz,${end}::timestamptz,${reason},
                ${shiftStart}::timestamptz,${shiftEnd}::timestamptz
              WHERE (${shiftStart}::timestamptz IS NULL OR ${end}::timestamptz<=${shiftStart}::timestamptz OR ${start}::timestamptz>=${shiftEnd}::timestamptz)
                AND NOT EXISTS (SELECT 1 FROM overlaps)
              RETURNING id
            ) SELECT (SELECT id FROM saved) AS id, EXISTS(SELECT 1 FROM overlaps) AS overlaps`,
          ]);
          if (dailyResult.id) return NextResponse.json({ok:true});
          if (dailyResult.overlaps) return reply("ช่วงเวลาซ้อนกับคำขอ OT ที่รออนุมัติหรืออนุมัติแล้ว",409);
          return reply("เวลาที่ขอซ้อนกับกะที่จัดไว้ในปฏิทิน",409);
        }
      }
      const [, [row]] = await sql.transaction([
        sql`SELECT id FROM users WHERE id=${user.id} FOR UPDATE`,
        sql`WITH schedule AS (
          SELECT * FROM hr_work_schedules WHERE branch_id=${user.branch_id} AND (user_id=${user.id} OR user_id IS NULL)
            AND effective_from<=${date}::date ORDER BY (user_id IS NOT NULL) DESC,effective_from DESC LIMIT 1
        ), calendar AS (
          SELECT *, EXTRACT(ISODOW FROM ${date}::date)::int=ANY(weekdays) AND NOT EXISTS (
            SELECT 1 FROM holidays WHERE holiday_date=${date}::date AND (branch_id IS NULL OR branch_id=${user.branch_id})
          ) AS working FROM schedule
        ), shift AS (
          SELECT CASE WHEN working THEN (${date}::date+starts_at) AT TIME ZONE 'Asia/Bangkok' END AS starts,
                 CASE WHEN working THEN
                  (${date}::date+ends_at+CASE WHEN ends_at<starts_at THEN INTERVAL '1 day' ELSE INTERVAL '0' END) AT TIME ZONE 'Asia/Bangkok' END AS ends
          FROM calendar
        ), overlap AS (
          SELECT 1 FROM hr_overtime WHERE user_id=${user.id} AND state IN ('pending','approved')
            AND requested_start<${end}::timestamptz AND requested_end>${start}::timestamptz
        ), saved AS (
        INSERT INTO hr_overtime (user_id,branch_id,work_date,requested_start,requested_end,reason,shift_start,shift_end)
        SELECT ${user.id},${user.branch_id},${date}::date,${start}::timestamptz,${end}::timestamptz,${reason},starts,ends FROM shift
        WHERE NOT COALESCE(${start}::timestamptz>=starts AND ${end}::timestamptz<=ends,false)
          AND NOT EXISTS (SELECT 1 FROM overlap)
        RETURNING id
        )
        SELECT (SELECT id FROM saved) AS id, EXISTS (SELECT 1 FROM shift) AS has_shift,
          EXISTS (SELECT 1 FROM overlap) AS overlaps`,
      ]);
      if (row.id) return NextResponse.json({ ok:true });
      if (!row.has_shift) return reply("ยังไม่มีกะที่มีผลในวันที่ขอ ให้ HR ตั้งกะโดยกำหนดวันเริ่มใช้ไม่เกินวันที่ขอ OT",409);
      if (row.overlaps) return reply("ช่วงเวลาซ้อนกับคำขอ OT ที่รออนุมัติหรืออนุมัติแล้ว",409);
      return reply("เวลาที่ขออยู่ในกะปกติทั้งหมด กรุณาเลือกช่วงนอกกะ",409);
    }

    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1) return reply("เลขคำขอไม่ถูกต้อง");

    if (body.action === "cancel") {
      const [row] = await sql`UPDATE hr_overtime SET state='canceled',reviewed_at=now(),reviewed_by=${user.id}
        WHERE id=${id} AND user_id=${user.id} AND state='pending' RETURNING id`;
      return row ? NextResponse.json({ ok:true }) : reply("ยกเลิกได้เฉพาะคำขอของตนเองที่รอพิจารณา",409);
    }

    if (body.action === "review") {
      if (!manage) return reply("ไม่มีสิทธิ์อนุมัติ",403);
      const state = body.state;
      const review = String(body.note ?? "").trim();
      const pause = Number(body.pause ?? 0);
      const start = body.start ? String(body.start) : null, end = body.end ? String(body.end) : null;
      if (!["approved","rejected"].includes(state) || (state === "rejected" && !review) ||
          (!!start !== !!end) || ((start || end) && (!review || !Number.isFinite(Date.parse(start!)) || !Number.isFinite(Date.parse(end!)))) ||
          review.length > 500 || !Number.isInteger(pause) || pause < 0) return reply("กรุณาตรวจช่วงอนุมัติ เวลาพัก และเหตุผล");
      const [row] = await sql`UPDATE hr_overtime SET state=${state},review_note=${review || null},reviewed_by=${user.id},reviewed_at=now(),
        approved_start=CASE WHEN ${state}='approved' THEN COALESCE(${start}::timestamptz,requested_start) END,
        approved_end=CASE WHEN ${state}='approved' THEN COALESCE(${end}::timestamptz,requested_end) END,
        break_minutes=CASE WHEN ${state}='approved' THEN ${pause} ELSE 0 END
        WHERE id=${id} AND state='pending' AND (${all} OR branch_id=${user.branch_id})
          AND (${state}='rejected' OR (COALESCE(${start}::timestamptz,requested_start)>=requested_start
            AND COALESCE(${end}::timestamptz,requested_end)<=requested_end
            AND COALESCE(${end}::timestamptz,requested_end)-COALESCE(${start}::timestamptz,requested_start)>make_interval(mins=>${pause})))
        RETURNING id`;
      return row ? NextResponse.json({ ok:true }) : reply("คำขอถูกพิจารณาแล้ว หรือช่วงอนุมัติอยู่นอกคำขอ",409);
    }
    return reply("ไม่รองรับคำสั่งนี้");
  } catch (error) {
    console.error("Write overtime:", error);
    return reply("บันทึกข้อมูล OT ไม่สำเร็จ",500);
  }
}
