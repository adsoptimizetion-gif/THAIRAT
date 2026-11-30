import { NextRequest, NextResponse } from "next/server";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

function requiredPermission(path: string, method: string) {
  if (path === "/api/auth/me" || path === "/api/auth/logout" || path === "/api/auth/change-password") return null;
  if (path === "/admin") return "employees.manage";
  if (path === "/attendance") return "attendance.view";
  if (path === "/work") return "stations.manage";
  if (path === "/production") return "jobs.view";
  if (path === "/api/production-work") return method === "GET" ? "jobs.view" : "stations.manage";
  if (path === "/api/overview") return "dashboard.view";
  if (path === "/api/jobs/import") return "jobs.manage";
  if (path === "/api/jobs") return method === "GET" ? "jobs.view" : "jobs.manage";
  if (path === "/api/parts") return method === "GET" ? "jobs.view" : "stations.manage";
  if (path === "/api/inventory") return method === "GET" ? "inventory.view" : "inventory.manage";
  if (path === "/api/attendance/check-in") return "attendance.view";
  if (path === "/api/attendance/review") return "attendance.manage";
  if (path === "/api/attendance") return method === "GET" ? "attendance.view" : "attendance.manage";
  if (path === "/api/branches") return method === "GET" ? "attendance.view" : "settings.manage";
  if (path.startsWith("/api/admin/employees")) return "employees.manage";
  if (path === "/api/workflow") return method === "GET" ? "jobs.view" : "stations.manage";
  if (path.startsWith("/api/jobs/") && path.includes("/messages")) return "chat.use";
  if (path.startsWith("/api/jobs/") && path.includes("/photos")) return "chat.use";
  if (path === "/api/analytics") return "analytics.view";
  if (path === "/api/inventory/branch") return method === "GET" ? "inventory.view" : "inventory.manage";
  return null;
}

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  const publicPaths = ["/login", "/api/auth/login", "/api/auth/logout"];

  if (publicPaths.includes(pathname)) {
    if (pathname === "/login" && session) return NextResponse.redirect(new URL(session.mustChangePassword ? "/change-password" : "/", request.url));
    return NextResponse.next();
  }
  if (!session) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (session.mustChangePassword &&
      !["/change-password", "/api/auth/change-password", "/api/auth/me"].includes(pathname)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "กรุณาเปลี่ยนรหัสผ่านก่อนใช้งาน" }, { status: 403 });
    return NextResponse.redirect(new URL("/change-password", request.url));
  }
  if (!session.mustChangePassword && pathname === "/change-password") return NextResponse.redirect(new URL("/", request.url));

  const required = requiredPermission(pathname, request.method);
  if (required && !session.permissions.includes("*") && !session.permissions.includes(required)) {
    return pathname.startsWith("/api/")
      ? NextResponse.json({ error: "บัญชีนี้ไม่มีสิทธิ์เข้าเมนูนี้" }, { status: 403 })
      : NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
