import { hashPassword, isNewPasswordValid } from "@/lib/password";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getBangkokDate, getBangkokTime } from "@/lib/helpers";
import { DEVICE_COOKIE, getSessionUser, isGlobalAdmin, isManagerOrHR } from "@/lib/auth";

function calcDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function scheduledAttendanceStatus(userId: number, branchId: number, date: string, instant: Date) {
  const [dailySchema] = await sql`SELECT to_regclass('public.hr_shift_assignments') IS NOT NULL AS ready`;
  if (dailySchema.ready) {
    const [dailyShift] = await sql`
      SELECT starts_at::text, ends_next_day, late_grace_minutes, is_day_off
      FROM hr_shift_assignments WHERE user_id=${userId} AND branch_id=${branchId} AND work_date=${date}::date
    `;
    if (dailyShift?.is_day_off) return "present";
    if (dailyShift) {
      const deadline = Date.parse(date + "T" + dailyShift.starts_at.slice(0,5) + ":00+07:00")
        + (dailyShift.late_grace_minutes + 1) * 60_000;
      return instant.getTime() >= deadline ? "late" : "present";
    }
  }
  const [schema] = await sql`SELECT to_regclass('public.hr_work_schedules') IS NOT NULL AS ready`;
  if (schema.ready) {
    const [shift] = await sql`
      SELECT starts_at::text, late_grace_minutes, EXTRACT(ISODOW FROM ${date}::date)::int=ANY(weekdays)
        AND NOT EXISTS (SELECT 1 FROM holidays WHERE holiday_date=${date}::date AND (branch_id IS NULL OR branch_id=${branchId})) AS working
      FROM hr_work_schedules WHERE branch_id=${branchId} AND (user_id=${userId} OR user_id IS NULL)
        AND effective_from<=${date}::date ORDER BY (user_id IS NOT NULL) DESC,effective_from DESC LIMIT 1
    `;
    if (shift) {
      const deadline = Date.parse(date + "T" + shift.starts_at.slice(0,5) + ":00+07:00") + (shift.late_grace_minutes + 1) * 60_000;
      return shift.working && instant.getTime() >= deadline ? "late" : "present";
    }
  }
  return getBangkokTime(instant) > "08:30" ? "late" : "present";
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบก่อน" }, { status: 401 });
    }

    const workDate = req.nextUrl.searchParams.get("date") || getBangkokDate();
    const canManage = isManagerOrHR(user.role) && req.nextUrl.searchParams.get("view") !== "personal";
    const globalView = isGlobalAdmin(user.role);

    const branches = await sql`
      SELECT id, branch_code, branch_name, lat, lng, radius_meters
      FROM branches
      WHERE is_active = TRUE AND (${globalView} OR id = ${user.branch_id})
      ORDER BY id ASC
    `;

    // พนักงานทั่วไปเห็นเฉพาะข้อมูลของตนเอง ส่วน Manager/HR เห็นตามสาขา (หรือทั้งหมดถ้าเป็น owner/admin)
    const attendanceRows = canManage ? await sql`
      SELECT u.id AS user_id, COALESCE(a.branch_id, u.branch_id) AS branch_id, u.full_name, a.work_date, a.check_in_at, a.check_out_at, to_jsonb(a)->>'device_id' AS device_id,
        COALESCE(a.status::text, (SELECT CASE WHEN l.status = 'approved' THEN 'leave' ELSE 'leave_pending' END
          FROM leave_requests l WHERE l.user_id = u.id AND l.status IN ('pending', 'approved')
          AND ${workDate}::date BETWEEN l.start_date AND l.end_date
          AND (${globalView} OR l.branch_id = ${user.branch_id})
          ORDER BY (l.status = 'approved') DESC LIMIT 1)) AS status
      FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.work_date = ${workDate}::date
        AND (${globalView} OR a.branch_id = ${user.branch_id})
      WHERE (${globalView} OR u.branch_id = ${user.branch_id} OR a.id IS NOT NULL)
        AND (a.id IS NOT NULL OR COALESCE(u.is_active, true))
      ORDER BY u.full_name
    ` : [];
    const leaveRequests = canManage
      ? globalView
        ? await sql`
            SELECT lr.*, u.full_name, u.employee_code
            FROM leave_requests lr
            JOIN users u ON u.id = lr.user_id
            ORDER BY lr.created_at DESC
            LIMIT 50
          `
        : await sql`
            SELECT lr.*, u.full_name, u.employee_code
            FROM leave_requests lr
            JOIN users u ON u.id = lr.user_id
            WHERE lr.branch_id = ${user.branch_id} OR u.branch_id = ${user.branch_id}
            ORDER BY lr.created_at DESC
            LIMIT 50
          `
      : await sql`
          SELECT lr.*, u.full_name, u.employee_code
          FROM leave_requests lr
          JOIN users u ON u.id = lr.user_id
          WHERE lr.user_id = ${user.id}
          ORDER BY lr.created_at DESC
          LIMIT 30
        `;

    // รายชื่อพนักงานส่งให้เฉพาะ Manager/HR เพื่อป้องกันระดับพนักงานเข้าถึงเมนูจัดการพนักงาน
    const staffList = canManage
      ? globalView
        ? await sql`
            SELECT id, employee_code, username, full_name, role, department, branch_id, is_active
            FROM users
            ORDER BY id ASC
          `
        : await sql`
            SELECT id, employee_code, username, full_name, role, department, branch_id, is_active
            FROM users
            WHERE branch_id = ${user.branch_id}
            ORDER BY id ASC
          `
      : [];

    const loginLogs = canManage
      ? await sql`
          WITH scoped AS (
            SELECT l.id, l.user_id, l.username, l.device_id, l.logged_in_at
            FROM login_audit_logs l JOIN users u ON u.id = l.user_id
            WHERE (${globalView} OR u.branch_id = ${user.branch_id})
              AND l.logged_in_at >= NOW() - INTERVAL '30 days'
          ), repeated AS (
            SELECT device_id, COUNT(DISTINCT user_id)::int AS account_count
            FROM scoped WHERE NULLIF(TRIM(device_id), '') IS NOT NULL
            GROUP BY device_id HAVING COUNT(DISTINCT user_id) > 1
          )
          SELECT latest.*, COALESCE(r.account_count, 0) AS account_count
          FROM (
            SELECT DISTINCT ON (device_id, user_id) id, username, device_id, logged_in_at
            FROM scoped ORDER BY device_id, user_id, logged_in_at DESC, id DESC
          ) latest LEFT JOIN repeated r USING (device_id)
          ORDER BY latest.logged_in_at DESC, latest.id DESC
        `
      : [];

    const month = req.nextUrl.searchParams.get("month") || workDate.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "เดือนไม่ถูกต้อง" }, { status: 400 });
    const monthStart = month + "-01";
    const monthly = await sql`
      SELECT a.id, a.user_id, a.branch_id, u.full_name, a.work_date::text, a.check_in_at, a.check_out_at, a.status
      FROM attendance a JOIN users u ON u.id = a.user_id
      WHERE a.work_date >= ${monthStart}::date AND a.work_date < ${monthStart}::date + INTERVAL '1 month'
        AND (CASE WHEN ${canManage} THEN (${globalView} OR a.branch_id = ${user.branch_id}) ELSE a.user_id = ${user.id} END)
      ORDER BY a.work_date DESC, u.full_name
    `;
    const myAttendance = await sql`
      SELECT id, work_date::text, check_in_at, check_out_at, status
      FROM attendance WHERE user_id = ${user.id}
      ORDER BY work_date DESC LIMIT 31
    `;

    const [schema] = await sql`SELECT to_regclass('public.outside_checkin_requests') IS NOT NULL AS available`;
    const outsideRequests = schema.available ? await sql`
      SELECT r.id, r.work_date::text, r.requested_at, r.distance_meters, r.radius_meters, r.reason, r.state, u.full_name
      FROM public.outside_checkin_requests r JOIN users u ON u.id = r.user_id
      WHERE (CASE WHEN ${canManage} THEN (${globalView} OR r.branch_id = ${user.branch_id}) ELSE r.user_id = ${user.id} END)
      ORDER BY (r.state = 'pending') DESC, r.requested_at DESC LIMIT 100
    ` : [];
    return NextResponse.json({
      outsideRequests,
      myAttendance,
      monthly,
      month,
      currentUser: user,
      canManage,
      date: workDate,
      branches,
      attendance: attendanceRows,
      leaveRequests,
      staffList,
      loginLogs,
    });
  } catch (err) {
    console.error("GET /api/hr error:", err);
    return NextResponse.json({ error: "โหลดข้อมูล HR ไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบก่อน" }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body.action || "gps_checkin");
    const deviceId = req.cookies.get(DEVICE_COOKIE)?.value || null;
    const canManage = isManagerOrHR(user.role);

    // 1) จัดการพนักงาน (เฉพาะ Manager/HR)
    if (action === "check_out") {
      const [record] = await sql`
        UPDATE attendance SET check_out_at = COALESCE(check_out_at, NOW())
        WHERE id = (
          SELECT id FROM attendance WHERE user_id = ${user.id} AND check_in_at IS NOT NULL
            AND status IN ('present', 'late')
            AND (work_date = (NOW() AT TIME ZONE 'Asia/Bangkok')::date
              OR (work_date = (NOW() AT TIME ZONE 'Asia/Bangkok')::date - 1 AND check_out_at IS NULL
                AND check_in_at >= NOW() - INTERVAL '24 hours'))
          ORDER BY work_date DESC LIMIT 1
        )
        RETURNING id, check_out_at
      `;
      if (!record) {
        return NextResponse.json({ error: "วันนี้ยังไม่มีรายการเช็กอินที่ใช้เช็กเอาต์ได้" }, { status: 400 });
      }
      return NextResponse.json({ record });
    }

    if (action === "update_branch_radius") {
      const branchId = Number(body.branch_id);
      const radius = Number(body.radius_meters);
      if (!canManage || (!isGlobalAdmin(user.role) && user.branch_id !== branchId)) {
        return NextResponse.json({ error: "ไม่มีสิทธิ์ตั้งค่าสาขานี้" }, { status: 403 });
      }
      if (!Number.isSafeInteger(radius) || radius < 1) {
        return NextResponse.json({ error: "รัศมีต้องเป็นจำนวนเต็มบวก" }, { status: 400 });
      }
      const [branch] = await sql`UPDATE branches SET radius_meters = ${radius} WHERE id = ${branchId} RETURNING id, radius_meters`;
      if (!branch) return NextResponse.json({ error: "ไม่พบสาขา" }, { status: 404 });
      return NextResponse.json({ branch });
    }

    if (action === "upsert_employee") {
      if (!isGlobalAdmin(user.role)) {
        return NextResponse.json({ error: "ระดับพนักงานไม่มีสิทธิ์จัดการรายชื่อพนักงาน" }, { status: 403 });
      }
      const { employee_code, username, password, full_name, role, department, branch_id } = body;
      if (!employee_code || !username || !full_name) {
        return NextResponse.json({ error: "กรอกรหัสพนักงาน ชื่อผู้ใช้ และชื่อ-นามสกุลให้ครบ" }, { status: 400 });
      }
      const suppliedPassword = typeof password === "string" ? password.trim() : "";
      const [existingAccount] = await sql`SELECT id FROM users WHERE username = ${String(username).trim()}`;
      if ((!existingAccount || suppliedPassword) && !isNewPasswordValid(suppliedPassword)) {
        return NextResponse.json({ error: "กรุณาตั้งรหัสผ่านอย่างน้อย 8 ตัวอักษร และไม่เกิน 1,024 ไบต์" }, { status: 400 });
      }
      const passwordHash = suppliedPassword ? await hashPassword(suppliedPassword) : null;
      const targetBranchId = isGlobalAdmin(user.role) ? (branch_id ? Number(branch_id) : user.branch_id) : user.branch_id;
      const targetRole = isGlobalAdmin(user.role) ? (role || "staff") : "staff";

      const [saved] = !passwordHash && existingAccount ? await sql`
        UPDATE users SET full_name = ${String(full_name).trim()}, role = ${targetRole},
          department = ${String(department || "ทั่วไป").trim()}, branch_id = ${targetBranchId}, is_active = TRUE
        WHERE id = ${existingAccount.id} RETURNING id, employee_code, username, full_name, role, department, branch_id
      ` : await sql`
        INSERT INTO users (employee_code, username, password_hash, full_name, role, department, branch_id, is_active)
        SELECT
          ${String(employee_code).trim()},
          ${String(username).trim()},
          ${passwordHash},
          ${String(full_name).trim()},
          ${targetRole},
          ${String(department || "ทั่วไป").trim()},
          ${targetBranchId},
          TRUE
        WHERE ${passwordHash}::text IS NOT NULL
        ON CONFLICT (username) DO UPDATE SET
          full_name = EXCLUDED.full_name,
          role = EXCLUDED.role,
          department = EXCLUDED.department,
          branch_id = EXCLUDED.branch_id,
          is_active = TRUE
        RETURNING id, employee_code, username, full_name, role, department, branch_id
      `;
      return NextResponse.json({ ok: true, employee: saved });
    }

    // 2) ลงเวลาด้วยมือ (เฉพาะ Manager/HR และต้องกรอกเหตุผล)
    if (action === "manual_attendance") {
      if (!canManage) {
        return NextResponse.json({ error: "ระดับพนักงานไม่สามารถลงเวลาด้วยมือให้ผู้อื่นหรือแก้เวลาได้" }, { status: 403 });
      }
      const targetUserId = Number(body.user_id || user.id);
      const workDate = body.work_date || getBangkokDate();
      const status = body.status as "present" | "late" | "leave" | "absent";
      const reason = String(body.reason ?? "").trim();

      if (!reason) {
        return NextResponse.json({ error: "การลงเวลาด้วยมือต้องระบุเหตุผลทุกครั้ง" }, { status: 400 });
      }
      if (!["present", "late", "leave", "absent"].includes(status)) {
        return NextResponse.json({ error: "สถานะการลงเวลาไม่ถูกต้อง" }, { status: 400 });
      }

      const [targetUser] = await sql`SELECT id, branch_id FROM users WHERE id = ${targetUserId} LIMIT 1`;
      if (!targetUser || (!isGlobalAdmin(user.role) && targetUser.branch_id !== user.branch_id)) {
        return NextResponse.json({ error: "ไม่พบข้อมูลพนักงาน" }, { status: 404 });
      }

      const inTime = String(body.check_in_time || "");
      const outTime = String(body.check_out_time || "");
      const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate) ||
          (inTime && !clock.test(inTime)) || (outTime && !clock.test(outTime)) ||
          (inTime && outTime && inTime > outTime)) {
        return NextResponse.json({ error: "กรุณาตรวจวันที่และเวลาเข้าออก" }, { status: 400 });
      }
      const checkIn = inTime ? `${workDate}T${inTime}:00+07:00` : null;
      const checkOut = outTime ? `${workDate}T${outTime}:00+07:00` : null;
      const [saved] = await sql`
        WITH previous AS MATERIALIZED (
          SELECT * FROM attendance WHERE work_date = ${workDate}::date AND user_id = ${targetUserId}
        ), saved AS (
          INSERT INTO attendance (
            work_date, user_id, branch_id, check_in_at, check_out_at, status, entry_mode, reason, approved_by
          )
          VALUES (
            ${workDate}::date, ${targetUserId}, ${targetUser.branch_id}, ${checkIn}::timestamptz,
            ${checkOut}::timestamptz, ${status}, 'manual', ${reason}, ${user.id}
          )
          ON CONFLICT (work_date, user_id) DO UPDATE SET
            check_in_at = COALESCE(EXCLUDED.check_in_at, attendance.check_in_at),
            check_out_at = COALESCE(EXCLUDED.check_out_at, attendance.check_out_at),
            status = EXCLUDED.status, entry_mode = 'manual', reason = EXCLUDED.reason,
            approved_by = EXCLUDED.approved_by, updated_at = NOW()
          RETURNING *
        ), audit AS (
          INSERT INTO attendance_change_log (attendance_id, changed_by, reason, before_record, after_record)
          SELECT saved.id, ${user.id}, ${reason}, (SELECT to_jsonb(previous) FROM previous), to_jsonb(saved) FROM saved
        )
        SELECT * FROM saved
      `;
      return NextResponse.json({ ok: true, record: saved });
    }

    // 3) ยื่นคำขอลา (ทุกคนยื่นของตนเองได้)
    if (action === "request_leave") {
      const leaveType = body.leave_type === "annual" ? "vacation" : String(body.leave_type || "sick");
      const startDate = String(body.start_date || "");
      const endDate = String(body.end_date || startDate);
      const reason = String(body.reason || "").trim();

      if (!startDate || !endDate || !reason) {
        return NextResponse.json({ error: "กรอกวันที่ลาและเหตุผลให้ครบ" }, { status: 400 });
      }

      const [created] = await sql`
        INSERT INTO leave_requests (user_id, branch_id, leave_type, start_date, end_date, reason, status)
        VALUES (${user.id}, ${user.branch_id}, ${leaveType}, ${startDate}::date, ${endDate}::date, ${reason}, 'pending')
        RETURNING *
      `;
      return NextResponse.json({ ok: true, leaveRequest: created });
    }

    // 4) อนุมัติ/ไม่อนุมัติคำขอลา (เฉพาะ Manager/HR)
    if (action === "review_leave") {
      if (!canManage) {
        return NextResponse.json({ error: "เฉพาะ Manager / HR เท่านั้นที่อนุมัติคำขอลาได้" }, { status: 403 });
      }
      const leaveId = Number(body.leave_id);
      const decision = body.decision as "approved" | "rejected";
      if (!leaveId || !["approved", "rejected"].includes(decision)) {
        return NextResponse.json({ error: "ข้อมูลการอนุมัติไม่ถูกต้อง" }, { status: 400 });
      }

      const [updated] = await sql`
        WITH reviewed AS (
          UPDATE leave_requests
          SET status=${decision}, approved_by=${user.id}, approved_at=now()
          WHERE id=${leaveId} AND status='pending'
            AND (${isGlobalAdmin(user.role)} OR branch_id=${user.branch_id})
          RETURNING *
        ), recorded AS (
          INSERT INTO attendance (work_date,user_id,branch_id,status,location_status,entry_mode,reason,approved_by)
          SELECT day::date,r.user_id,r.branch_id,'leave','manual','manual',r.reason,${user.id}
          FROM reviewed r CROSS JOIN LATERAL generate_series(r.start_date::timestamp,r.end_date::timestamp,interval '1 day') day
          WHERE r.status='approved'
          ON CONFLICT (work_date,user_id) DO UPDATE SET
            status='leave', location_status='manual', entry_mode='manual', reason=EXCLUDED.reason,
            approved_by=EXCLUDED.approved_by, updated_at=now()
          WHERE attendance.check_in_at IS NULL
        )
        SELECT * FROM reviewed
      `;
      if (!updated) return NextResponse.json({ error: "ไม่พบคำขอที่รออนุมัติในสาขานี้" }, { status: 404 });
      return NextResponse.json({ ok: true, leaveRequest: updated });
    }

    // 5) เช็กอินด้วยตำแหน่ง (ตรวจรัศมีสาขา เช่น 1000 เมตร)
    if (action === "review_outside_checkin") {
      if (!canManage) return NextResponse.json({ error: "ไม่มีสิทธิ์อนุมัติ" }, { status: 403 });
      const id = Number(body.id);
      const decision = body.decision;
      if (!Number.isSafeInteger(id) || id <= 0 || !["approved", "rejected"].includes(decision)) {
        return NextResponse.json({ error: "คำขอหรือผลพิจารณาไม่ถูกต้อง" }, { status: 400 });
      }
      const [candidate] = await sql`SELECT user_id, branch_id, work_date::text, requested_at
        FROM public.outside_checkin_requests WHERE id=${id} AND state='pending' AND (${isGlobalAdmin(user.role)} OR branch_id=${user.branch_id})`;
      const status = decision === "approved" && candidate
        ? await scheduledAttendanceStatus(Number(candidate.user_id), Number(candidate.branch_id), candidate.work_date, new Date(candidate.requested_at))
        : "present";
      const [result] = await sql`
        WITH candidate AS MATERIALIZED (
          SELECT * FROM public.outside_checkin_requests WHERE id = ${id} AND state = 'pending'
            AND (${isGlobalAdmin(user.role)} OR branch_id = ${user.branch_id}) FOR UPDATE
        ), recorded AS (
          INSERT INTO attendance (work_date, user_id, branch_id, check_in_at, check_in_lat, check_in_lng, distance_meters, location_status, status, device_id)
          SELECT work_date, user_id, branch_id, requested_at, lat, lng, ROUND(distance_meters)::integer, 'out_of_range_approved',
            ${status}, device_id
          FROM candidate WHERE ${decision} = 'approved'
          ON CONFLICT (work_date, user_id) DO UPDATE SET
            branch_id = EXCLUDED.branch_id, check_in_at = EXCLUDED.check_in_at, check_in_lat = EXCLUDED.check_in_lat,
            check_in_lng = EXCLUDED.check_in_lng, distance_meters = EXCLUDED.distance_meters,
            location_status = EXCLUDED.location_status, status = EXCLUDED.status, device_id = EXCLUDED.device_id
          WHERE attendance.check_in_at IS NULL AND attendance.status NOT IN ('leave', 'holiday')
          RETURNING id
        )
        UPDATE public.outside_checkin_requests SET state = ${decision}, reviewed_by = ${user.id}, reviewed_at = NOW()
        FROM candidate WHERE outside_checkin_requests.id = candidate.id
          AND (${decision} = 'rejected' OR EXISTS (SELECT 1 FROM recorded))
        RETURNING outside_checkin_requests.id
      `;
      if (!result) return NextResponse.json({ error: "คำขอถูกพิจารณาแล้ว อยู่นอกสาขา หรือมีข้อมูลลงเวลาวันนี้อยู่แล้ว" }, { status: 409 });
      return NextResponse.json({ ok: true });
    }

    if (action !== "gps_checkin" && action !== "request_outside_checkin") {
      return NextResponse.json({ error: "ไม่รองรับคำสั่งนี้" }, { status: 400 });
    }
    const findCurrentCheckin = async () => {
      const [record] = await sql`SELECT check_in_at, check_out_at, status FROM attendance
        WHERE user_id=${user.id} AND work_date=${getBangkokDate()}::date AND check_in_at IS NOT NULL`;
      return record;
    };
    if (action === "gps_checkin") {
      await sql`INSERT INTO attendance_checkin_attempts (user_id,work_date) VALUES (${user.id},${getBangkokDate()}::date)`;
      const current = await findCurrentCheckin();
      if (current) return NextResponse.json({ ok:true, duplicate:true, record:current });
    }
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    if (body.lat == null || body.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return NextResponse.json({ error: "ไม่พบพิกัดตำแหน่งปัจจุบัน" }, { status: 400 });
    }

    const branches = user.branch_id
      ? await sql`SELECT id, branch_name, lat, lng, radius_meters FROM branches WHERE id = ${user.branch_id} LIMIT 1`
      : await sql`SELECT id, branch_name, lat, lng, radius_meters FROM branches ORDER BY id ASC LIMIT 1`;

    if (!user.branch_id || branches.length === 0 || branches[0].lat == null || branches[0].lng == null) {
      return NextResponse.json({ error: "ไม่พบข้อมูลพิกัดสาขา" }, { status: 400 });
    }

    const b = branches[0];
    const radiusMeters = Number(b.radius_meters);
    const branchLat = Number(b.lat), branchLng = Number(b.lng);
    if (!Number.isFinite(radiusMeters) || radiusMeters <= 0 || !Number.isFinite(branchLat) || !Number.isFinite(branchLng) ||
      Math.abs(branchLat) > 90 || Math.abs(branchLng) > 180) {
      return NextResponse.json({ error: "พิกัดหรือรัศมีสาขาไม่ถูกต้อง กรุณาติดต่อผู้จัดการ" }, { status: 400 });
    }
    const rawDistance = calcDistanceMeters(lat, lng, branchLat, branchLng);
    const distance = Number(rawDistance.toFixed(1));
    const workDate = getBangkokDate();
    if (rawDistance > radiusMeters) {
      if (action === "request_outside_checkin") {
        const reason = String(body.reason || "").trim();
        if (!reason || reason.length > 500) return NextResponse.json({ error: "กรุณาระบุเหตุผลไม่เกิน 500 ตัวอักษร" }, { status: 400 });
        const [schema] = await sql`SELECT to_regclass('public.outside_checkin_requests') IS NOT NULL AS available`;
        if (!schema.available) return NextResponse.json({ error: "ระบบยังไม่เปิดรับคำขอเช็กอินนอกสถานที่" }, { status: 503 });
        const [request] = await sql`
          INSERT INTO public.outside_checkin_requests (user_id, branch_id, work_date, lat, lng, distance_meters, radius_meters, reason, device_id)
          SELECT ${user.id}, ${b.id}, ${workDate}::date, ${lat}, ${lng}, ${distance}, ${radiusMeters}, ${reason}, ${deviceId}
          WHERE NOT EXISTS (SELECT 1 FROM attendance WHERE work_date = ${workDate}::date AND user_id = ${user.id}
            AND (check_in_at IS NOT NULL OR status IN ('leave', 'holiday')))
          ON CONFLICT (user_id, work_date) WHERE state = 'pending' DO NOTHING RETURNING id
        `;
        if (!request) return NextResponse.json({ error: "มีคำขอรออนุมัติหรือมีรายการลงเวลาแล้ว" }, { status: 409 });
        return NextResponse.json({ ok: true, distance_meters: distance, radius_meters: radiusMeters, branch_name: b.branch_name });
      }
      return NextResponse.json({ error: "อยู่นอกรัศมีสาขา", outside: true, distance_meters: distance, radius_meters: radiusMeters, branch_name: b.branch_name }, { status: 422 });
    }
    if (action === "request_outside_checkin") return NextResponse.json({ error: "อยู่ในรัศมีสาขาแล้ว กรุณาเช็กอินตามปกติ" }, { status: 400 });
    const status = await scheduledAttendanceStatus(user.id, Number(b.id), workDate, new Date());
    const storedDistance = Math.round(rawDistance);
    const [saved] = await sql`
      INSERT INTO attendance (
        work_date, user_id, branch_id, check_in_at, status, location_status, check_in_lat, check_in_lng, distance_meters, device_id
      )
      VALUES (
        ${workDate}::date, ${user.id}, ${b.id}, NOW(), ${status}, 'in_range', ${lat}, ${lng}, ${storedDistance}, ${deviceId}
      )
      ON CONFLICT (work_date, user_id) DO UPDATE SET
        check_in_at = COALESCE(attendance.check_in_at, NOW()),
        status = EXCLUDED.status,
        location_status = 'in_range',
        check_in_lat = ${lat},
        check_in_lng = ${lng},
        distance_meters = EXCLUDED.distance_meters,
        device_id = COALESCE(${deviceId}, attendance.device_id)
      WHERE attendance.check_in_at IS NULL AND attendance.status NOT IN ('leave', 'holiday')
      RETURNING *
    `;

    if (!saved) {
      const current = await findCurrentCheckin();
      if (current) return NextResponse.json({ ok:true, duplicate:true, record:current });
      return NextResponse.json({ error: "วันนี้มีรายการลงเวลาแล้ว" }, { status: 409 });
    }
    return NextResponse.json({ ok: true, record: saved, distance_meters: distance, radius_meters: radiusMeters, branch_name: b.branch_name });
  } catch (err) {
    console.error("POST /api/hr error:", err);
    return NextResponse.json({ error: "บันทึกการเช็กอินไม่สำเร็จ" }, { status: 500 });
  }
}