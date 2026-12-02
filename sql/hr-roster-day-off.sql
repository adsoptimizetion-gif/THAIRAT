ALTER TABLE public.hr_shift_assignments ADD COLUMN IF NOT EXISTS is_day_off boolean NOT NULL DEFAULT false;
