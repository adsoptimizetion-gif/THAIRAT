# RepairOps

RepairOps is the companion operations app for RIZENIC Body & Paint. It imports a vehicle snapshot from the main ERP and records technician responsibility by vehicle part and repair station. ERP vehicle status remains authoritative; the assignment board does not move vehicles through a conveyor workflow.

## Modules

- Overview and monthly calendar: received, repair-finished, delivered, and backlog counts.
- Vehicle import and assignment board: Excel import keyed by ERP report ID; assign or skip a station for each imported part, with a per-vehicle team chat.
- Assignment history and technician summary: completed assignment records and daily/monthly counts of parts and participating vehicles. No salary or commission values are shown.
- Inventory: branch-specific item balances, receipts, and issues; an issue may reference an ERP job or be general use.
- HR: self-service check-in/out, attendance history, a monthly leave calendar, leave requests, and branch HR review.
- Admin: grant ERP employees a RepairOps role, branch scope, and module permissions.

## Stack

- Next.js App Router, TypeScript, Tailwind CSS
- Neon Postgres with `@neondatabase/serverless`
- Excel parsing with `xlsx`

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local`, set `DATABASE_URL` and `AUTH_SECRET` (at least 32 characters).
3. Review and apply `sql/schema.sql` to the Neon database used by the ERP. This creates RepairOps tables and does not change ERP vehicle status.
4. Grant the OWNER role to the existing ERP employee/account named Gxem with `sql/bootstrap-owner.sql`. This does not set or change that employee's ERP password.
5. Run `npm run dev` and open `http://localhost:3000`.

Do not commit `.env.local` or run schema changes against a production database without reviewing the SQL first. Applying schema or deploying is a separate operation from editing this repository.

## Data model notes

- `repair_ops_jobs` snapshots imported vehicle fields and is keyed by `erp_report_id`; plate numbers are intentionally not unique.
- `repair_ops_job_parts` stores imported main/sub parts as individual records.
- `repair_ops_part_station_assignments` stores a responsible technician or a reason for skipping a specific station. It does not update ERP status.
- `repair_ops_job_messages` stores vehicle-specific team messages with the sender and server timestamp.
- `repair_ops_inventory_items` and `repair_ops_inventory_movements` keep stock isolated by branch and preserve movement history.
- Attendance timestamps come from PostgreSQL and are displayed in Asia/Bangkok time. GPS coordinates are checked against the branch radius on the server.

See `docs/excel-import.md` for accepted workbook columns and `AGENTS.md` for development rules.
