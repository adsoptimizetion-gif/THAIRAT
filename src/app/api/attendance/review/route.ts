import { NextRequest,NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken,SESSION_COOKIE } from "@/lib/session";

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
