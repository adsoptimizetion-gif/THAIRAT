import { NextRequest,NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken,SESSION_COOKIE } from "@/lib/session";
export const runtime="nodejs";
const json=(body:unknown,status=200)=>NextResponse.json(body,{status});
type A={employee_id:number;share_percent:number};
function shares(value:unknown):A[]|null{if(!Array.isArray(value))return [];const a=value.map((x:any)=>({employee_id:Number(x.employee_id),share_percent:Number(x.share_percent)}));if(a.some(x=>!Number.isInteger(x.employee_id)||x.employee_id<1||!Number.isFinite(x.share_percent)||x.share_percent<=0||x.share_percent>100))return null;if(a.length&&Math.abs(a.reduce((n,x)=>n+x.share_percent,0)-100)>0.01)return null;if(new Set(a.map(x=>x.employee_id)).size!==a.length)return null;return a;}
async function branchAccess(userId:string,role:string,branchId:number){if(role==="OWNER"||role==="ADMIN")return true;const r=await sql`SELECT EXISTS(SELECT 1 FROM repair_ops_user_accounts WHERE id=${userId}::bigint AND branch_id=${branchId} UNION ALL SELECT 1 FROM repair_ops_user_branch_access WHERE user_id=${userId}::bigint AND branch_id=${branchId}) AS ok`;return Boolean(r[0]?.ok);}
async function eventTask(id:number,type:string,userId:string,employeeId:number|null,note:string|null){await sql`INSERT INTO repair_ops_station_task_events(station_task_id,event_type,actor_user_id,employee_id,note) VALUES(${id},${type},${userId}::bigint,${employeeId},${note})`;}
async function eventCar(jobId:number,branch:number,from:number|null,to:number|null,type:string,userId:string,note:string|null){await sql`INSERT INTO repair_ops_vehicle_station_events(repair_job_id,branch_id,from_station_id,to_station_id,event_type,actor_user_id,note) VALUES(${jobId},${branch},${from},${to},${type},${userId}::bigint,${note})`;}
async function setAssignments(id:number,userId:string,list:A[]){await sql`DELETE FROM repair_ops_station_task_assignments WHERE station_task_id=${id}`;for(const a of list)await sql`INSERT INTO repair_ops_station_task_assignments(station_task_id,employee_id,share_percent,created_by) VALUES(${id},${a.employee_id},${a.share_percent},${userId}::bigint)`;await sql`UPDATE repair_ops_job_part_station_tasks SET assigned_employee_id=${list[0]?.employee_id??null} WHERE id=${id}`;}
async function validStaff(list:A[],branch:number){if(!list.length)return true;const ids=list.map(x=>x.employee_id);const r=await sql`SELECT COUNT(DISTINCT e.id) AS n FROM employees e WHERE e.id=ANY(${ids}::int[]) AND (e.branch_id=${branch} OR EXISTS(SELECT 1 FROM repair_ops_employee_branch_assignments a WHERE a.employee_id=e.id AND a.branch_id=${branch} AND a.valid_from<=CURRENT_DATE AND (a.valid_to IS NULL OR a.valid_to>=CURRENT_DATE)))`;return Number(r[0]?.n||0)===ids.length;}

