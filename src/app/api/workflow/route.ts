import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";
const json = (body: unknown, status=200) => NextResponse.json(body,{status});
type Assignment={employee_id:number;share_percent:number};

async function canAccessBranch(userId:string,role:string,branchId:number){
  if(role==="OWNER"||role==="ADMIN") return true;
  const rows=await sql`
    SELECT EXISTS(
      SELECT 1 FROM repair_ops_user_accounts u WHERE u.id=${userId}::bigint AND u.branch_id=${branchId}
      UNION ALL SELECT 1 FROM repair_ops_user_branch_access WHERE user_id=${userId}::bigint AND branch_id=${branchId}
    ) AS allowed
  `;
  return Boolean(rows[0]?.allowed);
}
function validShares(input:unknown): Assignment[]|null {
  if(!Array.isArray(input)) return [];
  const rows=input.map((x:any)=>({employee_id:Number(x.employee_id),share_percent:Number(x.share_percent)}));
  if(rows.some(x=>!Number.isInteger(x.employee_id)||x.employee_id<=0||!Number.isFinite(x.share_percent)||x.share_percent<=0||x.share_percent>100)) return null;
  if(rows.length && Math.abs(rows.reduce((s,x)=>s+x.share_percent,0)-100)>0.01) return null;
  if(new Set(rows.map(x=>x.employee_id)).size!==rows.length) return null;
  return rows;
}
async function saveAssignments(taskId:number,userId:string,assignments:Assignment[]){
  await sql`DELETE FROM repair_ops_station_task_assignments WHERE station_task_id=${taskId}`;
  for(const a of assignments) await sql`
    INSERT INTO repair_ops_station_task_assignments(station_task_id,employee_id,share_percent,created_by)
    VALUES(${taskId},${a.employee_id},${a.share_percent},${userId}::bigint)
  `;
  await sql`
    UPDATE repair_ops_job_part_station_tasks SET assigned_employee_id=${assignments[0]?.employee_id??null}
    WHERE id=${taskId}
  `;
}
async function addEvent(taskId:number,eventType:string,userId:string,employeeId:number|null,note:string|null){
  await sql`INSERT INTO repair_ops_station_task_events(station_task_id,event_type,actor_user_id,employee_id,note)
    VALUES(${taskId},${eventType},${userId}::bigint,${employeeId},${note})`;
}

