-- RepairOps foundation: multi-branch, access control, attendance, station work,
-- inventory ledger, chat/photos, and payroll estimates. Additive migration.
-- Demo rows use DEMO identifiers. Existing operational rows are not deleted.

CREATE TABLE IF NOT EXISTS repair_ops_branches (
  id BIGSERIAL PRIMARY KEY,
  branch_code TEXT NOT NULL UNIQUE,
  branch_name TEXT NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  attendance_radius_m INTEGER NOT NULL DEFAULT 500 CHECK (attendance_radius_m BETWEEN 50 AND 10000),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((latitude IS NULL AND longitude IS NULL) OR
    (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))
);

INSERT INTO repair_ops_branches (branch_code, branch_name) VALUES
  ('NAWAMIN', '���Թ���'), ('RANGSIT', '�ѧ�Ե')
ON CONFLICT (branch_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS repair_ops_roles (
  role_code TEXT PRIMARY KEY,
  role_name TEXT NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO repair_ops_roles (role_code, role_name) VALUES
  ('OWNER', '��Ңͧ�к�'), ('ADMIN', '�������к�'),
  ('BRANCH_MANAGER', '���Ѵ����Ң�'), ('OFFICE', '��á���Ң�'),
  ('TECHNICIAN', '��ѡ�ҹ��ҧ'), ('INVENTORY', '��ѧ������')
ON CONFLICT (role_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS repair_ops_permissions (
  permission_code TEXT PRIMARY KEY,
  menu_name TEXT NOT NULL,
  action_name TEXT NOT NULL DEFAULT 'view'
);
INSERT INTO repair_ops_permissions (permission_code, menu_name, action_name) VALUES
  ('dashboard.view','ᴪ����','view'), ('jobs.view','㺧ҹö','view'),
  ('jobs.manage','㺧ҹö','manage'), ('stations.manage','ʶҹ���Ъ�鹧ҹ','manage'),
  ('attendance.view','ŧ����','view'), ('attendance.manage','ŧ����','manage'),
  ('employees.manage','��ѡ�ҹ����Է���','manage'), ('inventory.view','��ѧ������','view'),
  ('inventory.manage','��ѧ������','manage'), ('chat.use','᪷����ٻ�Ҿ','use'),
  ('analytics.view','��§ҹ','view'), ('settings.manage','��駤���к�','manage')
ON CONFLICT (permission_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS repair_ops_role_permissions (
  role_code TEXT NOT NULL REFERENCES repair_ops_roles(role_code) ON DELETE CASCADE,
  permission_code TEXT NOT NULL REFERENCES repair_ops_permissions(permission_code) ON DELETE CASCADE,
  PRIMARY KEY (role_code, permission_code)
);
INSERT INTO repair_ops_role_permissions (role_code, permission_code)
SELECT 'OWNER', permission_code FROM repair_ops_permissions
ON CONFLICT DO NOTHING;
INSERT INTO repair_ops_role_permissions (role_code, permission_code) VALUES
  ('ADMIN','dashboard.view'),('ADMIN','jobs.view'),('ADMIN','jobs.manage'),
  ('ADMIN','stations.manage'),('ADMIN','attendance.view'),('ADMIN','attendance.manage'),
  ('ADMIN','employees.manage'),('ADMIN','inventory.view'),('ADMIN','inventory.manage'),
  ('ADMIN','chat.use'),('ADMIN','analytics.view'),('ADMIN','settings.manage'),
  ('BRANCH_MANAGER','dashboard.view'),('BRANCH_MANAGER','jobs.view'),('BRANCH_MANAGER','jobs.manage'),
  ('BRANCH_MANAGER','stations.manage'),('BRANCH_MANAGER','attendance.view'),
  ('BRANCH_MANAGER','attendance.manage'),('BRANCH_MANAGER','inventory.view'),
  ('BRANCH_MANAGER','inventory.manage'),('BRANCH_MANAGER','chat.use'),('BRANCH_MANAGER','analytics.view'),
  ('OFFICE','dashboard.view'),('OFFICE','jobs.view'),('OFFICE','jobs.manage'),
  ('OFFICE','attendance.view'),('OFFICE','chat.use'),('OFFICE','analytics.view'),
  ('TECHNICIAN','dashboard.view'),('TECHNICIAN','jobs.view'),('TECHNICIAN','stations.manage'),
  ('TECHNICIAN','attendance.view'),('TECHNICIAN','chat.use'),
  ('INVENTORY','dashboard.view'),('INVENTORY','jobs.view'),('INVENTORY','inventory.view'),
  ('INVENTORY','inventory.manage'),('INVENTORY','chat.use')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS repair_ops_user_accounts (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 310000 CHECK (password_iterations >= 100000),
  role_code TEXT NOT NULL REFERENCES repair_ops_roles(role_code),
  employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  branch_id BIGINT REFERENCES repair_ops_branches(id) ON DELETE SET NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS repair_ops_user_accounts_username_lower_idx
  ON repair_ops_user_accounts (LOWER(username));
CREATE UNIQUE INDEX IF NOT EXISTS repair_ops_user_accounts_employee_idx
  ON repair_ops_user_accounts (employee_id) WHERE employee_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS repair_ops_user_branch_access (
  user_id BIGINT NOT NULL REFERENCES repair_ops_user_accounts(id) ON DELETE CASCADE,
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, branch_id)
);
CREATE TABLE IF NOT EXISTS repair_ops_user_permission_overrides (
  user_id BIGINT NOT NULL REFERENCES repair_ops_user_accounts(id) ON DELETE CASCADE,
  permission_code TEXT NOT NULL REFERENCES repair_ops_permissions(permission_code) ON DELETE CASCADE,
  is_granted BOOLEAN NOT NULL,
  PRIMARY KEY (user_id, permission_code)
);

ALTER TABLE employees ADD COLUMN IF NOT EXISTS branch_id BIGINT REFERENCES repair_ops_branches(id);
ALTER TABLE repair_jobs ADD COLUMN IF NOT EXISTS branch_id BIGINT REFERENCES repair_ops_branches(id);
ALTER TABLE repair_jobs ADD COLUMN IF NOT EXISTS labor_revenue NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (labor_revenue >= 0);
ALTER TABLE repair_jobs ADD COLUMN IF NOT EXISTS center_invoice_status TEXT NOT NULL DEFAULT 'NOT_INVOICED'
  CHECK (center_invoice_status IN ('NOT_INVOICED','INVOICED','PARTIALLY_PAID','PAID'));
ALTER TABLE repair_jobs ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS repair_ops_employee_branch_assignments (
  id BIGSERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id) ON DELETE CASCADE,
  valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to DATE,
  is_temporary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX IF NOT EXISTS repair_ops_employee_branch_active_idx
  ON repair_ops_employee_branch_assignments(employee_id, branch_id, valid_from, valid_to);

CREATE TABLE IF NOT EXISTS repair_ops_attendance_events (
  id BIGSERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  work_date DATE NOT NULL DEFAULT CURRENT_DATE,
  event_type TEXT NOT NULL CHECK (event_type IN ('CHECK_IN','CHECK_OUT')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  accuracy_m DOUBLE PRECISION,
  outside_radius BOOLEAN NOT NULL DEFAULT FALSE,
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING','APPROVED','REJECTED')),
  note TEXT,
  approved_by BIGINT REFERENCES repair_ops_user_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_attendance_event_day_idx
  ON repair_ops_attendance_events(branch_id, work_date, event_type);
CREATE TABLE IF NOT EXISTS repair_ops_leave_requests (
  id BIGSERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  leave_type TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by BIGINT REFERENCES repair_ops_user_accounts(id),
  decided_at TIMESTAMPTZ,
  CHECK (end_date >= start_date)
);
CREATE TABLE IF NOT EXISTS repair_ops_holidays (
  id BIGSERIAL PRIMARY KEY,
  branch_id BIGINT REFERENCES repair_ops_branches(id) ON DELETE CASCADE,
  holiday_date DATE NOT NULL,
  holiday_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (branch_id, holiday_date)
);

CREATE TABLE IF NOT EXISTS repair_ops_stations (
  id BIGSERIAL PRIMARY KEY,
  station_code TEXT NOT NULL UNIQUE,
  station_name TEXT NOT NULL,
  sort_order SMALLINT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO repair_ops_stations(station_code,station_name,sort_order) VALUES
 ('BODY','���/��Ƕѧ',1),('PREP','�������鹼��',2),('PAINT','����',3),
 ('ASSEMBLY','��Сͺ',4),('QC','��Ǩ�س�Ҿ',5),('DETAIL','����������´',6),('DELIVERY','���ͺ',7)
ON CONFLICT (station_code) DO NOTHING;
CREATE TABLE IF NOT EXISTS repair_ops_job_part_station_tasks (
  id BIGSERIAL PRIMARY KEY,
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  job_part_item_id INTEGER NOT NULL REFERENCES job_part_items(id) ON DELETE CASCADE,
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  station_id BIGINT NOT NULL REFERENCES repair_ops_stations(id),
  visit_no INTEGER NOT NULL DEFAULT 1 CHECK (visit_no > 0),
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','IN_PROGRESS','BLOCKED','DONE','REWORK','CANCELLED')),
  assigned_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  note TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(job_part_item_id, station_id, visit_no)
);
CREATE INDEX IF NOT EXISTS repair_ops_station_queue_idx
  ON repair_ops_job_part_station_tasks(branch_id, station_id, status, entered_at);
CREATE TABLE IF NOT EXISTS repair_ops_station_task_events (
  id BIGSERIAL PRIMARY KEY,
  station_task_id BIGINT NOT NULL REFERENCES repair_ops_job_part_station_tasks(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('ENTERED','ASSIGNED','STARTED','BLOCKED','RESUMED','COMPLETED','REWORK')),
  actor_user_id BIGINT REFERENCES repair_ops_user_accounts(id),
  employee_id INTEGER REFERENCES employees(id),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS repair_ops_job_messages (
  id BIGSERIAL PRIMARY KEY,
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  station_task_id BIGINT REFERENCES repair_ops_job_part_station_tasks(id) ON DELETE SET NULL,
  sender_user_id BIGINT NOT NULL REFERENCES repair_ops_user_accounts(id),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_job_messages_job_idx ON repair_ops_job_messages(repair_job_id,created_at);
CREATE TABLE IF NOT EXISTS repair_ops_job_photos (
  id BIGSERIAL PRIMARY KEY,
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  station_task_id BIGINT REFERENCES repair_ops_job_part_station_tasks(id) ON DELETE SET NULL,
  uploaded_by BIGINT NOT NULL REFERENCES repair_ops_user_accounts(id),
  blob_pathname TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','image/heic')),
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 15728640),
  caption TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS repair_ops_branch_stock (
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id),
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(branch_id, inventory_item_id)
);
CREATE TABLE IF NOT EXISTS repair_ops_stock_movements (
  id BIGSERIAL PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('RECEIVE','ISSUE','RETURN','TRANSFER_IN','TRANSFER_OUT','ADJUST')),
  quantity NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  repair_job_id INTEGER REFERENCES repair_jobs(id) ON DELETE SET NULL,
  transfer_group UUID,
  created_by BIGINT REFERENCES repair_ops_user_accounts(id),
  note TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_stock_movement_report_idx
  ON repair_ops_stock_movements(branch_id,inventory_item_id,created_at DESC);

CREATE TABLE IF NOT EXISTS repair_ops_salary_snapshots (
  id BIGSERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  month_start DATE NOT NULL,
  monthly_salary NUMERIC(12,2) NOT NULL CHECK (monthly_salary >= 0),
  workday_count SMALLINT NOT NULL DEFAULT 26 CHECK (workday_count > 0),
  saved_by BIGINT REFERENCES repair_ops_user_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(employee_id,month_start)
);
CREATE TABLE IF NOT EXISTS repair_ops_labor_cost_allocations (
  id BIGSERIAL PRIMARY KEY,
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  job_part_item_id INTEGER REFERENCES job_part_items(id) ON DELETE SET NULL,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  month_start DATE NOT NULL,
  estimated_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
  allocation_method TEXT NOT NULL DEFAULT 'RESPONSIBLE_DAYS',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed sample staff while preserving real employee rows. All sample identifiers start DEMO-.
INSERT INTO employees(employee_code,full_name,role,department,base_salary,commission_per_part,is_active,branch_id)
SELECT v.employee_code,v.full_name,v.role,v.department,v.base_salary,v.commission_per_part,TRUE,b.id
FROM (VALUES
 ('DEMO-TECH-01','��� ��ҧ��Ƕѧ','technician','��Ƕѧ',18000::numeric,80::numeric,'NAWAMIN'),
 ('DEMO-TECH-02','��� ��ҧ��������','technician','�������鹼��',17000::numeric,70::numeric,'NAWAMIN'),
 ('DEMO-TECH-03','��� ��ҧ����','technician','����',20000::numeric,100::numeric,'NAWAMIN'),
 ('DEMO-TECH-04','��� ��ҧ��Сͺ','technician','��Сͺ',17500::numeric,75::numeric,'RANGSIT'),
 ('DEMO-OFFICE-01','��� ��á���Ң�','technician','��á��',19000::numeric,0::numeric,'NAWAMIN'),
 ('DEMO-STOCK-01','��� ���˹�ҷ���ѧ','technician','��ѧ������',18500::numeric,0::numeric,'RANGSIT')
) AS v(employee_code,full_name,role,department,base_salary,commission_per_part,branch_code)
JOIN repair_ops_branches b ON b.branch_code=v.branch_code
ON CONFLICT (employee_code) DO NOTHING;

INSERT INTO repair_ops_employee_branch_assignments(employee_id,branch_id,valid_from)
SELECT e.id,b.id,CURRENT_DATE-30 FROM employees e
JOIN (VALUES ('DEMO-TECH-01','NAWAMIN'),('DEMO-TECH-02','NAWAMIN'),('DEMO-TECH-03','NAWAMIN'),('DEMO-TECH-04','RANGSIT'),('DEMO-OFFICE-01','NAWAMIN'),('DEMO-STOCK-01','RANGSIT')) v(employee_code,branch_code) ON v.employee_code=e.employee_code
JOIN repair_ops_branches b ON b.branch_code=v.branch_code
WHERE e.employee_code LIKE 'DEMO-%' AND NOT EXISTS (
  SELECT 1 FROM repair_ops_employee_branch_assignments a WHERE a.employee_id=e.id AND a.branch_id=b.id AND a.valid_to IS NULL
);

INSERT INTO repair_jobs(job_no,license_plate,brand,model,color,check_in_date,target_date,completed_date,delivered_date,job_status,forward_department,remarks,created_at,updated_at,branch_id,labor_revenue,center_invoice_status,is_demo)
SELECT v.job_no,v.license_plate,v.brand,v.model,v.color,v.check_in_date,v.target_date,v.completed_date,v.delivered_date,v.job_status,v.forward_department,v.remarks,NOW(),NOW(),b.id,v.labor_revenue,v.center_invoice_status,TRUE
FROM (VALUES
 ('DEMO-2026-001','�� 1001','Tesla','Model 3','���',CURRENT_DATE-8,CURRENT_DATE+2,NULL,NULL,'IN_PROGRESS','����','�ҹ������ҧ���ѧ��',45000::numeric,'NOT_INVOICED','NAWAMIN'),
 ('DEMO-2026-002','�� 1002','Tesla','Model Y','��',CURRENT_DATE-4,CURRENT_DATE+3,NULL,NULL,'IN_PROGRESS','��Ƕѧ','�ҹ������ҧ�ͪ�ҧ',38000::numeric,'NOT_INVOICED','NAWAMIN'),
 ('DEMO-2026-003','�� 1003','Toyota','C-HR','��',CURRENT_DATE-15,CURRENT_DATE-2,CURRENT_DATE-1,CURRENT_DATE-1,'DELIVERED','���ͺ','�ҹ������ҧ���ͺ����',26000::numeric,'INVOICED','RANGSIT')
) v(job_no,license_plate,brand,model,color,check_in_date,target_date,completed_date,delivered_date,job_status,forward_department,remarks,labor_revenue,center_invoice_status,branch_code)
JOIN repair_ops_branches b ON b.branch_code=v.branch_code
WHERE NOT EXISTS (SELECT 1 FROM repair_jobs j WHERE j.job_no=v.job_no);

INSERT INTO job_part_items(repair_job_id,part_category,part_name,qty,assigned_tech_id,split_weight,part_status,completed_at)
SELECT j.id,v.part_category,v.part_name,v.qty,e.id,v.split_weight,v.part_status,v.completed_at
FROM (VALUES
 ('DEMO-2026-001','main','��е�˹�ҫ���',1::numeric,'DEMO-TECH-01',1::numeric,'in_progress',NULL::timestamptz),
 ('DEMO-2026-001','sub','�ѹ��˹��',1::numeric,'DEMO-TECH-03',1::numeric,'pending',NULL::timestamptz),
 ('DEMO-2026-002','main','�ҡ���ç˹��',1::numeric,'DEMO-TECH-01',1::numeric,'pending',NULL::timestamptz),
 ('DEMO-2026-002','sub','�ѧ�Ź���',1::numeric,'DEMO-TECH-02',1::numeric,'pending',NULL::timestamptz),
 ('DEMO-2026-003','main','��е���ѧ���',1::numeric,'DEMO-TECH-04',1::numeric,'done',NOW()-INTERVAL '1 day')
) v(job_no,part_category,part_name,qty,employee_code,split_weight,part_status,completed_at)
JOIN repair_jobs j ON j.job_no=v.job_no
JOIN employees e ON e.employee_code=v.employee_code
WHERE NOT EXISTS (SELECT 1 FROM job_part_items p WHERE p.repair_job_id=j.id AND p.part_name=v.part_name);

INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,status,assigned_employee_id,entered_at,is_demo)
SELECT j.id,p.id,b.id,s.id,v.status,e.id,NOW()-v.age,TRUE
FROM (VALUES
 ('DEMO-2026-001','��е�˹�ҫ���','BODY','IN_PROGRESS','DEMO-TECH-01',INTERVAL '3 days'),
 ('DEMO-2026-001','�ѹ��˹��','PAINT','QUEUED','DEMO-TECH-03',INTERVAL '1 day'),
 ('DEMO-2026-002','�ҡ���ç˹��','BODY','QUEUED','DEMO-TECH-01',INTERVAL '2 days'),
 ('DEMO-2026-002','�ѧ�Ź���','PREP','QUEUED','DEMO-TECH-02',INTERVAL '1 day'),
 ('DEMO-2026-003','��е���ѧ���','QC','DONE','DEMO-TECH-04',INTERVAL '2 days')
) v(job_no,part_name,station_code,status,employee_code,age)
JOIN repair_jobs j ON j.job_no=v.job_no
JOIN job_part_items p ON p.repair_job_id=j.id AND p.part_name=v.part_name
JOIN repair_ops_branches b ON b.branch_code=CASE WHEN j.job_no='DEMO-2026-003' THEN 'RANGSIT' ELSE 'NAWAMIN' END
JOIN repair_ops_stations s ON s.station_code=v.station_code
JOIN employees e ON e.employee_code=v.employee_code
ON CONFLICT(job_part_item_id,station_id,visit_no) DO NOTHING;

INSERT INTO repair_ops_attendance_events(employee_id,branch_id,work_date,event_type,occurred_at,approval_status,note)
SELECT e.id,b.id,CURRENT_DATE,'CHECK_IN',NOW()-INTERVAL '2 hours','APPROVED','DEMO: ŧ�������'
FROM employees e JOIN repair_ops_branches b ON b.branch_code='NAWAMIN'
WHERE e.employee_code IN ('DEMO-TECH-01','DEMO-TECH-02','DEMO-TECH-03','DEMO-OFFICE-01')
AND NOT EXISTS (SELECT 1 FROM repair_ops_attendance_events a WHERE a.employee_id=e.id AND a.work_date=CURRENT_DATE AND a.event_type='CHECK_IN');
INSERT INTO repair_ops_attendance_events(employee_id,branch_id,work_date,event_type,occurred_at,approval_status,note)
SELECT e.id,b.id,CURRENT_DATE,'CHECK_IN',NOW()-INTERVAL '90 minutes','APPROVED','DEMO: ŧ�������'
FROM employees e JOIN repair_ops_branches b ON b.branch_code='RANGSIT'
WHERE e.employee_code IN ('DEMO-TECH-04','DEMO-STOCK-01')
AND NOT EXISTS (SELECT 1 FROM repair_ops_attendance_events a WHERE a.employee_id=e.id AND a.work_date=CURRENT_DATE AND a.event_type='CHECK_IN');

INSERT INTO inventory_items(part_code,part_name,stock_qty,min_stock_qty,unit_price,is_demo)
VALUES ('DEMO-PAINT-001','���ͧ��鹵�����ҧ',40,10,850,TRUE),('DEMO-MASK-001','��д�ɡ�ǵ�����ҧ',100,20,45,TRUE)
ON CONFLICT(part_code) DO NOTHING;
INSERT INTO repair_ops_branch_stock(branch_id,inventory_item_id,quantity)
SELECT b.id,i.id,CASE WHEN b.branch_code='NAWAMIN' THEN 18 ELSE 8 END
FROM repair_ops_branches b CROSS JOIN inventory_items i
WHERE i.part_code IN ('DEMO-PAINT-001','DEMO-MASK-001')
ON CONFLICT(branch_id,inventory_item_id) DO NOTHING;
INSERT INTO repair_ops_stock_movements(branch_id,inventory_item_id,movement_type,quantity,unit_cost,repair_job_id,note,is_demo)
SELECT b.id,i.id,'ISSUE',2,850,j.id,'DEMO: �ԡ�ռ١㺧ҹ',TRUE
FROM repair_ops_branches b JOIN inventory_items i ON i.part_code='DEMO-PAINT-001'
JOIN repair_jobs j ON j.job_no='DEMO-2026-001'
WHERE NOT EXISTS (SELECT 1 FROM repair_ops_stock_movements m WHERE m.inventory_item_id=i.id AND m.repair_job_id=j.id AND m.is_demo=TRUE);

INSERT INTO repair_ops_salary_snapshots(employee_id,month_start,monthly_salary,workday_count)
SELECT id,DATE_TRUNC('month',CURRENT_DATE)::date,base_salary,26 FROM employees WHERE employee_code LIKE 'DEMO-%'
ON CONFLICT(employee_id,month_start) DO NOTHING;
INSERT INTO repair_ops_labor_cost_allocations(repair_job_id,job_part_item_id,employee_id,branch_id,month_start,estimated_amount,allocation_method,is_demo)
SELECT j.id,p.id,e.id,b.id,DATE_TRUNC('month',CURRENT_DATE)::date,250,'RESPONSIBLE_DAYS',TRUE
FROM repair_jobs j JOIN job_part_items p ON p.repair_job_id=j.id
JOIN employees e ON e.id=p.assigned_tech_id
JOIN repair_ops_branches b ON b.branch_code=CASE WHEN j.job_no='DEMO-2026-003' THEN 'RANGSIT' ELSE 'NAWAMIN' END
WHERE j.job_no LIKE 'DEMO-%'
AND NOT EXISTS (SELECT 1 FROM repair_ops_labor_cost_allocations a WHERE a.job_part_item_id=p.id AND a.employee_id=e.id);

CREATE OR REPLACE VIEW repair_ops_daily_summary AS
WITH incoming AS (
  SELECT branch_id,check_in_date AS work_date,COUNT(*) AS vehicles_in,
    COALESCE(SUM(labor_revenue),0) AS labor_revenue
  FROM repair_jobs WHERE check_in_date IS NOT NULL GROUP BY branch_id,check_in_date
), outgoing AS (
  SELECT branch_id,delivered_date AS work_date,COUNT(*) AS vehicles_delivered
  FROM repair_jobs WHERE delivered_date IS NOT NULL GROUP BY branch_id,delivered_date
)
SELECT COALESCE(i.branch_id,o.branch_id) AS branch_id,
  COALESCE(i.work_date,o.work_date) AS work_date,
  COALESCE(i.vehicles_in,0) AS vehicles_in,
  COALESCE(o.vehicles_delivered,0) AS vehicles_delivered,
  COALESCE(i.labor_revenue,0) AS labor_revenue
FROM incoming i FULL OUTER JOIN outgoing o ON o.branch_id IS NOT DISTINCT FROM i.branch_id AND o.work_date=i.work_date;
CREATE OR REPLACE VIEW repair_ops_monthly_summary AS
WITH incoming AS (
  SELECT branch_id,DATE_TRUNC('month',check_in_date)::date AS month_start,COUNT(*) AS vehicles_in,
    COALESCE(SUM(labor_revenue),0) AS labor_revenue
  FROM repair_jobs WHERE check_in_date IS NOT NULL GROUP BY branch_id,DATE_TRUNC('month',check_in_date)::date
), outgoing AS (
  SELECT branch_id,DATE_TRUNC('month',delivered_date)::date AS month_start,COUNT(*) AS vehicles_delivered
  FROM repair_jobs WHERE delivered_date IS NOT NULL GROUP BY branch_id,DATE_TRUNC('month',delivered_date)::date
)
SELECT COALESCE(i.branch_id,o.branch_id) AS branch_id,
  COALESCE(i.month_start,o.month_start) AS month_start,
  COALESCE(i.vehicles_in,0) AS vehicles_in,
  COALESCE(o.vehicles_delivered,0) AS vehicles_delivered,
  COALESCE(i.labor_revenue,0) AS labor_revenue
FROM incoming i FULL OUTER JOIN outgoing o ON o.branch_id IS NOT DISTINCT FROM i.branch_id AND o.month_start=i.month_start;

