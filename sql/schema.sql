-- RepairOps extension tables for the existing RIZENIC ERP Neon database.
-- Run this on the SAME database as rizenic-backend. It does not copy ERP jobs.

CREATE TABLE IF NOT EXISTS repair_ops_user_access (
  employee_id BIGINT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('OWNER','MANAGER','DISPATCHER','TECHNICIAN','HR','INVENTORY','QC')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS repair_ops_user_branches (
  employee_id BIGINT NOT NULL,
  branch_name TEXT NOT NULL,
  PRIMARY KEY (employee_id, branch_name)
);

CREATE TABLE IF NOT EXISTS repair_ops_branches (
  branch_name TEXT PRIMARY KEY,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  attendance_radius_m INTEGER NOT NULL DEFAULT 1000 CHECK (attendance_radius_m BETWEEN 50 AND 10000),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((latitude IS NULL AND longitude IS NULL) OR
         (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))
);

INSERT INTO repair_ops_branches (branch_name)
SELECT DISTINCT BTRIM(branch_name)
FROM rizenicreport
WHERE NULLIF(BTRIM(branch_name), '') IS NOT NULL
ON CONFLICT (branch_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS repair_ops_stations (
  station_code TEXT PRIMARY KEY,
  station_name TEXT NOT NULL,
  sort_order SMALLINT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO repair_ops_stations (station_code,station_name,sort_order) VALUES
 ('SEND','ส่งจ๊อบ',0),('01','เคาะ',1),('02','โป๊ว',2),('03','เตรียมพื้น',3),
 ('04','พ่นสี',4),('05','ประกอบ',5),('06','ขัดสี',6),('07','QC',7),
 ('08','แม็ก',8),('09','กระจก',9),('10','ฟิล์ม',10),('11','พักซ่อม',11),('12','รอส่งมอบ',12)
ON CONFLICT (station_code) DO UPDATE SET station_name=EXCLUDED.station_name,sort_order=EXCLUDED.sort_order;

-- An import batch contains ERP IDs only. Job and vehicle fields remain authoritative in rizenicreport.
CREATE TABLE IF NOT EXISTS repair_ops_import_batches (
  id BIGSERIAL PRIMARY KEY,
  file_name TEXT NOT NULL,
  imported_by BIGINT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS repair_ops_import_items (
  batch_id BIGINT NOT NULL REFERENCES repair_ops_import_batches(id) ON DELETE CASCADE,
  erp_report_id BIGINT NOT NULL,
  branch_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (batch_id, erp_report_id)
);

-- RepairOps keeps an import snapshot keyed by the ERP report ID. The plate is
-- deliberately not unique because a vehicle may return for another visit.
CREATE TABLE IF NOT EXISTS repair_ops_jobs (
  erp_report_id BIGINT PRIMARY KEY,
  job_no TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  make TEXT,
  model TEXT,
  vin_no TEXT,
  customer_name TEXT,
  received_at DATE,
  estimated_completion DATE,
  repair_finished_at DATE,
  delivered_at DATE,
  erp_status TEXT,
  main_part_name TEXT,
  main_part_qty NUMERIC(10,2) NOT NULL DEFAULT 0,
  sub_part_name TEXT,
  sub_part_qty NUMERIC(10,2) NOT NULL DEFAULT 0,
  notes TEXT,
  assignment_completed_at TIMESTAMPTZ,
  assignment_completed_by BIGINT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_jobs_branch_received_idx
  ON repair_ops_jobs (branch_name,received_at DESC);
CREATE INDEX IF NOT EXISTS repair_ops_jobs_repair_finished_idx
  ON repair_ops_jobs (branch_name,repair_finished_at);
CREATE INDEX IF NOT EXISTS repair_ops_jobs_delivered_idx
  ON repair_ops_jobs (branch_name,delivered_at);

CREATE TABLE IF NOT EXISTS repair_ops_job_parts (
  id BIGSERIAL PRIMARY KEY,
  erp_report_id BIGINT NOT NULL REFERENCES repair_ops_jobs(erp_report_id) ON DELETE CASCADE,
  part_group TEXT NOT NULL CHECK (part_group IN ('MAIN','SUB','OTHER')),
  source_position INTEGER NOT NULL CHECK (source_position >= 0),
  part_name TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (erp_report_id,part_group,source_position)
);
CREATE INDEX IF NOT EXISTS repair_ops_job_parts_job_idx
  ON repair_ops_job_parts (erp_report_id,part_group,source_position);

-- This records responsibility only. It does not advance or modify ERP vehicle status.
CREATE TABLE IF NOT EXISTS repair_ops_part_station_assignments (
  id BIGSERIAL PRIMARY KEY,
  job_part_id BIGINT NOT NULL REFERENCES repair_ops_job_parts(id) ON DELETE CASCADE,
  station_code TEXT NOT NULL REFERENCES repair_ops_stations(station_code),
  employee_id BIGINT,
  skip_reason TEXT,
  assigned_by BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((employee_id IS NOT NULL AND skip_reason IS NULL) OR
         (employee_id IS NULL AND NULLIF(BTRIM(skip_reason),'') IS NOT NULL)),
  UNIQUE (job_part_id,station_code)
);
CREATE INDEX IF NOT EXISTS repair_ops_part_station_employee_idx
  ON repair_ops_part_station_assignments (employee_id,station_code,updated_at DESC);

CREATE TABLE IF NOT EXISTS repair_ops_user_permissions (
  employee_id BIGINT NOT NULL,
  module_code TEXT NOT NULL CHECK (module_code IN ('OVERVIEW','CALENDAR','JOBS','HISTORY','TECHNICIANS','INVENTORY','HR','ADMIN')),
  can_access BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (employee_id,module_code)
);

CREATE TABLE IF NOT EXISTS repair_ops_station_tasks (
  id BIGSERIAL PRIMARY KEY,
  erp_report_id BIGINT NOT NULL,
  branch_name TEXT NOT NULL,
  station_code TEXT NOT NULL REFERENCES repair_ops_stations(station_code),
  visit_no INTEGER NOT NULL DEFAULT 1 CHECK (visit_no > 0),
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','ACCEPTED','IN_PROGRESS','BLOCKED','DONE','HANDED_OFF','CANCELLED')),
  assigned_employee_id BIGINT,
  sent_by_employee_id BIGINT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  handed_off_at TIMESTAMPTZ,
  handoff_to_station_code TEXT REFERENCES repair_ops_stations(station_code),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (erp_report_id,station_code,visit_no)
);

CREATE UNIQUE INDEX IF NOT EXISTS repair_ops_one_active_station_per_job
  ON repair_ops_station_tasks (erp_report_id)
  WHERE status IN ('QUEUED','ACCEPTED','IN_PROGRESS','BLOCKED');
CREATE INDEX IF NOT EXISTS repair_ops_station_queue_idx
  ON repair_ops_station_tasks (branch_name,station_code,status,sent_at);
CREATE INDEX IF NOT EXISTS repair_ops_station_employee_idx
  ON repair_ops_station_tasks (assigned_employee_id,status,updated_at DESC);

CREATE TABLE IF NOT EXISTS repair_ops_station_events (
  id BIGSERIAL PRIMARY KEY,
  station_task_id BIGINT NOT NULL REFERENCES repair_ops_station_tasks(id) ON DELETE CASCADE,
  erp_report_id BIGINT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('SENT','ACCEPTED','STARTED','BLOCKED','RESUMED','COMPLETED','HANDED_OFF','CANCELLED')),
  from_station_code TEXT REFERENCES repair_ops_stations(station_code),
  to_station_code TEXT REFERENCES repair_ops_stations(station_code),
  employee_id BIGINT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_station_events_job_idx ON repair_ops_station_events (erp_report_id,created_at);

CREATE TABLE IF NOT EXISTS repair_ops_job_messages (
  id BIGSERIAL PRIMARY KEY,
  erp_report_id BIGINT NOT NULL,
  station_task_id BIGINT REFERENCES repair_ops_station_tasks(id) ON DELETE SET NULL,
  employee_id BIGINT NOT NULL,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_messages_job_idx ON repair_ops_job_messages (erp_report_id,created_at DESC);

CREATE TABLE IF NOT EXISTS repair_ops_job_files (
  id BIGSERIAL PRIMARY KEY,
  erp_report_id BIGINT NOT NULL,
  station_task_id BIGINT REFERENCES repair_ops_station_tasks(id) ON DELETE SET NULL,
  blob_pathname TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  caption TEXT,
  uploaded_by BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_files_job_idx ON repair_ops_job_files (erp_report_id,created_at DESC);

CREATE TABLE IF NOT EXISTS repair_ops_attendance (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL,
  branch_name TEXT NOT NULL REFERENCES repair_ops_branches(branch_name),
  work_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'PRESENT' CHECK (status IN ('PRESENT','LATE','LEAVE','ABSENT')),
  check_in_at TIMESTAMPTZ,
  check_out_at TIMESTAMPTZ,
  check_in_lat DOUBLE PRECISION,
  check_in_lng DOUBLE PRECISION,
  check_in_accuracy_m DOUBLE PRECISION,
  check_out_lat DOUBLE PRECISION,
  check_out_lng DOUBLE PRECISION,
  check_out_accuracy_m DOUBLE PRECISION,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id,work_date),
  CHECK (check_out_at IS NULL OR check_in_at IS NULL OR check_out_at >= check_in_at)
);
CREATE INDEX IF NOT EXISTS repair_ops_attendance_date_idx ON repair_ops_attendance (branch_name,work_date,status);

CREATE TABLE IF NOT EXISTS repair_ops_leave_requests (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL,
  branch_name TEXT NOT NULL REFERENCES repair_ops_branches(branch_name),
  leave_type TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by BIGINT,
  decided_at TIMESTAMPTZ,
  decision_note TEXT,
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS repair_ops_leave_employee_idx ON repair_ops_leave_requests (employee_id,start_date DESC);
CREATE INDEX IF NOT EXISTS repair_ops_leave_branch_idx ON repair_ops_leave_requests (branch_name,status,start_date);

CREATE TABLE IF NOT EXISTS repair_ops_job_part_assignments (
  id BIGSERIAL PRIMARY KEY,
  erp_report_id BIGINT NOT NULL,
  branch_name TEXT NOT NULL,
  part_group TEXT NOT NULL CHECK (part_group IN ('MAIN','SUB','OTHER')),
  part_name TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  employee_id BIGINT NOT NULL,
  share_percent NUMERIC(5,2) NOT NULL CHECK (share_percent > 0 AND share_percent <= 100),
  kpi_points NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (kpi_points >= 0),
  labor_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (labor_amount >= 0),
  commission_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (commission_rate BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED','IN_PROGRESS','DONE')),
  assigned_by BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_parts_employee_idx ON repair_ops_job_part_assignments (employee_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS repair_ops_parts_job_idx ON repair_ops_job_part_assignments (erp_report_id,part_group,part_name);

CREATE TABLE IF NOT EXISTS repair_ops_inventory_items (
  id BIGSERIAL PRIMARY KEY,
  sku TEXT NOT NULL,
  item_name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'ชิ้น',
  quantity_on_hand NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  reorder_level NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  location TEXT,
  branch_name TEXT NOT NULL REFERENCES repair_ops_branches(branch_name),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS repair_ops_inventory_movements (
  id BIGSERIAL PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES repair_ops_inventory_items(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('RECEIVE','ISSUE','ADJUST')),
  quantity NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  erp_report_id BIGINT,
  reference_no TEXT,
  note TEXT,
  created_by BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_stock_movement_idx ON repair_ops_inventory_movements (item_id,created_at DESC);

ALTER TABLE repair_ops_inventory_items
  ADD COLUMN IF NOT EXISTS quantity_on_hand NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE repair_ops_inventory_items
  DROP CONSTRAINT IF EXISTS repair_ops_inventory_items_sku_key;
CREATE UNIQUE INDEX IF NOT EXISTS repair_ops_inventory_branch_sku_unique
  ON repair_ops_inventory_items (branch_name,lower(btrim(sku)));

CREATE TABLE IF NOT EXISTS repair_ops_audit_log (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL,
  branch_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_audit_created_idx ON repair_ops_audit_log (created_at DESC);

-- After running this schema, grant roles for existing ERP employee IDs, for example:
-- INSERT INTO repair_ops_user_access (employee_id,role)
-- SELECT employee_id,'OWNER' FROM rizenicemployeemaster WHERE employee_code='YOUR_ADMIN_CODE'
-- ON CONFLICT (employee_id) DO UPDATE SET role=EXCLUDED.role,is_active=TRUE;
-- Add manager scope with repair_ops_user_branches; technicians default to their ERP branch.
