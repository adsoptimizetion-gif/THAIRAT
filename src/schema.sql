-- =====================================================================
-- RepairOps (R&TOS) - Neon PostgreSQL Schema (8 Core Tables)
-- =====================================================================

-- 1. พนักงาน / ช่าง / SA
CREATE TABLE IF NOT EXISTS employees (
  id SERIAL PRIMARY KEY,
  employee_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'technician' CHECK (role IN ('sa', 'technician', 'admin')),
  department TEXT NOT NULL,
  base_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
  commission_per_part NUMERIC(12, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. ลงเวลาทำงานรายวัน (HR Attendance)
CREATE TABLE IF NOT EXISTS attendance (
  id SERIAL PRIMARY KEY,
  work_date DATE NOT NULL,
  employee_id INT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  check_in_at TIMESTAMPTZ,
  check_out_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('present', 'late', 'leave', 'absent')),
  deduction_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  UNIQUE (work_date, employee_id)
);

-- 3. ประวัติรอบนำเข้าไฟล์ Excel
CREATE TABLE IF NOT EXISTS excel_import_batches (
  id SERIAL PRIMARY KEY,
  file_name TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total_rows INT NOT NULL DEFAULT 0,
  inserted_rows INT NOT NULL DEFAULT 0,
  updated_rows INT NOT NULL DEFAULT 0
);

-- 4. ใบงานรถ / คิวรถเข้า-ออก
CREATE TABLE IF NOT EXISTS repair_jobs (
  id SERIAL PRIMARY KEY,
  job_no TEXT UNIQUE NOT NULL,
  import_batch_id INT REFERENCES excel_import_batches(id) ON DELETE SET NULL,
  seq_no INT,
  license_plate TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  color TEXT,
  vin_or_engine_no TEXT,
  sa_main_id INT REFERENCES employees(id) ON DELETE SET NULL,
  co_assignee_text TEXT,
  check_in_date DATE,
  target_date DATE,
  completed_date DATE,
  delivered_date DATE,
  station_progress TEXT,
  job_status TEXT NOT NULL DEFAULT 'รอคิว',
  forward_department TEXT,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. รายการชิ้นงานหลัก / ชิ้นรอง ต่อใบงานรถ
CREATE TABLE IF NOT EXISTS job_part_items (
  id SERIAL PRIMARY KEY,
  repair_job_id INT NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  part_category TEXT NOT NULL CHECK (part_category IN ('main', 'sub')),
  part_name TEXT NOT NULL,
  qty NUMERIC(10, 2) NOT NULL DEFAULT 1,
  assigned_tech_id INT REFERENCES employees(id) ON DELETE SET NULL,
  split_weight NUMERIC(8, 4) NOT NULL DEFAULT 1,
  part_status TEXT NOT NULL DEFAULT 'pending' CHECK (part_status IN ('pending', 'in_progress', 'done')),
  completed_at TIMESTAMPTZ
);

-- 6. สัดส่วนการแบ่งงานกรณีช่างหลายคนทำชิ้นงานเดียวกัน
CREATE TABLE IF NOT EXISTS job_part_assignments (
  id SERIAL PRIMARY KEY,
  job_part_item_id INT NOT NULL REFERENCES job_part_items(id) ON DELETE CASCADE,
  employee_id INT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  share_weight NUMERIC(8, 4) NOT NULL DEFAULT 1,
  UNIQUE (job_part_item_id, employee_id)
);

-- 7. คลังอะไหล่และวัสดุ (ยอดคงเหลือ)
CREATE TABLE IF NOT EXISTS inventory_items (
  id SERIAL PRIMARY KEY,
  part_code TEXT UNIQUE NOT NULL,
  part_name TEXT NOT NULL,
  stock_qty NUMERIC(12, 2) NOT NULL DEFAULT 0,
  min_stock_qty NUMERIC(12, 2) NOT NULL DEFAULT 0,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0
);

-- 8. ประวัติรับเข้า - เบิกออกอะไหล่ (ผูกกับใบงานและผู้เบิก)
CREATE TABLE IF NOT EXISTS stock_transactions (
  id SERIAL PRIMARY KEY,
  tx_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  inventory_id INT NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('in', 'out')),
  qty NUMERIC(12, 2) NOT NULL CHECK (qty > 0),
  job_order_id INT REFERENCES repair_jobs(id) ON DELETE SET NULL,
  employee_id INT REFERENCES employees(id) ON DELETE SET NULL,
  note TEXT
);

-- Indexes ช่วยเพิ่มความเร็วในการค้นหาและสรุปข้อมูล
CREATE INDEX IF NOT EXISTS idx_attendance_work_date ON attendance(work_date);
CREATE INDEX IF NOT EXISTS idx_repair_jobs_plate_checkin ON repair_jobs(license_plate, check_in_date);
CREATE INDEX IF NOT EXISTS idx_job_part_items_job_id ON job_part_items(repair_job_id);
CREATE INDEX IF NOT EXISTS idx_job_part_items_tech_status ON job_part_items(assigned_tech_id, part_status);
CREATE INDEX IF NOT EXISTS idx_stock_tx_inventory_date ON stock_transactions(inventory_id, tx_date DESC);