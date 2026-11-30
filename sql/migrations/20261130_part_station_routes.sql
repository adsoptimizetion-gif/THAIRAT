-- Planned part routing: stations can see incoming work before the vehicle arrives.
ALTER TABLE repair_ops_branches
  ADD COLUMN IF NOT EXISTS attendance_late_after time NOT NULL DEFAULT TIME '09:00';
ALTER TABLE repair_ops_attendance_events
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS repair_ops_part_station_routes (
  id bigserial PRIMARY KEY,
  repair_job_id integer NOT NULL REFERENCES repair_jobs(id) ON DELETE CASCADE,
  job_part_item_id integer NOT NULL REFERENCES job_part_items(id) ON DELETE CASCADE,
  branch_id bigint NOT NULL REFERENCES repair_ops_branches(id),
  station_id bigint NOT NULL REFERENCES repair_ops_stations(id),
  route_order integer NOT NULL CHECK (route_order > 0),
  status text NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','ACTIVE','DONE','SKIPPED')),
  skip_reason text,
  planned_by bigint REFERENCES repair_ops_user_accounts(id) ON DELETE SET NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(job_part_item_id,station_id),
  UNIQUE(job_part_item_id,route_order)
);
CREATE INDEX IF NOT EXISTS repair_ops_part_station_routes_incoming_idx
  ON repair_ops_part_station_routes(branch_id,station_id,status,repair_job_id);
