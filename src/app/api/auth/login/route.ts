import { hashPassword, verifyPassword } from "@/lib/password";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { sql } from "@/lib/db";
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
  signSession,
  getSessionUser,
  isGlobalAdmin,
  type UserRole,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");

    if (!username || !password) {
      return NextResponse.json(
        { error: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" },
        { status: 400 }
      );
    }

    const users = await sql`
      SELECT id, username, password_hash, full_name, role, department, branch_id, is_active
      FROM users
      WHERE LOWER(username) = LOWER(${username})
      LIMIT 1
    `;

    if (users.length === 0) {
      return NextResponse.json(
        { error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" },
        { status: 401 }
      );
    }

    const u = users[0];
    if (!u.is_active) {
      return NextResponse.json(
        { error: "บัญชีผู้ใช้นี้ถูกปิดใช้งาน" },
        { status: 403 }
      );
    }

    // รองรับรหัสผ่านแบบ plain text (เช่น '1234') หรือรูปแบบ 'plain:1234'
    const storedPass = String(u.password_hash ?? "");
    const verification = await verifyPassword(password, storedPass);
    if (!verification.valid) {
      return NextResponse.json(
        { error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" },
        { status: 401 }
      );
    }

    if (verification.upgrade) {
      const passwordHash = await hashPassword(password);
      const [upgraded] = await sql`UPDATE users SET password_hash = ${passwordHash}
        WHERE id = ${u.id} AND password_hash = ${storedPass} AND is_active = TRUE RETURNING id`;
      if (!upgraded) return NextResponse.json({ error: "ข้อมูลบัญชีเปลี่ยน กรุณาเข้าสู่ระบบใหม่" }, { status: 409 });
    }

    const existingDeviceId = req.cookies.get(DEVICE_COOKIE)?.value;
    const deviceId =
      existingDeviceId && existingDeviceId.trim().length > 0
        ? existingDeviceId
        : crypto.randomUUID();

    const userAgent = req.headers.get("user-agent") || "unknown";
    const ipAddress =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";

    await sql`
      INSERT INTO login_audit_logs (user_id, username, device_id, user_agent, ip_address)
      VALUES (${u.id}, ${u.username}, ${deviceId}, ${userAgent}, ${ipAddress})
    `;

    const sessionUser = {
      id: Number(u.id),
      username: String(u.username),
      full_name: String(u.full_name),
      role: u.role as UserRole,
      department: String(u.department ?? "ทั่วไป"),
      branch_id: u.branch_id ? Number(u.branch_id) : null,
    };

    const res = NextResponse.json({
      ok: true,
      user: sessionUser,
      device_id: deviceId,
    });

    res.cookies.set(SESSION_COOKIE, signSession(sessionUser), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    res.cookies.set(DEVICE_COOKIE, deviceId, {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });

    return res;
  } catch (err) {
    console.error("POST /api/auth/login error:", err);
    return NextResponse.json(
      { error: "เชื่อมต่อฐานข้อมูลไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
export async function GET() {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  try {
    const [user] = await sql`
      SELECT u.id, u.employee_code, u.username, u.full_name, u.role, u.department,
        u.branch_id, b.branch_name
      FROM users u LEFT JOIN branches b ON b.id = u.branch_id
      WHERE u.id = ${session.id} AND u.is_active = TRUE
    `;
    if (!user) return NextResponse.json({ error: "บัญชีนี้ไม่พร้อมใช้งาน" }, { status: 401 });
    const allBranches = isGlobalAdmin(user.role as UserRole);
    const branches = await sql`
      SELECT id, branch_code, branch_name, lat, lng, radius_meters
      FROM branches WHERE is_active = TRUE AND (${allBranches} OR id = ${user.branch_id})
      ORDER BY branch_name
    `;
    return NextResponse.json({ user, branches });
  } catch (err) {
    console.error("GET /api/auth/login error:", err);
    return NextResponse.json({ error: "โหลดข้อมูลผู้ใช้ไม่สำเร็จ" }, { status: 500 });
  }
}
