CREATE TABLE IF NOT EXISTS attendance_change_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attendance_id bigint NOT NULL,
  changed_by bigint NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  before_record jsonb,
  after_record jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS attendance_change_log_attendance_idx
  ON attendance_change_log (attendance_id, changed_at DESC);
