import { NextRequest, NextResponse } from "next/server";
import { createSessionToken, SESSION_COOKIE, verifyAdminCredentials } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32
    || !process.env.REPAIROPS_ADMIN_USERNAME || !process.env.REPAIROPS_ADMIN_PASSWORD) {
    return NextResponse.json({ error: "ระบบล็อกอินยังตั้งค่าไม่ครบ กรุณาติดต่อผู้ดูแลระบบ" }, { status: 503 });
  }
  const body = await request.json().catch(() => null);
  const username = String(body?.username ?? "").trim();
  const password = String(body?.password ?? "");
  if (!username || !password || username.length > 200 || password.length > 1000) {
    return NextResponse.json({ error: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" }, { status: 400 });
  }
  if (!verifyAdminCredentials(username, password)) {
    return NextResponse.json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, createSessionToken(username), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 12 * 60 * 60,
  });
  return response;
}
