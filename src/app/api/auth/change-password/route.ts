import { NextRequest, NextResponse } from "next/server";
import { pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";
import { createSessionToken, readSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบใหม่" }, { status: 401 });
  const body = await request.json().catch(() => null);
  const currentPassword = String(body?.currentPassword ?? "");
  const newPassword = String(body?.newPassword ?? "");
  const confirmPassword = String(body?.confirmPassword ?? "");
  if (newPassword.length < 10 || newPassword.length > 1000) {
    return NextResponse.json({ error: "รหัสผ่านใหม่ต้องมีอย่างน้อย 10 ตัวอักษร" }, { status: 400 });
  }
  if (newPassword !== confirmPassword) return NextResponse.json({ error: "รหัสผ่านใหม่ไม่ตรงกัน" }, { status: 400 });

  try {
    const rows = await sql`
      SELECT password_salt,password_hash,password_iterations
      FROM repair_ops_user_accounts WHERE id=${session.userId} AND is_active=TRUE LIMIT 1
    `;
    if (!rows.length) return NextResponse.json({ error: "ไม่พบบัญชีผู้ใช้" }, { status: 404 });
    const row = rows[0] as Record<string, unknown>;
    const salt = Buffer.from(String(row.password_salt), "base64");
    const expected = Buffer.from(String(row.password_hash), "base64");
    const iterations = Number(row.password_iterations);
    const actual = pbkdf2Sync(currentPassword,salt,iterations,expected.length,"sha256");
    if (actual.length !== expected.length || !timingSafeEqual(actual,expected)) {
      return NextResponse.json({ error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" }, { status: 401 });
    }
    const newSalt = randomBytes(16);
    const newHash = pbkdf2Sync(newPassword,newSalt,310000,32,"sha256");
    await sql`
      UPDATE repair_ops_user_accounts
      SET password_salt=${newSalt.toString("base64")},password_hash=${newHash.toString("base64")},
        password_iterations=310000,must_change_password=FALSE,updated_at=NOW()
      WHERE id=${session.userId}
    `;
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE,createSessionToken({...session,mustChangePassword:false}),{
      httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:12*60*60,
    });
    return response;
  } catch (error) {
    console.error("RepairOps password change failed",error);
    return NextResponse.json({ error: "เปลี่ยนรหัสผ่านไม่สำเร็จ กรุณาลองอีกครั้ง" }, { status: 503 });
  }
}
