import { NextRequest,NextResponse } from "next/server";
import { SESSION_COOKIE,readSessionToken } from "./src/lib/session";

function requiredPermission(path:string,method:string){
 if(["/api/auth/me","/api/auth/logout","/api/auth/change-password"].includes(path))return null;
 if(path==="/login"||path==="/api/auth/login")return null;
 if(path==="/admin"||path.startsWith("/api/admin/"))return "employees.manage";
 if(path==="/attendance"||path==="/hr"||path.startsWith("/api/hr"))return path==="/attendance"?"attendance.view":"attendance.view";
 if(path==="/work")return "jobs.view";
 if(path==="/production")return "jobs.view";
 if(path==="/api/production-work")return method==="GET"?"jobs.view":"stations.manage";
 if(path==="/reports"||path==="/api/analytics")return "analytics.view";
 if(path==="/inventory"||path==="/api/inventory/branch")return method==="GET"?"inventory.view":"inventory.manage";
 if(path==="/api/overview")return "dashboard.view";
 if(path==="/api/jobs/import")return "jobs.manage";
 if(path==="/api/jobs")return method==="GET"?"jobs.view":"jobs.manage";
 if(path==="/api/parts")return method==="GET"?"jobs.view":"stations.manage";
 if(path==="/api/inventory")return method==="GET"?"inventory.view":"inventory.manage";
 if(path==="/api/attendance/check-in")return "attendance.view";
 if(path==="/api/attendance/review")return "attendance.manage";
 if(path==="/api/attendance")return method==="GET"?"attendance.view":"attendance.manage";
 if(path==="/api/branches")return method==="GET"?"attendance.view":"settings.manage";
 if(path==="/api/workflow")return method==="GET"?"jobs.view":"stations.manage";
 if(path.startsWith("/api/jobs/")&&path.includes("/messages"))return "chat.use";
 if(path.startsWith("/api/jobs/")&&path.includes("/photos"))return "chat.use";
 return null;
}
export function proxy(request:NextRequest){
 const path=request.nextUrl.pathname,session=readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
 if(path==="/login"||path==="/api/auth/login"||path==="/api/auth/logout"){
  if(path==="/login"&&session)return NextResponse.redirect(new URL(session.mustChangePassword?"/change-password":"/",request.url));
  return NextResponse.next();
 }
 if(!session)return path.startsWith("/api/")?NextResponse.json({error:"กรุณาเข้าสู่ระบบ"},{status:401}):NextResponse.redirect(new URL("/login",request.url));
 if(session.mustChangePassword&&!["/change-password","/api/auth/change-password","/api/auth/me"].includes(path))return path.startsWith("/api/")?NextResponse.json({error:"กรุณาเปลี่ยนรหัสผ่านก่อนใช้งาน"},{status:403}):NextResponse.redirect(new URL("/change-password",request.url));
 if(!session.mustChangePassword&&path==="/change-password")return NextResponse.redirect(new URL("/",request.url));
 const required=requiredPermission(path,request.method);
 if(required&&!session.permissions.includes("*")&&!session.permissions.includes(required))return path.startsWith("/api/")?NextResponse.json({error:"บัญชีนี้ไม่มีสิทธิ์เข้าเมนูนี้"},{status:403}):NextResponse.redirect(new URL("/",request.url));
 return NextResponse.next();
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"]};
