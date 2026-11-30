import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
const wide = (role: string) => role === "OWNER" || role === "ADMIN";

async function canSeeBranch(userId: string, role: string, branchId: number) {
  if (wide(role)) return true;
  const rows = await sql`SELECT EXISTS(
    SELECT 1 FROM repair_ops_user_accounts WHERE id=${userId}::bigint AND branch_id=${branchId}
    UNION ALL
    SELECT 1 FROM repair_ops_user_branch_access WHERE user_id=${userId}::bigint AND branch_id=${branchId}
  ) AS allowed`;
  return Boolean(rows[0]?.allowed);
}

export async function GET(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return json({ error: "กรุณาเข้าสู่ระบบ" }, 401);
  const requestedBranch = req.nextUrl.searchParams.get("branch_id");
  const branchId = requestedBranch ? Number(requestedBranch) : null;
  if (requestedBranch && (!Number.isInteger(branchId) || Number(branchId) < 1)) return json({ error: "สาขาไม่ถูกต้อง" }, 400);
  try {
    const branches = await sql`SELECT b.id,b.branch_code,b.branch_name
      FROM repair_ops_branches b
      WHERE b.is_active=TRUE AND (
        ${wide(session.role)}
        OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
        OR b.id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint)
      ) ORDER BY b.branch_name`;
    if (branchId && !branches.some((b: any) => Number(b.id) === branchId)) return json({ error: "ไม่มีสิทธิ์เข้าถึงสาขานี้" }, 403);
    const selected = branchId || (branches.length === 1 ? Number(branches[0].id) : null);
    const stations = await sql`SELECT id,station_code,station_name,sort_order FROM repair_ops_stations
      WHERE is_active=TRUE AND station_code<>'DELIVERY' ORDER BY sort_order`;
    const employees = await sql`SELECT e.id,e.employee_code,e.full_name,e.department,e.branch_id
      FROM employees e WHERE e.is_active=TRUE
      AND (${selected}::bigint IS NULL OR e.branch_id=${selected} OR EXISTS(
        SELECT 1 FROM repair_ops_employee_branch_assignments a WHERE a.employee_id=e.id AND a.branch_id=${selected}
        AND a.valid_from<=CURRENT_DATE AND (a.valid_to IS NULL OR a.valid_to>=CURRENT_DATE)
      ))
      AND (
        ${wide(session.role)}
        OR e.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
        OR e.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint)
        OR EXISTS(SELECT 1 FROM repair_ops_employee_branch_assignments xa WHERE xa.employee_id=e.id
          AND xa.valid_from<=CURRENT_DATE AND (xa.valid_to IS NULL OR xa.valid_to>=CURRENT_DATE)
          AND (xa.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
            OR xa.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint)))
      ) ORDER BY e.full_name`;
    const jobs = selected ? await sql`SELECT j.id,j.job_no,j.license_plate,j.brand,j.model,j.check_in_date::text,
      j.target_date::text,j.completed_date::text,j.delivered_date::text,j.branch_id,b.branch_name
      FROM repair_jobs j JOIN repair_ops_branches b ON b.id=j.branch_id
      WHERE j.branch_id=${selected} AND j.delivered_date IS NULL
      ORDER BY j.target_date NULLS LAST,j.check_in_date,j.id DESC LIMIT 300` : [];
    const ids = jobs.map((j: any) => Number(j.id));
    const parts = ids.length ? await sql`SELECT p.id,p.repair_job_id,p.part_name,p.part_category,p.qty,p.part_status
      FROM job_part_items p WHERE p.repair_job_id=ANY(${ids}::int[]) ORDER BY p.repair_job_id,p.id` : [];
    const tasks = ids.length ? await sql`SELECT t.id,t.repair_job_id,t.job_part_item_id,t.branch_id,t.station_id,t.visit_no,t.status,
      t.entered_at::text,t.completed_at::text,t.note,p.part_name,s.station_name,s.station_code,
      COALESCE((SELECT json_agg(json_build_object('employee_id',e.id,'name',e.full_name,'share_percent',a.share_percent) ORDER BY e.full_name)
        FROM repair_ops_station_task_assignments a JOIN employees e ON e.id=a.employee_id WHERE a.station_task_id=t.id),'[]'::json) AS assignments
      FROM repair_ops_job_part_station_tasks t
      JOIN job_part_items p ON p.id=t.job_part_item_id
      JOIN repair_ops_stations s ON s.id=t.station_id
      WHERE t.repair_job_id=ANY(${ids}::int[]) AND s.station_code<>'DELIVERY'
      ORDER BY t.repair_job_id,t.job_part_item_id,s.sort_order,t.visit_no` : [];
    return json({ branches, stations, employees, jobs, parts, tasks, selectedBranchId: selected });
  } catch (error) {
    console.error("GET /api/production-work failed", error);
    return json({ error: "โหลดข้อมูลงานช่างไม่สำเร็จ" }, 500);
  }
}

