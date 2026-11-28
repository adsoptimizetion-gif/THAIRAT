-- RepairOps corrections and production workflow extensions.
-- Additive and safe to rerun; corrections only target known demo identifiers.

UPDATE repair_ops_branches
SET branch_name = CASE branch_code
  WHEN 'NAWAMIN' THEN 'นวมินทร์' WHEN 'RANGSIT' THEN 'รังสิต'
  ELSE branch_name END
WHERE branch_code IN ('NAWAMIN','RANGSIT');

UPDATE repair_ops_roles
SET role_name = CASE role_code
  WHEN 'OWNER' THEN 'เจ้าของระบบ' WHEN 'ADMIN' THEN 'ผู้ดูแลระบบ'
  WHEN 'BRANCH_MANAGER' THEN 'ผู้จัดการสาขา' WHEN 'OFFICE' THEN 'ธุรการสาขา'
  WHEN 'TECHNICIAN' THEN 'พนักงานช่าง' WHEN 'INVENTORY' THEN 'คลังอะไหล่'
  ELSE role_name END
WHERE role_code IN ('OWNER','ADMIN','BRANCH_MANAGER','OFFICE','TECHNICIAN','INVENTORY');

UPDATE repair_ops_permissions
SET menu_name = CASE permission_code
  WHEN 'dashboard.view' THEN 'แดชบอร์ด'
  WHEN 'jobs.view' THEN 'ใบงานรถ' WHEN 'jobs.manage' THEN 'ใบงานรถ'
  WHEN 'stations.manage' THEN 'สถานีและชิ้นงาน'
  WHEN 'attendance.view' THEN 'ลงเวลา' WHEN 'attendance.manage' THEN 'ลงเวลา'
  WHEN 'employees.manage' THEN 'พนักงานและสิทธิ์'
  WHEN 'inventory.view' THEN 'คลังอะไหล่' WHEN 'inventory.manage' THEN 'คลังอะไหล่'
  WHEN 'chat.use' THEN 'แชทและรูปภาพ' WHEN 'analytics.view' THEN 'รายงาน'
  WHEN 'settings.manage' THEN 'ตั้งค่าระบบ' ELSE menu_name END;

-- Make the station conveyor explicit: body -> putty -> prep -> paint -> assembly -> polish -> QC -> delivery.
UPDATE repair_ops_stations SET sort_order=sort_order+100;
INSERT INTO repair_ops_stations(station_code,station_name,sort_order,is_active)
VALUES ('PUTTY','โป๊',2,TRUE)
ON CONFLICT (station_code) DO UPDATE SET station_name=EXCLUDED.station_name,is_active=TRUE;
UPDATE repair_ops_stations SET
  station_name=CASE station_code
    WHEN 'BODY' THEN 'เคาะ / ตัวถัง' WHEN 'PUTTY' THEN 'โป๊'
    WHEN 'PREP' THEN 'เตรียมพื้นผิว' WHEN 'PAINT' THEN 'พ่นสี'
    WHEN 'ASSEMBLY' THEN 'ประกอบ' WHEN 'DETAIL' THEN 'ขัดสี'
    WHEN 'QC' THEN 'ตรวจคุณภาพ' WHEN 'DELIVERY' THEN 'ส่งมอบ'
    ELSE station_name END,
  sort_order=CASE station_code
    WHEN 'BODY' THEN 1 WHEN 'PUTTY' THEN 2 WHEN 'PREP' THEN 3
    WHEN 'PAINT' THEN 4 WHEN 'ASSEMBLY' THEN 5 WHEN 'DETAIL' THEN 6
    WHEN 'QC' THEN 7 WHEN 'DELIVERY' THEN 8 ELSE sort_order END
WHERE station_code IN ('BODY','PUTTY','PREP','PAINT','ASSEMBLY','DETAIL','QC','DELIVERY');

