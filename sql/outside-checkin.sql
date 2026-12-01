BEGIN;

ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS device_id text;

CREATE TABLE IF NOT EXISTS public.outside_checkin_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id),
  branch_id integer NOT NULL REFERENCES public.branches(id),
  work_date date NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  distance_meters numeric NOT NULL,
  radius_meters integer NOT NULL CHECK (radius_meters > 0),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  device_id text,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  reviewed_by integer REFERENCES public.users(id),
  reviewed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS outside_checkin_one_pending_per_day
  ON public.outside_checkin_requests (user_id, work_date) WHERE state = 'pending';

CREATE INDEX IF NOT EXISTS outside_checkin_branch_review_idx
  ON public.outside_checkin_requests (branch_id, state, requested_at DESC);

COMMIT;
