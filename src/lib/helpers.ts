export type Role = "owner" | "admin" | "branch_manager" | "supervisor" | "staff";

export interface AuthUser {
  id: number;
  employee_code: string;
  username: string;
  full_name: string;
  role: Role;
  department: string;
  branch_id: number | null;
  branch_name: string;
}

export interface Branch {
  id: number;
  branch_code: string;
  branch_name: string;
  lat: number | null;
  lng: number | null;
  radius_meters: number;
  is_active?: boolean;
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "เจ้าของระบบ (Owner)",
  admin: "แอดมินส่วนกลาง (Admin)",
  branch_manager: "ผู้จัดการสาขา",
  supervisor: "หัวหน้างาน",
  staff: "พนักงาน / ช่าง",
};

export const STATIONS_12 = [
  "01.เคาะ",
  "02.โป๊ว",
  "03.เตรียมพื้น",
  "04.พ่นสี",
  "05.ประกอบ",
  "06.ขัดสี",
  "07.QC",
  "08.แม็ก",
  "09.กระจก",
  "10.ฟิล์ม",
  "11.พักซ่อม",
  "12.รอส่งมอบ",
];

// วันที่ปัจจุบันตามเวลาไทย (YYYY-MM-DD)
export function getBangkokDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

// เวลาปัจจุบันตามเวลาไทย (HH:mm)
export function getBangkokTime(date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

// คำนวณระยะห่างพิกัด GPS 2 จุด เป็นหน่วยเมตร (Haversine Formula)
export function calcDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}