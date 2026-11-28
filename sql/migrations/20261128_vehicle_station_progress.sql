-- Track a single conveyor position per vehicle while each piece carries its own task and assignees.
CREATE TABLE IF NOT EXISTS repair_ops_job_station_progress (
  repair_job_id INTEGER PRIMARY KEY REFERENCES repair_jobs(id) ON DELETE CASCADE,
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  current_station_id BIGINT NOT NULL REFERENCES repair_ops_stations(id),
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK(status IN ('IN_PROGRESS','BLOCKED','DELIVERED')),
  entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  note TEXT,
  updated_by BIGINT REFERENCES repair_ops_user_accounts(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_job_station_progress_queue_idx
ON repair_ops_job_station_progress(branch_id,current_station_id,status,entered_at);

CREATE TABLE IF NOT EXISTS repair_ops_vehicle_station_events (
  id BIGSERIAL PRIMARY KEY,
  repair_job_id INTEGER NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  branch_id BIGINT NOT NULL REFERENCES repair_ops_branches(id),
  from_station_id BIGINT REFERENCES repair_ops_stations(id),
  to_station_id BIGINT REFERENCES repair_ops_stations(id),
  event_type TEXT NOT NULL CHECK(event_type IN ('ENTERED','HANDOFF','BLOCKED','RESUMED','DELIVERED')),
  actor_user_id BIGINT REFERENCES repair_ops_user_accounts(id),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS repair_ops_vehicle_station_events_job_idx
ON repair_ops_vehicle_station_events(repair_job_id,created_at DESC);

-- Initialize active jobs from any existing station task; jobs with no task begin at body.
INSERT INTO repair_ops_job_station_progress(repair_job_id,branch_id,current_station_id,status,entered_at)
SELECT j.id,j.branch_id,
  COALESCE(
    (SELECT t.station_id FROM repair_ops_job_part_station_tasks t
     JOIN repair_ops_stations s ON s.id=t.station_id
     WHERE t.repair_job_id=j.id AND t.status IN ('QUEUED','IN_PROGRESS','BLOCKED','REWORK')
     ORDER BY s.sort_order,t.entered_at LIMIT 1),
    (SELECT id FROM repair_ops_stations WHERE station_code='BODY')
  ),
  'IN_PROGRESS',COALESCE(j.check_in_date::timestamptz,j.created_at)
FROM repair_jobs j
WHERE j.branch_id IS NOT NULL AND j.delivered_date IS NULL
ON CONFLICT(repair_job_id) DO NOTHING;

INSERT INTO repair_ops_vehicle_station_events(repair_job_id,branch_id,to_station_id,event_type,note)
SELECT p.repair_job_id,p.branch_id,p.current_station_id,'ENTERED','เริ่มติดตามตำแหน่งรถบนสายพาน'
FROM repair_ops_job_station_progress p
WHERE NOT EXISTS(SELECT 1 FROM repair_ops_vehicle_station_events e WHERE e.repair_job_id=p.repair_job_id);

-- Give every current-stage part a task; do not create duplicates if a manager already started the workflow.
INSERT INTO repair_ops_job_part_station_tasks(repair_job_id,job_part_item_id,branch_id,station_id,visit_no,status,entered_at,is_demo)
SELECT p.repair_job_id,p.id,f.branch_id,f.current_station_id,
  COALESCE((SELECT MAX(t.visit_no)+1 FROM repair_ops_job_part_station_tasks t
    WHERE t.job_part_item_id=p.id AND t.station_id=f.current_station_id),1),
  'QUEUED',f.entered_at,j.is_demo
FROM repair_ops_job_station_progress f
JOIN repair_jobs j ON j.id=f.repair_job_id
JOIN job_part_items p ON p.repair_job_id=j.id
WHERE NOT EXISTS(
  SELECT 1 FROM repair_ops_job_part_station_tasks t
  WHERE t.job_part_item_id=p.id AND t.station_id=f.current_station_id
    AND t.status IN ('QUEUED','IN_PROGRESS','BLOCKED','REWORK')
);