export async function GET(req:NextRequest){
 const s=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);if(!s)return json({error:"กรุณาเข้าสู่ระบบ"},401);
 const bid=req.nextUrl.searchParams.get("branch_id")?Number(req.nextUrl.searchParams.get("branch_id")):null;const wide=s.role==="OWNER"||s.role==="ADMIN";
 try{
  const branches=await sql`SELECT b.id,b.branch_code,b.branch_name FROM repair_ops_branches b WHERE b.is_active=TRUE AND (${wide} OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR b.id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint)) ORDER BY b.branch_name`;
  const stations=await sql`SELECT id,station_code,station_name,sort_order FROM repair_ops_stations WHERE is_active=TRUE ORDER BY sort_order`;
  const employees=await sql`SELECT e.id,e.employee_code,e.full_name,e.department,e.branch_id FROM employees e WHERE e.is_active=TRUE AND (${bid}::bigint IS NULL OR e.branch_id=${bid} OR EXISTS(SELECT 1 FROM repair_ops_employee_branch_assignments a WHERE a.employee_id=e.id AND a.branch_id=${bid} AND a.valid_from<=CURRENT_DATE AND (a.valid_to IS NULL OR a.valid_to>=CURRENT_DATE))) AND (${wide} OR e.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR e.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint) OR EXISTS(SELECT 1 FROM repair_ops_employee_branch_assignments xa WHERE xa.employee_id=e.id AND xa.valid_from<=CURRENT_DATE AND (xa.valid_to IS NULL OR xa.valid_to>=CURRENT_DATE) AND (xa.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR xa.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint)))) ORDER BY e.full_name`;
  const jobs=await sql`
   SELECT j.id,j.job_no,j.license_plate,j.brand,j.model,j.target_date::text,j.branch_id,b.branch_name,f.current_station_id,f.status AS vehicle_status,f.note AS vehicle_note,f.entered_at::text,s.station_name AS current_station,s.sort_order AS current_sort_order,
    COALESCE((SELECT json_agg(json_build_object('id',p.id,'part_name',p.part_name,'part_category',p.part_category,'qty',p.qty) ORDER BY p.id) FROM job_part_items p WHERE p.repair_job_id=j.id),'[]'::json) AS parts
   FROM repair_ops_job_station_progress f JOIN repair_jobs j ON j.id=f.repair_job_id JOIN repair_ops_branches b ON b.id=f.branch_id JOIN repair_ops_stations s ON s.id=f.current_station_id
   WHERE f.status<>'DELIVERED' AND (${bid}::bigint IS NULL OR f.branch_id=${bid})
    AND (${wide} OR f.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR f.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint))
   ORDER BY s.sort_order,j.target_date NULLS LAST,j.id LIMIT 400
  `;
  const unstarted=await sql`
   SELECT j.id,j.job_no,j.license_plate,j.brand,j.model,j.target_date::text,j.branch_id,b.branch_name,COALESCE((SELECT json_agg(json_build_object('id',p.id,'part_name',p.part_name,'part_category',p.part_category,'qty',p.qty) ORDER BY p.id) FROM job_part_items p WHERE p.repair_job_id=j.id),'[]'::json) AS parts
   FROM repair_jobs j LEFT JOIN repair_ops_branches b ON b.id=j.branch_id
   WHERE j.delivered_date IS NULL AND NOT EXISTS(SELECT 1 FROM repair_ops_job_station_progress f WHERE f.repair_job_id=j.id)
    AND (${bid}::bigint IS NULL OR j.branch_id=${bid} OR (j.branch_id IS NULL AND ${wide}))
    AND (${wide} OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR j.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint))
   ORDER BY j.target_date NULLS LAST,j.id DESC LIMIT 300
  `;
  const delivered=await sql`SELECT j.id,j.job_no,j.license_plate,j.brand,j.model,j.delivered_date::text,j.branch_id,b.branch_name FROM repair_jobs j JOIN repair_ops_branches b ON b.id=j.branch_id WHERE j.delivered_date>=CURRENT_DATE-INTERVAL '30 days' AND (${bid}::bigint IS NULL OR j.branch_id=${bid}) AND (${wide} OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR j.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint)) ORDER BY j.delivered_date DESC,j.id DESC LIMIT 100`;
  const ids=jobs.map(x=>Number(x.id));
  const plannedRoutes=ids.length?await sql`
   SELECT r.repair_job_id,r.job_part_item_id,r.station_id,r.route_order,r.status,r.skip_reason,p.part_name,p.qty,j.license_plate,j.job_no,s.station_name,s.sort_order
   FROM repair_ops_part_station_routes r JOIN repair_jobs j ON j.id=r.repair_job_id JOIN job_part_items p ON p.id=r.job_part_item_id JOIN repair_ops_stations s ON s.id=r.station_id JOIN repair_ops_job_station_progress f ON f.repair_job_id=r.repair_job_id
   WHERE r.repair_job_id=ANY(${ids}::int[]) AND r.status IN('PLANNED','ACTIVE','SKIPPED') AND r.station_id<>f.current_station_id ORDER BY s.sort_order,j.target_date NULLS LAST,j.id,p.id
  `: [];
  const tasks=ids.length?await sql`
   SELECT t.id,t.repair_job_id,t.job_part_item_id,t.branch_id,t.station_id,t.visit_no,t.status,t.entered_at::text,t.completed_at::text,t.note,p.part_name,p.part_category,p.qty,s.station_name,s.sort_order,
    COALESCE((SELECT json_agg(json_build_object('employee_id',e.id,'name',e.full_name,'department',e.department,'share_percent',a.share_percent) ORDER BY e.full_name) FROM repair_ops_station_task_assignments a JOIN employees e ON e.id=a.employee_id WHERE a.station_task_id=t.id),'[]'::json) AS assignments
   FROM repair_ops_job_part_station_tasks t JOIN repair_ops_job_station_progress f ON f.repair_job_id=t.repair_job_id AND f.current_station_id=t.station_id AND f.status<>'DELIVERED' JOIN job_part_items p ON p.id=t.job_part_item_id JOIN repair_ops_stations s ON s.id=t.station_id
   WHERE t.repair_job_id=ANY(${ids}::int[]) ORDER BY t.repair_job_id,p.id,t.id
  `: [];
  const taskIds=tasks.map(x=>Number(x.id));
  const taskEvents=taskIds.length?await sql`SELECT e.station_task_id,e.event_type,e.created_at::text,e.note,u.display_name AS actor_name,emp.full_name AS employee_name FROM repair_ops_station_task_events e LEFT JOIN repair_ops_user_accounts u ON u.id=e.actor_user_id LEFT JOIN employees emp ON emp.id=e.employee_id WHERE e.station_task_id=ANY(${taskIds}::bigint[]) ORDER BY e.created_at DESC`: [];
  const carEvents=ids.length?await sql`SELECT e.repair_job_id,e.event_type,e.created_at::text,e.note,u.display_name AS actor_name,fs.station_name AS from_station,ts.station_name AS to_station FROM repair_ops_vehicle_station_events e LEFT JOIN repair_ops_user_accounts u ON u.id=e.actor_user_id LEFT JOIN repair_ops_stations fs ON fs.id=e.from_station_id LEFT JOIN repair_ops_stations ts ON ts.id=e.to_station_id WHERE e.repair_job_id=ANY(${ids}::int[]) ORDER BY e.created_at DESC`: [];
  return json({branches,stations,employees,jobs,unstarted,delivered,plannedRoutes,tasks:tasks.map(t=>({...t,events:taskEvents.filter(e=>Number(e.station_task_id)===Number(t.id))})),vehicleEvents:carEvents});
 }catch(e){console.error("GET workflow failed",e);return json({error:"โหลดกระดานงานไม่สำเร็จ"},500);}
}

