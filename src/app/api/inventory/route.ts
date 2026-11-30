import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser, hasRole, routeError } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "INVENTORY")) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูคลังสินค้า" }, { status: 403 });
    const branch = request.nextUrl.searchParams.get("branch") || "";
    if (branch && !canAccessBranch(user, branch)) return NextResponse.json({ error: "ไม่มีสิทธิ์ดูคลังสาขานี้" }, { status: 403 });
    const sql = getSql();
    const rows = branch
      ? await sql`SELECT i.*,COALESCE((SELECT json_agg(m ORDER BY m.created_at DESC) FROM (SELECT movement_type,quantity,erp_report_id,reference_no,note,created_at FROM repair_ops_inventory_movements WHERE item_id=i.id ORDER BY created_at DESC LIMIT 5) m),'[]') AS recent_movements FROM repair_ops_inventory_items i WHERE i.branch_name=${branch} AND i.is_active=TRUE ORDER BY i.item_name`
      : await sql`SELECT i.*,COALESCE((SELECT json_agg(m ORDER BY m.created_at DESC) FROM (SELECT movement_type,quantity,erp_report_id,reference_no,note,created_at FROM repair_ops_inventory_movements WHERE item_id=i.id ORDER BY created_at DESC LIMIT 5) m),'[]') AS recent_movements FROM repair_ops_inventory_items i WHERE i.branch_name=ANY(${user.branches}::text[]) OR (${user.role === "OWNER"} AND i.is_active=TRUE) ORDER BY i.branch_name,i.item_name`;
    return NextResponse.json(rows.filter((row) => canAccessBranch(user, String(row.branch_name || "")) && row.is_active));
  } catch (error) { return routeError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "INVENTORY") || !hasRole(user, ["OWNER", "MANAGER", "INVENTORY"])) return NextResponse.json({ error: "ไม่มีสิทธิ์บันทึกรายการคลัง" }, { status: 403 });
    const body = await request.json();
    const sql = getSql();
    if (body.action === "CREATE_ITEM") {
      const sku = String(body.sku ?? "").trim();
      const name = String(body.item_name ?? "").trim();
      const branch = String(body.branch_name || user.branchName).trim();
      const reorder = Number(body.reorder_level ?? 0);
      if (!sku || !name || !branch || !canAccessBranch(user, branch) || !Number.isFinite(reorder) || reorder < 0) return NextResponse.json({ error: "ตรวจสอบรหัสสินค้า ชื่อสินค้า สาขา และจุดเตือน" }, { status: 400 });
      const rows = await sql`INSERT INTO repair_ops_inventory_items (sku,item_name,unit,reorder_level,location,branch_name) VALUES (${sku},${name},${String(body.unit || "ชิ้น").trim()},${reorder},${String(body.location ?? "").trim() || null},${branch}) RETURNING *`;
      await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${branch},'CREATE_STOCK_ITEM','INVENTORY_ITEM',${String(rows[0].id)},${JSON.stringify({ sku, item_name: name })}::jsonb)`;
      return NextResponse.json(rows[0], { status: 201 });
    }
    const itemId = Number(body.item_id);
    const type = String(body.movement_type ?? "");
    const qty = Number(body.quantity);
    const erpReportId = String(body.erp_report_id ?? "").trim();
    if (!Number.isSafeInteger(itemId) || !["RECEIVE", "ISSUE"].includes(type) || !Number.isFinite(qty) || qty <= 0 || (erpReportId && !/^\d+$/.test(erpReportId))) return NextResponse.json({ error: "ระบุสินค้า ประเภทรายการ และจำนวนให้ถูกต้อง" }, { status: 400 });
    const item = await sql`SELECT branch_name FROM repair_ops_inventory_items WHERE id=${itemId} AND is_active=TRUE LIMIT 1`;
    if (!item.length || !canAccessBranch(user, String(item[0].branch_name))) return NextResponse.json({ error: "ไม่พบสินค้า หรือไม่มีสิทธิ์คลังสาขานี้" }, { status: 404 });
    if (erpReportId) {
      const job = await sql`SELECT erp_report_id FROM repair_ops_jobs WHERE erp_report_id=${erpReportId}::bigint AND branch_name=${String(item[0].branch_name)} LIMIT 1`;
      if (!job.length) return NextResponse.json({ error: "เลขใบงานไม่มีในสาขาคลังนี้ หากเบิกใช้ทั่วไปให้เว้นว่าง" }, { status: 400 });
    }
    const delta = type === "RECEIVE" ? qty : -qty;
    const rows = await sql`WITH updated AS (UPDATE repair_ops_inventory_items SET quantity_on_hand=quantity_on_hand+${delta},updated_at=clock_timestamp() WHERE id=${itemId} AND is_active=TRUE AND quantity_on_hand+${delta}>=0 RETURNING id,branch_name,quantity_on_hand), movement AS (INSERT INTO repair_ops_inventory_movements (item_id,movement_type,quantity,erp_report_id,reference_no,note,created_by) SELECT id,${type},${qty},${erpReportId ? Number(erpReportId) : null},${String(body.reference_no ?? "").trim() || null},${String(body.note ?? "").trim() || null},${user.employeeId} FROM updated RETURNING id) SELECT updated.id,updated.branch_name,updated.quantity_on_hand,movement.id AS movement_id FROM updated JOIN movement ON TRUE`;
    if (!rows.length) return NextResponse.json({ error: "สต็อกคงเหลือไม่พอสำหรับการเบิก" }, { status: 409 });
    await sql`INSERT INTO repair_ops_audit_log (employee_id,branch_name,action,entity_type,entity_id,details) VALUES (${user.employeeId},${String(item[0].branch_name)},${type},'INVENTORY_ITEM',${String(itemId)},${JSON.stringify({ quantity: qty, erp_report_id: erpReportId || null, reference_no: body.reference_no || null })}::jsonb)`;
    return NextResponse.json(rows[0]);
  } catch (error) { return routeError(error); }
}
