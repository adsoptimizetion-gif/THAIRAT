import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ error: "ตรวจสอบผู้ใช้งานไม่สำเร็จ" }, { status: 500 });
  }
}
