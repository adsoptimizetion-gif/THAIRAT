import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";

export async function GET() {
  try {
    const items = await sql`
      SELECT id, part_code, part_name, stock_qty, min_stock_qty, unit_price
      FROM inventory_items
      ORDER BY id ASC
    `;

    const transactions = await sql`
      SELECT
        t.id,
        t.tx_date::text,
        t.inventory_id,
        i.part_code,
        i.part_name,
        t.tx_type,
        t.qty,
        t.job_order_id,
        r.license_plate,
        t.employee_id,
        e.full_name AS employee_name,
        t.note
      FROM stock_transactions t
      JOIN inventory_items i ON i.id = t.inventory_id
      LEFT JOIN repair_jobs r ON r.id = t.job_order_id
      LEFT JOIN employees e ON e.id = t.employee_id
      ORDER BY t.tx_date DESC, t.id DESC
      LIMIT 30
    `;

    return NextResponse.json({
      items: items.map((i) => ({
        ...i,
        stock_qty: Number(i.stock_qty ?? 0),
        min_stock_qty: Number(i.min_stock_qty ?? 0),
        unit_price: Number(i.unit_price ?? 0),
      })),
      transactions: transactions.map((t) => ({
        ...t,
        qty: Number(t.qty ?? 0),
      })),
    });
  } catch (err) {
    console.error("GET /api/inventory error:", err);
    return NextResponse.json({ error: "Failed to load inventory" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // เพิ่มรายการอะไหล่ใหม่เข้าสต๊อกหลัก
    if (body.action === "create_item") {
      const { part_code, part_name, stock_qty, min_stock_qty, unit_price } = body;
      if (!part_code || !part_name) {
        return NextResponse.json({ error: "กรอกรหัสและชื่ออะไหล่ให้ครบ" }, { status: 400 });
      }
      const [created] = await sql`
        INSERT INTO inventory_items (part_code, part_name, stock_qty, min_stock_qty, unit_price)
        VALUES (
          ${String(part_code).trim()},
          ${String(part_name).trim()},
          ${Number(stock_qty || 0)},
          ${Number(min_stock_qty || 0)},
          ${Number(unit_price || 0)}
        )
        ON CONFLICT (part_code) DO UPDATE SET
          part_name = EXCLUDED.part_name,
          min_stock_qty = EXCLUDED.min_stock_qty,
          unit_price = EXCLUDED.unit_price
        RETURNING *
      `;
      return NextResponse.json({ item: created });
    }

    // บันทึกรับเข้า (in) หรือ เบิกออก (out)
    const inventoryId = Number(body.inventory_id);
    const txType = body.tx_type as "in" | "out";
    const qty = Number(body.qty);
    const jobOrderId = body.job_order_id ? Number(body.job_order_id) : null;
    const employeeId = body.employee_id ? Number(body.employee_id) : null;
    const note = body.note ? String(body.note).trim() : null;

    if (!inventoryId || !["in", "out"].includes(txType) || !(qty > 0)) {
      return NextResponse.json({ error: "ข้อมูลรับเข้า-เบิกออกไม่ถูกต้อง" }, { status: 400 });
    }

    const [current] = await sql`
      SELECT id, stock_qty FROM inventory_items WHERE id = ${inventoryId}
    `;
    if (!current) {
      return NextResponse.json({ error: "ไม่พบรายการอะไหล่" }, { status: 404 });
    }

    const currentQty = Number(current.stock_qty ?? 0);
    if (txType === "out" && currentQty < qty) {
      return NextResponse.json({ error: "ยอดคงเหลือในสต๊อกไม่เพียงพอสำหรับเบิกออก" }, { status: 400 });
    }

    const nextQty = txType === "in" ? currentQty + qty : currentQty - qty;

    await sql`
      UPDATE inventory_items SET stock_qty = ${nextQty} WHERE id = ${inventoryId}
    `;

    const [tx] = await sql`
      INSERT INTO stock_transactions (inventory_id, tx_type, qty, job_order_id, employee_id, note)
      VALUES (${inventoryId}, ${txType}, ${qty}, ${jobOrderId}, ${employeeId}, ${note})
      RETURNING *
    `;

    return NextResponse.json({ transaction: tx, stock_qty: nextQty });
  } catch (err) {
    console.error("POST /api/inventory error:", err);
    return NextResponse.json({ error: "Failed to record stock transaction" }, { status: 500 });
  }
}