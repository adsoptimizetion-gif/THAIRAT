import { NextRequest, NextResponse } from "next/server";
import { pbkdf2Sync, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";
import { createSessionToken, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32 || !process.env.DATABASE_URL) {
    return NextResponse.json({ error: "ระบบล็อกอินยังตั้งค่าไม่ครบ กรุณาติดต่อผู้ดูแลระบบ" }, { status: 503 });
  }
  const body = await request.json().catch(() => null);
  const username = String(body?.username ?? "").trim();
  const password = String(body?.password ?? "");
  if (!username || !password || username.length > 200 || password.length > 1000) {
    return NextResponse.json({ error: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" }, { status: 400 });
  }

  try {
    const rows = await sql`
      SELECT id::text AS user_id, username, display_name, password_salt, password_hash,
        password_iterations, role_code, must_change_password
      FROM repair_ops_user_accounts
      WHERE LOWER(username)=LOWER(${username}) AND is_active=TRUE
      LIMIT 1
    `;
    if (!rows.length) return NextResponse.json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" }, { status: 401 });
    const user = rows[0] as Record<string, unknown>;
    const salt = Buffer.from(String(user.password_salt), "base64");
    const expected = Buffer.from(String(user.password_hash), "base64");
    const iterations = Number(user.password_iterations);
    if (salt.length < 16 || expected.length !== 32 || iterations < 100000 || iterations > 1000000) {
      return NextResponse.json({ error: "บัญชีนี้ยังตั้งค่ารหัสผ่านไม่สมบูรณ์" }, { status: 503 });
    }
    const actual = pbkdf2Sync(password, salt, iterations, expected.length, "sha256");
    if (!timingSafeEqual(actual, expected)) return NextResponse.json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" }, { status: 401 });

    const [basePermissions, overrides] = await Promise.all([
      sql`SELECT permission_code FROM repair_ops_role_permissions WHERE role_code=${String(user.role_code)}`,
      sql`SELECT permission_code,is_granted FROM repair_ops_user_permission_overrides WHERE user_id=${String(user.user_id)}`,
    ]);
    const permissionSet = new Set(basePermissions.map((row) => String((row as Record<string, unknown>).permission_code)));
    for (const row of overrides as Record<string, unknown>[]) {
      const code = String(row.permission_code);
      if (row.is_granted) permissionSet.add(code);
      else permissionSet.delete(code);
    }
    if (String(user.role_code) === "OWNER") {
      const all = await sql`SELECT permission_code FROM repair_ops_permissions`;
      for (const row of all) permissionSet.add(String((row as Record<string, unknown>).permission_code));
    }

    const sessionUser = {
      userId: String(user.user_id),
      username: String(user.username),
      displayName: String(user.display_name),
      role: String(user.role_code),
      permissions: [...permissionSet],
      mustChangePassword: Boolean(user.must_change_password),
    };
    await sql`UPDATE repair_ops_user_accounts SET last_login_at=NOW() WHERE id=${sessionUser.userId}`;
    const response = NextResponse.json({ ok: true, mustChangePassword: sessionUser.mustChangePassword });
    response.cookies.set(SESSION_COOKIE, createSessionToken(sessionUser), {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 12 * 60 * 60,
    });
    return response;
  } catch (error) {
    console.error("RepairOps database login failed", error);
    return NextResponse.json({ error: "เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจการเชื่อมต่อฐานข้อมูล" }, { status: 503 });
  }
}
