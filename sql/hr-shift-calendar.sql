BEGIN;

CREATE TABLE IF NOT EXISTS public.hr_shift_assignments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id integer NOT NULL REFERENCES public.branches(id),
  user_id integer NOT NULL REFERENCES public.users(id),
  work_date date NOT NULL,
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  ends_next_day boolean NOT NULL DEFAULT false,
  break_minutes integer NOT NULL DEFAULT 60 CHECK (break_minutes BETWEEN 0 AND 720),
  late_grace_minutes integer NOT NULL DEFAULT 5 CHECK (late_grace_minutes BETWEEN 0 AND 120),
  created_by integer REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_shift_assignments_duration_check CHECK (
    (EXTRACT(EPOCH FROM (ends_at - starts_at))::integer
      + CASE WHEN ends_next_day THEN 86400 ELSE 0 END) BETWEEN 1 AND 86400
  ),
  CONSTRAINT hr_shift_assignments_one_per_day UNIQUE (branch_id, user_id, work_date)
);

CREATE INDEX IF NOT EXISTS hr_shift_assignments_branch_date_idx
  ON public.hr_shift_assignments (branch_id, work_date);

CREATE INDEX IF NOT EXISTS hr_shift_assignments_user_date_idx
  ON public.hr_shift_assignments (user_id, work_date);

COMMIT;
