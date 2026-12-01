-- Run outside an explicit transaction on the target database.
CREATE INDEX CONCURRENTLY IF NOT EXISTS attendance_branch_work_date_idx
ON public.attendance (branch_id, work_date);
