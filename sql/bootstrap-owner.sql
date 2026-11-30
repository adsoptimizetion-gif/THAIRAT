-- Grant RepairOps OWNER access to the existing ERP employee/account named Gxem.
-- Run after schema.sql on the ERP Neon database. This does not change ERP credentials.
BEGIN;

DO $$
DECLARE
  matched_count INTEGER;
  target_employee_id BIGINT;
  target_branch TEXT;
BEGIN
  SELECT COUNT(*)::int, MIN(employee_id), MIN(branch_name)
    INTO matched_count, target_employee_id, target_branch
  FROM rizenicemployeemaster
  WHERE is_active = TRUE
    AND (LOWER(BTRIM(COALESCE(employee_code::text, ''))) = 'gxem'
      OR LOWER(BTRIM(COALESCE(username, ''))) = 'gxem');

  IF matched_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one active ERP employee/account named Gxem; found %', matched_count;
  END IF;

  INSERT INTO repair_ops_user_access (employee_id, role, is_active)
  VALUES (target_employee_id, 'OWNER', TRUE)
  ON CONFLICT (employee_id) DO UPDATE
    SET role = 'OWNER', is_active = TRUE, updated_at = clock_timestamp();

  INSERT INTO repair_ops_user_branches (employee_id, branch_name)
  SELECT target_employee_id, branch_name
  FROM repair_ops_branches
  WHERE is_active = TRUE
  ON CONFLICT DO NOTHING;
END $$;

COMMIT;
