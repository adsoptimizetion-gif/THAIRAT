# Excel import

The import reads the `Selected_Repair_Jobs` worksheet when present; otherwise it reads the first worksheet. The first row must contain headers. Matching is case-insensitive, trims whitespace, and accepts the aliases below.

| RepairOps field | Accepted Excel headers | Required |
|---|---|---:|
| `erp_report_id` | `erp_report_id`, `report_id`, `id`, `รหัสใบงาน` | Yes |
| `job_no` | `job_no`, `job_order_no`, `quotation_no`, `qt_no`, `so_no`, `เลขที่งาน`, `เลขใบงาน` | No; defaults to ERP ID |
| `plate_number` | `plate_number`, `car_plate`, `ทะเบียน`, `ทะเบียนรถ` | Yes |
| `branch_name` | `branch_name`, `branch`, `สาขา` | Yes; must be a branch the importer may access |
| `make`, `model`, `vin_no`, `customer_name` | Common English field names or Thai labels | No |
| `received_at` | `received_at`, `arrived_date`, `VehicleOnSite`, `วันที่รับรถ`, `วันรถเข้า` | No |
| `estimated_completion` | `estimated_completion`, `target_finish_date`, `กำหนดเสร็จ` | No |
| `repair_finished_at` | `repair_finished_at`, `repair_finish_date`, `actual_finish_date`, `วันที่ซ่อมเสร็จ` | No |
| `delivered_at` | `delivered_at`, `delivery_date`, `วันที่ส่งมอบ` | No |
| `main_part_name`, `main_part_qty` | `main_part_name`, `main_parts`, `ชิ้นส่วนหลัก`; matching quantity header | No |
| `sub_part_name`, `sub_part_qty` | `sub_part_name`, `sub_parts`, `ชิ้นส่วนรอง`; matching quantity header | No |
| `erp_status`, `notes` | `erp_status`/`job_status`/`status`, `notes`/`repair_notes` | No |

The ERP report ID is the import key. Duplicate IDs in one file are rejected; duplicate plates are allowed. Re-importing the same ERP ID refreshes its snapshot and parts while preserving the source ERP as the owner of vehicle status. It clears the “assignment complete” marker so changed parts can be reviewed before closing the assignment record again.

Date cells and common day/month/year values are accepted. The API validates the whole workbook before writing; if any row has an invalid ID, date, branch, or quantity, it rejects the file and reports row numbers without importing partial rows.