export async function POST(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return json({ error: "กรุณาเข้าสู่ระบบ" }, 401);
  try {
    const body = await req.json();
    const action = String(body.action || "");
    const taskId = Number(body.task_id || 0);
    if (action === "assign") {
      if (!["OWNER", "ADMIN", "BRANCH_MANAGER"].includes(session.role)) return json({ error: "มีเฉพาะหัวหน้างานที่กำหนดผู้รับผิดชอบได้" }, 403);
      const jobId = Number(body.job_id), partId = Number(body.part_id), stationId = Number(body.station_id), employeeId = Number(body.employee_id);
      if (![jobId, partId, stationId, employeeId].every(Number.isInteger) || [jobId, partId, stationId, employeeId].some((n: number) => n < 1)) return json({ error: "กรุณาเลือกใบงาน ชิ้นส่วน ขั้นตอน และพนักงานให้ครบ" }, 400);
      const [job] = await sql`SELECT j.branch_id FROM repair_jobs j JOIN job_part_items p ON p.repair_job_id=j.id
        WHERE j.id=${jobId} AND p.id=${partId} AND j.delivered_date IS NULL`;
      if (!job || !await canSeeBranch(session.userId, session.role, Number(job.branch_id))) return json({ error: "ไม่พบใบงานในสาขาที่คุณดูแล" }, 404);
      const [station] = await sql`SELECT id FROM repair_ops_stations WHERE id=${stationId} AND is_active=TRUE AND station_code<>'DELIVERY'`;
      if (!station) return json({ error: "เลือกสถานีซ่อมที่ถูกต้อง" }, 400);
      const [staff] = await sql`SELECT e.id FROM employees e WHERE e.id=${employeeId} AND e.is_active=TRUE
        AND (e.branch_id=${job.branch_id} OR EXISTS(SELECT 1 FROM repair_ops_employee_branch_assignments a
          WHERE a.employee_id=e.id AND a.branch_id=${job.branch_id} AND a.valid_from<=CURRENT_DATE
          AND (a.valid_to IS NULL OR a.valid_to>=CURRENT_DATE)))`;
      if (!staff) return json({ error: "พนักงานต้องสังกัดหรือได้รับมอบหมายให้ช่วยสาขานี้" }, 400);
      const [current] = await sql`SELECT id,visit_no,status FROM repair_ops_job_part_station_tasks
        WHERE job_part_item_id=${partId} AND station_id=${stationId} ORDER BY visit_no DESC LIMIT 1`;
      let task = current;
      if (!task || task.status === "CANCELLED") {
        const visitNo = Number(task?.visit_no || 0) + 1;
        const [created] = await sql`INSERT INTO repair_ops_job_part_station_tasks
          (repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,assigned_employee_id,is_demo)
          VALUES(${jobId},${partId},${job.branch_id},${stationId},${visitNo},'QUEUED',${employeeId},FALSE) RETURNING id,visit_no,status`;
        task = created;
      } else {
        await sql`UPDATE repair_ops_job_part_station_tasks SET assigned_employee_id=${employeeId}
          WHERE id=${task.id}`;
      }
      await sql`DELETE FROM repair_ops_station_task_assignments WHERE station_task_id=${task.id}`;
      await sql`INSERT INTO repair_ops_station_task_assignments(station_task_id,employee_id,share_percent,created_by)
        VALUES(${task.id},${employeeId},100,${session.userId}::bigint)`;
      await sql`INSERT INTO repair_ops_station_task_events(station_task_id,event_type,actor_user_id,employee_id,note)
        VALUES(${task.id},'ASSIGNED',${session.userId}::bigint,${employeeId},'มอบหมายงานรายชิ้น 100%')`;
      return json({ ok: true, taskId: task.id });
    }
    if (!["start", "complete", "block", "resume"].includes(action) || !taskId) return json({ error: "คำสั่งงานไม่ถูกต้อง" }, 400);
    const [task] = await sql`SELECT t.id,t.branch_id,t.status FROM repair_ops_job_part_station_tasks t WHERE t.id=${taskId}`;
    if (!task || !await canSeeBranch(session.userId, session.role, Number(task.branch_id))) return json({ error: "ไม่พบงานในสาขาที่คุณเข้าถึงได้" }, 404);
    const [account] = await sql`SELECT employee_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint`;
    const technician = session.role === "TECHNICIAN";
    if (technician) {
      const [assigned] = await sql`SELECT 1 FROM repair_ops_station_task_assignments
        WHERE station_task_id=${taskId} AND employee_id=${Number(account?.employee_id || 0)}`;
      if (!assigned) return json({ error: "อัปเดตได้เฉพาะงานที่มอบหมายให้คุณ" }, 403);
    }
    const transitions: Record<string, { status: string; event: string }> = {
      start: { status: "IN_PROGRESS", event: "STARTED" },
      complete: { status: "DONE", event: "COMPLETED" },
      block: { status: "BLOCKED", event: "BLOCKED" },
      resume: { status: "IN_PROGRESS", event: "RESUMED" }
    };
    const next = transitions[action];
    const note = String(body.note || "").trim().slice(0, 1000) || null;
    if (action === "block" && !note) return json({ error: "ระบุเหตุผลที่งานติดขัดก่อนบันทึก" }, 400);
    if (action === "complete" && !["QUEUED", "IN_PROGRESS", "REWORK"].includes(String(task.status))) return json({ error: "สถานะงานนี้ปิดไม่ได้" }, 409);
    const [updated] = await sql`UPDATE repair_ops_job_part_station_tasks
      SET status=${next.status},completed_at=CASE WHEN ${next.status}='DONE' THEN NOW() ELSE NULL END,
      note=COALESCE(${note},note) WHERE id=${taskId} RETURNING id,status,completed_at::text`;
    await sql`INSERT INTO repair_ops_station_task_events(station_task_id,event_type,actor_user_id,employee_id,note)
      VALUES(${taskId},${next.event},${session.userId}::bigint,${Number(account?.employee_id || 0) || null},${note})`;
    return json({ task: updated });
  } catch (error) {
    console.error("POST /api/production-work failed", error);
    return json({ error: "บันทึกงานช่างไม่สำเร็จ" }, 500);
  }
}
