import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { sql } from "@/lib/db";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";



function parseThaiOrSlashDate(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (!str || str === "-") return null;
  const serial = typeof val === "number" ? val : /^\\d+(\\.\\d+)?$/.test(str) ? Number(str) : null;
  if (serial !== null) {
    const excelDate = XLSX.SSF.parse_date_code(serial);
    if (excelDate) {
      const year = excelDate.y > 2500 ? excelDate.y - 543 : excelDate.y;
      return `${year}-${String(excelDate.m).padStart(2, "0")}-${String(excelDate.d).padStart(2, "0")}`;
    }
  }

  const slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const day = slashMatch[1].padStart(2, "0");
    const month = slashMatch[2].padStart(2, "0");
    let year = Number(slashMatch[3]);
    if (year > 2500) year -= 543;
    return `${year}-${month}-${day}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function splitParts(raw: unknown): string[] {
  if (!raw) return [];
  const str = String(raw).trim();
  if (!str || str === "-") return [];
  return str
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item !== "-");
}

export async function POST(req: NextRequest) {
  try {
    const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
    if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    const formData = await req.formData();
    const branchId = Number(formData.get("branch_id"));
    if (!Number.isInteger(branchId) || branchId < 1) return NextResponse.json({ error: "กรุณาเลือกสาขาก่อนนำเข้า" }, { status: 400 });
    const allowed = await sql`SELECT id FROM repair_ops_branches b WHERE b.id=${branchId} AND b.is_active=TRUE AND (
      ${session.role === "OWNER" || session.role === "ADMIN"}
      OR b.id=(SELECT branch_id FROM repair_ops_user_accounts WHERE id=${session.userId}::bigint)
      OR b.id IN(SELECT branch_id FROM repair_ops_user_branch_access WHERE user_id=${session.userId}::bigint)
    )`;
    if (!allowed.length) return NextResponse.json({ error: "ไม่มีสิทธิ์นำเข้าข้อมูลสาขานี้" }, { status: 403 });
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "กรุณาเลือกไฟล์ Excel (.xlsx)" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames.includes("Selected_Repair_Jobs")
      ? "Selected_Repair_Jobs"
      : workbook.SheetNames[0];

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
      defval: "",
    });

    const validationErrors: string[] = [];
    rows.forEach((row, index) => {
      if (Object.values(row).every((value) => !String(value ?? "").trim())) return;
      const plate = String(row["ทะเบียนรถ"] ?? "").trim();
      if (!plate) validationErrors.push(`แถว ${index + 2}: ไม่พบทะเบียนรถ`);
      for (const [label, value] of [["วันที่รถเข้า", row["วันที่รถเข้า"]], ["เป้าเสร็จ", row["เป้าเสร็จ"]], ["เสร็จจริง", row["เสร็จจริง"]], ["ส่งมอบ", row["ส่งมอบ"]]] as const) {
        if (String(value ?? "").trim() && !parseThaiOrSlashDate(value)) validationErrors.push(`แถว ${index + 2}: วันที่ในช่อง ${label} ไม่ถูกต้อง`);
      }
    });
    if (!rows.length) return NextResponse.json({ error: "ไม่พบข้อมูลใน worksheet" }, { status: 400 });
    if (validationErrors.length) return NextResponse.json({ error: "ตรวจพบข้อมูลที่ต้องแก้ก่อนนำเข้า", details: validationErrors.slice(0, 100) }, { status: 400 });

    const [batch] = await sql`
      INSERT INTO excel_import_batches (file_name, total_rows, inserted_rows, updated_rows)
      VALUES (${file.name}, ${rows.length}, 0, 0)
      RETURNING id
    `;

    let insertedRows = 0;
    let updatedRows = 0;

    for (const row of rows) {
      const licensePlate = String(row["ทะเบียนรถ"] ?? "").trim();
      if (!licensePlate) continue;

      const seqNoRaw = Number(row["ลำดับ"]);
      const seqNo = Number.isFinite(seqNoRaw) && seqNoRaw > 0 ? seqNoRaw : null;
      const brand = String(row["ยี่ห้อ"] ?? "").trim() || null;
      const model = String(row["รุ่น"] ?? "").trim() || null;
      const color = String(row["สีรถ"] ?? "").trim() || null;
      const vinOrEngineNo = String(row["เลขตัวถัง/เครื่อง"] ?? "").trim() || null;
      const coAssignee = String(row["ผู้รับผิดชอบร่วม"] ?? "").trim();
      const coAssigneeText = coAssignee && coAssignee !== "-" ? coAssignee : null;

      const checkInDate = parseThaiOrSlashDate(row["วันที่รถเข้า"]);
      const targetDate = parseThaiOrSlashDate(row["เป้าเสร็จ"]);
      const completedDate = parseThaiOrSlashDate(row["เสร็จจริง"]);
      const deliveredDate = parseThaiOrSlashDate(row["ส่งมอบ"]);

      const stationProgress = String(row["ความคืบหน้าสถานี"] ?? "").trim() || null;
      const jobStatus = String(row["สเตตัส"] ?? "รอคิว").trim() || "รอคิว";
      const forwardDepartment = String(row["ส่งต่อแผนก"] ?? "").trim() || null;
      const remarks = String(row["หมายเหตุ"] ?? "").trim() || null;

      const existing = await sql`
        SELECT id FROM repair_jobs
        WHERE license_plate = ${licensePlate} AND branch_id = ${branchId}
          AND (${checkInDate}::date IS NULL OR check_in_date = ${checkInDate}::date)
        LIMIT 1
      `;

      let jobId: number;

      if (existing.length > 0) {
        jobId = Number(existing[0].id);
        await sql`
          UPDATE repair_jobs
          SET
            import_batch_id = ${batch.id},
            branch_id = ${branchId},
            seq_no = COALESCE(${seqNo}, seq_no),
            brand = COALESCE(${brand}, brand),
            model = COALESCE(${model}, model),
            color = COALESCE(${color}, color),
            vin_or_engine_no = COALESCE(${vinOrEngineNo}, vin_or_engine_no),
            co_assignee_text = COALESCE(${coAssigneeText}, co_assignee_text),
            target_date = COALESCE(${targetDate}::date, target_date),
            completed_date = COALESCE(${completedDate}::date, completed_date),
            delivered_date = COALESCE(${deliveredDate}::date, delivered_date),
            station_progress = COALESCE(${stationProgress}, station_progress),
            job_status = ${jobStatus},
            forward_department = COALESCE(${forwardDepartment}, forward_department),
            remarks = COALESCE(${remarks}, remarks),
            updated_at = NOW()
          WHERE id = ${jobId}
        `;
        updatedRows++;
      } else {
        const jobNo = `IMP-${batch.id}-${insertedRows + 1}`;
        const [inserted] = await sql`
          INSERT INTO repair_jobs (
            job_no, import_batch_id, seq_no, branch_id, license_plate, brand, model, color,
            vin_or_engine_no, co_assignee_text, check_in_date, target_date,
            completed_date, delivered_date, station_progress, job_status,
            forward_department, remarks
          )
          VALUES (
            ${jobNo}, ${batch.id}, ${seqNo}, ${branchId}, ${licensePlate}, ${brand}, ${model}, ${color},
            ${vinOrEngineNo}, ${coAssigneeText}, ${checkInDate}::date, ${targetDate}::date,
            ${completedDate}::date, ${deliveredDate}::date, ${stationProgress}, ${jobStatus},
            ${forwardDepartment}, ${remarks}
          )
          RETURNING id
        `;
        jobId = Number(inserted.id);
        insertedRows++;

        const mainList = splitParts(row["ชิ้นหลัก"]);
        const subList = splitParts(row["ชิ้นรอง"]);

        for (const partName of mainList) {
          await sql`
            INSERT INTO job_part_items (repair_job_id, part_category, part_name, qty, part_status)
            VALUES (${jobId}, 'main', ${partName}, 1, 'pending')
          `;
        }
        for (const partName of subList) {
          await sql`
            INSERT INTO job_part_items (repair_job_id, part_category, part_name, qty, part_status)
            VALUES (${jobId}, 'sub', ${partName}, 1, 'pending')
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
      batchId: batch.id,
      fileName: file.name,
      sheetName,
      totalRows: rows.length,
      insertedRows,
      updatedRows,
    });
  } catch (err) {
    console.error("POST /api/jobs/import error:", err);
    return NextResponse.json({ error: "Failed to import Excel file" }, { status: 500 });
  }
}