export async function GET(req:NextRequest){
  const session=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if(!session)return json({error:"กรุณาเข้าสู่ระบบ"},401);
  const branchId=req.nextUrl.searchParams.get("branch_id")?Number(req.nextUrl.searchParams.get("branch_id")):null;
  try{
    const branches=await sql`SELECT id,branch_code,branch_name FROM repair_ops_branches WHERE is_active=TRUE ORDER BY branch_name`;
    const stations=await sql`SELECT id,station_code,station_name,sort_order FROM repair_ops_stations WHERE is_active=TRUE ORDER BY sort_order`;
    const employees=await sql`
      SELECT e.id,e.employee_code,e.full_name,e.department,e.branch_id
      FROM employees e WHERE e.is_active=TRUE ORDER BY e.full_name
    `;
    const tasks=await sql`
      SELECT t.id,t.repair_job_id,t.job_part_item_id,t.branch_id,t.station_id,t.visit_no,t.status,t.entered_at::text,t.completed_at::text,t.note,
        j.job_no,j.license_plate,j.brand,j.model,j.target_date::text,j.job_status,
        p.part_name,p.part_category,p.qty,
        s.station_code,s.station_name,s.sort_order,b.branch_name,
        COALESCE((SELECT json_agg(json_build_object('employee_id',e.id,'name',e.full_name,'department',e.department,'share_percent',a.share_percent) ORDER BY e.full_name)
          FROM repair_ops_station_task_assignments a JOIN employees e ON e.id=a.employee_id WHERE a.station_task_id=t.id),'[]'::json) AS assignments
      FROM repair_ops_job_part_station_tasks t
      JOIN repair_jobs j ON j.id=t.repair_job_id
      JOIN job_part_items p ON p.id=t.job_part_item_id
      JOIN repair_ops_stations s ON s.id=t.station_id
      JOIN repair_ops_branches b ON b.id=t.branch_id
      WHERE (${branchId}::bigint IS NULL OR t.branch_id=${branchId})
        AND (${session.role==="OWNER"||session.role==="ADMIN"}
          OR t.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
          OR t.branch_id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
      ORDER BY s.sort_order,j.target_date NULLS LAST,j.job_no,p.part_name,t.entered_at
      LIMIT 500
    `;
    const jobRows=await sql`
      SELECT j.id,j.job_no,j.license_plate,j.brand,j.model,j.target_date::text,j.branch_id,b.branch_name,
        COALESCE(json_agg(json_build_object('id',p.id,'part_name',p.part_name,'part_category',p.part_category,'qty',p.qty)
          ORDER BY p.id) FILTER(WHERE p.id IS NOT NULL),'[]'::json) AS parts
      FROM repair_jobs j LEFT JOIN job_part_items p ON p.repair_job_id=j.id
      LEFT JOIN repair_ops_branches b ON b.id=j.branch_id
      WHERE j.job_status NOT ILIKE '%ส่งมอบ%'
        AND (${branchId}::bigint IS NULL OR j.branch_id=${branchId})
        AND (${session.role==="OWNER"||session.role==="ADMIN"}
          OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
          OR j.branch_id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint))
      GROUP BY j.id,b.branch_name ORDER BY j.target_date NULLS LAST,j.id DESC LIMIT 300
    `;
    const ids=tasks.map(t=>Number(t.id));
    const events=ids.length?await sql`
      SELECT ev.station_task_id,ev.event_type,ev.created_at::text,ev.note,e.full_name AS employee_name,u.display_name AS actor_name
      FROM repair_ops_station_task_events ev
      LEFT JOIN employees e ON e.id=ev.employee_id
      LEFT JOIN repair_ops_user_accounts u ON u.id=ev.actor_user_id
      WHERE ev.station_task_id=ANY(${ids}::bigint[]) ORDER BY ev.created_at DESC
    `: [];
    const grouped=new Map<number,any[]>();
    for(const e of events){const id=Number(e.station_task_id);grouped.set(id,[...(grouped.get(id)||[]),e]);}
    return json({branches,stations,employees,jobs:jobRows,tasks:tasks.map(t=>({...t,events:grouped.get(Number(t.id))||[]}))});
  }catch(error){console.error("GET /api/workflow failed",error);return json({error:"โหลดกระดานงานไม่สำเร็จ"},500);}
}

