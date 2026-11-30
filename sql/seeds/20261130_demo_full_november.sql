-- Synthetic RepairOps sample data for November 2026. All repair jobs, tasks, routes,
-- attendance events and stock movements are explicitly tagged as demo records.
WITH cars AS (
  SELECT b.id AS branch_id,b.branch_code,d.day_no,slot_no,
    DATE '2026-11-01'+(d.day_no-1) AS check_in_date,
    CASE
      WHEN d.day_no<=20 AND MOD(d.day_no+b.id+slot_no,4)=0 THEN 'DELIVERED'
      WHEN d.day_no<=26 AND MOD(d.day_no+b.id+slot_no,3)=0 THEN 'PENDING_DELIVERY'
      ELSE 'IN_REPAIR'
    END AS sample_state,
    CASE WHEN d.day_no<=26 AND MOD(d.day_no+b.id+slot_no,3)=0 THEN 8
         ELSE MOD(d.day_no+b.id+slot_no-1,7)+1 END AS station_order,
    'DEMO-NOV26-'||b.branch_code||'-'||LPAD(d.day_no::text,2,'0')||'-'||slot_no AS job_no
  FROM generate_series(1,30) AS d(day_no)
  CROSS JOIN repair_ops_branches b
  CROSS JOIN generate_series(1,2) AS slots(slot_no)
  WHERE b.is_active=TRUE
),
prepared AS (
  SELECT c.*,s.id AS station_id,s.station_name,
    CASE WHEN c.sample_state='PENDING_DELIVERY' THEN 'ซ่อมเสร็จ รอส่งมอบ'
         WHEN c.sample_state='DELIVERED' THEN 'ส่งมอบแล้ว'
         ELSE 'กำลังซ่อม' END AS sample_status
  FROM cars c
  JOIN repair_ops_stations s ON s.sort_order=c.station_order AND s.is_active=TRUE
),
new_jobs AS (
  INSERT INTO repair_jobs(job_no,license_plate,brand,model,check_in_date,target_date,completed_date,delivered_date,station_progress,job_status,branch_id,labor_revenue,is_demo,created_at,updated_at)
  SELECT job_no,'DEMO-'||branch_code||'-'||LPAD(day_no::text,2,'0')||'-'||slot_no,
    'Tesla',CASE WHEN MOD(day_no+slot_no,2)=0 THEN 'Model 3' ELSE 'Model Y' END,
    check_in_date,check_in_date+5,
    CASE WHEN sample_state IN('PENDING_DELIVERY','DELIVERED') THEN check_in_date+3 ELSE NULL END,
    CASE WHEN sample_state='DELIVERED' THEN check_in_date+5 ELSE NULL END,
    station_name,
    CASE WHEN sample_state='DELIVERED' THEN 'DELIVERED'
         WHEN sample_state='PENDING_DELIVERY' THEN 'ซ่อมเสร็จ รอส่งมอบ'
         ELSE '10.กำลังซ่อม' END,
    branch_id,12000+((day_no+slot_no)*350),TRUE,
    ((check_in_date+TIME '08:00') AT TIME ZONE 'Asia/Bangkok'),
    ((check_in_date+TIME '08:00') AT TIME ZONE 'Asia/Bangkok')
  FROM prepared
  ON CONFLICT(job_no) DO NOTHING
  RETURNING id,job_no,branch_id,check_in_date,completed_date,delivered_date,station_progress,job_status
),
new_parts AS (
  INSERT INTO job_part_items(repair_job_id,part_category,part_name,qty,part_status)
  SELECT j.id,CASE WHEN v.part_no=1 THEN 'main' ELSE 'sub' END,v.part_name,1,
    CASE WHEN j.job_status='DELIVERED' OR j.job_status='ซ่อมเสร็จ รอส่งมอบ' THEN 'done'
         WHEN v.part_no=1 AND MOD(EXTRACT(DAY FROM j.check_in_date)::int,2)=0 THEN 'done'
         ELSE 'pending' END
  FROM new_jobs j
  CROSS JOIN (VALUES (1,'กันชนหน้า'),(2,'ประตูหน้าซ้าย'),(3,'บังโคลนหน้า')) AS v(part_no,part_name)
  RETURNING id,repair_job_id,part_name
),
new_flows AS (
  INSERT INTO repair_ops_job_station_progress(repair_job_id,branch_id,current_station_id,status,entered_at,updated_at)
  SELECT j.id,j.branch_id,s.id,CASE WHEN j.job_status='DELIVERED' THEN 'DELIVERED' ELSE 'IN_PROGRESS' END,
    ((j.check_in_date+TIME '08:00') AT TIME ZONE 'Asia/Bangkok'),
    ((j.check_in_date+TIME '08:00') AT TIME ZONE 'Asia/Bangkok')
  FROM new_jobs j
  JOIN repair_ops_stations s ON s.station_name=j.station_progress
  WHERE j.job_status<>'DELIVERED'
  RETURNING repair_job_id,branch_id,current_station_id,entered_at
),
new_tasks AS (
  INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,entered_at,completed_at,note,is_demo)
  SELECT f.repair_job_id,p.id,f.branch_id,f.current_station_id,1,
    CASE WHEN j.job_status='ซ่อมเสร็จ รอส่งมอบ' THEN 'DONE'
         WHEN MOD(p.id,3)=0 THEN 'DONE' ELSE 'QUEUED' END,
    f.entered_at,
    CASE WHEN j.job_status='ซ่อมเสร็จ รอส่งมอบ' OR MOD(p.id,3)=0
      THEN ((j.check_in_date+TIME '15:00') AT TIME ZONE 'Asia/Bangkok') ELSE NULL END,
    'DEMO: ข้อมูลจำลองเดือนพฤศจิกายน 2026',TRUE
  FROM new_flows f
  JOIN new_jobs j ON j.id=f.repair_job_id
  JOIN new_parts p ON p.repair_job_id=j.id
  JOIN repair_ops_stations s ON s.id=f.current_station_id
  WHERE s.station_code<>'DELIVERY'
  RETURNING id,repair_job_id,job_part_item_id,branch_id
),
demo_assignments AS (
  INSERT INTO repair_ops_station_task_assignments(station_task_id,employee_id,share_percent)
  SELECT t.id,e.id,100
  FROM new_tasks t
  JOIN employees e ON e.branch_id=t.branch_id AND e.is_active=TRUE AND e.employee_code LIKE 'DEMO-TECH%'
  WHERE e.id=(SELECT MIN(x.id) FROM employees x WHERE x.branch_id=t.branch_id AND x.is_active=TRUE AND x.employee_code LIKE 'DEMO-TECH%')
  RETURNING id
),
demo_routes AS (
  INSERT INTO repair_ops_part_station_routes(repair_job_id,job_part_item_id,branch_id,station_id,route_order,status,skip_reason,is_demo)
  SELECT j.id,p.id,f.branch_id,s.id,
    ROW_NUMBER() OVER(PARTITION BY p.id ORDER BY s.sort_order)::int,
    CASE WHEN MOD(EXTRACT(DAY FROM j.check_in_date)::int+p.id+s.sort_order,7)=0 THEN 'SKIPPED' ELSE 'PLANNED' END,
    CASE WHEN MOD(EXTRACT(DAY FROM j.check_in_date)::int+p.id+s.sort_order,7)=0 THEN 'DEMO: ไม่ต้องผ่านสถานีนี้' ELSE NULL END,
    TRUE
  FROM new_jobs j
  JOIN new_parts p ON p.repair_job_id=j.id
  JOIN new_flows f ON f.repair_job_id=j.id
  JOIN repair_ops_stations current_s ON current_s.id=f.current_station_id
  JOIN repair_ops_stations s ON s.is_active=TRUE AND s.sort_order>current_s.sort_order AND s.station_code<>'DELIVERY'
  RETURNING id
),
demo_events AS (
  INSERT INTO repair_ops_vehicle_station_events(repair_job_id,branch_id,from_station_id,to_station_id,event_type,note,created_at)
  SELECT f.repair_job_id,f.branch_id,NULL,f.current_station_id,'ENTERED','DEMO: เริ่มติดตามรถตัวอย่าง',f.entered_at FROM new_flows f
  RETURNING id
)
SELECT (SELECT COUNT(*) FROM new_jobs) AS jobs_added,
       (SELECT COUNT(*) FROM new_parts) AS parts_added,
       (SELECT COUNT(*) FROM new_flows) AS active_cars_added,
       (SELECT COUNT(*) FROM new_tasks) AS tasks_added,
       (SELECT COUNT(*) FROM demo_routes) AS routes_added,
       (SELECT COUNT(*) FROM demo_events) AS events_added;

