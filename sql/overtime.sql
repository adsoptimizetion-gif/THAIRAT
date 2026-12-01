BEGIN;
CREATE TABLE IF NOT EXISTS public.hr_work_schedules (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id integer NOT NULL REFERENCES public.branches(id),
  user_id integer REFERENCES public.users(id),
  effective_from date NOT NULL,
  starts_at time NOT NULL,
  ends_at time NOT NULL CHECK (ends_at <> starts_at),
  weekdays integer[] NOT NULL CHECK (cardinality(weekdays) > 0 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]),
  break_minutes integer NOT NULL CHECK (break_minutes BETWEEN 0 AND 720),
  late_grace_minutes integer NOT NULL CHECK (late_grace_minutes BETWEEN 0 AND 120),
  UNIQUE NULLS NOT DISTINCT (branch_id, user_id, effective_from)
);
CREATE TABLE IF NOT EXISTS public.hr_overtime (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id),
  branch_id integer NOT NULL REFERENCES public.branches(id),
  work_date date NOT NULL,
  requested_start timestamptz NOT NULL,
  requested_end timestamptz NOT NULL CHECK (requested_end > requested_start),
  reason text NOT NULL,
  shift_start timestamptz,
  shift_end timestamptz,
  approved_start timestamptz,
  approved_end timestamptz,
  break_minutes integer NOT NULL DEFAULT 0 CHECK (break_minutes >= 0),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected','canceled')),
  review_note text,
  reviewed_by integer REFERENCES public.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_overtime_history_idx ON public.hr_overtime (branch_id, work_date);
CREATE INDEX IF NOT EXISTS hr_overtime_user_idx ON public.hr_overtime (user_id, work_date);
COMMIT;