export async function POST(req:NextRequest){
  const session=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if(!session)return json({error:"กรุณาเข้าสู่ระบบ"},401);
  try{
    const body=await req.json();
    const action=String(body.action||"");
    const note=String(body.note||"").trim().slice(0,1000)||null;
    if(action==="create"){
      const partId=Number(body.job_part_item_id),stationId=Number(body.station_id),branchId=Number(body.branch_id);
      const assignments=validShares(body.assignments);
      if(!partId||!stationId||!branchId||assignments===null)return json({error:"ข้อมูลชิ้นงานหรือสัดส่วนผู้รับผิดชอบไม่ถูกต้อง (รวมกันต้องได้ 100%)"},400);
      if(!await canAccessBranch(session.userId,session.role,branchId))return json({error:"ไม่มีสิทธิ์เข้าถึงสาขานี้"},403);
      const [created]=await sql`
        INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,status,entered_at,note)
        SELECT j.id,p.id,${branchId},${stationId},'QUEUED',NOW(),${note}
        FROM job_part_items p JOIN repair_jobs j ON j.id=p.repair_job_id
        WHERE p.id=${partId} AND (j.branch_id=${branchId} OR j.branch_id IS NULL)
        RETURNING *
      `;
      if(!created)return json({error:"ไม่พบชิ้นงาน หรือชิ้นงานไม่อยู่ในสาขาที่เลือก"},404);
      if(assignments.length)await saveAssignments(Number(created.id),session.userId,assignments);
      await addEvent(Number(created.id),"ENTERED",session.userId,null,note);
      for(const a of assignments)await addEvent(Number(created.id),"ASSIGNED",session.userId,a.employee_id,"รับผิดชอบ "+a.share_percent+"%");
      return json({task:created},201);
    }
    if(action==="assign"){
      const taskId=Number(body.task_id),assignments=validShares(body.assignments);
      if(!taskId||assignments===null||!assignments.length)return json({error:"กำหนดผู้รับผิดชอบและสัดส่วนรวม 100%"},400);
      const [task]=await sql`SELECT id,branch_id FROM repair_ops_job_part_station_tasks WHERE id=${taskId}`;
      if(!task)return json({error:"ไม่พบรายการงาน"},404);
      if(!await canAccessBranch(session.userId,session.role,Number(task.branch_id)))return json({error:"ไม่มีสิทธิ์เข้าถึงสาขานี้"},403);
      await saveAssignments(taskId,session.userId,assignments);
      for(const a of assignments)await addEvent(taskId,"ASSIGNED",session.userId,a.employee_id,"แบ่งผลงาน "+a.share_percent+"%");
      return json({ok:true});
    }
    const taskId=Number(body.task_id);
    if(!taskId)return json({error:"ไม่พบรหัสงาน"},400);
    const [task]=await sql`
      SELECT t.id,t.branch_id,t.status,t.repair_job_id,t.job_part_item_id,t.station_id,t.visit_no,s.sort_order
      FROM repair_ops_job_part_station_tasks t JOIN repair_ops_stations s ON s.id=t.station_id WHERE t.id=${taskId}
    `;
    if(!task)return json({error:"ไม่พบรายการงาน"},404);
    if(!await canAccessBranch(session.userId,session.role,Number(task.branch_id)))return json({error:"ไม่มีสิทธิ์เข้าถึงสาขานี้"},403);
    if(action==="handoff"){
      if(!["OWNER","ADMIN","BRANCH_MANAGER"].includes(session.role))return json({error:"ให้หัวหน้างานเป็นผู้ส่งต่อสถานี"},403);
      if(task.status!=="DONE")return json({error:"ต้องปิดชิ้นงานให้เสร็จก่อนส่งต่อ"},409);
      const nextStation=Number(body.next_station_id);
      if(!nextStation)return json({error:"เลือกสถานีถัดไป หรือเลือกปิดงานชิ้นนี้"},400);
      const [created]=await sql`
        INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,assigned_employee_id,note)
        SELECT ${task.repair_job_id},${task.job_part_item_id},${task.branch_id},s.id,
          COALESCE((SELECT MAX(visit_no)+1 FROM repair_ops_job_part_station_tasks WHERE job_part_item_id=${task.job_part_item_id} AND station_id=s.id),1),
          'QUEUED',NULL,${note}
        FROM repair_ops_stations s WHERE s.id=${nextStation} AND s.is_active=TRUE AND s.sort_order>${task.sort_order}
        RETURNING *
      `;
      if(!created)return json({error:"สถานีที่เลือกไม่อยู่ถัดจากสถานีปัจจุบัน"},400);
      await addEvent(Number(created.id),"ENTERED",session.userId,null,note||"ส่งต่อจากสถานีก่อนหน้า");
      return json({next_task:created},201);
    }
    const states:Record<string,{status:string,event:string}> = {
      start:{status:"IN_PROGRESS",event:"STARTED"},complete:{status:"DONE",event:"COMPLETED"},
      block:{status:"BLOCKED",event:"BLOCKED"},resume:{status:"IN_PROGRESS",event:"RESUMED"},
      rework:{status:"REWORK",event:"REWORK"},skip:{status:"CANCELLED",event:"SKIPPED"}
    };
    const transition=states[action];
    if(!transition)return json({error:"ไม่รู้จักคำสั่งนี้"},400);
    if(action==="block"&&!note)return json({error:"ระบุสาเหตุที่งานติดขัด"},400);
    if(action==="skip"&&!note)return json({error:"ระบุเหตุผลที่ข้ามสถานี"},400);
    if(action==="complete"&&task.status==="DONE")return json({error:"ชิ้นงานนี้ปิดแล้ว"},409);
    const [updated]=await sql`
      UPDATE repair_ops_job_part_station_tasks SET status=${transition.status},
        completed_at=CASE WHEN ${transition.status}='DONE' THEN NOW() ELSE NULL END,
        note=COALESCE(${note},note)
      WHERE id=${taskId} AND branch_id=${task.branch_id} RETURNING *
    `;
    if(!updated)return json({error:"บันทึกสถานะไม่สำเร็จ"},409);
    const [actor]=await sql`SELECT employee_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint`;
    await addEvent(taskId,transition.event,session.userId,actor?.employee_id?Number(actor.employee_id):null,note);
    return json({task:updated});
  }catch(error){console.error("POST /api/workflow failed",error);return json({error:"บันทึกงานไม่สำเร็จ"},500);}
}
