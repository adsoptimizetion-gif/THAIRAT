export type OpsRole = "OWNER" | "MANAGER" | "DISPATCHER" | "TECHNICIAN" | "HR" | "INVENTORY" | "QC";
export type OpsModule = "OVERVIEW" | "CALENDAR" | "JOBS" | "HISTORY" | "TECHNICIANS" | "INVENTORY" | "HR" | "ADMIN";
export type PartGroup = "MAIN" | "SUB" | "OTHER";

export type RepairOpsJob = {
  erp_report_id: string;
  job_no: string;
  branch_name: string;
  plate_number: string;
  make: string | null;
  model: string | null;
  vin_no: string | null;
  customer_name: string | null;
  received_at: string | null;
  estimated_completion: string | null;
  repair_finished_at: string | null;
  delivered_at: string | null;
  erp_status: string | null;
  assignment_completed_at: string | null;
};

export type RepairJobPart = {
  id: number;
  erp_report_id: string;
  part_group: PartGroup;
  source_position: number;
  part_name: string;
  quantity: number;
};

export type PartStationAssignment = {
  id: number;
  job_part_id: number;
  station_code: string;
  employee_id: string | null;
  skip_reason: string | null;
  assigned_by: string;
  updated_at: string;
};

export type InventoryMovementType = "RECEIVE" | "ISSUE" | "ADJUST";

export type InventoryItem = {
  id: number;
  sku: string;
  item_name: string;
  unit: string;
  quantity_on_hand: number;
  reorder_level: number;
  location: string | null;
  branch_name: string;
};

export type AttendanceRecord = {
  id: number;
  employee_id: string;
  employee_code: string;
  employee_name: string;
  branch_name: string;
  work_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  status: "PRESENT" | "LATE" | "LEAVE" | "ABSENT";
};

export type LeaveRequest = {
  id: number;
  employee_id: string;
  branch_name: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
};

export type ApiError = { error: string; details?: string[] };
