CREATE TABLE IF NOT EXISTS public.hr_employment (
  user_id integer PRIMARY KEY REFERENCES public.users(id),
  started_on date NOT NULL,
  ended_on date CHECK (ended_on >= started_on),
  employment_type text NOT NULL CHECK (employment_type IN ('monthly','daily','other')),
  licence_expires_on date,
  document_expires_on date
);
