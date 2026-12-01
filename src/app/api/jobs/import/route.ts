import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { sql } from "@/lib/db";
import { getSessionUser, isGlobalAdmin } from "@/lib/auth";

const sourceHeaders: Record<string, string[]> = {
  "ID": [
    "id",
    "ERP_ID",
    "ERP Job ID",
    "Job ID",
    "Work Order ID",
    "Repair Job ID",
    "JobID",
    "ID ใบงาน",
    "ใบงาน ID",
    "รหัสใบงาน",
    "เลขที่ใบงาน",
    "เลขใบงาน",
    "เลขงาน ERP",
    "รหัสงาน ERP",
    "เลขงาน",
    "รหัสงาน",
    "Job Order No",
    "job_order_no",
    "เลขใบสั่งซ่อม",
    "เลขที่ใบสั่งซ่อม",
    "เลขจ๊อบ",
    "Job No"
  ],
  "ทะเบียนรถ": [
    "ทะเบียน",
    "license_plate",
    "car_plate",
    "เลขทะเบียน",
    "เลขทะเบียนรถ"
  ],
  "สเตตัส": [
    "สถานะ",
    "สถานะงาน",
    "สถานะงานซ่อม",
    "job_status"
  ],
  "ส่งต่อแผนก": [
    "department_routing",
    "ส่งต่อ",
    "แผนกที่ส่งต่อ"
  ],
  "วันที่รถเข้า": [
    "รถเข้า",
    "วันที่เข้า",
    "วันรถเข้า",
    "arrived_date",
    "วันที่เข้าซ่อม"
  ],
  "เป้าเสร็จ": [
    "เป้าซ่อมเสร็จ",
    "กำหนดเสร็จ",
    "วันที่กำหนดเสร็จ",
    "target_finish_date",
    "expected_finish_date"
  ],
  "เสร็จจริง": [
    "วันซ่อมเสร็จจริง",
    "ซ่อมเสร็จจริง",
    "วันที่ซ่อมเสร็จ",
    "actual_finish_date",
    "repair_finish_date"
  ],
  "ส่งมอบ": [
    "วันส่งมอบ",
    "วันที่ส่งมอบ",
    "delivery_date"
  ],
  "ยี่ห้อ": [
    "ยี่ห้อ/รุ่น",
    "ยี่ห้อรถ",
    "car_brand"
  ],
  "รุ่น": [
    "รุ่นรถ",
    "car_model"
  ],
  "สีรถ": [
    "สี",
    "car_color"
  ],
  "เลขตัวถัง/เครื่อง": [
    "เลขตัวถัง (VIN)",
    "เลขตัวถัง",
    "VIN",
    "vin_no"
  ],
  "SA หลัก": [
    "SA",
    "sa_owner",
    "ผู้รับรถ"
  ],
  "หมายเหตุ": [
    "notes",
    "repair_notes"
  ],
  "ชิ้นหลัก": [
    "ชิ้นส่วนหลัก",
    "รายการชิ้นหลัก",
    "main_part_name"
  ],
  "ชิ้นรอง": [
    "ชิ้นส่วนรอง",
    "รายการชิ้นรอง",
    "sub_part_name"
  ]
};

function normalizeHeader(value: unknown): string {
  return String(value ?? "").normalize("NFKC").toLowerCase().replace(/[\s_\-\uFEFF]+/g, "");
}

function readSourceRows(workbook: XLSX.WorkBook): Record<string, unknown>[] | null {
  const names = [...new Set(["Selected_Repair_Jobs", ...workbook.SheetNames])];
  for (const name of names) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
    const plateHeaders = ["ทะเบียนรถ", ...sourceHeaders["ทะเบียนรถ"]].map(normalizeHeader);
    const headerIndex = matrix.slice(0, 20).findIndex((row) => row.some((cell) => plateHeaders.includes(normalizeHeader(cell))));
    if (headerIndex < 0) continue;
    const headers = matrix[headerIndex].map(normalizeHeader);
    const mapping = Object.entries(sourceHeaders).map(([name, aliases]) => ({
      name, indices: [...new Set([name, ...aliases].map((alias) => headers.indexOf(normalizeHeader(alias))).filter((index) => index >= 0))],
    }));
    return matrix.slice(headerIndex + 1).map((row) => Object.fromEntries(mapping.map(({ name, indices }) => [
      name, indices.map((index) => row[index]).find((value) => value != null && String(value).trim() !== "" && String(value).trim() !== "-") ?? "",
    ])));
  }
  return null;
}

function sourceJobId(row: Record<string, unknown>): string {
  const raw = String(row.ID ?? "").trim().replace(/^ERP-/i, "").trim();
  if (raw) return `ERP-${raw}`;
  const plate = String(row["ทะเบียนรถ"] ?? "").trim();
  const date = parseExcelDate(row["วันที่รถเข้า"]);
  return plate && date ? `ERP-${plate}-${date}` : "";
}

