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
    const [scheduleSchema] = await sql`SELECT to_regclass('public.hr_work_schedules') IS NOT NULL AS available`;
    const schedules = scheduleSchema.available ? await sql`
      SELECT ws.id, ws.branch_id, ws.user_id, ws.effective_from::text AS effective_from,
        ws.starts_at::text AS starts_at, ws.ends_at::text AS ends_at, ws.weekdays,
        ws.break_minutes, ws.late_grace_minutes, u.full_name, b.branch_name
      FROM hr_work_schedules ws
      LEFT JOIN users u ON u.id=ws.user_id
      LEFT JOIN branches b ON b.id=ws.branch_id
      WHERE ws.effective_from < ${start}::date + INTERVAL '1 month'
        AND (${all} OR ws.branch_id=${user.branch_id})
        AND (${management} OR (ws.branch_id=${user.branch_id} AND (ws.user_id=${user.id} OR ws.user_id IS NULL)))
      ORDER BY ws.effective_from DESC, ws.branch_id, ws.user_id NULLS FIRST
      LIMIT 1000
    ` : [];
    const [shiftSchema] = await sql`SELECT to_regclass('public.hr_shift_assignments') IS NOT NULL AS available`;
    const shifts = shiftSchema.available ? await sql`
      SELECT s.id, s.branch_id, s.user_id, s.work_date::text AS work_date,
        s.starts_at::text AS starts_at, s.ends_at::text AS ends_at, s.ends_next_day, s.is_day_off,
        s.break_minutes, s.late_grace_minutes, u.full_name, b.branch_name
      FROM hr_shift_assignments s
      JOIN users u ON u.id=s.user_id
      JOIN branches b ON b.id=s.branch_id
      WHERE s.work_date>=${start}::date AND s.work_date<${start}::date+INTERVAL '1 month'
        AND (${all} OR s.branch_id=${user.branch_id})
        AND (${management} OR s.user_id=${user.id})
      ORDER BY s.work_date,s.starts_at,u.full_name
    ` : [];
    const staff = management ? await sql`
      SELECT id, employee_code, full_name, branch_id
      FROM users
      WHERE is_active=TRUE AND branch_id=ANY(${branches.map((b) => Number(b.id))}::int[])
      ORDER BY full_name
    ` : [];
    return NextResponse.json({ holidays, branches, attendance, all, totals, schedules, shifts, staff, currentUserId: user.id });
  } catch (cause) {
    console.error("Read HR calendar:", cause);
    return error("โหลดปฏิทินไม่สำเร็จ", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return error("กรุณาเข้าสู่ระบบ", 401);
    if (!isManagerOrHR(user.role)) return error("ไม่มีสิทธิ์จัดการปฏิทิน HR", 403);
    const all = isGlobalAdmin(user.role);
    const body = await req.json();

    if (["assign_shift", "fill_month", "day_off"].includes(body.action)) {
      const [table] = await sql`SELECT to_regclass('public.hr_shift_assignments') IS NOT NULL AS available`;
      if (!table.available) return error("ยังไม่ได้ติดตั้งตารางกะรายวัน กรุณารัน sql/hr-shift-calendar.sql ใน Neon", 503);
      const branch = Number(body.branch), employee = Number(body.user_id), date = String(body.work_date || "");
      const off = body.action === "day_off", fill = body.action === "fill_month";
      const starts = off ? "00:00" : String(body.starts_at || ""), ends = off ? "00:01" : String(body.ends_at || "");
      const endsNextDay = Boolean(body.ends_next_day);
      const breakMinutes = Number(body.break_minutes ?? 60), grace = Number(body.late_grace_minutes ?? 5);
      const minute = (time:string) => Number(time.slice(0,2))*60+Number(time.slice(3,5));
      const duration = minute(ends)-minute(starts)+(endsNextDay?1440:0);
      if (!Number.isSafeInteger(branch)||branch<1||!Number.isSafeInteger(employee)||employee<1||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(starts)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(ends)||
        duration<1||duration>1440||!Number.isInteger(breakMinutes)||breakMinutes<0||breakMinutes>720||
        !Number.isInteger(grace)||grace<0||grace>120) return error("ตรวจสอบวันที่ เวลาเริ่ม–เลิกกะ และเวลาพักอีกครั้ง",400);
      const startAt = new Date(`${date}T${starts}:00+07:00`).toISOString();
      const endAt = new Date(Date.parse(startAt)+duration*60_000).toISOString();
      if (!all&&branch!==user.branch_id) return error("จัดกะได้เฉพาะสาขาของคุณ",403);
      const [person] = await sql`SELECT id FROM users WHERE id=${employee} AND branch_id=${branch} AND is_active=TRUE`;
      if (!person) return error("ไม่พบพนักงานที่ใช้งานอยู่ในสาขานี้",404);
      if (fill) {
        if (!date.endsWith("-01") || endsNextDay || !["sunday","weekend"].includes(body.pattern) || breakMinutes >= duration) return error("ตรวจสอบเดือนและเวลาทำงานปกติ",400);
        const [result] = await sql`
          WITH days AS (
            SELECT d::date AS day, (extract(isodow from d) >= ${body.pattern === "weekend" ? 6 : 7}
              OR (${body.followHolidays === true} AND EXISTS (
                SELECT 1 FROM holidays h WHERE h.holiday_date=d::date AND (h.branch_id IS NULL OR h.branch_id=${branch})
              ))) AS off
            FROM generate_series(${date}::date::timestamp, ${date}::date+interval '1 month -1 day', interval '1 day') d
          ), pending AS (
            SELECT * FROM days WHERE NOT EXISTS (
              SELECT 1 FROM hr_shift_assignments s WHERE s.branch_id=${branch} AND s.user_id=${employee} AND s.work_date=days.day
            )
          ), conflicts AS (
            SELECT 1 FROM pending p JOIN hr_shift_assignments x ON x.user_id=${employee}
              AND x.work_date=p.day-1 AND NOT x.is_day_off AND x.ends_next_day
              AND x.ends_at>${starts}::time WHERE NOT p.off
          ), saved AS (
            INSERT INTO hr_shift_assignments(branch_id,user_id,work_date,starts_at,ends_at,ends_next_day,break_minutes,late_grace_minutes,created_by,is_day_off)
            SELECT ${branch},${employee},day,${starts}::time,${ends}::time,false,${breakMinutes},${grace},${user.id},off
            FROM pending WHERE NOT EXISTS (SELECT 1 FROM conflicts)
            ON CONFLICT (branch_id,user_id,work_date) DO NOTHING RETURNING id
          )
          SELECT EXISTS(SELECT 1 FROM conflicts) AS conflict, count(*)::int AS saved FROM saved
        `;
        if (result.conflict) return error("ตารางใหม่ซ้อนกับกะข้ามคืนที่มีอยู่",409);
        return NextResponse.json({ok:true,saved:result.saved});
      }
      const [overlap] = off ? [] : await sql`
        SELECT id FROM hr_shift_assignments x
        WHERE NOT x.is_day_off AND x.user_id=${employee} AND x.work_date BETWEEN ${date}::date-1 AND ${date}::date+1 AND x.work_date<>${date}::date
          AND (x.work_date+x.starts_at) AT TIME ZONE 'Asia/Bangkok' < ${endAt}::timestamptz
          AND (x.work_date+x.ends_at+CASE WHEN x.ends_next_day THEN INTERVAL '1 day' ELSE INTERVAL '0 day' END) AT TIME ZONE 'Asia/Bangkok' > ${startAt}::timestamptz
        LIMIT 1
      `;
      if (overlap) return error("กะนี้เวลาซ้อนกับกะที่จัดให้พนักงานแล้ว",409);
      const [saved] = await sql`
        INSERT INTO hr_shift_assignments(branch_id,user_id,work_date,starts_at,ends_at,ends_next_day,break_minutes,late_grace_minutes,created_by,is_day_off)
        VALUES(${branch},${employee},${date}::date,${starts}::time,${ends}::time,${endsNextDay},${breakMinutes},${grace},${user.id},${off})
        ON CONFLICT(branch_id,user_id,work_date) DO UPDATE SET starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,
          ends_next_day=EXCLUDED.ends_next_day,break_minutes=EXCLUDED.break_minutes,late_grace_minutes=EXCLUDED.late_grace_minutes,updated_at=NOW(),is_day_off=EXCLUDED.is_day_off
        RETURNING id
      `;
      return NextResponse.json({ok:true,id:saved.id});
    }
    if (body.action === "remove_shift") {
      if (!Number.isSafeInteger(Number(body.id)) || Number(body.id)<1 || !Number.isSafeInteger(Number(body.branch)) || Number(body.branch)<1) return error("รหัสกะไม่ถูกต้อง",400);
      if (!all && Number(body.branch)!==user.branch_id) return error("จัดการได้เฉพาะสาขาของคุณ",403);
      const [table] = await sql`SELECT to_regclass('public.hr_shift_assignments') IS NOT NULL AS available`;
      if (!table.available) return error("ยังไม่ได้ติดตั้งตารางกะรายวัน กรุณารัน sql/hr-shift-calendar.sql ใน Neon",503);
      const [removed] = await sql`DELETE FROM hr_shift_assignments WHERE id=${Number(body.id)} AND branch_id=${Number(body.branch)} RETURNING id`;
      return removed ? NextResponse.json({ok:true}) : error("ไม่พบกะที่ลบได้",404);
    }

    if (body.action === "save_schedule") {
      const branch = Number(body.branch);
      const employee = Number(body.user_id);
      const date = String(body.effective_from || "");
      const starts = String(body.starts_at || "");
      const ends = String(body.ends_at || "");
      const weekdays: number[] = Array.isArray(body.weekdays) ? [...new Set<number>(body.weekdays.map((day: unknown) => Number(day)))] : [];
      const breakMinutes = Number(body.break_minutes ?? 60);
      const grace = Number(body.late_grace_minutes ?? 5);
      if (!Number.isSafeInteger(branch) || branch <= 0 || !Number.isSafeInteger(employee) || employee <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(starts) ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(ends) || starts === ends ||
        !weekdays.length || weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7) ||
        !Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 720 ||
        !Number.isInteger(grace) || grace < 0 || grace > 120) return error("กรุณาตรวจสอบพนักงาน วันทำงาน และเวลาเข้างาน/เลิกงาน", 400);
      if (!all && branch !== user.branch_id) return error("จัดตารางได้เฉพาะสาขาของคุณ", 403);
      const [employeeRow] = await sql`SELECT id FROM users WHERE id=${employee} AND branch_id=${branch} AND is_active=TRUE`;
      if (!employeeRow) return error("ไม่พบพนักงานที่ใช้งานอยู่ในสาขานี้", 404);
      const [saved] = await sql`
        INSERT INTO hr_work_schedules (branch_id,user_id,effective_from,starts_at,ends_at,weekdays,break_minutes,late_grace_minutes)
        VALUES (${branch},${employee},${date}::date,${starts}::time,${ends}::time,${weekdays}::int[],${breakMinutes},${grace})
        ON CONFLICT (branch_id,user_id,effective_from) DO UPDATE SET starts_at=EXCLUDED.starts_at,
          ends_at=EXCLUDED.ends_at,weekdays=EXCLUDED.weekdays,break_minutes=EXCLUDED.break_minutes,
          late_grace_minutes=EXCLUDED.late_grace_minutes
        RETURNING id
      `;
      return NextResponse.json({ ok: true, id: saved.id });
    }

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
