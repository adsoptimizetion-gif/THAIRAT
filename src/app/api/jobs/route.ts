import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";



export async function GET(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const allBranches = session.role === "OWNER" || session.role === "ADMIN";
  try {
    const jobs = await sql`
      SELECT
        r.id,
        r.job_no,
        r.seq_no,
        r.license_plate,
        r.brand,
        r.model,
        r.color,
        r.vin_or_engine_no,
        r.co_assignee_text,
        r.check_in_date::text,
        r.target_date::text,
        r.completed_date::text,
        r.delivered_date::text,
        r.station_progress,
        r.job_status,
        r.forward_department,
        r.remarks,
        COALESCE(SUM(p.qty) FILTER (WHERE p.part_category = 'main'), 0) AS main_parts_count,
        COALESCE(SUM(p.qty) FILTER (WHERE p.part_category = 'sub'), 0) AS sub_parts_count
      FROM repair_jobs r
      LEFT JOIN job_part_items p ON p.repair_job_id = r.id
      WHERE (${allBranches} OR r.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
        OR r.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
      GROUP BY r.id
      ORDER BY r.id DESC
    `;

    return NextResponse.json({
      jobs: jobs.map((j) => ({
        ...j,
        main_parts_count: Number(j.main_parts_count ?? 0),
        sub_parts_count: Number(j.sub_parts_count ?? 0),
      })),
    });
  } catch (err) {
    console.error("GET /api/jobs error:", err);
    return NextResponse.json({ error: "Failed to load repair jobs" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body.action === "auto_dispatch") {
      const workDate = body.work_date || new Date().toISOString().slice(0, 10);

      const availableTechs = await sql`
        SELECT
          e.id,
          e.full_name,
          e.department,
          COALESCE(active_load.cnt, 0) AS active_workload
        FROM employees e
        JOIN attendance a ON a.employee_id = e.id AND a.work_date = ${workDate}::date
        LEFT JOIN (
          SELECT assigned_tech_id, COUNT(*) AS cnt
          FROM job_part_items
          WHERE part_status IN ('pending', 'in_progress') AND assigned_tech_id IS NOT NULL
          GROUP BY assigned_tech_id
        ) active_load ON active_load.assigned_tech_id = e.id
        WHERE e.is_active = TRUE
          AND e.role = 'technician'
          AND a.status = 'present'
        ORDER BY active_load.cnt ASC NULLS FIRST, e.id ASC
      `;

      if (availableTechs.length === 0) {
        return NextResponse.json(
          { error: "ไม่พบช่างที่ลงสถานะ 'มาทำงาน' ในวันที่เลือก" },
          { status: 400 }
        );
      }

      const unassignedParts = await sql`
        SELECT id, repair_job_id, part_name
        FROM job_part_items
        WHERE assigned_tech_id IS NULL AND part_status != 'done'
        ORDER BY id ASC
      `;

      const loads = new Map<number, number>();
      for (const t of availableTechs) {
        loads.set(Number(t.id), Number(t.active_workload ?? 0));
      }

      let assignedCount = 0;
      for (const part of unassignedParts) {
        let chosenTech = availableTechs[0];
        let minLoad = loads.get(Number(chosenTech.id)) ?? 0;

        for (const t of availableTechs) {
          const currentLoad = loads.get(Number(t.id)) ?? 0;
          if (currentLoad < minLoad) {
            minLoad = currentLoad;
            chosenTech = t;
          }
        }

        const techId = Number(chosenTech.id);
        await sql`
          UPDATE job_part_items
          SET assigned_tech_id = ${techId},
              part_status = CASE WHEN part_status = 'pending' THEN 'in_progress' ELSE part_status END
          WHERE id = ${part.id}
        `;

        await sql`
          INSERT INTO job_part_assignments (job_part_item_id, employee_id, share_weight)
          VALUES (${part.id}, ${techId}, 1)
          ON CONFLICT (job_part_item_id, employee_id) DO UPDATE SET share_weight = 1
        `;

        loads.set(techId, minLoad + 1);
        assignedCount++;
      }

      return NextResponse.json({
        assignedCount,
        availableTechnicians: availableTechs.length,
      });
    }

    const {
      license_plate,
      brand,
      model,
      color,
      vin_or_engine_no,
      check_in_date,
      target_date,
      station_progress,
      job_status,
      forward_department,
      remarks,
      main_parts,
    } = body;

    if (!license_plate) {
      return NextResponse.json({ error: "กรุณาระบุทะเบียนรถ" }, { status: 400 });
    }

    const jobNo = `JOB-${Date.now().toString().slice(-6)}`;
    const [createdJob] = await sql`
      INSERT INTO repair_jobs (
        job_no, license_plate, brand, model, color, vin_or_engine_no,
        check_in_date, target_date, station_progress, job_status, forward_department, remarks
      )
      VALUES (
        ${jobNo},
        ${String(license_plate).trim()},
        ${brand || null},
        ${model || null},
        ${color || null},
        ${vin_or_engine_no || null},
        ${check_in_date || new Date().toISOString().slice(0, 10)}::date,
        ${target_date || null}::date,
        ${station_progress || "01.รับรถ"},
        ${job_status || "รอคิว"},
        ${forward_department || "ซ่อม"},
        ${remarks || null}
      )
      RETURNING *
    `;

    if (typeof main_parts === "string" && main_parts.trim()) {
      const names = main_parts
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s && s !== "-");
      for (const name of names) {
        await sql`
          INSERT INTO job_part_items (repair_job_id, part_category, part_name, qty, part_status)
          VALUES (${createdJob.id}, 'main', ${name}, 1, 'pending')
        `;
      }
    }

    return NextResponse.json({ job: createdJob });
  } catch (err) {
    console.error("POST /api/jobs error:", err);
    return NextResponse.json({ error: "Failed to process job request" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  try {
    const body = await req.json();
    const id = Number(body.id);
    if (!id) return NextResponse.json({ error: "Missing job id" }, { status: 400 });

    const [target] = await sql`SELECT branch_id FROM repair_jobs WHERE id=${id}`;
    if (!target) return NextResponse.json({ error: "ไม่พบใบงาน" }, { status: 404 });
    if (session.role !== "OWNER" && session.role !== "ADMIN") {
      const access = await sql`SELECT EXISTS(SELECT 1 FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint AND branch_id=${target.branch_id} UNION ALL SELECT 1 FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint AND branch_id=${target.branch_id}) AS allowed`;
      if (!access[0]?.allowed) return NextResponse.json({ error: "ไม่มีสิทธิ์เข้าถึงสาขานี้" }, { status: 403 });
    }
    const [updated] = await sql`
      UPDATE repair_jobs
      SET
        job_status = COALESCE(${body.job_status ?? null}, job_status),
        station_progress = COALESCE(${body.station_progress ?? null}, station_progress),
        completed_date = COALESCE(${body.completed_date ?? null}::date, completed_date),
        delivered_date = COALESCE(${body.delivered_date ?? null}::date, delivered_date),
        updated_at = NOW()
      WHERE id = ${id}
      RETURNING *
    `;

    return NextResponse.json({ job: updated });
  } catch (err) {
    console.error("PATCH /api/jobs error:", err);
    return NextResponse.json({ error: "Failed to update job" }, { status: 500 });
  }
}