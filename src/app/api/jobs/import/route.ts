import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { sql } from "@/lib/db";
import { getSessionUser, isGlobalAdmin } from "@/lib/auth";

function parseExcelDate(val: unknown): string | null {
  if (!val) return null;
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
    .split(",")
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
    const sheetName = wb.SheetNames.includes("Selected_Repair_Jobs")
      ? "Selected_Repair_Jobs"
      : wb.SheetNames[0];

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
      defval: "",
    });

    if (formData.get("mode") === "preview") {
      const preview = rows.slice(0, 20).map((row) => ({
        plate: String(row["ทะเบียนรถ"] || row["ทะเบียน"] || row["license_plate"] || "").trim(),
        erpId: String(row["ID"] || row["id"] || row["ERP_ID"] || row["erp_job_id"] || "").trim(),
      }));
      return NextResponse.json({ preview, totalRows: rows.length });
    }

    const [batch] = await sql`
      INSERT INTO excel_import_batches (branch_id, file_name, imported_by, total_rows)
      VALUES (${branchId}, ${file.name}, ${importedBy}, ${rows.length})
      RETURNING id
    `;

    let insertedRows = 0;
    let updatedRows = 0;

    for (let idx = 0; idx < rows.length; idx++) {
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

      // อ่านคอลัมน์ ID เป็นหลัก (หากไฟล์เดิมยังไม่มี ID ให้สร้างรหัสอ้างอิงจากทะเบียน + วันเข้าซ่อม)
      const rawErpId = String(
        row["ID"] || row["id"] || row["ERP_ID"] || row["erp_job_id"] || ""
      ).trim();
      const erpJobId = rawErpId
        ? `ERP-${rawErpId.replace(/^ERP-/i, "")}`
        : `ERP-${licensePlate}-${checkInDate || idx + 1}`;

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
    });
  } catch (err) {
    console.error("POST /api/jobs/import error:", err);
    return NextResponse.json({ error: "นำเข้าไฟล์ Excel ไม่สำเร็จ" }, { status: 500 });
  }
}