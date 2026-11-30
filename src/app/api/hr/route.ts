import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { calcDistanceMeters, getBangkokDate, getBangkokTime } from "@/lib/helpers";

function getDatesBetween(startStr: string, endStr: string): string[] {
  const dates: string[] = [];
  const cur = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  let guard = 0;
  while (cur <= end && guard < 60) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return dates;
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const userId = Number(sp.get("user_id") || 0);
    const branchParam = sp.get("branch_id") || "ALL";
    const workDate = sp.get("date") || getBangkokDate();
    const monthPrefix = sp.get("month") || workDate.slice(0, 7); // YYYY-MM

    const branchFilter = branchParam !== "ALL" ? Number(branchParam) : null;

    // ข้อมูลเช็กอินวันนี้ + ประวัติส่วนตัว
    const [todayRecord] = userId
      ? await sql`
          SELECT
            id, work_date::text, check_in_at::text, check_out_at::text,
            distance_meters, location_status, status, note
          FROM attendance
          WHERE user_id = ${userId} AND work_date = ${workDate}::date
          LIMIT 1
        `
      : [null];

    const myHistory = userId
      ? await sql`
          SELECT
            id, work_date::text, check_in_at::text, check_out_at::text,
            distance_meters, location_status, status, note
          FROM attendance
          WHERE user_id = ${userId}
          ORDER BY work_date DESC
          LIMIT 20
        `
      : [];

    const myLeaves = userId
      ? await sql`
          SELECT
            l.id, l.leave_type, l.start_date::text, l.end_date::text,
            l.days_count, l.reason, l.status, l.created_at::text,
            approver.full_name AS approver_name
          FROM leave_requests l
          LEFT JOIN users approver ON approver.id = l.approved_by
          WHERE l.user_id = ${userId}
          ORDER BY l.id DESC
          LIMIT 20
        `
      : [];

    // รายการใบลารออนุมัติ (สำหรับ Manager / Admin)
    const pendingLeaves = branchFilter
      ? await sql`
          SELECT
            l.id, l.user_id, u.full_name, u.department, b.branch_name,
            l.leave_type, l.start_date::text, l.end_date::text, l.days_count, l.reason, l.status
          FROM leave_requests l
          JOIN users u ON u.id = l.user_id
          LEFT JOIN branches b ON b.id = l.branch_id
          WHERE l.status = 'pending' AND l.branch_id = ${branchFilter}
          ORDER BY l.created_at ASC
        `
      : await sql`
          SELECT
            l.id, l.user_id, u.full_name, u.department, b.branch_name,
            l.leave_type, l.start_date::text, l.end_date::text, l.days_count, l.reason, l.status
          FROM leave_requests l
          JOIN users u ON u.id = l.user_id
          LEFT JOIN branches b ON b.id = l.branch_id
          WHERE l.status = 'pending'
          ORDER BY l.created_at ASC
        `;

    // รายการขอเช็กอินนอกรัศมีรออนุมัติ
    const pendingOutRange = branchFilter
      ? await sql`
          SELECT
            a.id, a.work_date::text, a.check_in_at::text, a.distance_meters, a.note,
            u.full_name, u.department, b.branch_name
          FROM attendance a
          JOIN users u ON u.id = a.user_id
          LEFT JOIN branches b ON b.id = a.branch_id
          WHERE a.location_status = 'out_of_range_pending' AND a.branch_id = ${branchFilter}
          ORDER BY a.check_in_at DESC
        `
      : await sql`
          SELECT
            a.id, a.work_date::text, a.check_in_at::text, a.distance_meters, a.note,
            u.full_name, u.department, b.branch_name
          FROM attendance a
          JOIN users u ON u.id = a.user_id
          LEFT JOIN branches b ON b.id = a.branch_id
          WHERE a.location_status = 'out_of_range_pending'
          ORDER BY a.check_in_at DESC
        `;

    // ภาพรวมรายวัน + สรุปสะสมรายเดือนของพนักงานทุกคน
    const monthStart = `${monthPrefix}-01`;
    const staffSummary = await sql`
      SELECT
        u.id AS user_id,
        u.employee_code,
        u.full_name,
        u.department,
        b.branch_name,
        td.status AS today_status,
        td.location_status AS today_location_status,
        td.check_in_at::text AS today_check_in,
        td.check_out_at::text AS today_check_out,
        td.distance_meters AS today_distance,
        COUNT(m.id) FILTER (WHERE m.status IN ('present', 'late')) AS present_days,
        COUNT(m.id) FILTER (WHERE m.status = 'late') AS late_days,
        COUNT(m.id) FILTER (WHERE m.status = 'leave') AS leave_days,
        COUNT(m.id) FILTER (WHERE m.status = 'absent') AS absent_days
      FROM users u
      LEFT JOIN branches b ON b.id = u.branch_id
      LEFT JOIN attendance td ON td.user_id = u.id AND td.work_date = ${workDate}::date
      LEFT JOIN attendance m ON m.user_id = u.id
        AND m.work_date >= ${monthStart}::date
        AND m.work_date < (${monthStart}::date + INTERVAL '1 month')
      WHERE u.is_active = TRUE
        AND (${branchFilter}::int IS NULL OR u.branch_id = ${branchFilter})
      GROUP BY u.id, b.branch_name, td.status, td.location_status, td.check_in_at, td.check_out_at, td.distance_meters
      ORDER BY u.id ASC
    `;

    return NextResponse.json({
      workDate,
      monthPrefix,
      todayRecord: todayRecord || null,
      myHistory,
      myLeaves,
      pendingLeaves,
      pendingOutRange,
      staffSummary,
    });
  } catch (err) {
    console.error("GET /api/hr error:", err);
    return NextResponse.json({ error: "โหลดข้อมูล HR ไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const today = getBangkokDate();

    // 1. พนักงานกดเช็กอินด้วย GPS
    if (body.action === "check_in") {
      const userId = Number(body.user_id);
      const lat = body.lat !== undefined && body.lat !== null ? Number(body.lat) : null;
      const lng = body.lng !== undefined && body.lng !== null ? Number(body.lng) : null;
      const note = String(body.note || "").trim();
      const allowOutOfRange = Boolean(body.allow_out_of_range);

      const [userRow] = await sql`
        SELECT u.id, u.branch_id, b.branch_name, b.lat AS b_lat, b.lng AS b_lng, b.radius_meters
        FROM users u
        LEFT JOIN branches b ON b.id = u.branch_id
        WHERE u.id = ${userId}
        LIMIT 1
      `;

      if (!userRow) {
        return NextResponse.json({ error: "ไม่พบข้อมูลพนักงาน" }, { status: 404 });
      }

      let distanceMeters: number | null = null;
      let locationStatus = "in_range";

      if (lat !== null && lng !== null && userRow.b_lat !== null && userRow.b_lng !== null) {
        distanceMeters = calcDistanceMeters(
          lat,
          lng,
          Number(userRow.b_lat),
          Number(userRow.b_lng)
        );
        const maxRadius = Number(userRow.radius_meters || 1000);

        if (distanceMeters > maxRadius) {
          if (!allowOutOfRange) {
            return NextResponse.json({
              requiresOutOfRangeConfirm: true,
              distanceMeters,
              radiusMeters: maxRadius,
              branchName: userRow.branch_name || "สาขา",
            });
          }
          locationStatus = "out_of_range_pending";
        }
      }

      const currentTime = getBangkokTime();
      const attendanceStatus = currentTime > "08:30" ? "late" : "present";

      const [saved] = await sql`
        INSERT INTO attendance (
          work_date, user_id, branch_id, check_in_at,
          check_in_lat, check_in_lng, distance_meters, location_status, status, note
        )
        VALUES (
          ${today}::date, ${userId}, ${userRow.branch_id}, NOW(),
          ${lat}, ${lng}, ${distanceMeters}, ${locationStatus}, ${attendanceStatus}, ${note || null}
        )
        ON CONFLICT (work_date, user_id) DO UPDATE SET
          check_in_at = COALESCE(attendance.check_in_at, NOW()),
          check_in_lat = EXCLUDED.check_in_lat,
          check_in_lng = EXCLUDED.check_in_lng,
          distance_meters = EXCLUDED.distance_meters,
          location_status = EXCLUDED.location_status,
          status = EXCLUDED.status,
          note = COALESCE(EXCLUDED.note, attendance.note)
        RETURNING *
      `;

      return NextResponse.json({ record: saved });
    }

    // 2. พนักงานกดเช็กเอาต์ออกงาน
    if (body.action === "check_out") {
      const userId = Number(body.user_id);
      const [updated] = await sql`
        UPDATE attendance
        SET check_out_at = NOW()
        WHERE user_id = ${userId} AND work_date = ${today}::date
        RETURNING *
      `;
      if (!updated) {
        return NextResponse.json({ error: "วันนี้ยังไม่ได้กดเช็กอินเข้างาน" }, { status: 400 });
      }
      return NextResponse.json({ record: updated });
    }

    // 3. พนักงานส่งใบขอลางาน
    if (body.action === "request_leave") {
      const userId = Number(body.user_id);
      const leaveType = ["sick", "personal", "vacation", "other"].includes(body.leave_type)
        ? body.leave_type
        : "personal";
      const startDate = String(body.start_date || "");
      const endDate = String(body.end_date || startDate);
      const daysCount = Number(body.days_count || 1);
      const reason = String(body.reason || "").trim();

      if (!userId || !startDate || !endDate) {
        return NextResponse.json({ error: "กรุณาระบุวันที่ลาให้ครบถ้วน" }, { status: 400 });
      }

      const [u] = await sql`SELECT branch_id FROM users WHERE id = ${userId} LIMIT 1`;

      const [created] = await sql`
        INSERT INTO leave_requests (
          user_id, branch_id, leave_type, start_date, end_date, days_count, reason, status
        )
        VALUES (
          ${userId}, ${u?.branch_id ?? null}, ${leaveType},
          ${startDate}::date, ${endDate}::date, ${daysCount}, ${reason}, 'pending'
        )
        RETURNING *
      `;
      return NextResponse.json({ leave: created });
    }

    // 4. หัวหน้า/Manager กดอนุมัติ หรือ ไม่อนุมัติใบลา
    if (body.action === "review_leave") {
      const leaveId = Number(body.leave_id);
      const decision = body.decision === "approved" ? "approved" : "rejected";
      const approverId = Number(body.approver_id || 0) || null;

      const [leave] = await sql`
        UPDATE leave_requests
        SET status = ${decision}, approved_by = ${approverId}, approved_at = NOW()
        WHERE id = ${leaveId}
        RETURNING id, user_id, branch_id, leave_type, start_date::text, end_date::text, reason
      `;

      if (!leave) {
        return NextResponse.json({ error: "ไม่พบรายการใบลา" }, { status: 404 });
      }

      // ถ้าอนุมัติลา -> บันทึกสถานะ 'leave' ลงตาราง attendance ทุกวันในช่วงลาอัตโนมัติ
      if (decision === "approved") {
        const leaveDates = getDatesBetween(leave.start_date, leave.end_date);
        const typeLabel =
          leave.leave_type === "sick"
            ? "ลาป่วย"
            : leave.leave_type === "personal"
            ? "ลากิจ"
            : leave.leave_type === "vacation"
            ? "ลาพักร้อน"
            : "ลางาน";

        for (const d of leaveDates) {
          await sql`
            INSERT INTO attendance (work_date, user_id, branch_id, location_status, status, note)
            VALUES (
              ${d}::date,
              ${leave.user_id},
              ${leave.branch_id},
              'manual',
              'leave',
              ${`${typeLabel}${leave.reason ? `: ${leave.reason}` : ""}`}
            )
            ON CONFLICT (work_date, user_id) DO UPDATE SET
              status = 'leave',
              note = EXCLUDED.note
          `;
        }
      }

      return NextResponse.json({ leave });
    }

    // 5. หัวหน้าอนุมัติเช็กอินนอกสถานที่ (GPS นอกรัศมี)
    if (body.action === "review_out_of_range") {
      const attendanceId = Number(body.attendance_id);
      const approve = Boolean(body.approve);

      const [updated] = approve
        ? await sql`
            UPDATE attendance
            SET location_status = 'out_of_range_approved'
            WHERE id = ${attendanceId}
            RETURNING *
          `
        : await sql`
            UPDATE attendance
            SET status = 'absent', note = COALESCE(note, '') || ' (ไม่อนุมัตินอกพื้นที่)'
            WHERE id = ${attendanceId}
            RETURNING *
          `;

      return NextResponse.json({ record: updated });
    }

    return NextResponse.json({ error: "ไม่รู้จักคำสั่ง" }, { status: 400 });
  } catch (err) {
    console.error("POST /api/hr error:", err);
    return NextResponse.json({ error: "บันทึกข้อมูล HR ไม่สำเร็จ" }, { status: 500 });
  }
}