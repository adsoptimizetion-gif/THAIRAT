-- RepairOps multi-branch operations foundation.
-- Additive migration: preserves existing repair records and assigns them to Nawamin
-- until an administrator explicitly reassigns them.
CREATE TABLE IF NOT EXISTS branches (
  id BIGSERIAL PRIMARY KEY,
  branch_code TEXT NOT NULL UNIQUE,
  branch_name TEXT NOT NULL,
  address TEXT,
  latitude NUMERIC(10,7),
  longitude NUMERIC(10,7),
  geofence_radius_m INTEGER NOT NULL DEFAULT 150 CHECK (geofence_radius_m BETWEEN 25 AND 2000),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO branches (branch_code, branch_name)
VALUES ('NAWAMIN', 'นวมินทร์'), ('RANGSIT', 'รังสิต')
ON CONFLICT (branch_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS app_users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 310000,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','branch_manager','office','technician')),
  branch_id BIGINT REFERENCES branches(id),
  employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS app_users_username_lower_uq ON app_users (LOWER(username));

ALTER TABLE employees ADD COLUMN IF NOT EXISTS branch_id BIGINT REFERENCES branches(id);
UPDATE employees
SET branch_id = (SELECT id FROM branches WHERE branch_code = 'NAWAMIN')
WHERE branch_id IS NULL;

ALTER TABLE repair_jobs ADD COLUMN IF NOT EXISTS branch_id BIGINT REFERENCES branches(id);
ALTER TABLE repair_jobs ADD COLUMN IF NOT EXISTS labor_revenue NUMERIC(12,2) NOT NULL DEFAULT 0;
UPDATE repair_jobs
SET branch_id = (SELECT id FROM branches WHERE branch_code = 'NAWAMIN')
WHERE branch_id IS NULL;

ALTER TABLE attendance ADD COLUMN IF NOT EXISTS branch_id BIGINT REFERENCES branches(id);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_in_latitude NUMERIC(10,7);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_in_longitude NUMERIC(10,7);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_in_accuracy_m NUMERIC(8,2);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_out_latitude NUMERIC(10,7);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_out_longitude NUMERIC(10,7);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS geofence_status TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS approval_note TEXT;
UPDATE attendance a
SET branch_id = e.branch_id
FROM employees e
WHERE a.employee_id = e.id AND a.branch_id IS NULL;

ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS inventory_branch_balances (
  branch_id BIGINT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  stock_qty NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  average_unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (average_unit_cost >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (branch_id, inventory_item_id)
);
INSERT INTO inventory_branch_balances (branch_id, inventory_item_id, stock_qty, average_unit_cost)
SELECT b.id, i.id, i.stock_qty, i.unit_cost
FROM inventory_items i
CROSS JOIN branches b
WHERE b.branch_code = 'NAWAMIN'
ON CONFLICT (branch_id, inventory_item_id) DO NOTHING;

ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS branch_id BIGINT REFERENCES branches(id);
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS transfer_ref UUID;
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT REFERENCES app_users(id);
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE stock_transactions t
SET branch_id = i.branch_id
FROM inventory_items v
CROSS JOIN branches i
WHERE t.inventory_item_id = v.id
  AND i.branch_code = 'NAWAMIN'
  AND t.branch_id IS NULL;

CREATE TABLE IF NOT EXISTS employee_branch_assignments (
  id BIGSERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  starts_on DATE NOT NULL,
  ends_on DATE,
  note TEXT,
  approved_by BIGINT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS branch_holidays (
  id BIGSERIAL PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  holiday_date DATE NOT NULL,
  title TEXT NOT NULL,
  created_by BIGINT REFERENCES app_users(id),
  UNIQUE (branch_id, holiday_date)
);

CREATE TABLE IF NOT EXISTS employee_leave_requests (
  id BIGSERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  leave_type TEXT NOT NULL CHECK (leave_type IN ('annual','sick','personal','other')),
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  approved_by BIGINT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS repair_stations (
  id BIGSERIAL PRIMARY KEY,
  station_code TEXT NOT NULL UNIQUE,
  station_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  department TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO repair_stations (station_code, station_name, sort_order, department) VALUES
 ('INTAKE','รับรถ/ตรวจสภาพ',10,'รับรถ'),
 ('BODY','เคาะ/ตัวถัง',20,'เคาะ'),
 ('PREP','เตรียมพื้นผิว',30,'เตรียมสี'),
 ('PAINT','พ่นสี',40,'พ่นสี'),
 ('ASSEMBLY','ประกอบ',50,'ประกอบ'),
 ('POLISH','ขัด/เก็บงาน',60,'ขัด'),
 ('QC','ตรวจคุณภาพ',70,'QC'),
 ('DELIVERY','เตรียมส่งมอบ',80,'ส่งมอบ')
ON CONFLICT (station_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS job_station_tasks (
  id BIGSERIAL PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  job_part_item_id INTEGER NOT NULL REFERENCES job_part_items(id) ON DELETE CASCADE,
  station_id BIGINT NOT NULL REFERENCES repair_stations(id),
  cycle_no INTEGER NOT NULL DEFAULT 1 CHECK (cycle_no >= 1),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','done','rework','skipped')),
  is_rework BOOLEAN NOT NULL DEFAULT FALSE,
  rework_reason TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by_user_id BIGINT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (job_part_item_id, station_id, cycle_no)
);

CREATE TABLE IF NOT EXISTS job_station_task_assignments (
  id BIGSERIAL PRIMARY KEY,
  task_id BIGINT NOT NULL REFERENCES job_station_tasks(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  share_weight NUMERIC(6,4) NOT NULL DEFAULT 1 CHECK (share_weight > 0 AND share_weight <= 1),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (task_id, employee_id)
);

CREATE TABLE IF NOT EXISTS job_station_task_events (
  id BIGSERIAL PRIMARY KEY,
  task_id BIGINT NOT NULL REFERENCES job_station_tasks(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('assigned','started','completed','sent_back','skipped','note')),
  from_status TEXT,
  to_status TEXT,
  actor_user_id BIGINT REFERENCES app_users(id),
  note TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  repair_job_id INTEGER REFERENCES repair_jobs(id) ON DELETE CASCADE,
  task_id BIGINT REFERENCES job_station_tasks(id) ON DELETE CASCADE,
  sender_user_id BIGINT NOT NULL REFERENCES app_users(id),
  message_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (LENGTH(BTRIM(message_text)) BETWEEN 1 AND 4000)
);

CREATE TABLE IF NOT EXISTS work_photos (
  id BIGSERIAL PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  task_id BIGINT NOT NULL REFERENCES job_station_tasks(id) ON DELETE CASCADE,
  employee_id INTEGER REFERENCES employees(id),
  uploaded_by BIGINT NOT NULL REFERENCES app_users(id),
  blob_path TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','image/heic')),
  size_bytes BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 15000000),
  photo_stage TEXT NOT NULL DEFAULT 'progress' CHECK (photo_stage IN ('before','progress','after','handoff')),
  caption TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employee_monthly_payroll (
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  pay_month DATE NOT NULL,
  monthly_salary NUMERIC(12,2) NOT NULL CHECK (monthly_salary >= 0),
  standard_workdays NUMERIC(5,2) NOT NULL DEFAULT 26 CHECK (standard_workdays > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (employee_id, pay_month)
);

CREATE TABLE IF NOT EXISTS employee_job_cost_allocations (
  id BIGSERIAL PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  task_id BIGINT REFERENCES job_station_tasks(id) ON DELETE SET NULL,
  allocation_date DATE NOT NULL,
  allocation_fraction NUMERIC(6,4) NOT NULL CHECK (allocation_fraction > 0 AND allocation_fraction <= 1),
  daily_salary_snapshot NUMERIC(12,2) NOT NULL CHECK (daily_salary_snapshot >= 0),
  allocated_cost NUMERIC(12,2) NOT NULL CHECK (allocated_cost >= 0),
  is_estimated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id, repair_job_id, task_id, allocation_date)
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGSERIAL PRIMARY KEY,
  username_lower TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  succeeded BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_jobs_branch_checkin ON repair_jobs(branch_id, check_in_date);
CREATE INDEX IF NOT EXISTS idx_jobs_branch_delivery ON repair_jobs(branch_id, delivered_date);
CREATE INDEX IF NOT EXISTS idx_attendance_branch_date ON attendance(branch_id, work_date);
CREATE INDEX IF NOT EXISTS idx_stock_branch_date ON stock_transactions(branch_id, tx_date);
CREATE INDEX IF NOT EXISTS idx_tasks_branch_status ON job_station_tasks(branch_id, status, station_id);
CREATE INDEX IF NOT EXISTS idx_task_assignments_employee ON job_station_task_assignments(employee_id, task_id);
CREATE INDEX IF NOT EXISTS idx_chat_job_created ON chat_messages(repair_job_id, created_at);
CREATE INDEX IF NOT EXISTS idx_photos_task_created ON work_photos(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_labor_allocation_job_date ON employee_job_cost_allocations(repair_job_id, allocation_date);
CREATE INDEX IF NOT EXISTS idx_login_attempts_user_time ON login_attempts(username_lower, attempted_at);