WITH generated AS (
  SELECT e.id AS employee_id,COALESCE(e.branch_id,ua.branch_id) AS branch_id,
    DATE '2026-11-01'+(d.day_no-1) AS work_date,
    CASE WHEN MOD(d.day_no+e.id,6)=0 THEN TIME '09:12' ELSE TIME '08:45' END AS in_time,
    TIME '17:30' AS out_time
  FROM generate_series(1,30) AS d(day_no)
  CROSS JOIN employees e
  LEFT JOIN repair_ops_user_accounts ua ON ua.employee_id=e.id AND ua.is_active=TRUE
  WHERE e.is_active=TRUE AND e.employee_code LIKE 'DEMO-TECH%'
    AND COALESCE(e.branch_id,ua.branch_id) IS NOT NULL
),
events AS (
  SELECT employee_id,branch_id,work_date,'CHECK_IN'::text AS event_type,(work_date+in_time) AT TIME ZONE 'Asia/Bangkok' AS occurred_at FROM generated
  UNION ALL
  SELECT employee_id,branch_id,work_date,'CHECK_OUT',(work_date+out_time) AT TIME ZONE 'Asia/Bangkok' FROM generated
)
INSERT INTO repair_ops_attendance_events(employee_id,branch_id,work_date,event_type,occurred_at,approval_status,note,is_demo)
SELECT e.employee_id,e.branch_id,e.work_date,e.event_type,e.occurred_at,'APPROVED','DEMO: ตัวอย่างเดือนพฤศจิกายน 2026',TRUE
FROM events e
WHERE NOT EXISTS(SELECT 1 FROM repair_ops_attendance_events x WHERE x.employee_id=e.employee_id AND x.work_date=e.work_date AND x.event_type=e.event_type AND x.is_demo=TRUE);