function parseExcelDate(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === "number") {
    const excel = XLSX.SSF.parse_date_code(val);
    return excel && excel.y >= 1900 && excel.m >= 1 && excel.d >= 1
      ? `${excel.y}-${String(excel.m).padStart(2, "0")}-${String(excel.d).padStart(2, "0")}`
      : null;
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (!str || str === "-") return null;

  const slash = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    const d = slash[1].padStart(2, "0");
    const m = slash[2].padStart(2, "0");
    let y = Number(slash[3]);
    if (y > 2500) y -= 543;
    return `${y}-${m}-${d}`;
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  return null;
}

function splitParts(raw: unknown): string[] {
  if (!raw) return [];
  const str = String(raw).trim();
  if (!str || str === "-") return [];
  return str
    .split(/[,;\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "-");
}

export async function POST(req: NextRequest) {
  try {
    const viewer = await getSessionUser();
    if (!viewer) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    const globalAccess = isGlobalAdmin(viewer.role);
    if (!globalAccess && !viewer.branch_id) {
      return NextResponse.json({ error: "บัญชีนี้ยังไม่ได้กำหนดสาขา" }, { status: 403 });
    }
    const formData = await req.formData();
    const file = formData.get("file");
    const rawBranchId = String(formData.get("branch_id") || "");

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "กรุณาเลือกไฟล์ Excel (.xlsx)" }, { status: 400 });
    }

    let branchId = globalAccess ? (rawBranchId && rawBranchId !== "ALL" ? Number(rawBranchId) : null) : viewer.branch_id;
    if (!branchId) {
      const [hq] = await sql`SELECT id FROM branches ORDER BY id ASC LIMIT 1`;
      branchId = Number(hq?.id || 1);
    }
    const importedBy = viewer.id;

    const buffer = Buffer.from(await file.arrayBuffer());
    const wb = XLSX.read(buffer, { type: "buffer" });
    const rows = readSourceRows(wb);
    if (!rows) {
      return NextResponse.json({ error: "ไม่พบหัวคอลัมน์ทะเบียนรถในไฟล์ Excel" }, { status: 400 });
    }

    const selection = rows.map((row, index) => {
      const plate = String(row["ทะเบียนรถ"] || "").trim();
      const erpId = sourceJobId(row);
      const status = String(row["สเตตัส"] || "");
      const dept = String(row["ส่งต่อแผนก"] || "").trim();
      return { index, plate, erpId, eligible: !!(plate && plate !== "-" && erpId && !status.includes("ยกเลิก") &&
        (!dept || dept === "ซ่อม" || status.includes("ส่งมอบ"))) };
    });
    const ids = [...new Set(selection.filter((row) => row.eligible).map((row) => row.erpId))];
    const existingJobs = ids.length ? await sql`SELECT erp_job_id, branch_id FROM repair_jobs WHERE erp_job_id = ANY(${ids}::text[])` : [];
    const existingBranches = new Map(existingJobs.map((job) => [String(job.erp_job_id), Number(job.branch_id)]));
    const counts = new Map<string, number>();
    for (const row of selection) if (row.eligible) counts.set(row.erpId, (counts.get(row.erpId) ?? 0) + 1);
    const preview = selection.map((row) => ({ ...row,
      duplicate: existingBranches.has(row.erpId),
      repeated: (counts.get(row.erpId) ?? 0) > 1,
      blocked: !row.eligible || (existingBranches.has(row.erpId) && existingBranches.get(row.erpId) !== Number(branchId)),
    }));
    if (formData.get("mode") === "preview") return NextResponse.json({ preview, totalRows: rows.length });

    let selected: unknown;
    try { selected = JSON.parse(String(formData.get("selected_rows") ?? "null")); } catch { selected = null; }
    if (!Array.isArray(selected) || selected.length === 0 || selected.some((i) => !Number.isSafeInteger(i) || !preview[i] || preview[i].blocked)) {
      return NextResponse.json({ error: "กรุณาเลือกใบงานที่นำเข้าได้ หรือตรวจไฟล์ใหม่หากมีข้อมูลเปลี่ยน" }, { status: 400 });
    }
    const selectedRows = [...new Set<number>(selected)];
    if (new Set(selectedRows.map((i) => preview[i].erpId)).size !== selectedRows.length) {
      return NextResponse.json({ error: "เลือกได้เพียงหนึ่งแถวต่อเลขใบงานเดียวกัน" }, { status: 400 });
    }

    const [batch] = await sql`
      INSERT INTO excel_import_batches (branch_id, file_name, imported_by, total_rows)
      VALUES (${branchId}, ${file.name}, ${importedBy}, ${selectedRows.length})
      RETURNING id
    `;

    let insertedRows = 0;
    let updatedRows = 0;

    for (const idx of selectedRows) {
      const row = rows[idx];
      const licensePlate = String(
        row["ทะเบียนรถ"] || row["ทะเบียน"] || row["license_plate"] || ""
      ).trim();
      if (!licensePlate || licensePlate === "-") continue;

      const jobStatus = String(row["สเตตัส"] || row["สถานะ"] || "09.จอดรอเข้าซ่อม").trim();
      if (jobStatus.includes("ยกเลิก")) continue;

      // คัดกรองตามลอจิก ERP เดิม: เอาเฉพาะรถแผนกซ่อม (หรือถ้าไม่ได้ระบุคอลัมน์ส่งต่อแผนกให้นำเข้าได้)
      const forwardDept = String(row["ส่งต่อแผนก"] || "").trim();
      if (forwardDept && forwardDept !== "ซ่อม" && !jobStatus.includes("ส่งมอบ")) {
        continue;
      }

      const checkInDate = parseExcelDate(row["วันที่รถเข้า"] || row["รถเข้า"]);
      const targetDate = parseExcelDate(row["เป้าเสร็จ"] || row["เป้าซ่อมเสร็จ"]);
      const actualDate = parseExcelDate(row["เสร็จจริง"] || row["วันซ่อมเสร็จจริง"]);
      const deliveredDate = parseExcelDate(row["ส่งมอบ"]);

      const erpJobId = sourceJobId(row);
      if (!erpJobId) continue;

      const brand = String(row["ยี่ห้อ"] || row["ยี่ห้อ/รุ่น"] || "").trim() || null;
      const model = String(row["รุ่น"] || "").trim() || null;
      const color = String(row["สีรถ"] || "").trim() || null;
      const vinNo =
        String(row["เลขตัวถัง/เครื่อง"] || row["เลขตัวถัง (VIN)"] || "").trim() || null;
      const saName = String(row["SA หลัก"] || row["SA"] || "").trim() || null;
      const remarks = String(row["หมายเหตุ"] || "").trim() || null;

      const [existing] = await sql`
        SELECT id, branch_id FROM repair_jobs WHERE erp_job_id = ${erpJobId} LIMIT 1
      `;

      if (existing && Number(existing.branch_id) !== branchId) continue;
      if (existing) {
        // อัปเดตเฉพาะข้อมูลอ้างอิงจาก ERP โดยไม่ทับสถานีและชิ้นงานที่จัดการไว้แล้วในระบบเรา
        await sql`
          UPDATE repair_jobs
          SET
            import_batch_id = ${batch.id},
            license_plate = ${licensePlate},
            brand = COALESCE(${brand}, brand),
            model = COALESCE(${model}, model),
            color = COALESCE(${color}, color),
            vin_no = COALESCE(${vinNo}, vin_no),
            sa_name = COALESCE(${saName}, sa_name),
            check_in_date = COALESCE(${checkInDate}::date, check_in_date),
            target_finish_date = COALESCE(${targetDate}::date, target_finish_date),
            remarks = COALESCE(${remarks}, remarks),
            updated_at = NOW()
          WHERE id = ${existing.id}
        `;
        updatedRows++;
      } else {
        const [inserted] = await sql`
          INSERT INTO repair_jobs (
            erp_job_id, branch_id, import_batch_id, license_plate,
            brand, model, color, vin_no, sa_name,
            check_in_date, target_finish_date, actual_finish_date, delivered_date,
            current_station, job_status, remarks
          )
          VALUES (
            ${erpJobId}, ${branchId}, ${batch.id}, ${licensePlate},
            ${brand}, ${model}, ${color}, ${vinNo}, ${saName},
            ${checkInDate}::date, ${targetDate}::date, ${actualDate}::date, ${deliveredDate}::date,
            'ส่งจ๊อบ', ${jobStatus}, ${remarks}
          )
          RETURNING id
        `;
        insertedRows++;

        const mainList = splitParts(row["ชิ้นหลัก"]);
        const subList = splitParts(row["ชิ้นรอง"]);

        for (const [category, names] of [["main", mainList], ["sub", subList]] as const) {
          for (const name of new Set(names)) {
            await sql`INSERT INTO job_board_parts (repair_job_id, part_category, part_name, qty)
              VALUES (${inserted.id}, ${category}, ${name}, 1)
              ON CONFLICT (repair_job_id, part_category, part_name) DO NOTHING`;
          }
        }
        for (const pName of mainList) {
          await sql`
            INSERT INTO job_station_parts (
              repair_job_id, station_code, part_category, part_name, qty, part_status
            )
            VALUES (${inserted.id}, 'ส่งจ๊อบ', 'main', ${pName}, 1, 'pending')
          `;
        }
        for (const pName of subList) {
          await sql`
            INSERT INTO job_station_parts (
              repair_job_id, station_code, part_category, part_name, qty, part_status
            )
            VALUES (${inserted.id}, 'ส่งจ๊อบ', 'sub', ${pName}, 1, 'pending')
          `;
        }
      }
    }

    await sql`
      UPDATE excel_import_batches
      SET inserted_rows = ${insertedRows}, updated_rows = ${updatedRows}
      WHERE id = ${batch.id}
    `;

    return NextResponse.json({
      fileName: file.name,
      totalRows: rows.length,
      insertedRows,
      updatedRows,
      skippedRows: selectedRows.length - insertedRows - updatedRows,
    });
  } catch (err) {
    console.error("POST /api/jobs/import error:", err);
    return NextResponse.json({ error: "นำเข้าไฟล์ Excel ไม่สำเร็จ" }, { status: 500 });
  }
}