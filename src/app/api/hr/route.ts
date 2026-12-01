import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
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

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบก่อน" }, { status: 401 });
    }

    const workDate = req.nextUrl.searchParams.get("date") || new Date().toISOString().slice(0, 10);
    const canManage = isManagerOrHR(user.role);
    const globalView = isGlobalAdmin(user.role);

    const branches = await sql`
      SELECT id, branch_code, branch_name, lat, lng, radius_meters
      FROM branches
      WHERE is_active = TRUE AND (${globalView} OR id = ${user.branch_id})
      ORDER BY id ASC
    `;

    // พนักงานทั่วไปเห็นเฉพาะข้อมูลของตนเอง ส่วน Manager/HR เห็นตามสาขา (หรือทั้งหมดถ้าเป็น owner/admin)
    const attendanceRows = canManage
      ? globalView
        ? await sql`
            SELECT a.*, u.full_name, u.employee_code, u.role, u.department, b.branch_name
            FROM attendance a
            JOIN users u ON u.id = a.user_id
            LEFT JOIN branches b ON b.id = a.branch_id
            WHERE a.work_date = ${workDate}::date
            ORDER BY u.id ASC
          `
        : await sql`
            SELECT a.*, u.full_name, u.employee_code, u.role, u.department, b.branch_name
            FROM attendance a
            JOIN users u ON u.id = a.user_id
            LEFT JOIN branches b ON b.id = a.branch_id
            WHERE a.work_date = ${workDate}::date
              AND (a.branch_id = ${user.branch_id} OR u.branch_id = ${user.branch_id})
            ORDER BY u.id ASC
          `
      : await sql`
          SELECT a.*, u.full_name, u.employee_code, u.role, u.department, b.branch_name
          FROM attendance a
          JOIN users u ON u.id = a.user_id
          LEFT JOIN branches b ON b.id = a.branch_id
          WHERE a.work_date = ${workDate}::date AND a.user_id = ${user.id}
        `;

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
          SELECT id, user_id, username, device_id, user_agent, ip_address, logged_in_at
          FROM login_audit_logs
          ORDER BY logged_in_at DESC
          LIMIT 30
        `
      : [];

    const myAttendance = await sql`
      SELECT id, work_date::text, check_in_at, check_out_at, status
      FROM attendance WHERE user_id = ${user.id}
      ORDER BY work_date DESC LIMIT 31
    `;

    return NextResponse.json({
      myAttendance,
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
    const deviceId = req.cookies.get(DEVICE_COOKIE)?.value || String(body.device_id || "") || null;
    const canManage = isManagerOrHR(user.role);

    // 1) จัดการพนักงาน (เฉพาะ Manager/HR)
    if (action === "check_out") {
      const [record] = await sql`
        UPDATE attendance SET check_out_at = COALESCE(check_out_at, NOW())
        WHERE work_date = (NOW() AT TIME ZONE 'Asia/Bangkok')::date AND user_id = ${user.id}
          AND check_in_at IS NOT NULL AND status IN ('present', 'late')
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
      const targetBranchId = isGlobalAdmin(user.role) ? (branch_id ? Number(branch_id) : user.branch_id) : user.branch_id;
      const targetRole = isGlobalAdmin(user.role) ? (role || "staff") : "staff";

      const [saved] = await sql`
        INSERT INTO users (employee_code, username, password_hash, full_name, role, department, branch_id, is_active)
        VALUES (
          ${String(employee_code).trim()},
          ${String(username).trim()},
          ${String(password || "1234")},
          ${String(full_name).trim()},
          ${targetRole},
          ${String(department || "ทั่วไป").trim()},
          ${targetBranchId},
          TRUE
        )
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
      const workDate = body.work_date || new Date().toISOString().slice(0, 10);
      const status = body.status as "present" | "late" | "leave" | "absent";
      const reason = String(body.reason ?? "").trim();

      if (!reason) {
        return NextResponse.json({ error: "การลงเวลาด้วยมือต้องระบุเหตุผลทุกครั้ง" }, { status: 400 });
      }
      if (!["present", "late", "leave", "absent"].includes(status)) {
        return NextResponse.json({ error: "สถานะการลงเวลาไม่ถูกต้อง" }, { status: 400 });
      }

      const [targetUser] = await sql`SELECT id, branch_id FROM users WHERE id = ${targetUserId} LIMIT 1`;
      if (!targetUser) {
        return NextResponse.json({ error: "ไม่พบข้อมูลพนักงาน" }, { status: 404 });
      }

      const [saved] = await sql`
        INSERT INTO attendance (
          work_date, user_id, branch_id, check_in_at, status, entry_mode, reason, approved_by, device_id
        )
        VALUES (
          ${workDate}::date, ${targetUserId}, ${targetUser.branch_id}, NOW(), ${status}, 'manual', ${reason}, ${user.id}, ${deviceId}
        )
        ON CONFLICT (work_date, user_id) DO UPDATE SET
          status = EXCLUDED.status,
          entry_mode = 'manual',
          reason = EXCLUDED.reason,
          approved_by = ${user.id},
          device_id = COALESCE(${deviceId}, attendance.device_id),
          updated_at = NOW()
        RETURNING *
      `;
      return NextResponse.json({ ok: true, record: saved });
    }

    // 3) ยื่นคำขอลา (ทุกคนยื่นของตนเองได้)
    if (action === "request_leave") {
      const leaveType = String(body.leave_type || "sick");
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
        UPDATE leave_requests
        SET status = ${decision}, reviewed_by = ${user.id}, reviewed_at = NOW()
        WHERE id = ${leaveId}
        RETURNING *
      `;

      if (updated && decision === "approved") {
        await sql`
          INSERT INTO attendance (work_date, user_id, branch_id, status, entry_mode, reason, approved_by)
          SELECT d::date, ${updated.user_id}, ${updated.branch_id}, 'leave', 'manual', ${updated.reason}, ${user.id}
          FROM generate_series(${updated.start_date}::date, ${updated.end_date}::date, '1 day'::interval) AS d
          ON CONFLICT (work_date, user_id) DO UPDATE SET
            status = 'leave',
            entry_mode = 'manual',
            reason = EXCLUDED.reason,
            approved_by = ${user.id},
            updated_at = NOW()
        `;
      }

      return NextResponse.json({ ok: true, leaveRequest: updated });
    }

    // 5) เช็กอินด้วยตำแหน่ง (ตรวจรัศมีสาขา เช่น 1000 เมตร)
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return NextResponse.json({ error: "ไม่พบพิกัดตำแหน่งปัจจุบัน" }, { status: 400 });
    }

    const branches = user.branch_id
      ? await sql`SELECT id, lat, lng, radius_meters FROM branches WHERE id = ${user.branch_id} LIMIT 1`
      : await sql`SELECT id, lat, lng, radius_meters FROM branches ORDER BY id ASC LIMIT 1`;

    if (branches.length === 0) {
      return NextResponse.json({ error: "ไม่พบข้อมูลพิกัดสาขา" }, { status: 400 });
    }

    const b = branches[0];
    const radiusMeters = Number(b.radius_meters ?? 1000);
    const distance = Number(calcDistanceMeters(lat, lng, Number(b.lat), Number(b.lng)).toFixed(1));

    if (distance > radiusMeters) {
      return NextResponse.json(
        {
          error: `อยู่นอกรัศมีเช็กอิน (${distance} เมตร / เกิน ${radiusMeters} เมตร) กรุณาแจ้ง Manager/HR ลงเวลาด้วยมือพร้อมเหตุผล`,
          distance_meters: distance,
          radius_meters: radiusMeters,
        },
        { status: 400 }
      );
    }

    const workDate = new Date().toISOString().slice(0, 10);
    const [saved] = await sql`
      INSERT INTO attendance (
        work_date, user_id, branch_id, check_in_at, status, entry_mode, lat, lng, distance_meters, device_id
      )
      VALUES (
        ${workDate}::date, ${user.id}, ${b.id}, NOW(), 'present', 'gps', ${lat}, ${lng}, ${distance}, ${deviceId}
      )
      ON CONFLICT (work_date, user_id) DO UPDATE SET
        check_in_at = COALESCE(attendance.check_in_at, NOW()),
        status = 'present',
        entry_mode = 'gps',
        lat = ${lat},
        lng = ${lng},
        distance_meters = ${distance},
        device_id = COALESCE(${deviceId}, attendance.device_id),
        updated_at = NOW()
      RETURNING *
    `;

    return NextResponse.json({ ok: true, record: saved, distance_meters: distance });
  } catch (err) {
    console.error("POST /api/hr error:", err);
    return NextResponse.json({ error: "บันทึกการเช็กอินไม่สำเร็จ" }, { status: 500 });
  }
}