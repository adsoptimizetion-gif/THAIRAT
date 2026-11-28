import { NextRequest,NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { readSessionToken,SESSION_COOKIE } from "@/lib/session";
export const runtime="nodejs";
type Ctx={params:Promise<{id:string}>};
async function access(jobId:number,userId:string,role:string){
 const rows=await sql`
  SELECT j.branch_id FROM repair_jobs j WHERE j.id=${jobId}
   AND (${role==="OWNER"||role==="ADMIN"}
    OR j.branch_id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${userId}::bigint)
    OR j.branch_id IN (SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${userId}::bigint))
 `;
 return rows.length>0;
}
export async function GET(req:NextRequest,{params}:Ctx){
 const s=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);if(!s)return NextResponse.json({error:"กรุณาเข้าสู่ระบบ"},{status:401});
 const id=Number((await params).id);if(!id)return NextResponse.json({error:"รหัสใบงานไม่ถูกต้อง"},{status:400});
 if(!await access(id,s.userId,s.role))return NextResponse.json({error:"ไม่มีสิทธิ์เข้าถึงใบงานนี้"},{status:403});
 const rows=await sql`
  SELECT m.id,m.message,m.created_at::text,u.display_name AS sender_name
  FROM repair_ops_job_messages m JOIN repair_ops_user_accounts u ON u.id=m.sender_user_id
  WHERE m.repair_job_id=${id} ORDER BY m.created_at LIMIT 200
 `;
 return NextResponse.json({messages:rows});
}
export async function POST(req:NextRequest,{params}:Ctx){
 const s=readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);if(!s)return NextResponse.json({error:"กรุณาเข้าสู่ระบบ"},{status:401});
 const id=Number((await params).id);if(!id)return NextResponse.json({error:"รหัสใบงานไม่ถูกต้อง"},{status:400});
 if(!await access(id,s.userId,s.role))return NextResponse.json({error:"ไม่มีสิทธิ์เข้าถึงใบงานนี้"},{status:403});
 const body=await req.json();const message=String(body.message||"").trim();
 if(!message||message.length>4000)return NextResponse.json({error:"ข้อความต้องมี 1 ถึง 4,000 ตัวอักษร"},{status:400});
 const [row]=await sql`
  INSERT INTO repair_ops_job_messages(repair_job_id,sender_user_id,message)
  VALUES(${id},${s.userId}::bigint,${message}) RETURNING id,message,created_at::text
 `;
 return NextResponse.json({message:row}, {status:201});
}