CREATE TABLE IF NOT EXISTS repair_ops_station_task_assignments (
  id BIGSERIAL PRIMARY KEY,
  station_task_id BIGINT NOT NULL REFERENCES repair_ops_job_part_station_tasks(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  share_percent NUMERIC(5,2) NOT NULL CHECK (share_percent > 0 AND share_percent <= 100),
  created_by BIGINT REFERENCES repair_ops_user_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(station_task_id,employee_id)
);
CREATE INDEX IF NOT EXISTS repair_ops_task_assignment_employee_idx
ON repair_ops_station_task_assignments(employee_id,station_task_id);

INSERT INTO repair_ops_station_task_assignments(station_task_id,employee_id,share_percent)
SELECT id,assigned_employee_id,100
FROM repair_ops_job_part_station_tasks
WHERE assigned_employee_id IS NOT NULL
ON CONFLICT(station_task_id,employee_id) DO NOTHING;

-- Preserve skip/bypass actions as a first-class history event.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='repair_ops_station_task_events'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) ILIKE '%event_type%'
  LOOP
    EXECUTE format('ALTER TABLE repair_ops_station_task_events DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE repair_ops_station_task_events
ADD CONSTRAINT repair_ops_station_task_events_event_type_check
CHECK(event_type IN ('ENTERED','ASSIGNED','STARTED','BLOCKED','RESUMED','COMPLETED','REWORK','SKIPPED'));

UPDATE employees SET
 full_name=CASE employee_code
  WHEN 'DEMO-TECH-01' THEN 'ตัวอย่าง ช่างตัวถัง'
  WHEN 'DEMO-TECH-02' THEN 'ตัวอย่าง ช่างเตรียมพื้นผิว'
  WHEN 'DEMO-TECH-03' THEN 'ตัวอย่าง ช่างพ่นสี'
  WHEN 'DEMO-TECH-04' THEN 'ตัวอย่าง ช่างประกอบ'
  WHEN 'DEMO-OFFICE-01' THEN 'ตัวอย่าง ธุรการสาขา'
  WHEN 'DEMO-STOCK-01' THEN 'ตัวอย่าง เจ้าหน้าที่คลัง'
  ELSE full_name END,
 department=CASE employee_code
  WHEN 'DEMO-TECH-01' THEN 'ตัวถัง' WHEN 'DEMO-TECH-02' THEN 'เตรียมพื้นผิว'
  WHEN 'DEMO-TECH-03' THEN 'พ่นสี' WHEN 'DEMO-TECH-04' THEN 'ประกอบ'
  WHEN 'DEMO-OFFICE-01' THEN 'ธุรการ' WHEN 'DEMO-STOCK-01' THEN 'คลังอะไหล่'
  ELSE department END
WHERE employee_code IN ('DEMO-TECH-01','DEMO-TECH-02','DEMO-TECH-03','DEMO-TECH-04','DEMO-OFFICE-01','DEMO-STOCK-01');

UPDATE repair_jobs SET
 license_plate=CASE job_no WHEN 'DEMO-2026-001' THEN 'DEMO 1001' WHEN 'DEMO-2026-002' THEN 'DEMO 1002' WHEN 'DEMO-2026-003' THEN 'DEMO 1003' ELSE license_plate END,
 color=CASE job_no WHEN 'DEMO-2026-001' THEN 'ขาว' WHEN 'DEMO-2026-002' THEN 'ดำ' WHEN 'DEMO-2026-003' THEN 'เทา' ELSE color END,
 forward_department=CASE job_no WHEN 'DEMO-2026-001' THEN 'ตัวถัง' WHEN 'DEMO-2026-002' THEN 'ตัวถัง' WHEN 'DEMO-2026-003' THEN 'ส่งมอบ' ELSE forward_department END,
 remarks='ข้อมูลตัวอย่างสำหรับทดสอบระบบ'
WHERE job_no IN ('DEMO-2026-001','DEMO-2026-002','DEMO-2026-003');

UPDATE job_part_items p SET part_name=CASE j.job_no||':'||p.part_category
 WHEN 'DEMO-2026-001:main' THEN 'กันชนหน้าซ้าย'
 WHEN 'DEMO-2026-001:sub' THEN 'ประตูหน้าซ้าย'
 WHEN 'DEMO-2026-002:main' THEN 'ฝากระโปรงหน้า'
 WHEN 'DEMO-2026-002:sub' THEN 'บังโคลนหน้าซ้าย'
 WHEN 'DEMO-2026-003:main' THEN 'ประตูหลังซ้าย'
 ELSE p.part_name END
FROM repair_jobs j WHERE j.id=p.repair_job_id AND j.job_no LIKE 'DEMO-2026-%';

UPDATE inventory_items SET part_name=CASE part_code
 WHEN 'DEMO-PAINT-001' THEN 'สีรองพื้น (ตัวอย่าง)'
 WHEN 'DEMO-MASK-001' THEN 'กระดาษกาว (ตัวอย่าง)' ELSE part_name END
WHERE part_code IN ('DEMO-PAINT-001','DEMO-MASK-001');

UPDATE repair_ops_attendance_events a SET note='ข้อมูลตัวอย่างสำหรับทดสอบ'
FROM employees e WHERE a.employee_id=e.id AND e.employee_code LIKE 'DEMO-%';

UPDATE repair_ops_stock_movements SET note='เบิกวัสดุตัวอย่าง ผูกกับใบงาน DEMO'
WHERE is_demo=TRUE AND repair_job_id IN (SELECT id FROM repair_jobs WHERE job_no LIKE 'DEMO-%');
