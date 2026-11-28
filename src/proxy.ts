import { NextRequest, NextResponse } from "next/server";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  const publicPaths = ["/login", "/api/auth/login", "/api/auth/logout"];

  if (publicPaths.includes(pathname)) {
    if (pathname === "/login" && session) {
      return NextResponse.redirect(new URL(session.mustChangePassword ? "/change-password" : "/", request.url));
    }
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

  if (!session.mustChangePassword && pathname === "/change-password") {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
