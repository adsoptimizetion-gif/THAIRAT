import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getSessionUser, isGlobalAdmin } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    const viewer = await getSessionUser();
    if (!viewer) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    const globalAccess = isGlobalAdmin(viewer.role);
    if (!globalAccess && !viewer.branch_id) {
      return NextResponse.json({ error: "บัญชีนี้ยังไม่ได้กำหนดสาขา" }, { status: 403 });
    }
    const branchParam = req.nextUrl.searchParams.get("branch_id") || "ALL";
    const branchFilter = globalAccess ? (branchParam !== "ALL" ? Number(branchParam) : null) : viewer.branch_id;

    const items = await sql`
      SELECT
        bs.id AS branch_stock_id,
        bs.branch_id,
        b.branch_name,
        i.id AS inventory_item_id,
        i.part_code,
        i.part_name,
        i.unit,
        i.unit_price,
        bs.stock_qty,
        bs.min_stock_qty
      FROM branch_stocks bs
      JOIN inventory_items i ON i.id = bs.inventory_item_id
      JOIN branches b ON b.id = bs.branch_id
      WHERE (${branchFilter}::int IS NULL OR bs.branch_id = ${branchFilter})
      ORDER BY i.part_code ASC, bs.branch_id ASC
    `;

    const transactions = await sql`
      SELECT
        t.id,
        t.tx_date::text,
        t.tx_type,
        t.qty,
        t.note,
        b.branch_name,
        tb.branch_name AS target_branch_name,
        i.part_code,
        i.part_name,
        i.unit,
        j.license_plate,
        j.erp_job_id,
        u.full_name AS user_name
      FROM stock_transactions t
      JOIN inventory_items i ON i.id = t.inventory_item_id
      JOIN branches b ON b.id = t.branch_id
      LEFT JOIN branches tb ON tb.id = t.target_branch_id
      LEFT JOIN repair_jobs j ON j.id = t.repair_job_id
      LEFT JOIN users u ON u.id = t.user_id
      WHERE (${branchFilter}::int IS NULL OR t.branch_id = ${branchFilter} OR t.target_branch_id = ${branchFilter})
      ORDER BY t.tx_date DESC, t.id DESC
      LIMIT 40
    `;

    const activeJobs = await sql`
      SELECT id, erp_job_id, license_plate, brand, model, branch_id
      FROM repair_jobs
      WHERE delivered_date IS NULL
        AND (${branchFilter}::int IS NULL OR branch_id = ${branchFilter})
      ORDER BY id DESC
    `;

    const requesters = await sql`
      SELECT id, full_name, branch_id FROM users WHERE is_active = TRUE
        AND (${branchFilter}::int IS NULL OR branch_id = ${branchFilter})
      ORDER BY full_name
    `;
    return NextResponse.json({
      requesters,
      items: items.map((r) => ({
        ...r,
        stock_qty: Number(r.stock_qty || 0),
        min_stock_qty: Number(r.min_stock_qty || 0),
        unit_price: Number(r.unit_price || 0),
      })),
      transactions: transactions.map((t) => ({
        ...t,
        qty: Number(t.qty || 0),
      })),
      activeJobs,
    });
  } catch (err) {
    console.error("GET /api/stock error:", err);
    return NextResponse.json({ error: "โหลดข้อมูลสต๊อกไม่สำเร็จ" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const viewer = await getSessionUser();
    if (!viewer) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    const globalAccess = isGlobalAdmin(viewer.role);
    if (!globalAccess && !viewer.branch_id) {
      return NextResponse.json({ error: "บัญชีนี้ยังไม่ได้กำหนดสาขา" }, { status: 403 });
    }
    const body = await req.json();

    // 1. เพิ่มรายการสินค้าใหม่เข้าคลังสาขา
    if (body.action === "create_item") {
      const partCode = String(body.part_code || "").trim().toUpperCase();
      const partName = String(body.part_name || "").trim();
      const unit = String(body.unit || "ชิ้น").trim();
      const unitPrice = Number(body.unit_price || 0);
      const stockQty = Number(body.stock_qty || 0);
      const minStockQty = Number(body.min_stock_qty || 5);

      let branchId = globalAccess ? (body.branch_id && body.branch_id !== "ALL" ? Number(body.branch_id) : null) : viewer.branch_id;
      if (!branchId) {
        const [hq] = await sql`SELECT id FROM branches ORDER BY id ASC LIMIT 1`;
        branchId = Number(hq?.id || 1);
      }

      if (!partCode || !partName) {
        return NextResponse.json({ error: "กรุณากรอกรหัสและชื่อรายการอะไหล่" }, { status: 400 });
      }

      const [item] = await sql`
        INSERT INTO inventory_items (part_code, part_name, unit, unit_price)
        VALUES (${partCode}, ${partName}, ${unit}, ${unitPrice})
        ON CONFLICT (part_code) DO NOTHING
        RETURNING id
      `;

      if (!item) return NextResponse.json({ error: "รหัสวัสดุนี้มีอยู่แล้ว กรุณาเลือกรายการเดิม" }, { status: 409 });
      await sql`
        INSERT INTO branch_stocks (branch_id, inventory_item_id, stock_qty, min_stock_qty)
        VALUES (${branchId}, ${item.id}, ${stockQty}, ${minStockQty})
        ON CONFLICT (branch_id, inventory_item_id) DO UPDATE SET
          stock_qty = branch_stocks.stock_qty + EXCLUDED.stock_qty,
          min_stock_qty = EXCLUDED.min_stock_qty,
          updated_at = NOW()
      `;

      return NextResponse.json({ success: true, itemId: item.id });
    }

    // 2. ทำรายการเคลื่อนไหวสต๊อก (รับเข้า / เบิกออก / คืนของ / โอนย้ายสาขา)
    const txType = ["in", "out", "return", "transfer"].includes(body.tx_type)
      ? body.tx_type
      : "out";
    const inventoryItemId = Number(body.inventory_item_id);
    const branchId = Number(body.branch_id);
    const targetBranchId = body.target_branch_id ? Number(body.target_branch_id) : null;
    const qty = Number(body.qty || 0);
    const repairJobId = body.repair_job_id ? Number(body.repair_job_id) : null;
    const userId = viewer.id;
    if (!globalAccess && (branchId !== viewer.branch_id || targetBranchId !== null)) {
      return NextResponse.json({ error: "ไม่มีสิทธิ์ทำรายการข้ามสาขา" }, { status: 403 });
    }
    if (repairJobId) {
      const [job] = await sql`SELECT id FROM repair_jobs WHERE id = ${repairJobId} AND branch_id = ${branchId}`;
      if (!job) return NextResponse.json({ error: "ไม่พบใบงานของสาขานี้" }, { status: 400 });
    }
    const plate = String(body.manual_plate || "").trim().slice(0, 80);
    const requesterId = Number(body.requester_id || 0);
    let requester = "";
    if (txType === "out") {
      const [staff] = await sql`SELECT full_name FROM users WHERE id = ${requesterId}
        AND branch_id = ${branchId} AND is_active = TRUE`;
      if (!staff) return NextResponse.json({ error: "กรุณาเลือกผู้เบิกของสาขานี้" }, { status: 400 });
      requester = String(staff.full_name);
    }
    if (!Number.isSafeInteger(inventoryItemId) || inventoryItemId <= 0 || !Number.isSafeInteger(branchId) || branchId <= 0 ||
      !Number.isFinite(qty) || qty <= 0 || (repairJobId && plate) ||
      (txType === "transfer" && (!targetBranchId || targetBranchId === branchId))) {
      return NextResponse.json({ error: "กรุณาตรวจวัสดุ สาขา จำนวน และข้อมูลรถ" }, { status: 400 });
    }
    const note = [requester && `ผู้เบิก: ${requester}`, plate && `ทะเบียนที่กรอก: ${plate}`, String(body.note || "").trim()].filter(Boolean).join(" · ") || null;
    const deduct = txType === "out" || txType === "transfer";
    const [saved] = await sql`
      WITH deducted AS (
        UPDATE branch_stocks SET stock_qty = stock_qty - ${qty}, updated_at = NOW()
        WHERE ${deduct} AND branch_id = ${branchId} AND inventory_item_id = ${inventoryItemId}
          AND stock_qty >= ${qty}
        RETURNING stock_qty
      ), received AS (
        INSERT INTO branch_stocks (branch_id, inventory_item_id, stock_qty, min_stock_qty)
        SELECT CASE WHEN ${deduct} THEN ${targetBranchId}::int ELSE ${branchId} END, ${inventoryItemId}, ${qty}, 0
        WHERE NOT ${deduct} OR (${txType} = 'transfer' AND EXISTS (SELECT 1 FROM deducted))
        ON CONFLICT (branch_id, inventory_item_id) DO UPDATE SET
          stock_qty = branch_stocks.stock_qty + EXCLUDED.stock_qty, updated_at = NOW()
        RETURNING stock_qty
      ), entry AS (
        INSERT INTO stock_transactions (branch_id, target_branch_id, inventory_item_id, tx_type, qty, repair_job_id, user_id, note)
        SELECT ${branchId}, ${targetBranchId}, ${inventoryItemId}, ${txType}, ${qty}, ${repairJobId}, ${userId}, ${note}
        WHERE EXISTS (SELECT 1 FROM deducted) OR EXISTS (SELECT 1 FROM received)
        RETURNING id
      )
      SELECT entry.id, COALESCE((SELECT stock_qty FROM deducted), (SELECT stock_qty FROM received)) AS balance,
        b.branch_name, i.part_name
      FROM entry JOIN branches b ON b.id = ${branchId} JOIN inventory_items i ON i.id = ${inventoryItemId}
    `;
    if (!saved) return NextResponse.json({ error: "ยอดคงเหลือในสาขาไม่เพียงพอ" }, { status: 409 });
    return NextResponse.json({ success: true, ...saved });
  } catch (err) {
    console.error("POST /api/stock error:", err);
    return NextResponse.json({ error: "บันทึกรายการสต๊อกไม่สำเร็จ" }, { status: 500 });
  }
}
