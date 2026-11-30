import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { getSql } from "@/lib/db";
import { canAccessBranch, canAccessModule, getUser } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const clean = (value: unknown) => String(value ?? "").trim();
const key = (value: unknown) => clean(value).toLowerCase().normalize("NFKC").replace(/[\s\-./]+/g, "_");
const aliases: Record<string, string[]> = {
  erp_report_id: ["erp_report_id", "report_id", "id", "รหัสใบงาน", "ไอดี"],
  job_no: ["job_no", "job_order_no", "quotation_no", "qt_no", "so_no", "เลขที่งาน", "เลขใบงาน"],
  branch_name: ["branch_name", "branch", "สาขา"],
  plate_number: ["plate_number", "car_plate", "ทะเบียน", "ทะเบียนรถ"],
  make: ["make", "car_brand", "ยี่ห้อ"],
  model: ["model", "car_model", "รุ่น"],
  vin_no: ["vin_no", "vin", "เลขตัวถัง"],
  customer_name: ["customer_name", "ชื่อลูกค้า"],
  received_at: ["received_at", "arrived_date", "vehicleonsite", "วันที่รับรถ", "วันรถเข้า"],
  estimated_completion: ["estimated_completion", "target_finish_date", "กำหนดเสร็จ", "วันกำหนดเสร็จ"],
  repair_finished_at: ["repair_finished_at", "repair_finish_date", "actual_finish_date", "วันที่ซ่อมเสร็จ", "วันซ่อมเสร็จ"],
  delivered_at: ["delivered_at", "delivery_date", "วันที่ส่งมอบ", "วันส่งมอบ"],
  erp_status: ["erp_status", "job_status", "status", "สถานะ"],
  main_part_name: ["main_part_name", "main_parts", "ชิ้นส่วนหลัก"],
  main_part_qty: ["main_part_qty", "จำนวนชิ้นหลัก"],
  sub_part_name: ["sub_part_name", "sub_parts", "ชิ้นส่วนรอง"],
  sub_part_qty: ["sub_part_qty", "จำนวนชิ้นรอง"],
  notes: ["notes", "repair_notes", "หมายเหตุ"],
};

function readDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) return value.toISOString().slice(0, 10);
  const text = clean(value);
  if (!text) return null;
  if (/^\d+(\.\d+)?$/.test(text)) {
    const date = XLSX.SSF.parse_date_code(Number(text));
    if (date) return `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
  }
  const match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (match) {
    const year = Number(match[3]) > 2400 ? Number(match[3]) - 543 : Number(match[3]);
    return `${year}-${String(match[2]).padStart(2, "0")}-${String(match[1]).padStart(2, "0")}`;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString().slice(0, 10);
}

function splitParts(value: unknown, quantity: unknown) {
  const names = clean(value).split(/[,;\n\r]+/).map((name) => name.trim()).filter(Boolean);
  if (!names.length) return [];
  const qty = Number(quantity);
  return names.map((partName, index) => ({ part_name: partName, source_position: index, quantity: names.length === 1 && Number.isFinite(qty) && qty > 0 ? qty : 1 }));
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    if (!canAccessModule(user, "JOBS")) return NextResponse.json({ error: "ไม่มีสิทธิ์นำเข้ารถ" }, { status: 403 });
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "กรุณาเลือกไฟล์ Excel" }, { status: 400 });
    if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: "ไฟล์ต้องมีขนาดไม่เกิน 10 MB" }, { status: 413 });
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    const sheet = workbook.Sheets.Selected_Repair_Jobs || workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) return NextResponse.json({ error: "ไม่พบ worksheet ในไฟล์" }, { status: 400 });
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });
    if (matrix.length < 2) return NextResponse.json({ error: "ไม่พบแถวข้อมูลในไฟล์" }, { status: 400 });
    const headers = (matrix[0] as unknown[]).map(key);
    const col = Object.fromEntries(Object.entries(aliases).map(([field, candidates]) => [field, headers.findIndex((header) => candidates.includes(header))])) as Record<string, number>;
    const rows: Array<Record<string, any>> = [];
    const errors: string[] = [];
    const seen = new Set<string>();

    matrix.slice(1).forEach((values, index) => {
      const source = (field: string) => col[field] >= 0 ? (values as unknown[])[col[field]] : "";
      if ((values as unknown[]).every((value) => clean(value) === "")) return;
      const rowNo = index + 2;
      const erp_report_id = clean(source("erp_report_id"));
      const job_no = clean(source("job_no")) || erp_report_id;
      const plate_number = clean(source("plate_number"));
      const branch_name = clean(source("branch_name"));
      const received_at = readDate(source("received_at"));
      const estimated_completion = readDate(source("estimated_completion"));
      const repair_finished_at = readDate(source("repair_finished_at"));
      const delivered_at = readDate(source("delivered_at"));
      if (!/^\d+$/.test(erp_report_id)) errors.push(`แถว ${rowNo}: ต้องมี ID ใบงานตัวเลขจากระบบหลัก`);
      if (!job_no || !plate_number) errors.push(`แถว ${rowNo}: ต้องมีเลขใบงานและทะเบียนรถ`);
      if (!branch_name || !canAccessBranch(user, branch_name)) errors.push(`แถว ${rowNo}: ไม่พบสาขาหรือไม่มีสิทธิ์นำเข้าสาขานี้`);
      for (const [field, rawValue, parsed] of [["received_at", source("received_at"), received_at], ["estimated_completion", source("estimated_completion"), estimated_completion], ["repair_finished_at", source("repair_finished_at"), repair_finished_at], ["delivered_at", source("delivered_at"), delivered_at]] as const) {
        if (clean(rawValue) && !parsed) errors.push(`แถว ${rowNo}: วันที่ ${field} อ่านไม่ได้`);
      }
      for (const [field, rawValue] of [["main_part_qty", source("main_part_qty")], ["sub_part_qty", source("sub_part_qty")]] as const) {
        const qty = clean(rawValue) ? Number(rawValue) : 0;
        if (!Number.isFinite(qty) || qty < 0) errors.push(`แถว ${rowNo}: ${field} ต้องเป็นจำนวนตั้งแต่ 0 ขึ้นไป`);
      }
      if (seen.has(erp_report_id)) errors.push(`แถว ${rowNo}: ID ใบงานซ้ำในไฟล์ (${erp_report_id})`);
      if (erp_report_id) seen.add(erp_report_id);
      rows.push({
        erp_report_id, job_no, branch_name, plate_number,
        make: clean(source("make")), model: clean(source("model")), vin_no: clean(source("vin_no")), customer_name: clean(source("customer_name")),
        received_at, estimated_completion, repair_finished_at, delivered_at, erp_status: clean(source("erp_status")), notes: clean(source("notes")),
        main_part_name: clean(source("main_part_name")), main_part_qty: Number(source("main_part_qty")) || 0,
        sub_part_name: clean(source("sub_part_name")), sub_part_qty: Number(source("sub_part_qty")) || 0,
        parts: [
          ...splitParts(source("main_part_name"), source("main_part_qty")).map((part) => ({ ...part, part_group: "MAIN" })),
          ...splitParts(source("sub_part_name"), source("sub_part_qty")).map((part) => ({ ...part, part_group: "SUB" })),
        ],
      });
    });
    if (errors.length) return NextResponse.json({ error: "พบข้อมูลไม่ถูกต้อง จึงยังไม่บันทึกแถวใด", details: errors.slice(0, 100) }, { status: 400 });
    if (!rows.length) return NextResponse.json({ error: "ไม่มีแถวข้อมูลที่นำเข้าได้" }, { status: 400 });

    const sql = getSql();
    const batch = await sql`INSERT INTO repair_ops_import_batches (file_name,imported_by,row_count) VALUES (${file.name.slice(0,255)},${user.employeeId},${rows.length}) RETURNING id`;
    const queries = [] as ReturnType<typeof sql>[];
    for (const row of rows) {
      queries.push(sql`INSERT INTO repair_ops_jobs (erp_report_id,job_no,branch_name,plate_number,make,model,vin_no,customer_name,received_at,estimated_completion,repair_finished_at,delivered_at,erp_status,main_part_name,main_part_qty,sub_part_name,sub_part_qty,notes) VALUES (${row.erp_report_id}::bigint,${row.job_no},${row.branch_name},${row.plate_number},${row.make || null},${row.model || null},${row.vin_no || null},${row.customer_name || null},${row.received_at}::date,${row.estimated_completion}::date,${row.repair_finished_at}::date,${row.delivered_at}::date,${row.erp_status || null},${row.main_part_name || null},${row.main_part_qty},${row.sub_part_name || null},${row.sub_part_qty},${row.notes || null}) ON CONFLICT (erp_report_id) DO UPDATE SET job_no=EXCLUDED.job_no,branch_name=EXCLUDED.branch_name,plate_number=EXCLUDED.plate_number,make=EXCLUDED.make,model=EXCLUDED.model,vin_no=EXCLUDED.vin_no,customer_name=EXCLUDED.customer_name,received_at=EXCLUDED.received_at,estimated_completion=EXCLUDED.estimated_completion,repair_finished_at=EXCLUDED.repair_finished_at,delivered_at=EXCLUDED.delivered_at,erp_status=EXCLUDED.erp_status,main_part_name=EXCLUDED.main_part_name,main_part_qty=EXCLUDED.main_part_qty,sub_part_name=EXCLUDED.sub_part_name,sub_part_qty=EXCLUDED.sub_part_qty,notes=EXCLUDED.notes,assignment_completed_at=NULL,assignment_completed_by=NULL,imported_at=clock_timestamp(),updated_at=clock_timestamp()`);
      queries.push(sql`INSERT INTO repair_ops_import_items (batch_id,erp_report_id,branch_name) VALUES (${batch[0].id},${row.erp_report_id}::bigint,${row.branch_name}) ON CONFLICT (batch_id,erp_report_id) DO NOTHING`);
      for (const part of row.parts) queries.push(sql`INSERT INTO repair_ops_job_parts (erp_report_id,part_group,source_position,part_name,quantity) VALUES (${row.erp_report_id}::bigint,${part.part_group},${part.source_position},${part.part_name},${part.quantity}) ON CONFLICT (erp_report_id,part_group,source_position) DO UPDATE SET part_name=EXCLUDED.part_name,quantity=EXCLUDED.quantity,updated_at=clock_timestamp()`);
      queries.push(sql`DELETE FROM repair_ops_job_parts WHERE erp_report_id=${row.erp_report_id}::bigint AND NOT ((part_group='MAIN' AND source_position=ANY(${row.parts.filter((p: any) => p.part_group === "MAIN").map((p: any) => p.source_position)}::int[])) OR (part_group='SUB' AND source_position=ANY(${row.parts.filter((p: any) => p.part_group === "SUB").map((p: any) => p.source_position)}::int[])))`);
    }
    await sql.transaction(queries);
    await sql`INSERT INTO repair_ops_audit_log (employee_id,action,entity_type,entity_id,details) VALUES (${user.employeeId},'IMPORT_JOBS','IMPORT_BATCH',${String(batch[0].id)},${JSON.stringify({ file_name: file.name, rows: rows.length })}::jsonb)`;
    return NextResponse.json({ imported: rows.length, worksheet: workbook.SheetNames[0] });
  } catch (error) {
    console.error("jobs Excel import failed", error);
    return NextResponse.json({ error: "Import ไม่สำเร็จ ตรวจสอบรูปแบบไฟล์และการเชื่อมต่อฐานข้อมูล" }, { status: 500 });
  }
}
