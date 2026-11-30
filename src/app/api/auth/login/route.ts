import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";

const SESSION_COOKIE = "repairops_session";

export async function GET(req: NextRequest) {
  try {
    const raw = req.cookies.get(SESSION_COOKIE)?.value;
    if (!raw) return NextResponse.json({ user: null, branches: [] });

    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    const userId = Number(parsed?.id);
    if (!userId) return NextResponse.json({ user: null, branches: [] });

    const [user] = await sql`
      SELECT
        u.id,
        u.employee_code,
        u.username,
        u.full_name,
        u.role,
        u.department,
        u.branch_id,
        b.branch_name
      FROM users u
      LEFT JOIN branches b ON b.id = u.branch_id
      WHERE u.id = ${userId} AND u.is_active = TRUE
      LIMIT 1
    `;

    if (!user) return NextResponse.json({ user: null, branches: [] });

    const branches = await sql`
      SELECT id, branch_code, branch_name, lat, lng, radius_meters
      FROM branches
      WHERE is_active = TRUE
      ORDER BY id ASC
    `;

    return NextResponse.json({ user, branches });
  } catch {
    return NextResponse.json({ user: null, branches: [] });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = String(body.username || "").trim();
    const password = String(body.password || "").trim();

    if (!username || !password) {
      return NextResponse.json(
        { error: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" },
        { status: 400 }
      );
    }

    const [user] = await sql`
      SELECT
        u.id,
        u.employee_code,
        u.username,
        u.password_hash,
        u.full_name,
        u.role,
        u.department,
        u.branch_id,
        b.branch_name,
        u.is_active
      FROM users u
      LEFT JOIN branches b ON b.id = u.branch_id
      WHERE LOWER(u.username) = LOWER(${username})
      LIMIT 1
    `;

    if (!user || !user.is_active || user.password_hash !== password) {
      return NextResponse.json(
        { error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" },
        { status: 401 }
      );
    }

    const sessionUser = {
      id: user.id,
      employee_code: user.employee_code,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      department: user.department,
      branch_id: user.branch_id,
      branch_name: user.branch_name || "สำนักงานใหญ่",
    };

    const branches = await sql`
      SELECT id, branch_code, branch_name, lat, lng, radius_meters
      FROM branches
      WHERE is_active = TRUE
      ORDER BY id ASC
    `;

    const token = Buffer.from(JSON.stringify(sessionUser), "utf8").toString("base64url");
    const res = NextResponse.json({ user: sessionUser, branches });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    console.error("POST /api/auth/login error:", err);
    return NextResponse.json({ error: "เชื่อมต่อฐานข้อมูลไม่สำเร็จ" }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ success: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}