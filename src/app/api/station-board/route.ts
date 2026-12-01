import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getBangkokDate } from "@/lib/helpers";
import { getSessionUser, isGlobalAdmin, isManagerOrHR } from "@/lib/auth";

async function syncJobProgressText(jobId: number) {
  const [counts] = await sql`
    SELECT
      COUNT(s.id) AS total_steps,
      COUNT(s.id) FILTER (WHERE s.step_status = 'done') AS done_steps
    FROM job_board_parts p
    LEFT JOIN part_station_steps s ON s.part_id = p.id
    WHERE p.repair_job_id = ${jobId}
  `;
  const total = Number(counts?.total_steps ?? 0);
  const done = Number(counts?.done_steps ?? 0);
  const progressText = total === 0 ? "รอเลือกสถานี" : `เสร็จ ${done}/${total} จุดสถานี`;

  await sql`
    UPDATE repair_jobs
    SET station_progress = ${progressText},
        updated_at = NOW()
    WHERE id = ${jobId}
  `;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบก่อน" }, { status: 401 });
    }

    const today = req.nextUrl.searchParams.get("date") || getBangkokDate();
    const globalView = isGlobalAdmin(user.role);
    const canManage = isManagerOrHR(user.role);

    const stations = await sql`
      SELECT id, station_code, station_name, sort_order
      FROM stations
      WHERE is_active = TRUE
      ORDER BY sort_order ASC, id ASC
    `;

    const technicians = globalView
      ? await sql`
          SELECT
            u.id, u.employee_code, u.full_name, u.department, u.role, u.branch_id,
            u.commission_per_part,
            a.status AS today_status
          FROM users u
          LEFT JOIN attendance a ON a.user_id = u.id AND a.work_date = ${today}::date
          WHERE u.is_active = TRUE
          ORDER BY u.id ASC
        `
      : await sql`
          SELECT
            u.id, u.employee_code, u.full_name, u.department, u.role, u.branch_id,
            u.commission_per_part,
            a.status AS today_status
          FROM users u
          LEFT JOIN attendance a ON a.user_id = u.id AND a.work_date = ${today}::date
          WHERE u.is_active = TRUE
            AND u.branch_id = ${user.branch_id}
          ORDER BY u.id ASC
        `;

    const jobs = globalView
      ? await sql`
          SELECT
            id, erp_job_id, job_no, branch_id, license_plate, customer_name,
            brand, model, color, check_in_date::text, target_date::text,
            station_progress, job_status, remarks
          FROM repair_jobs
          ORDER BY id DESC
          LIMIT 50
        `
      : await sql`
          SELECT
            id, erp_job_id, job_no, branch_id, license_plate, customer_name,
            brand, model, color, check_in_date::text, target_date::text,
            station_progress, job_status, remarks
          FROM repair_jobs
          WHERE branch_id = ${user.branch_id}
          ORDER BY id DESC
          LIMIT 50
        `;

    const parts = await sql`
      SELECT p.id, p.repair_job_id, p.part_category, p.part_name, p.qty
      FROM job_board_parts p
      JOIN repair_jobs j ON j.id = p.repair_job_id
      WHERE (${globalView} = TRUE OR j.branch_id = ${user.branch_id})
      ORDER BY p.id ASC
    `;

    const steps = await sql`
      SELECT
        s.id, s.part_id, s.station_id, st.station_code, st.station_name, st.sort_order,
        s.step_status, s.rework_count, s.note, s.completed_at::text, s.updated_at::text
      FROM part_station_steps s
      JOIN stations st ON st.id = s.station_id
      JOIN job_board_parts p ON p.id = s.part_id
      JOIN repair_jobs j ON j.id = p.repair_job_id
      WHERE (${globalView} = TRUE OR j.branch_id = ${user.branch_id})
      ORDER BY st.sort_order ASC, s.id ASC
    `;

    const assignees = await sql`
      SELECT
        pa.id, pa.part_station_step_id, pa.user_id, u.full_name, u.department,
        pa.share_percent
      FROM part_station_assignees pa
      JOIN users u ON u.id = pa.user_id
      JOIN part_station_steps s ON s.id = pa.part_station_step_id
      JOIN job_board_parts p ON p.id = s.part_id
      JOIN repair_jobs j ON j.id = p.repair_job_id
      WHERE (${globalView} = TRUE OR j.branch_id = ${user.branch_id})
      ORDER BY pa.id ASC
    `;

    // จัดกลุ่มข้อมูลให้ง่ายต่อการแสดงผลบนกระดาน
    const assigneesByStep = new Map<number, Array<{
      id: number;
      user_id: number;
      full_name: string;
      department: string;
      share_percent: number;
    }>>();

    for (const a of assignees) {
      const stepId = Number(a.part_station_step_id);
      const list = assigneesByStep.get(stepId) ?? [];
      list.push({
        id: Number(a.id),
        user_id: Number(a.user_id),
        full_name: String(a.full_name),
        department: String(a.department),
        share_percent: Number(a.share_percent),
      });
      assigneesByStep.set(stepId, list);
    }

    const stepsByPart = new Map<number, Array<{
      id: number;
      station_id: number;
      station_code: string;
      station_name: string;
      sort_order: number;
      step_status: string;
      rework_count: number;
      note: string | null;
      completed_at: string | null;
      assignees: Array<{
        id: number;
        user_id: number;
        full_name: string;
        department: string;
        share_percent: number;
      }>;
    }>>();

    for (const s of steps) {
      const partId = Number(s.part_id);
      const stepId = Number(s.id);
      const list = stepsByPart.get(partId) ?? [];
      list.push({
        id: stepId,
        station_id: Number(s.station_id),
        station_code: String(s.station_code),
        station_name: String(s.station_name),
        sort_order: Number(s.sort_order),
        step_status: String(s.step_status),
        rework_count: Number(s.rework_count ?? 0),
        note: s.note ? String(s.note) : null,
        completed_at: s.completed_at ? String(s.completed_at) : null,
        assignees: assigneesByStep.get(stepId) ?? [],
      });
      stepsByPart.set(partId, list);
    }

    const jobMap = new Map<number, {
      id: number;
      job_no: string;
      erp_job_id: string | null;
      license_plate: string;
    }>();
    for (const j of jobs) {
      jobMap.set(Number(j.id), {
        id: Number(j.id),
        job_no: String(j.job_no),
        erp_job_id: j.erp_job_id ? String(j.erp_job_id) : null,
        license_plate: String(j.license_plate),
      });
    }

    const partMap = new Map<number, {
      id: number;
      repair_job_id: number;
      part_name: string;
      qty: number;
    }>();

    const partsByJob = new Map<number, Array<{
      id: number;
      part_category: string;
      part_name: string;
      qty: number;
      steps: ReturnType<typeof stepsByPart.get>;
    }>>();

    for (const p of parts) {
      const partId = Number(p.id);
      const jobId = Number(p.repair_job_id);
      const qty = Number(p.qty ?? 1);
      partMap.set(partId, {
        id: partId,
        repair_job_id: jobId,
        part_name: String(p.part_name),
        qty,
      });
      const list = partsByJob.get(jobId) ?? [];
      list.push({
        id: partId,
        part_category: String(p.part_category),
        part_name: String(p.part_name),
        qty,
        steps: stepsByPart.get(partId) ?? [],
      });
      partsByJob.set(jobId, list);
    }

    const enrichedJobs = jobs.map((j) => ({
      id: Number(j.id),
      erp_job_id: j.erp_job_id ? String(j.erp_job_id) : null,
      job_no: String(j.job_no),
      license_plate: String(j.license_plate),
      customer_name: j.customer_name ? String(j.customer_name) : null,
      brand: j.brand ? String(j.brand) : null,
      model: j.model ? String(j.model) : null,
      color: j.color ? String(j.color) : null,
      check_in_date: j.check_in_date ? String(j.check_in_date) : null,
      target_date: j.target_date ? String(j.target_date) : null,
      station_progress: String(j.station_progress ?? "รอเลือกสถานี"),
      job_status: String(j.job_status ?? "กำลังซ่อม"),
      parts: partsByJob.get(Number(j.id)) ?? [],
    }));

    // ขั้นที่ 3: คำนวณยอดรวมผู้รับผิดชอบรายคน (แยกงานค้าง / งานเสร็จตามสัดส่วน / รายละเอียด)
    const summaryMap = new Map<number, {
      user_id: number;
      employee_code: string;
      full_name: string;
      department: string;
      today_status: string | null;
      commission_per_part: number;
      active_steps: number;
      completed_units: number;
      rework_count: number;
      details: Array<{
        step_id: number;
        license_plate: string;
        job_no: string;
        part_name: string;
        station_name: string;
        share_percent: number;
        weighted_units: number;
        step_status: string;
      }>;
    }>();

    for (const t of technicians) {
      summaryMap.set(Number(t.id), {
        user_id: Number(t.id),
        employee_code: String(t.employee_code),
        full_name: String(t.full_name),
        department: String(t.department),
        today_status: t.today_status ? String(t.today_status) : null,
        commission_per_part: Number(t.commission_per_part ?? 0),
        active_steps: 0,
        completed_units: 0,
        rework_count: 0,
        details: [],
      });
    }

    for (const s of steps) {
      const stepId = Number(s.id);
      const partInfo = partMap.get(Number(s.part_id));
      if (!partInfo) continue;
      const jobInfo = jobMap.get(partInfo.repair_job_id);
      if (!jobInfo) continue;

      const stepAssignees = assigneesByStep.get(stepId) ?? [];
      for (const a of stepAssignees) {
        const techSum = summaryMap.get(a.user_id);
        if (!techSum) continue;

        const weighted = Number(((partInfo.qty * a.share_percent) / 100).toFixed(2));
        const statusStr = String(s.step_status);

        if (statusStr === "done") {
          techSum.completed_units = Number((techSum.completed_units + weighted).toFixed(2));
        } else {
          techSum.active_steps += 1;
        }

        if (Number(s.rework_count ?? 0) > 0) {
          techSum.rework_count += Number(s.rework_count ?? 0);
        }

        techSum.details.push({
          step_id: stepId,
          license_plate: jobInfo.license_plate,
          job_no: jobInfo.erp_job_id || jobInfo.job_no,
          part_name: partInfo.part_name,
          station_name: String(s.station_name),
          share_percent: a.share_percent,
          weighted_units: weighted,
          step_status: statusStr,
        });
      }
    }

    const techSummary = Array.from(summaryMap.values())
      .map((item) => ({
        ...item,
        estimated_commission: Number((item.completed_units * item.commission_per_part).toFixed(2)),
      }))
      .sort((a, b) => b.completed_units - a.completed_units || b.active_steps - a.active_steps);

    return NextResponse.json({
      canManage,
      currentUser: user,
      stations: stations.map((st) => ({
        id: Number(st.id),
        station_code: String(st.station_code),
        station_name: String(st.station_name),
        sort_order: Number(st.sort_order),
      })),
      technicians: technicians.map((t) => ({
        id: Number(t.id),
        employee_code: String(t.employee_code),
        full_name: String(t.full_name),
        department: String(t.department),
        role: String(t.role),
        today_status: t.today_status ? String(t.today_status) : null,
      })),
      jobs: enrichedJobs,
      techSummary,
    });
  } catch (err) {
    console.error("GET /api/station-board error:", err);
    return NextResponse.json({ error: "โหลดข้อมูลกระดานสถานีไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบก่อน" }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body.action || "");
    const canManage = isManagerOrHR(user.role);
    const globalAccess = isGlobalAdmin(user.role);
    const scopeJob = async (jobId: number) => {
      const [job] = await sql`SELECT id FROM repair_jobs WHERE id = ${jobId}
        AND (${globalAccess} OR branch_id = ${user.branch_id})`;
      return Boolean(job);
    };
    const forbidden = () => NextResponse.json({ error: "ไม่มีสิทธิ์จัดการรายการนี้" }, { status: 403 });
    if (["upsert_job", "add_part", "set_part_stations"].includes(action) && !canManage) return forbidden();

    // 1) เปิดใบงานรถใหม่ หรืออัปเดตตาม erp_job_id โดยไม่ทับสถานี/ผู้รับผิดชอบเดิม
    if (action === "upsert_job") {
      const erpJobId = String(body.erp_job_id ?? "").trim() || null;
      const licensePlate = String(body.license_plate ?? "").trim();
      const customerName = String(body.customer_name ?? "").trim() || null;
      const brand = String(body.brand ?? "").trim() || null;
      const model = String(body.model ?? "").trim() || null;
      const color = String(body.color ?? "").trim() || null;
      const partsText = String(body.parts_csv ?? "").trim();

      if (!licensePlate) {
        return NextResponse.json({ error: "กรุณากรอกทะเบียนรถ" }, { status: 400 });
      }

      let jobId: number;
      let isDuplicateUpdated = false;

      if (erpJobId) {
        const existing = await sql`
          SELECT id FROM repair_jobs WHERE erp_job_id = ${erpJobId} LIMIT 1
        `;
        if (existing.length > 0) {
          jobId = Number(existing[0].id);
          if (!(await scopeJob(jobId))) return forbidden();
          isDuplicateUpdated = true;
          // อัปเดตเฉพาะข้อมูลอ้างอิงรถ ไม่เขียนทับสถานะซ่อม/สถานี/KPI
          await sql`
            UPDATE repair_jobs
            SET
              license_plate = ${licensePlate},
              customer_name = COALESCE(${customerName}, customer_name),
              brand = COALESCE(${brand}, brand),
              model = COALESCE(${model}, model),
              color = COALESCE(${color}, color),
              updated_at = NOW()
            WHERE id = ${jobId}
          `;
        } else {
          const [created] = await sql`
            INSERT INTO repair_jobs (
              erp_job_id, job_no, branch_id, license_plate, customer_name, brand, model, color
            )
            VALUES (
              ${erpJobId}, ${erpJobId}, ${user.branch_id}, ${licensePlate}, ${customerName}, ${brand}, ${model}, ${color}
            )
            RETURNING id
          `;
          jobId = Number(created.id);
        }
      } else {
        const generatedJobNo = `JOB-${Date.now().toString().slice(-6)}`;
        const [created] = await sql`
          INSERT INTO repair_jobs (
            job_no, branch_id, license_plate, customer_name, brand, model, color
          )
          VALUES (
            ${generatedJobNo}, ${user.branch_id}, ${licensePlate}, ${customerName}, ${brand}, ${model}, ${color}
          )
          RETURNING id
        `;
        jobId = Number(created.id);
      }

      if (partsText) {
        const partNames = partsText
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s !== "-");

        for (const pName of partNames) {
          await sql`
            INSERT INTO job_board_parts (repair_job_id, part_category, part_name, qty)
            VALUES (${jobId}, 'main', ${pName}, 1)
            ON CONFLICT (repair_job_id, part_category, part_name) DO NOTHING
          `;
        }
      }

      return NextResponse.json({
        ok: true,
        job_id: jobId,
        is_duplicate_updated: isDuplicateUpdated,
      });
    }

    // 2) เพิ่มชิ้นงานใหม่ในรถคันที่เลือก
    if (action === "add_part") {
      const jobId = Number(body.repair_job_id);
      if (!jobId || !(await scopeJob(jobId))) return forbidden();
      const partName = String(body.part_name ?? "").trim();
      const partCategory = body.part_category === "sub" ? "sub" : "main";

      if (!jobId || !partName) {
        return NextResponse.json({ error: "กรุณาระบุชื่อชิ้นงาน" }, { status: 400 });
      }

      const [part] = await sql`
        INSERT INTO job_board_parts (repair_job_id, part_category, part_name, qty)
        VALUES (${jobId}, ${partCategory}, ${partName}, 1)
        ON CONFLICT (repair_job_id, part_category, part_name) DO UPDATE SET
          part_name = EXCLUDED.part_name
        RETURNING *
      `;
      return NextResponse.json({ ok: true, part });
    }

    // 3) ขั้นที่ 1: กำหนดว่าชิ้นงานนี้ไปสถานีไหนบ้าง (รองรับคัดลอกไปทุกชิ้นในคันเดียวกัน)
    if (action === "set_part_stations") {
      const partId = Number(body.part_id);
      const stationIds: number[] = Array.isArray(body.station_ids)
        ? body.station_ids.map((id: unknown) => Number(id)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const copyToAll = Boolean(body.copy_to_all_parts);

      if (!partId) {
        return NextResponse.json({ error: "ไม่พบรหัสชิ้นงาน" }, { status: 400 });
      }

      const [basePart] = await sql`
        SELECT id, repair_job_id FROM job_board_parts WHERE id = ${partId} LIMIT 1
      `;
      if (!basePart) {
        return NextResponse.json({ error: "ไม่พบข้อมูลชิ้นงาน" }, { status: 404 });
      }

      const jobId = Number(basePart.repair_job_id);
      if (!(await scopeJob(jobId))) return forbidden();
      const targetParts = copyToAll
        ? await sql`SELECT id FROM job_board_parts WHERE repair_job_id = ${jobId}`
        : [{ id: partId }];

      const selectedSet = new Set<number>(stationIds);

      for (const tp of targetParts) {
        const tpId = Number(tp.id);
        const currentSteps = await sql`
          SELECT id, station_id, step_status FROM part_station_steps WHERE part_id = ${tpId}
        `;

        // ลบเฉพาะสถานีที่ถูกติ๊กออก และยังไม่เสร็จ (ป้องกันการลบยอด KPI ที่เสร็จแล้วโดยไม่ตั้งใจ)
        for (const cs of currentSteps) {
          const stId = Number(cs.station_id);
          if (!selectedSet.has(stId) && cs.step_status !== "done") {
            await sql`DELETE FROM part_station_steps WHERE id = ${cs.id}`;
          }
        }

        // เพิ่มสถานีที่เลือกใหม่
        for (const stId of stationIds) {
          await sql`
            INSERT INTO part_station_steps (part_id, station_id, step_status)
            VALUES (${tpId}, ${stId}, 'pending')
            ON CONFLICT (part_id, station_id) DO NOTHING
          `;
        }
      }

      await syncJobProgressText(jobId);
      return NextResponse.json({ ok: true });
    }

    // 4) ขั้นที่ 2: กำหนดผู้รับผิดชอบแต่ละสถานี (1 คน 100% หรือแบ่งหลายคนรวมไม่เกิน 100%)
    if (action === "set_step_assignees") {
      const stepId = Number(body.step_id);
      const rawAssignees: Array<{ user_id: number; share_percent: number }> = Array.isArray(body.assignees)
        ? body.assignees
        : [];

      if (!stepId) {
        return NextResponse.json({ error: "ไม่พบรหัสสถานีของชิ้นงาน" }, { status: 400 });
      }

      const [step] = await sql`
        SELECT s.step_status, p.repair_job_id, j.branch_id
        FROM part_station_steps s JOIN job_board_parts p ON p.id = s.part_id
        JOIN repair_jobs j ON j.id = p.repair_job_id WHERE s.id = ${stepId}
      `;
      if (!step || !(await scopeJob(Number(step.repair_job_id)))) return forbidden();
      if (step.step_status === "done") {
        return NextResponse.json({ error: "งานที่ปิดแล้วต้องส่งแก้ก่อนเปลี่ยนผู้รับผิดชอบ" }, { status: 409 });
      }
      const cleaned = rawAssignees
        .map((a) => ({
          user_id: Number(a.user_id),
          share_percent: Number(a.share_percent),
        }))
        .filter((a) => Number.isFinite(a.user_id) && a.user_id > 0 && Number.isFinite(a.share_percent) && a.share_percent > 0);

      const totalPercent = cleaned.reduce((acc, item) => acc + item.share_percent, 0);
      if (cleaned.length !== rawAssignees.length || totalPercent > 100 + 1e-9) {
        return NextResponse.json(
          { error: `สัดส่วนผู้รับผิดชอบรวมกัน (${totalPercent}%) ต้องไม่เกิน 100%` },
          { status: 400 }
        );
      }

      const uniqueUsers = new Set(cleaned.map((c) => c.user_id));
      if (uniqueUsers.size !== cleaned.length) {
        return NextResponse.json({ error: "เลือกชื่อช่างซ้ำในสถานีเดียวกันไม่ได้" }, { status: 400 });
      }

      // พนักงานทั่วไปรับงานเข้าชื่อตัวเองได้ แต่ถ้าแก้ชื่อคนอื่นต้องเป็น Manager/HR
      if (!canManage && cleaned.some((c) => c.user_id !== user.id)) {
        return NextResponse.json(
          { error: "ระดับพนักงานกดรับงานได้เฉพาะชื่อของตนเองเท่านั้น" },
          { status: 403 }
        );
      }

      const [existing] = await sql`
        SELECT COUNT(*)::int AS count FROM part_station_assignees WHERE part_station_step_id = ${stepId}
      `;
      if (!canManage && (Number(existing.count) > 0 || cleaned.length !== 1)) return forbidden();
      for (const item of cleaned) {
        const [tech] = await sql`SELECT id FROM users WHERE id = ${item.user_id}
          AND is_active = TRUE AND branch_id IS NOT DISTINCT FROM ${step.branch_id}::int`;
        if (!tech) return NextResponse.json({ error: "เลือกช่างที่อยู่สาขาของใบงาน" }, { status: 400 });
      }

      await sql.transaction([
        sql`SELECT id FROM part_station_steps WHERE id = ${stepId} FOR UPDATE`,
        sql`DELETE FROM part_station_assignees WHERE part_station_step_id = ${stepId}`,
        ...cleaned.map((item) => sql`
          INSERT INTO part_station_assignees (part_station_step_id, user_id, share_percent, assigned_by)
          VALUES (${stepId}, ${item.user_id}, ${item.share_percent}, ${user.id})
        `),
      ]);

      return NextResponse.json({ ok: true });
    }

    // 5) อัปเดตสถานะของชิ้นงานในสถานี (รอทำ / กำลังทำ / เสร็จสิ้น / ส่งแก้ Rework)
    if (action === "update_step_status") {
      const stepId = Number(body.step_id);
      const nextStatus = String(body.step_status) as "pending" | "in_progress" | "done" | "rework";

      if (!stepId || !["pending", "in_progress", "done", "rework"].includes(nextStatus)) {
        return NextResponse.json({ error: "ข้อมูลสถานะไม่ถูกต้อง" }, { status: 400 });
      }

      const [stepRow] = await sql`
        SELECT s.id, p.repair_job_id
        FROM part_station_steps s
        JOIN job_board_parts p ON p.id = s.part_id
        WHERE s.id = ${stepId}
        LIMIT 1
      `;
      if (!stepRow) {
        return NextResponse.json({ error: "ไม่พบรายการสถานี" }, { status: 404 });
      }

      if (!(await scopeJob(Number(stepRow.repair_job_id)))) return forbidden();
      const [assigned] = await sql`SELECT COUNT(*)::int AS count,
        COUNT(*) FILTER (WHERE user_id = ${user.id})::int AS mine
        FROM part_station_assignees WHERE part_station_step_id = ${stepId}`;
      if (!canManage && (Number(assigned.mine) === 0 || !["in_progress", "done"].includes(nextStatus))) return forbidden();
      if (nextStatus === "done" && Number(assigned.count) === 0) {
        return NextResponse.json({ error: "เลือกช่างผู้รับผิดชอบก่อนปิดงาน" }, { status: 400 });
      }

      await sql`
        UPDATE part_station_steps
        SET
          step_status = ${nextStatus},
          rework_count = CASE WHEN ${nextStatus} = 'rework' THEN rework_count + 1 ELSE rework_count END,
          completed_at = CASE WHEN ${nextStatus} = 'done' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
          updated_at = NOW()
        WHERE id = ${stepId}
      `;

      await syncJobProgressText(Number(stepRow.repair_job_id));
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "ไม่รู้จักคำสั่งที่ส่งมา" }, { status: 400 });
  } catch (err) {
    console.error("POST /api/station-board error:", err);
    return NextResponse.json({ error: "บันทึกข้อมูลกระดานสถานีไม่สำเร็จ" }, { status: 500 });
  }
}