INSERT INTO repair_ops_leave_requests(employee_id,branch_id,leave_type,start_date,end_date,reason,status,decided_at)
SELECT e.id,e.branch_id,'ANNUAL',DATE '2026-11-10',DATE '2026-11-11','DEMO: ลาพักร้อนตัวอย่าง','APPROVED',NOW()
FROM employees e WHERE e.employee_code='DEMO-TECH-01'
  AND NOT EXISTS(SELECT 1 FROM repair_ops_leave_requests l WHERE l.employee_id=e.id AND l.start_date=DATE '2026-11-10' AND l.reason LIKE 'DEMO:%');
INSERT INTO repair_ops_leave_requests(employee_id,branch_id,leave_type,start_date,end_date,reason,status)
SELECT e.id,e.branch_id,'SICK',DATE '2026-11-24',DATE '2026-11-24','DEMO: คำขอลาป่วยรอตรวจ','PENDING'
FROM employees e WHERE e.employee_code='DEMO-TECH-03'
  AND NOT EXISTS(SELECT 1 FROM repair_ops_leave_requests l WHERE l.employee_id=e.id AND l.start_date=DATE '2026-11-24' AND l.reason LIKE 'DEMO:%');

WITH events AS (
  SELECT DATE '2026-11-01'+(d.day_no-1) AS event_date,b.id AS branch_id,i.id AS item_id,i.unit_price,
    'DEMO-NOV26-STOCK-'||LPAD(d.day_no::text,2,'0')||'-'||b.id||'-'||i.id AS key
  FROM generate_series(1,30) AS d(day_no)
  CROSS JOIN repair_ops_branches b
  CROSS JOIN inventory_items i
  WHERE b.is_active=TRUE AND i.is_demo=TRUE
),
movements AS (
  SELECT event_date,branch_id,item_id,2::numeric AS quantity,unit_price,'RECEIVE'::text AS movement_type,key||'-IN' AS note_suffix FROM events
  UNION ALL
  SELECT event_date,branch_id,item_id,2::numeric,unit_price,'ISSUE',key||'-OUT' FROM events
)
INSERT INTO repair_ops_stock_movements(branch_id,inventory_item_id,movement_type,quantity,unit_cost,note,is_demo,created_at)
SELECT m.branch_id,m.item_id,m.movement_type,m.quantity,m.unit_price,'DEMO: '||m.note_suffix,TRUE,
  (m.event_date+TIME '12:00') AT TIME ZONE 'Asia/Bangkok'
FROM movements m
WHERE NOT EXISTS(SELECT 1 FROM repair_ops_stock_movements x WHERE x.is_demo=TRUE AND x.note='DEMO: '||m.note_suffix);
