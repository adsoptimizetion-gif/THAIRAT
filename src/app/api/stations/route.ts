import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!await getUser(request)) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  try { return NextResponse.json(await getSql()`SELECT station_code,station_name,sort_order FROM repair_ops_stations WHERE is_active=TRUE ORDER BY sort_order`); }
  catch (error) { console.error("station list failed", error); return NextResponse.json({ error: "โหลดสถานีไม่สำเร็จ" }, { status: 500 }); }
}