export async function POST(req:NextRequest){
 const s=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);if(!s)return json({error:"กรุณาเข้าสู่ระบบ"},401);
 try{
  const body=await req.json(),action=String(body.action||""),note=String(body.note||"").trim().slice(0,1000)||null;
  if(action==='plan_route'){
   if(!['OWNER','ADMIN','BRANCH_MANAGER'].includes(s.role))return json({error:'กำหนดเส้นทางได้เฉพาะหัวหน้างาน'},403);
   const jobId=Number(body.job_id),routes=Array.isArray(body.routes)?body.routes:[];if(!jobId||!routes.length)return json({error:'ข้อมูลเส้นทางไม่ครบ'},400);
   const [flow]=await sql`SELECT f.branch_id,f.current_station_id,s.sort_order FROM repair_ops_job_station_progress f JOIN repair_ops_stations s ON s.id=f.current_station_id WHERE f.repair_job_id=${jobId}`;
   if(!flow)return json({error:'เปิดรถบนสายพานก่อนกำหนดเส้นทาง'},409);if(!await branchAccess(s.userId,s.role,Number(flow.branch_id)))return json({error:'ไม่มีสิทธิ์ในสาขานี้'},403);
   const future=await sql`SELECT id,sort_order FROM repair_ops_stations WHERE is_active=TRUE AND sort_order>${flow.sort_order} AND station_code<>'DELIVERY' ORDER BY sort_order`;
   const futureIds=future.map((x:any)=>Number(x.id)),parts=await sql`SELECT id FROM job_part_items WHERE repair_job_id=${jobId} ORDER BY id`;
   if(routes.length!==parts.length||new Set(routes.map((x:any)=>Number(x.job_part_item_id))).size!==parts.length||parts.some((p:any)=>!routes.some((x:any)=>Number(x.job_part_item_id)===Number(p.id))))return json({error:'ต้องกำหนดเส้นทางให้ครบทุกชิ้น'},400);
   for(const row of routes){const chosen=Array.isArray(row.station_ids)?row.station_ids.map(Number):[],skipped=Array.isArray(row.skipped_station_ids)?row.skipped_station_ids.map(Number):[];if(new Set([...chosen,...skipped]).size!==futureIds.length||futureIds.some((id:number)=>!chosen.includes(id)&&!skipped.includes(id))||chosen.some((id:number)=>!futureIds.includes(id))||skipped.some((id:number)=>!futureIds.includes(id)))return json({error:'เลือกสถานีหรือระบุข้ามให้ครบทุกสถานีถัดไป'},400);if(skipped.length&&!String(row.skip_reason||'').trim())return json({error:'ระบุเหตุผลสำหรับสถานีที่ข้าม'},400);}
   const [locked]=await sql`SELECT EXISTS(SELECT 1 FROM repair_ops_part_station_routes WHERE repair_job_id=${jobId} AND status IN('ACTIVE','DONE')) AS locked`;if(locked?.locked)return json({error:'เส้นทางเริ่มทำแล้ว จึงแก้สถานีที่ผ่านมาไม่ได้'},409);
   await sql`DELETE FROM repair_ops_part_station_routes WHERE repair_job_id=${jobId} AND status IN('PLANNED','SKIPPED')`;
   for(const row of routes){const partId=Number(row.job_part_item_id),chosen=(row.station_ids||[]).map(Number),skipped=(row.skipped_station_ids||[]).map(Number),reason=String(row.skip_reason||'').trim().slice(0,500)||null;for(const stationId of futureIds){const order=future.findIndex((x:any)=>Number(x.id)===stationId)+1,isSkipped=skipped.includes(stationId);await sql`INSERT INTO repair_ops_part_station_routes(repair_job_id,job_part_item_id,branch_id,station_id,route_order,status,skip_reason,planned_by,is_demo) SELECT ${jobId},p.id,${flow.branch_id},${stationId},${order},${isSkipped?'SKIPPED':'PLANNED'},${isSkipped?reason:null},${s.userId}::bigint,j.is_demo FROM job_part_items p JOIN repair_jobs j ON j.id=p.repair_job_id WHERE p.id=${partId} AND p.repair_job_id=${jobId}`;}}
   await eventCar(jobId,Number(flow.branch_id),Number(flow.current_station_id),Number(flow.current_station_id),'ROUTE_PLANNED',s.userId,note||'วางแผนเส้นทางชิ้นงาน');return json({ok:true});
  }
  if(action==="create"){
   const jobId=Number(body.job_id),partId=Number(body.job_part_item_id),stationId=Number(body.station_id),branch=Number(body.branch_id),list=shares(body.assignments);
   if(!jobId||!partId||!stationId||!branch||list===null)return json({error:"ข้อมูลใบงาน/ชิ้นงานไม่ครบ หรือสัดส่วนผิด"},400);
   if(!await branchAccess(s.userId,s.role,branch))return json({error:"ไม่มีสิทธิ์ในสาขานี้"},403);
   const [job]=await sql`SELECT id,branch_id FROM repair_jobs WHERE id=${jobId}`;if(!job)return json({error:"ไม่พบใบงาน"},404);if(job.branch_id&&Number(job.branch_id)!==branch)return json({error:"ใบงานอยู่คนละสาขา"},409);
   const [flow]=await sql`SELECT current_station_id,branch_id FROM repair_ops_job_station_progress WHERE repair_job_id=${jobId}`;
   if(flow&&(Number(flow.current_station_id)!==stationId||Number(flow.branch_id)!==branch))return json({error:"เพิ่มชิ้นงานได้ที่สถานีปัจจุบันของรถเท่านั้น"},409);
   if(!await validStaff(list,branch))return json({error:"ช่างต้องอยู่หรือได้รับมอบหมายช่วยงานที่สาขานี้"},400);
   if(!flow){
    await sql`INSERT INTO repair_ops_job_station_progress(repair_job_id,branch_id,current_station_id,status,entered_at,updated_by) VALUES(${jobId},${branch},${stationId},'IN_PROGRESS',NOW(),${s.userId}::bigint)`;
    await sql`UPDATE repair_jobs SET branch_id=${branch},station_progress=(SELECT station_name FROM repair_ops_stations WHERE id=${stationId}) WHERE id=${jobId} AND branch_id IS NULL`;
    await eventCar(jobId,branch,null,stationId,"ENTERED",s.userId,note||"เริ่มติดตามรถบนสายพาน");
    await sql`
     INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,entered_at,is_demo)
     SELECT ${jobId},p.id,${branch},${stationId},COALESCE((SELECT MAX(t.visit_no)+1 FROM repair_ops_job_part_station_tasks t WHERE t.job_part_item_id=p.id AND t.station_id=${stationId}),1),'QUEUED',NOW(),j.is_demo
     FROM job_part_items p JOIN repair_jobs j ON j.id=p.repair_job_id WHERE p.repair_job_id=${jobId}
    `;
   }
   let [task]=await sql`SELECT * FROM repair_ops_job_part_station_tasks WHERE repair_job_id=${jobId} AND job_part_item_id=${partId} AND station_id=${stationId} AND status IN('QUEUED','IN_PROGRESS','BLOCKED','REWORK') ORDER BY visit_no DESC LIMIT 1`;
   if(!task){[task]=await sql`INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,entered_at,note,is_demo) SELECT ${jobId},p.id,${branch},${stationId},COALESCE((SELECT MAX(x.visit_no)+1 FROM repair_ops_job_part_station_tasks x WHERE x.job_part_item_id=p.id AND x.station_id=${stationId}),1),'QUEUED',NOW(),${note},j.is_demo FROM job_part_items p JOIN repair_jobs j ON j.id=p.repair_job_id WHERE p.id=${partId} AND p.repair_job_id=${jobId} RETURNING *`;}
   if(!task)return json({error:"ไม่พบชิ้นส่วนในใบงานนี้"},404);
   if(list.length)await setAssignments(Number(task.id),s.userId,list);
   await eventTask(Number(task.id),"ENTERED",s.userId,null,note);
   return json({task},201);
  }
  if(action==="handoff"){
   if(!["OWNER","ADMIN","BRANCH_MANAGER"].includes(s.role))return json({error:"ส่งต่อรถได้เฉพาะหัวหน้างาน"},403);
   const jobId=Number(body.job_id),next=Number(body.next_station_id);if(!jobId||!next)return json({error:"เลือกสถานีถัดไป"},400);
   const [f]=await sql`SELECT repair_job_id,branch_id,current_station_id,status FROM repair_ops_job_station_progress WHERE repair_job_id=${jobId}`;if(!f)return json({error:"รถยังไม่อยู่บนกระดาน"},404);if(!await branchAccess(s.userId,s.role,Number(f.branch_id)))return json({error:"ไม่มีสิทธิ์ในสาขานี้"},403);if(f.status!=="IN_PROGRESS")return json({error:"รถพักซ่อมอยู่ ให้ทำงานต่อก่อน"},409);
   const [n]=await sql`SELECT id,station_code,station_name,sort_order FROM repair_ops_stations WHERE id=${next} AND is_active=TRUE`;const [c]=await sql`SELECT sort_order FROM repair_ops_stations WHERE id=${f.current_station_id}`;if(!n||Number(n.sort_order)<=Number(c.sort_order))return json({error:"เลือกสถานีถัดไปตามลำดับสายพาน"},400);
   if(Number(n.sort_order)>Number(c.sort_order)+1){if(!note)return json({error:"ระบุเหตุผลที่ข้ามสถานีระหว่างทาง"},400);await sql`UPDATE repair_ops_part_station_routes r SET status='SKIPPED',skip_reason=${note},updated_at=NOW() FROM repair_ops_stations s WHERE r.station_id=s.id AND r.repair_job_id=${jobId} AND r.status='PLANNED' AND s.sort_order>${c.sort_order} AND s.sort_order<${n.sort_order}`;}
   const [count]=await sql`SELECT COUNT(*) FILTER(WHERE status NOT IN('DONE','CANCELLED')) AS open FROM repair_ops_job_part_station_tasks WHERE repair_job_id=${jobId} AND station_id=${f.current_station_id}`;
   const [openRoutes]=await sql`SELECT COUNT(*) AS n FROM repair_ops_part_station_routes WHERE repair_job_id=${jobId} AND station_id=${f.current_station_id} AND status IN('PLANNED','ACTIVE')`;
   if(Number(count.open)>0||Number(openRoutes.n)>0)return json({error:"ต้องทำหรือระบุข้ามชิ้นงานในสถานีนี้ก่อนเลื่อนรถ"},409);
   await sql`UPDATE repair_ops_job_station_progress SET current_station_id=${next},entered_at=NOW(),note=NULL,updated_by=${s.userId}::bigint,updated_at=NOW() WHERE repair_job_id=${jobId}`;
   await sql`UPDATE repair_jobs SET station_progress=${n.station_name},completed_date=CASE WHEN ${n.station_code}='DELIVERY' THEN COALESCE(completed_date,CURRENT_DATE) ELSE completed_date END,job_status=CASE WHEN ${n.station_code}='DELIVERY' THEN 'ซ่อมเสร็จ รอส่งมอบ' ELSE job_status END,updated_at=NOW() WHERE id=${jobId}`;
   await eventCar(jobId,Number(f.branch_id),Number(f.current_station_id),next,"HANDOFF",s.userId,note);
   if(n.station_name!=="ส่งมอบ"){
    const [planned]=await sql`SELECT COUNT(*) AS n FROM repair_ops_part_station_routes WHERE repair_job_id=${jobId}`;
    if(Number(planned.n)>0){
     await sql`UPDATE repair_ops_part_station_routes SET status='ACTIVE',updated_at=NOW() WHERE repair_job_id=${jobId} AND station_id=${next} AND status='PLANNED'`;
     await sql`INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,entered_at,is_demo) SELECT ${jobId},r.job_part_item_id,${f.branch_id},${next},COALESCE((SELECT MAX(x.visit_no)+1 FROM repair_ops_job_part_station_tasks x WHERE x.job_part_item_id=r.job_part_item_id AND x.station_id=${next}),1),'QUEUED',NOW(),r.is_demo FROM repair_ops_part_station_routes r WHERE r.repair_job_id=${jobId} AND r.station_id=${next} AND r.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM repair_ops_job_part_station_tasks x WHERE x.job_part_item_id=r.job_part_item_id AND x.station_id=${next} AND x.status IN('QUEUED','IN_PROGRESS','BLOCKED','REWORK'))`;
    }else await sql`INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,entered_at,is_demo) SELECT ${jobId},p.id,${f.branch_id},${next},COALESCE((SELECT MAX(x.visit_no)+1 FROM repair_ops_job_part_station_tasks x WHERE x.job_part_item_id=p.id AND x.station_id=${next}),1),'QUEUED',NOW(),j.is_demo FROM job_part_items p JOIN repair_jobs j ON j.id=p.repair_job_id WHERE p.repair_job_id=${jobId} AND NOT EXISTS(SELECT 1 FROM repair_ops_job_part_station_tasks x WHERE x.job_part_item_id=p.id AND x.station_id=${next} AND x.status IN('QUEUED','IN_PROGRESS','BLOCKED','REWORK'))`;
   }
   return json({ok:true});
  }
  if(["hold_car","resume_car","deliver"].includes(action)){
   if(!["OWNER","ADMIN","BRANCH_MANAGER"].includes(s.role))return json({error:"รายการนี้ทำได้เฉพาะหัวหน้างาน"},403);
   const jobId=Number(body.job_id);const [f]=await sql`SELECT f.repair_job_id,f.branch_id,f.current_station_id,f.status,s.station_code FROM repair_ops_job_station_progress f JOIN repair_ops_stations s ON s.id=f.current_station_id WHERE f.repair_job_id=${jobId}`;if(!f)return json({error:"ไม่พบรถบนกระดาน"},404);if(!await branchAccess(s.userId,s.role,Number(f.branch_id)))return json({error:"ไม่มีสิทธิ์ในสาขานี้"},403);
   if(action==="hold_car"){if(!note)return json({error:"ระบุเหตุผลที่พักซ่อม"},400);await sql`UPDATE repair_ops_job_station_progress SET status='BLOCKED',note=${note},updated_by=${s.userId}::bigint,updated_at=NOW() WHERE repair_job_id=${jobId}`;await eventCar(jobId,Number(f.branch_id),Number(f.current_station_id),Number(f.current_station_id),"BLOCKED",s.userId,note);}
   else if(action==="resume_car"){await sql`UPDATE repair_ops_job_station_progress SET status='IN_PROGRESS',note=NULL,updated_by=${s.userId}::bigint,updated_at=NOW() WHERE repair_job_id=${jobId}`;await eventCar(jobId,Number(f.branch_id),Number(f.current_station_id),Number(f.current_station_id),"RESUMED",s.userId,note);}
   else{if(f.station_code!=="DELIVERY")return json({error:"เลื่อนรถไปสถานีส่งมอบก่อน"},409);const deliveryDate=String(body.delivered_date||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)||Number.isNaN(Date.parse(deliveryDate))||new Date(deliveryDate+'T00:00:00.000Z').toISOString().slice(0,10)!==deliveryDate)return json({error:"กรุณาระบุวันที่ส่งมอบจริง"},400);const [o]=await sql`SELECT COUNT(*) AS n FROM repair_ops_job_part_station_tasks WHERE repair_job_id=${jobId} AND station_id=${f.current_station_id} AND status NOT IN('DONE','CANCELLED')`;if(Number(o.n)>0)return json({error:"ยังมีชิ้นงานที่ไม่เสร็จ"},409);await sql`UPDATE repair_ops_job_station_progress SET status='DELIVERED',updated_by=${s.userId}::bigint,updated_at=NOW() WHERE repair_job_id=${jobId}`;await sql`UPDATE repair_jobs SET delivered_date=${deliveryDate}::date,job_status='DELIVERED',station_progress='ส่งมอบแล้ว',updated_at=NOW() WHERE id=${jobId}`;await eventCar(jobId,Number(f.branch_id),Number(f.current_station_id),null,"DELIVERED",s.userId,note);}
   return json({ok:true});
  }
  const taskId=Number(body.task_id);if(!taskId)return json({error:"รหัสชิ้นงานไม่ถูกต้อง"},400);
  const [t]=await sql`SELECT t.id,t.branch_id,t.status,t.repair_job_id,t.job_part_item_id,t.station_id,f.status AS vehicle_status FROM repair_ops_job_part_station_tasks t JOIN repair_ops_job_station_progress f ON f.repair_job_id=t.repair_job_id AND f.current_station_id=t.station_id WHERE t.id=${taskId} AND f.status<>'DELIVERED'`;if(!t)return json({error:"ชิ้นงานไม่ได้อยู่สถานีปัจจุบัน"},404);if(!await branchAccess(s.userId,s.role,Number(t.branch_id)))return json({error:"ไม่มีสิทธิ์ในสาขานี้"},403);
  const list=shares(body.assignments);
  if(action==="assign"){if(list===null||!list.length)return json({error:"กำหนดผู้รับผิดชอบให้ครบ 100%"},400);if(!await validStaff(list,Number(t.branch_id)))return json({error:"ช่างต้องอยู่หรือช่วยงานในสาขานี้"},400);await setAssignments(taskId,s.userId,list);for(const a of list)await eventTask(taskId,"ASSIGNED",s.userId,a.employee_id,"แบ่งผลงาน "+a.share_percent+"%");return json({ok:true});}
  const states:Record<string,{status:string;event:string}>={start:{status:"IN_PROGRESS",event:"STARTED"},complete:{status:"DONE",event:"COMPLETED"},block:{status:"BLOCKED",event:"BLOCKED"},resume:{status:"IN_PROGRESS",event:"RESUMED"},rework:{status:"REWORK",event:"REWORK"},skip:{status:"CANCELLED",event:"SKIPPED"}};const tr=states[action];if(!tr)return json({error:"ไม่รู้จักคำสั่งนี้"},400);if(["block","skip","rework"].includes(action)&&!note)return json({error:"ระบุเหตุผลก่อนบันทึก"},400);
  const [account]=await sql`SELECT employee_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint`;if(s.role==="TECHNICIAN"&&["start","complete","block","resume"].includes(action)){const a=await sql`SELECT 1 FROM repair_ops_station_task_assignments WHERE station_task_id=${taskId} AND employee_id=${account?.employee_id||0}`;if(!a.length)return json({error:"เริ่ม/ปิดได้เฉพาะงานที่มอบหมายให้คุณ"},403);}
  const [updated]=await sql`UPDATE repair_ops_job_part_station_tasks SET status=${tr.status},completed_at=CASE WHEN ${tr.status}='DONE' THEN NOW() ELSE NULL END,note=COALESCE(${note},note) WHERE id=${taskId} RETURNING *`;
  if(action==="complete")await sql`UPDATE repair_ops_part_station_routes SET status='DONE',updated_at=NOW() WHERE repair_job_id=${t.repair_job_id} AND job_part_item_id=${t.job_part_item_id} AND station_id=${t.station_id} AND status='ACTIVE'`;
  if(action==="skip")await sql`UPDATE repair_ops_part_station_routes SET status='SKIPPED',skip_reason=${note},updated_at=NOW() WHERE repair_job_id=${t.repair_job_id} AND job_part_item_id=${t.job_part_item_id} AND station_id=${t.station_id} AND status='ACTIVE'`;
  await eventTask(taskId,tr.event,s.userId,account?.employee_id?Number(account.employee_id):null,note);return json({task:updated});
 }catch(e){console.error("POST workflow failed",e);return json({error:"บันทึกการเปลี่ยนสถานะไม่สำเร็จ"},500);}
}
