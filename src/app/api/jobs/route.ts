import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getSessionUser, isGlobalAdmin } from "@/lib/auth";
import { getBangkokDate } from "@/lib/helpers";

export async function GET(req: NextRequest) {
  try {
    const viewer = await getSessionUser();
    if (!viewer) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    const globalAccess = isGlobalAdmin(viewer.role);
    if (!globalAccess && !viewer.branch_id) {
      return NextResponse.json({ error: "บัญชีนี้ยังไม่ได้กำหนดสาขา" }, { status: 403 });
    }
    const sp = req.nextUrl.searchParams;
    const branchParam = sp.get("branch_id") || "ALL";
    const startDate = sp.get("start_date") || "";
    const endDate = sp.get("end_date") || "";
    const today = getBangkokDate();

    const branchFilter = globalAccess ? (branchParam !== "ALL" ? Number(branchParam) : null) : viewer.branch_id;

    const jobsRows = await sql`
      SELECT
        j.id,
        j.erp_job_id,
        j.branch_id,
        b.branch_name,
        j.license_plate,
        j.brand,
        j.model,
        j.color,
        j.vin_no,
        j.sa_name,
        j.check_in_date::text,
        j.target_finish_date::text,
        j.actual_finish_date::text,
        j.delivered_date::text,
        j.current_station,
        j.job_status,
        j.remarks
      FROM repair_jobs j
      LEFT JOIN branches b ON b.id = j.branch_id
      WHERE (${branchFilter}::int IS NULL OR j.branch_id = ${branchFilter})
      ORDER BY j.id DESC
    `;

    const partsRows = await sql`
      SELECT
        p.id,
        p.repair_job_id,
        p.station_code,
        p.part_category,
        p.part_name,
        p.qty,
        p.assigned_user_id,
        u.full_name AS assigned_user_name,
        p.share_weight,
        p.part_status,
        p.is_rework,
        p.work_date::text
      FROM job_station_parts p
      JOIN repair_jobs j ON j.id = p.repair_job_id
      LEFT JOIN users u ON u.id = p.assigned_user_id
      WHERE (${branchFilter}::int IS NULL OR j.branch_id = ${branchFilter})
      ORDER BY p.id ASC
    `;

    const partsByJob = new Map<number, Record<string, unknown>[]>();
    for (const p of partsRows) {
      const jId = Number(p.repair_job_id);
      const list = partsByJob.get(jId) || [];
      list.push({
        ...p,
        qty: Number(p.qty || 1),
        share_weight: Number(p.share_weight || 1),
      });
      partsByJob.set(jId, list);
    }

    const jobs = jobsRows.map((j) => {
      const parts = partsByJob.get(Number(j.id)) || [];
      const statusStr = String(j.job_status || "");
      const isDelivered =
        Boolean(j.delivered_date) ||
        statusStr.includes("ส่งมอบแล้ว") ||
        statusStr === "12.ส่งมอบ";

      const hasManagedPart = parts.some(
        (p) =>
          p.assigned_user_id !== null ||
          (p.station_code && p.station_code !== "ส่งจ๊อบ")
      );
      const isManaged =
        isDelivered ||
        (j.current_station && j.current_station !== "ส่งจ๊อบ") ||
        hasManagedPart;

      return {
        ...j,
        is_managed: Boolean(isManaged),
        is_delivered: isDelivered,
        parts,
      };
    });

    // รายชื่อช่าง/พนักงานสำหรับเลือกผูกงาน
    const technicians = await sql`
      SELECT u.id, u.employee_code, u.full_name, u.department, u.branch_id, b.branch_name
      FROM users u
      LEFT JOIN branches b ON b.id = u.branch_id
      WHERE u.is_active = TRUE
        AND (${branchFilter}::int IS NULL OR u.branch_id = ${branchFilter})
      ORDER BY u.id ASC
    `;

    // สรุปผลงานและประวัติการทำงานรายบุคคลสำหรับหน้า Dashboard
    const staffRows = await sql`
      SELECT
        u.id,
        u.employee_code,
        u.full_name,
        u.department,
        b.branch_name,
        td.status AS today_status,
        td.check_in_at::text AS today_check_in,
        COUNT(DISTINCT att.id) FILTER (WHERE att.status IN ('present', 'late')) AS days_present,
        COUNT(DISTINCT att.id) FILTER (WHERE att.status = 'late') AS days_late,
        COUNT(DISTINCT att.id) FILTER (WHERE att.status = 'leave') AS days_leave
      FROM users u
      LEFT JOIN branches b ON b.id = u.branch_id
      LEFT JOIN attendance td ON td.user_id = u.id AND td.work_date = ${today}::date
      LEFT JOIN attendance att ON att.user_id = u.id
        AND (${startDate} = '' OR att.work_date >= NULLIF(${startDate}, '')::date)
        AND (${endDate} = '' OR att.work_date <= NULLIF(${endDate}, '')::date)
      WHERE u.is_active = TRUE
        AND (${branchFilter}::int IS NULL OR u.branch_id = ${branchFilter})
      GROUP BY u.id, b.branch_name, td.status, td.check_in_at
      ORDER BY u.id ASC
    `;

    const allAssignedParts = await sql`
      SELECT
        p.id,
        p.assigned_user_id,
        p.repair_job_id,
        p.qty,
        p.part_name,
        p.station_code,
        p.share_weight,
        p.part_status,
        p.is_rework,
        COALESCE(p.work_date::text, j.check_in_date::text, ${today}) AS work_date,
        j.license_plate
      FROM job_station_parts p
      JOIN repair_jobs j ON j.id = p.repair_job_id
      WHERE p.assigned_user_id IS NOT NULL
        AND (${branchFilter}::int IS NULL OR j.branch_id = ${branchFilter})
      ORDER BY p.id DESC
    `;

    const staffPerformance = staffRows.map((s) => {
      const uId = Number(s.id);
      const userParts = allAssignedParts.filter((p) => {
        if (Number(p.assigned_user_id) !== uId) return false;
        if (startDate && String(p.work_date) < startDate) return false;
        if (endDate && String(p.work_date) > endDate) return false;
        return true;
      });

      const activeParts = allAssignedParts.filter(
        (p) =>
          Number(p.assigned_user_id) === uId &&
          (p.part_status === "pending" || p.part_status === "in_progress")
      ).length;

      const completedWeighted = userParts
        .filter((p) => p.part_status === "completed")
        .reduce((acc, cur) => acc + Number(cur.share_weight || 1), 0);

      const reworkCount = userParts.filter(
        (p) => p.part_status === "rework" || p.is_rework
      ).length;

      return {
        id: uId,
        employee_code: s.employee_code,
        full_name: s.full_name,
        department: s.department,
        branch_name: s.branch_name || "สำนักงานใหญ่",
        today_status: s.today_status || "absent",
        check_in_time: s.today_check_in || null,
        days_present: Number(s.days_present || 0),
        days_late: Number(s.days_late || 0),
        days_leave: Number(s.days_leave || 0),
        active_parts: activeParts,
        completed_parts_weighted: Number(completedWeighted.toFixed(2)),
        rework_count: reworkCount,
        history: userParts.map((p) => ({
          id: p.id,
          date: p.work_date,
          job_id: Number(p.repair_job_id),
          qty: Number(p.qty ?? 1),
          license_plate: p.license_plate,
          part_name: p.part_name,
          station: p.station_code,
          weight: Number(p.share_weight || 1),
          status: p.part_status,
        })),
      };
    });

    return NextResponse.json({ jobs, technicians, staffPerformance });
  } catch (err) {
    console.error("GET /api/jobs error:", err);
    return NextResponse.json({ error: "โหลดข้อมูลงานซ่อมไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const viewer = await getSessionUser();
    if (!viewer) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    const globalAccess = isGlobalAdmin(viewer.role);
    if (!globalAccess && !viewer.branch_id) {
      return NextResponse.json({ error: "บัญชีนี้ยังไม่ได้กำหนดสาขา" }, { status: 403 });
    }
    const body = await req.json();
    const today = getBangkokDate();

    // 1. เปิดใบงานรับรถเข้าใหม่แบบกรอกมือ
    if (body.action === "create_job") {
      const licensePlate = String(body.license_plate || "").trim();
      if (!licensePlate) {
        return NextResponse.json({ error: "กรุณาระบุทะเบียนรถ" }, { status: 400 });
      }

      let branchId = globalAccess ? (body.branch_id && body.branch_id !== "ALL" ? Number(body.branch_id) : null) : viewer.branch_id;
      if (!branchId) {
        const [firstBranch] = await sql`SELECT id FROM branches ORDER BY id ASC LIMIT 1`;
        branchId = Number(firstBranch?.id || 1);
      }

      const erpJobId =
        String(body.erp_job_id || "").trim() ||
        `JOB-${Date.now().toString().slice(-6)}`;

      const [created] = await sql`
        INSERT INTO repair_jobs (
          erp_job_id, branch_id, license_plate, brand, model, color,
          vin_no, sa_name, check_in_date, target_finish_date,
          current_station, job_status, remarks
        )
        VALUES (
          ${erpJobId},
          ${branchId},
          ${licensePlate},
          ${body.brand || null},
          ${body.model || null},
          ${body.color || null},
          ${body.vin_no || null},
          ${body.sa_name || null},
          ${body.check_in_date || today}::date,
          ${body.target_finish_date || null}::date,
          'ส่งจ๊อบ',
          '09.จอดรอเข้าซ่อม',
          ${body.remarks || null}
        )
        RETURNING *
      `;

      const mainParts = String(body.main_parts || "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s && s !== "-");

      for (const name of mainParts) {
        await sql`
          INSERT INTO job_station_parts (
            repair_job_id, station_code, part_category, part_name, qty, part_status
          )
          VALUES (${created.id}, 'ส่งจ๊อบ', 'main', ${name}, 1, 'pending')
        `;
      }

      return NextResponse.json({ job: created });
    }

    // 2. บันทึกหน้า "จัดการรถ" (สถานีตัวรถ + ตารางชิ้นงานและช่างผู้รับผิดชอบ)
    if (body.action === "manage_job") {
      const jobId = Number(body.id);
      const [allowedJob] = await sql`
        SELECT id, branch_id, check_in_date::text FROM repair_jobs WHERE id = ${jobId}
          AND (${globalAccess} OR branch_id = ${viewer.branch_id})
      `;
      if (!allowedJob) return NextResponse.json({ error: "ไม่พบใบงานในสาขาที่เข้าถึงได้" }, { status: 404 });
      const isDelivered = Boolean(body.is_delivered);
      const currentStation = isDelivered
        ? "12.รอส่งมอบ"
        : String(body.current_station || "ส่งจ๊อบ");
      const jobStatus = isDelivered
        ? "12.ส่งมอบแล้ว"
        : String(body.job_status || "10.กำลังซ่อม");
      const actualFinishDate = body.actual_finish_date || (isDelivered ? body.delivered_date || null : null);
      const deliveredDate = isDelivered ? String(body.delivered_date ?? "") : null;
      if (deliveredDate !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(deliveredDate) ||
          !Number.isFinite(Date.parse(deliveredDate)) || new Date(deliveredDate).toISOString().slice(0, 10) !== deliveredDate ||
          deliveredDate > today)) {
        return NextResponse.json({ error: "กรุณาระบุวันที่ส่งมอบที่ถูกต้องและไม่เกินวันนี้" }, { status: 400 });
      }
      const checkInDate = body.check_in_date === undefined ? allowedJob.check_in_date : (body.check_in_date || null);
      const targetFinishDate = body.target_finish_date || null;
      const validDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
        && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
      if ((checkInDate !== null && !validDate(checkInDate)) || (targetFinishDate !== null && !validDate(targetFinishDate))) {
        return NextResponse.json({ error: "กรุณาตรวจวันที่รถเข้าและวันที่เป้าซ่อมเสร็จ" }, { status: 400 });
      }
      const changedBy = viewer.id;

      const incomingParts: Record<string, unknown>[] = Array.isArray(body.parts)
        ? body.parts
        : [];
      const shares = new Map<string, number>();
      for (const part of incomingParts) {
        if (!part.assigned_user_id && part.part_status !== "completed") continue;
        const key = JSON.stringify([part.station_code, part.part_category, String(part.part_name || "").trim().toLowerCase()]);
        const weight = Number(part.share_weight ?? 1);
        const total = (shares.get(key) ?? 0) + weight;
        if (!part.assigned_user_id || !Number.isFinite(weight) || weight <= 0 || total > 1.000001) {
          return NextResponse.json({ error: "ชิ้นที่เสร็จต้องมีช่าง และสัดส่วนรวมต่อชิ้นในแต่ละสถานีต้องไม่เกิน 100%" }, { status: 400 });
        }
        shares.set(key, total);
      }
      const existingParts = await sql`
        SELECT id, station_code, assigned_user_id, part_status, is_rework FROM job_station_parts WHERE repair_job_id = ${jobId}
      `;
      const existingMap = new Map(existingParts.map((part) => [Number(part.id), part]));
      const newAssignees = [...new Set(incomingParts.filter((part) => part.assigned_user_id &&
        Number(existingMap.get(Number(part.id))?.assigned_user_id) !== Number(part.assigned_user_id))
        .map((part) => Number(part.assigned_user_id)))];
      if (newAssignees.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
        return NextResponse.json({ error: "รหัสช่างไม่ถูกต้อง" }, { status: 400 });
      }
      if (newAssignees.length) {
        const staff = await sql`SELECT id FROM users WHERE id = ANY(${newAssignees}::int[]) AND is_active = TRUE
          AND branch_id IS NOT DISTINCT FROM ${allowedJob.branch_id}::int`;
        if (staff.length !== newAssignees.length) {
          return NextResponse.json({ error: "เลือกช่างที่ใช้งานอยู่ในสาขาของใบงาน" }, { status: 400 });
        }
      }
      await sql`
        UPDATE repair_jobs
        SET
          current_station = ${currentStation},
          job_status = ${jobStatus},
          check_in_date = ${checkInDate}::date,
          target_finish_date = ${targetFinishDate}::date,
          actual_finish_date = ${actualFinishDate}::date,
          delivered_date = ${deliveredDate}::date,
          remarks = ${body.remarks || null},
          updated_at = NOW()
        WHERE id = ${jobId}
      `;

      const keptIds = new Set<number>();

      for (const p of incomingParts) {
        const partId = Number(p.id || 0);
        const partCategory = p.part_category === "sub" ? "sub" : "main";
        const partName = String(p.part_name || "").trim();
        if (!partName) continue;

        const stationCode = String(p.station_code || currentStation || "ส่งจ๊อบ");
        const assignedUserId = p.assigned_user_id ? Number(p.assigned_user_id) : null;
        const shareWeight = Number(p.share_weight || 1);
        const partStatus = ["pending", "in_progress", "rework", "completed"].includes(
          String(p.part_status)
        )
          ? String(p.part_status)
          : "pending";
        const isRework = partStatus === "rework";
        const workDate =
          partStatus === "completed" || partStatus === "rework"
            ? String(p.work_date || today)
            : null;

        if (partId && existingMap.has(partId)) {
          keptIds.add(partId);
          const prev = existingMap.get(partId)!;

          await sql`
            UPDATE job_station_parts
            SET
              station_code = ${stationCode},
              part_category = ${partCategory},
              part_name = ${partName},
              assigned_user_id = ${assignedUserId},
              share_weight = ${shareWeight},
              part_status = ${partStatus},
              is_rework = ${isRework || Boolean(prev.is_rework)},
              work_date = COALESCE(${workDate}::date, work_date),
              completed_at = CASE WHEN ${partStatus} = 'completed' THEN COALESCE(completed_at, NOW()) ELSE NULL END
            WHERE id = ${partId}
          `;

          if (
            prev.station_code !== stationCode ||
            Number(prev.assigned_user_id || 0) !== Number(assignedUserId || 0) ||
            prev.part_status !== partStatus
          ) {
            await sql`
              INSERT INTO part_history_logs (
                job_station_part_id, action_type, from_station, to_station,
                from_user_id, to_user_id, note, changed_by
              )
              VALUES (
                ${partId},
                ${isRework ? "rework" : "status_change"},
                ${String(prev.station_code || "")},
                ${stationCode},
                ${prev.assigned_user_id ? Number(prev.assigned_user_id) : null},
                ${assignedUserId},
                ${`สถานะ: ${partStatus}`},
                ${changedBy}
              )
            `;
          }
        } else {
          const [inserted] = await sql`
            INSERT INTO job_station_parts (
              repair_job_id, station_code, part_category, part_name,
              qty, assigned_user_id, share_weight, part_status, is_rework, work_date, completed_at
            )
            VALUES (
              ${jobId}, ${stationCode}, ${partCategory}, ${partName},
              1, ${assignedUserId}, ${shareWeight}, ${partStatus}, ${isRework},
              ${workDate}::date,
              CASE WHEN ${partStatus} = 'completed' THEN NOW() ELSE NULL END
            )
            RETURNING id
          `;
          keptIds.add(Number(inserted.id));
        }
      }

      // ลบชิ้นส่วนที่ผู้ใช้กดลบออกจากหน้าจัดการรถ
      for (const ep of existingParts) {
        const epId = Number(ep.id);
        if (!keptIds.has(epId)) {
          await sql`DELETE FROM job_station_parts WHERE id = ${epId}`;
        }
      }

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "คำสั่งไม่ถูกต้อง" }, { status: 400 });
  } catch (err) {
    console.error("POST /api/jobs error:", err);
    return NextResponse.json({ error: "บันทึกข้อมูลรถไม่สำเร็จ" }, { status: 500 });
  }
}