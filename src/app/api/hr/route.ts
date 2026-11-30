import {NextRequest,NextResponse} from "next/server";
import {sql} from "@/lib/db";
import {readSessionToken,SESSION_COOKIE} from "@/lib/session";
export const runtime="nodejs";
const out=(x:unknown,s=200)=>NextResponse.json(x,{status:s});
async function allowed(userId:string,role:string,branch:number){if(["OWNER","ADMIN"].includes(role))return true;const r=await sql`SELECT EXISTS(SELECT 1 FROM repair_ops_user_accounts WHERE id=${userId}::bigint AND branch_id=${branch} UNION ALL SELECT 1 FROM repair_ops_user_branch_access WHERE user_id=${userId}::bigint AND branch_id=${branch}) AS ok`;return Boolean(r[0]?.ok)}
export async function GET(req:NextRequest){const s=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);if(!s)return out({error:"กรุณาเข้าสู่ระบบ"},401);try{const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok"}).format(new Date());const p=req.nextUrl.searchParams,month=p.get("month")||today.slice(0,7),branch=p.get("branch_id")?Number(p.get("branch_id")):null,wide=["OWNER","ADMIN"].includes(s.role);
const [me]=await sql`SELECT employee_id,branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint AND is_active=TRUE`;if(!me)return out({error:"ไม่พบบัญชี"},404);
const branches=await sql`SELECT id,branch_name,attendance_late_after::text FROM repair_ops_branches b WHERE is_active AND (${wide} OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR b.id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint)) ORDER BY branch_name`;
const admin=["OWNER","ADMIN","BRANCH_MANAGER","OFFICE"].includes(s.role);
const attendance=await sql`SELECT e.id,e.employee_code,e.full_name,e.department,a.work_date::text,a.event_type,a.occurred_at::text,a.approval_status,a.outside_radius,a.note FROM repair_ops_attendance_events a JOIN employees e ON e.id=a.employee_id WHERE a.work_date>=${month+"-01"}::date AND a.work_date<(${month+"-01"}::date+INTERVAL '1 month') AND ((${admin} AND (${branch}::bigint IS NULL OR a.branch_id=${branch}) AND (${wide} OR a.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR a.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint))) OR a.employee_id=${Number(me.employee_id||0)}) ORDER BY a.work_date DESC,a.occurred_at DESC`;
const date=p.get("date")||today;
const daily=await sql`
SELECT e.id AS employee_id,e.employee_code,e.full_name,e.department,COALESCE(e.branch_id,ua.branch_id) AS branch_id,b.branch_name,
 MIN(a.occurred_at) FILTER(WHERE a.event_type='CHECK_IN')::text AS check_in_at,
 CASE
  WHEN EXISTS(SELECT 1 FROM repair_ops_leave_requests l WHERE l.employee_id=e.id AND l.status='APPROVED' AND ${date}::date BETWEEN l.start_date AND l.end_date) THEN 'LEAVE'
  WHEN MIN(a.occurred_at) FILTER(WHERE a.event_type='CHECK_IN') IS NULL AND ${date}::date<(NOW() AT TIME ZONE 'Asia/Bangkok')::date THEN 'ABSENT'
  WHEN MIN(a.occurred_at) FILTER(WHERE a.event_type='CHECK_IN') IS NULL THEN 'NOT_CHECKED_IN'
  WHEN (MIN(a.occurred_at) FILTER(WHERE a.event_type='CHECK_IN') AT TIME ZONE 'Asia/Bangkok')::time > COALESCE((SELECT attendance_late_after FROM repair_ops_branches WHERE id=COALESCE(e.branch_id,ua.branch_id)),TIME '09:00') THEN 'LATE'
  ELSE 'PRESENT' END AS attendance_status
FROM employees e
LEFT JOIN repair_ops_user_accounts ua ON ua.employee_id=e.id AND ua.is_active=TRUE
LEFT JOIN repair_ops_branches b ON b.id=COALESCE(e.branch_id,ua.branch_id)
LEFT JOIN repair_ops_attendance_events a ON a.employee_id=e.id AND a.work_date=${date}::date
WHERE e.is_active=TRUE AND (
 (${admin} AND (${branch}::bigint IS NULL OR COALESCE(e.branch_id,ua.branch_id)=${branch})
  AND (${wide} OR COALESCE(e.branch_id,ua.branch_id)=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint)
   OR COALESCE(e.branch_id,ua.branch_id) IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint)))
 OR (NOT ${admin} AND e.id=${Number(me.employee_id||0)})
)
GROUP BY e.id,e.employee_code,e.full_name,e.department,COALESCE(e.branch_id,ua.branch_id),b.branch_name
ORDER BY e.full_name
`;
const leaves=await sql`SELECT l.id,l.employee_id,e.full_name,e.department,l.branch_id,b.branch_name,l.leave_type,l.start_date::text,l.end_date::text,l.reason,l.status,l.requested_at::text FROM repair_ops_leave_requests l JOIN employees e ON e.id=l.employee_id JOIN repair_ops_branches b ON b.id=l.branch_id WHERE l.start_date<(${month+"-01"}::date+INTERVAL '1 month') AND l.end_date>=${month+"-01"}::date AND ((${admin} AND (${branch}::bigint IS NULL OR l.branch_id=${branch}) AND (${wide} OR l.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint) OR l.branch_id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${s.userId}::bigint))) OR l.employee_id=${Number(me.employee_id||0)}) ORDER BY l.start_date`;
return out({month,date,branches,attendance,daily,leaves,is_hr:admin,employee_id:me.employee_id});}catch(e){console.error("HR GET",e);return out({error:"โหลดข้อมูล HR ไม่สำเร็จ"},500)}}
export async function POST(req:NextRequest){const s=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);if(!s)return out({error:"กรุณาเข้าสู่ระบบ"},401);try{const b=await req.json(),action=String(b.action||"");
if(action==="request_leave"){const start=String(b.start_date||""),end=String(b.end_date||""),type=String(b.leave_type||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<start||!["ANNUAL","SICK","PERSONAL","OTHER"].includes(type))return out({error:"ข้อมูลวันลาไม่ถูกต้อง"},400);
const [me]=await sql`SELECT employee_id,branch_id FROM repair_ops_user_accounts WHERE id=${s.userId}::bigint AND is_active=TRUE`;if(!me?.employee_id||!me.branch_id)return out({error:"บัญชีนี้ยังไม่ผูกพนักงานและสาขา"},409);
const [row]=await sql`INSERT INTO repair_ops_leave_requests(employee_id,branch_id,leave_type,start_date,end_date,reason,status) VALUES(${me.employee_id},${me.branch_id},${type},${start}::date,${end}::date,${String(b.reason||"").slice(0,1000)||null},'PENDING') RETURNING id`;return out({id:row.id},201)}
if(action==="decide_leave"){if(!["OWNER","ADMIN","BRANCH_MANAGER","OFFICE"].includes(s.role))return out({error:"ไม่มีสิทธิ์อนุมัติลา"},403);const id=Number(b.id),status=String(b.status);if(!id||!["APPROVED","REJECTED"].includes(status))return out({error:"ข้อมูลอนุมัติไม่ถูกต้อง"},400);const [l]=await sql`SELECT branch_id FROM repair_ops_leave_requests WHERE id=${id} AND status='PENDING'`;if(!l)return out({error:"ไม่พบคำขอรออนุมัติ"},404);if(!await allowed(s.userId,s.role,Number(l.branch_id)))return out({error:"ไม่มีสิทธิ์ในสาขานี้"},403);await sql`UPDATE repair_ops_leave_requests SET status=${status},decided_by=${s.userId}::bigint,decided_at=NOW() WHERE id=${id}`;return out({ok:true})}
return out({error:"คำสั่งไม่ถูกต้อง"},400)}catch(e){console.error("HR POST",e);return out({error:"บันทึกข้อมูล HR ไม่สำเร็จ"},500)}}
