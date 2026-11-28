-- Station-level assignments support shared credit per body part/station visit.
-- This migration is additive and preserves existing single-assignee task rows.
CREATE TABLE IF NOT EXISTS repair_ops_station_task_assignments (
  id BIGSERIAL PRIMARY KEY,
  station_task_id BIGINT NOT NULL REFERENCES repair_ops_job_part_station_tasks(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  share_percent NUMERIC(5,2) NOT NULL CHECK (share_percent > 0 AND share_percent <= 100),
  created_by BIGINT REFERENCES repair_ops_user_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (station_task_id, employee_id)
);
CREATE INDEX IF NOT EXISTS repair_ops_task_assignment_employee_idx
  ON repair_ops_station_task_assignments(employee_id, station_task_id);
INSERT INTO repair_ops_station_task_assignments(station_task_id,employee_id,share_percent)
SELECT t.id,t.assigned_employee_id,100
FROM repair_ops_job_part_station_tasks t
WHERE t.assigned_employee_id IS NOT NULL
ON CONFLICT(station_task_id,employee_id) DO NOTHING;
