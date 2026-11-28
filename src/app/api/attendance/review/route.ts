import { NextRequest,NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken,SESSION_COOKIE } from "@/lib/session";

export async function GET(request:NextRequest){
  const session=readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session) return NextResponse.json({error:"กรุณาเข้าสู่ระบบ"},{status:401});
  if(!["OWNER","ADMIN","BRANCH_MANAGER"].includes(session.role)) return NextResponse.json({error:"ไม่มีสิทธิ์ดูคำขออนุมัติ"},{status:403});
  try{
    const events=await sql`
      SELECT a.id,a.employee_id,e.employee_code,e.full_name,e.department,
        b.branch_code,b.branch_name,a.event_type,a.occurred_at,a.latitude,a.longitude,a.accuracy_m,a.note
      FROM repair_ops_attendance_events a
      JOIN employees e ON e.id=a.employee_id
      JOIN repair_ops_branches b ON b.id=a.branch_id
      WHERE a.approval_status='PENDING'
      ORDER BY a.occurred_at ASC
      LIMIT 200
    `;
    return NextResponse.json({events});
  }catch(error){
    console.error("GET /api/attendance/review failed",error);
    return NextResponse.json({error:"โหลดคำขออนุมัติไม่สำเร็จ"},{status:503});
  }
}

export async function POST(request:NextRequest){
  const session=readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if(!session) return NextResponse.json({error:"กรุณาเข้าสู่ระบบ"},{status:401});
  if(!["OWNER","ADMIN","BRANCH_MANAGER"].includes(session.role)) return NextResponse.json({error:"ไม่มีสิทธิ์อนุมัติการลงเวลานอกพื้นที่"},{status:403});
  const body=await request.json().catch(()=>null);
  const id=Number(body?.id),decision=String(body?.decision??"").toUpperCase();
  const note=String(body?.note??"").trim().slice(0,500);
  if(!Number.isInteger(id)||id<=0||!["APPROVED","REJECTED"].includes(decision)) return NextResponse.json({error:"ข้อมูลการอนุมัติไม่ถูกต้อง"},{status:400});
  try{
    const result=await sql`
      UPDATE repair_ops_attendance_events
      SET approval_status=${decision},approved_by=${session.userId}::bigint,note=COALESCE(${note||null},note)
      WHERE id=${id} AND approval_status='PENDING'
      RETURNING id,approval_status
    `;
    if(!result.length) return NextResponse.json({error:"รายการนี้ถูกอนุมัติไปแล้วหรือไม่พบรายการ"},{status:404});
    return NextResponse.json({event:result[0]});
  }catch(error){
    console.error("POST /api/attendance/review failed",error);
    return NextResponse.json({error:"บันทึกผลอนุมัติไม่สำเร็จ"},{status:503});
  }
}
