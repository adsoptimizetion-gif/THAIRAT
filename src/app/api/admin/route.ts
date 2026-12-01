import { hashPassword, isNewPasswordValid } from "@/lib/password";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getSessionUser, isGlobalAdmin } from "@/lib/auth";

export async function GET() {
  try {
    const viewer = await getSessionUser();
    if (!viewer || !isGlobalAdmin(viewer.role)) {
      return NextResponse.json({ error: "สงวนสิทธิ์สำหรับผู้ดูแลระบบ" }, { status: 403 });
    }
    const branches = await sql`
      SELECT id, branch_code, branch_name, lat, lng, radius_meters, is_active
      FROM branches
      ORDER BY id ASC
    `;

    const users = await sql`
      SELECT
        u.id,
        u.employee_code,
        u.username,
        u.full_name,
        u.role,
        u.department,
        u.branch_id,
        b.branch_name,
        u.base_salary,
        u.commission_per_part,
        u.is_active
      FROM users u
      LEFT JOIN branches b ON b.id = u.branch_id
      ORDER BY u.id ASC
    `;

    return NextResponse.json({ branches, users });
  } catch (err) {
    console.error("GET /api/admin error:", err);
    return NextResponse.json({ error: "โหลดข้อมูลแอดมินไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const viewer = await getSessionUser();
    if (!viewer || !isGlobalAdmin(viewer.role)) {
      return NextResponse.json({ error: "สงวนสิทธิ์สำหรับผู้ดูแลระบบ" }, { status: 403 });
    }
    const body = await req.json();

    // 1. บันทึก / แก้ไขข้อมูลสาขาและพิกัด Lat-Lng
    if (body.action === "save_branch") {
      const id = body.id ? Number(body.id) : null;
      const branchCode = String(body.branch_code || "").trim().toUpperCase();
      const branchName = String(body.branch_name || "").trim();
      const lat = body.lat !== "" && body.lat !== null ? Number(body.lat) : null;
      const lng = body.lng !== "" && body.lng !== null ? Number(body.lng) : null;
      const radiusMeters = Number(body.radius_meters || 1000);
      const isActive = body.is_active !== false;

      if (!branchCode || !branchName) {
        return NextResponse.json(
          { error: "กรุณากรอกรหัสสาขาและชื่อสาขาให้ครบ" },
          { status: 400 }
        );
      }

      if (id) {
        const [updated] = await sql`
          UPDATE branches
          SET
            branch_code = ${branchCode},
            branch_name = ${branchName},
            lat = ${lat},
            lng = ${lng},
            radius_meters = ${radiusMeters},
            is_active = ${isActive}
          WHERE id = ${id}
          RETURNING *
        `;
        return NextResponse.json({ branch: updated });
      }

      const [created] = await sql`
        INSERT INTO branches (branch_code, branch_name, lat, lng, radius_meters, is_active)
        VALUES (${branchCode}, ${branchName}, ${lat}, ${lng}, ${radiusMeters}, ${isActive})
        ON CONFLICT (branch_code) DO UPDATE SET
          branch_name = EXCLUDED.branch_name,
          lat = EXCLUDED.lat,
          lng = EXCLUDED.lng,
          radius_meters = EXCLUDED.radius_meters,
          is_active = EXCLUDED.is_active
        RETURNING *
      `;
      return NextResponse.json({ branch: created });
    }

    // 2. บันทึก / แก้ไขยูเซอร์พนักงาน
    const id = body.id ? Number(body.id) : null;
    const employeeCode = String(body.employee_code || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "").trim();
    const fullName = String(body.full_name || "").trim();
    const role = ["owner", "admin", "branch_manager", "supervisor", "staff"].includes(body.role)
      ? body.role
      : "staff";
    const department = String(body.department || "ทั่วไป").trim();
    const branchId = body.branch_id ? Number(body.branch_id) : null;
    const baseSalary = Number(body.base_salary || 0);
    const commissionPerPart = Number(body.commission_per_part || 0);
    const isActive = body.is_active !== false;

    if (!employeeCode || !username || !fullName) {
      return NextResponse.json(
        { error: "กรุณากรอกรหัสพนักงาน, Username และชื่อ-สกุลให้ครบ" },
        { status: 400 }
      );
    }

    if (password && !isNewPasswordValid(password)) {
      return NextResponse.json({ error: "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร และไม่เกิน 1,024 ไบต์" }, { status: 400 });
    }
    const passwordHash = password ? await hashPassword(password) : null;

    if (id) {
      const [updated] = password
        ? await sql`
            UPDATE users
            SET
              employee_code = ${employeeCode},
              username = ${username},
              password_hash = ${passwordHash},
              full_name = ${fullName},
              role = ${role},
              department = ${department},
              branch_id = ${branchId},
              base_salary = ${baseSalary},
              commission_per_part = ${commissionPerPart},
              is_active = ${isActive}
            WHERE id = ${id}
            RETURNING id, employee_code, username, full_name, role, department, branch_id, is_active
          `
        : await sql`
            UPDATE users
            SET
              employee_code = ${employeeCode},
              username = ${username},
              full_name = ${fullName},
              role = ${role},
              department = ${department},
              branch_id = ${branchId},
              base_salary = ${baseSalary},
              commission_per_part = ${commissionPerPart},
              is_active = ${isActive}
            WHERE id = ${id}
            RETURNING id, employee_code, username, full_name, role, department, branch_id, is_active
          `;
      return NextResponse.json({ user: updated });
    }

    if (!password) {
      return NextResponse.json({ error: "กรุณาตั้งรหัสผ่านสำหรับพนักงานใหม่" }, { status: 400 });
    }

    const [created] = await sql`
      INSERT INTO users (
        employee_code, username, password_hash, full_name, role,
        department, branch_id, base_salary, commission_per_part, is_active
      )
      VALUES (
        ${employeeCode}, ${username}, ${passwordHash}, ${fullName}, ${role},
        ${department}, ${branchId}, ${baseSalary}, ${commissionPerPart}, ${isActive}
      )
      RETURNING id, employee_code, username, full_name, role, department, branch_id, is_active
    `;

    return NextResponse.json({ user: created });
  } catch (err: unknown) {
    console.error("POST /api/admin error:", err);
    const msg =
      err instanceof Error && err.message.includes("unique")
        ? "รหัสพนักงาน, Username หรือรหัสสาขาซ้ำกับที่มีอยู่แล้ว"
        : "บันทึกข้อมูลไม่สำเร็จ";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}