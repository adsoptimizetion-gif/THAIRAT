import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";
const thailandDate = "(NOW() AT TIME ZONE 'Asia/Bangkok')::date";

function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const radians = (value: number) => (value * Math.PI) / 180;
  const dLat = radians(lat2-lat1), dLon = radians(lon2-lon1);
  const a = Math.sin(dLat/2)**2 + Math.cos(radians(lat1))*Math.cos(radians(lat2))*Math.sin(dLon/2)**2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}
const fail=(message:string,status=400)=>NextResponse.json({error:message},{status});

export async function GET(request: NextRequest) {
  const session=readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session) return fail("กรุณาเข้าสู่ระบบ",401);
  try {
    const rows=await sql`
      SELECT a.id::text AS account_id,a.employee_id,a.branch_id,
        b.branch_code,CASE b.branch_code WHEN 'NAWAMIN' THEN 'นวมินทร์' WHEN 'RANGSIT' THEN 'รังสิต' ELSE b.branch_name END AS branch_name,
        b.latitude,b.longitude,b.attendance_radius_m,e.employee_code,e.full_name,e.department
      FROM repair_ops_user_accounts a
      LEFT JOIN repair_ops_branches b ON b.id=a.branch_id
      LEFT JOIN employees e ON e.id=a.employee_id
      WHERE a.id=${session.userId} AND a.is_active=TRUE LIMIT 1
    `;
    if(!rows.length) return fail("ไม่พบบัญชีผู้ใช้",404);
    const account=rows[0] as Record<string,unknown>;
    if(!account.employee_id) return NextResponse.json({account,events:[],can_check_in:false,reason:"บัญชีเจ้าของระบบไม่ใช่พนักงาน ให้สร้างบัญชีพนักงานสำหรับทดสอบการลงเวลา"});
    const events=await sql`
      SELECT id,event_type,occurred_at,latitude,longitude,outside_radius,approval_status,note
      FROM repair_ops_attendance_events
      WHERE employee_id=${Number(account.employee_id)}
        AND work_date=(NOW() AT TIME ZONE 'Asia/Bangkok')::date
      ORDER BY occurred_at ASC
    `;
    return NextResponse.json({account,events,can_check_in:Boolean(account.latitude&&account.longitude)});
  }catch(error){
    console.error("GET /api/attendance/check-in failed",error);
    return fail("โหลดข้อมูลลงเวลาไม่สำเร็จ",503);
  }
}

export async function POST(request: NextRequest) {
  const session=readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session) return fail("กรุณาเข้าสู่ระบบ",401);
  const body=await request.json().catch(()=>null);
  const eventType=String(body?.event_type??"").toUpperCase();
  const latitude=Number(body?.latitude),longitude=Number(body?.longitude),accuracy=Number(body?.accuracy_m??0);
  const note=String(body?.note??"").trim().slice(0,500);
  if(!["CHECK_IN","CHECK_OUT"].includes(eventType)||!Number.isFinite(latitude)||latitude< -90||latitude>90||
     !Number.isFinite(longitude)||longitude< -180||longitude>180||!Number.isFinite(accuracy)||accuracy<0||accuracy>1000){
    return fail("ไม่พบพิกัด GPS ที่ถูกต้อง กรุณาอนุญาตตำแหน่งบนมือถือ");
  }
  try{
    const rows=await sql`
      SELECT a.employee_id,a.branch_id,b.latitude,b.longitude,b.attendance_radius_m
      FROM repair_ops_user_accounts a JOIN repair_ops_branches b ON b.id=a.branch_id
      WHERE a.id=${session.userId} AND a.is_active=TRUE AND a.employee_id IS NOT NULL LIMIT 1
    `;
    if(!rows.length) return fail("บัญชีนี้ยังไม่ได้ผูกกับพนักงานและสาขา",409);
    const item=rows[0] as Record<string,unknown>;
    if(item.latitude===null||item.longitude===null) return fail("ผู้ดูแลยังไม่ได้ตั้งพิกัดและรัศมีของสาขา",409);
    const previous=await sql`
      SELECT event_type,approval_status FROM repair_ops_attendance_events
      WHERE employee_id=${Number(item.employee_id)} AND work_date=(NOW() AT TIME ZONE 'Asia/Bangkok')::date
      ORDER BY occurred_at DESC LIMIT 1
    `;
    if(eventType==="CHECK_IN"&&previous.length&&String((previous[0] as Record<string,unknown>).event_type)==="CHECK_IN") return fail("ลงเวลาเข้าแล้ววันนี้");
    if(eventType==="CHECK_OUT"&&(!previous.length||String((previous[0] as Record<string,unknown>).event_type)!=="CHECK_IN")) return fail("ต้องลงเวลาเข้าก่อนลงเวลาออก");
    const distance=distanceMeters(latitude,longitude,Number(item.latitude),Number(item.longitude));
    const outside=distance>Number(item.attendance_radius_m);
    const approval=outside?"PENDING":"APPROVED";
    const saved=await sql`
      INSERT INTO repair_ops_attendance_events(employee_id,branch_id,work_date,event_type,occurred_at,latitude,longitude,accuracy_m,outside_radius,approval_status,note)
      VALUES (${Number(item.employee_id)},${Number(item.branch_id)},(NOW() AT TIME ZONE 'Asia/Bangkok')::date,${eventType},NOW(),${latitude},${longitude},${accuracy},${outside},${approval},${note||null})
      RETURNING id,event_type,occurred_at,outside_radius,approval_status
    `;
    return NextResponse.json({event:saved[0],distance_m:Math.round(distance),message:outside?"บันทึกนอกพื้นที่แล้ว รอหัวหน้างานอนุมัติ":"บันทึกเวลาเรียบร้อย"}, {status:201});
  }catch(error){
    console.error("POST /api/attendance/check-in failed",error);
    return fail("บันทึกเวลาไม่สำเร็จ",503);
  }
}
