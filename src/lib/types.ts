export type AttendanceStatus = "present" | "late" | "leave" | "absent";
export type PartStatus = "pending" | "in_progress" | "done";
export type StockTxType = "in" | "out";

export interface Employee {
  id: number;
  employee_code: string;
  full_name: string;
  role: "sa" | "technician" | "admin";
  department: string;
  base_salary: number;
  commission_per_part: number;
  is_active: boolean;
}

export interface AttendanceRecord {
  id: number;
  work_date: string;
  employee_id: number;
  full_name: string;
  department: string;
  role: string;
  status: AttendanceStatus;
  deduction_amount: number;
}

export interface RepairJob {
  id: number;
  job_no: string;
  seq_no: number | null;
  license_plate: string;
  brand: string | null;
  model: string | null;
  color: string | null;
  vin_or_engine_no: string | null;
  co_assignee_text: string | null;
  check_in_date: string | null;
  target_date: string | null;
  completed_date: string | null;
  delivered_date: string | null;
  station_progress: string | null;
  job_status: string;
  forward_department: string | null;
  remarks: string | null;
  main_parts_count: number;
  sub_parts_count: number;
}

export interface JobPartItem {
  id: number;
  repair_job_id: number;
  job_no: string;
  license_plate: string;
  part_category: "main" | "sub";
  part_name: string;
  qty: number;
  assigned_tech_id: number | null;
  assigned_tech_name: string | null;
  split_weight: number;
  part_status: PartStatus;
  completed_at: string | null;
}

export interface TechKpiSummary {
  employee_id: number;
  employee_code: string;
  full_name: string;
  department: string;
  completed_parts_weighted: number;
  active_parts_count: number;
  commission_per_part: number;
  base_salary: number;
  deduction_total: number;
  estimated_income: number;
}

export interface InventoryItem {
  id: number;
  part_code: string;
  part_name: string;
  stock_qty: number;
  min_stock_qty: number;
  unit_price: number;
}

export interface StockTransaction {
  id: number;
  tx_date: string;
  inventory_id: number;
  part_code: string;
  part_name: string;
  tx_type: StockTxType;
  qty: number;
  job_order_id: number | null;
  license_plate: string | null;
  employee_id: number | null;
  employee_name: string | null;
  note: string | null;
}