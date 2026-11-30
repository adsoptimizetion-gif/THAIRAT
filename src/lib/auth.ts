import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";

export type OpsRole = "OWNER" | "MANAGER" | "DISPATCHER" | "TECHNICIAN" | "HR" | "INVENTORY" | "QC";
export type OpsUser = {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  employeeRole: string;
  branchName: string;
  role: OpsRole;
  branches: string[];
  permissions: string[];
};

const COOKIE_NAME = "repairops_session";
const sessionKey = () => {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return secret;
};

export async function issueSession(employeeId: string) {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ employeeId, iat: now, exp: now + 12 * 60 * 60 })).toString("base64url");
  const signature = createHmac("sha256", sessionKey()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifySession(token: string) {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", sessionKey()).update(payload).digest();
  let received: Buffer;
  try { received = Buffer.from(signature, "base64url"); } catch { return null; }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { employeeId?: unknown; exp?: unknown };
    if (typeof data.exp !== "number" || data.exp <= Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch { return null; }
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(COOKIE_NAME, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export async function getUser(request: NextRequest): Promise<OpsUser | null> {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const payload = verifySession(token);
    const employeeId = String(payload?.employeeId || "");
    if (!/^\d+$/.test(employeeId)) return null;
    const sql = getSql();
    const rows = await sql`SELECT e.employee_id::text AS employee_id,e.employee_code,e.employee_name,e.employee_role,e.branch_name,ua.role FROM rizenicemployeemaster e JOIN repair_ops_user_access ua ON ua.employee_id=e.employee_id WHERE e.employee_id=${employeeId} AND e.is_active=TRUE AND ua.is_active=TRUE LIMIT 1`;
    if (!rows.length) return null;
    const [access, moduleRows] = await Promise.all([
      sql`SELECT branch_name FROM repair_ops_user_branches WHERE employee_id=${employeeId}`,
      sql`SELECT module_code,can_access FROM repair_ops_user_permissions WHERE employee_id=${employeeId}`,
    ]);
    const row = rows[0] as Record<string, unknown>;
    const role = String(row.role) as OpsRole;
    const defaults: Record<OpsRole, string[]> = {
      OWNER: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "INVENTORY", "HR", "ADMIN"],
      MANAGER: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "INVENTORY", "HR"],
      DISPATCHER: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "HR"],
      TECHNICIAN: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "HR"],
      HR: ["OVERVIEW", "CALENDAR", "HR"],
      INVENTORY: ["OVERVIEW", "INVENTORY", "HR"],
      QC: ["OVERVIEW", "CALENDAR", "JOBS", "HISTORY", "TECHNICIANS", "HR"],
    };
    return {
      employeeId,
      employeeCode: String(row.employee_code || ""),
      employeeName: String(row.employee_name || ""),
      employeeRole: String(row.employee_role || ""),
      branchName: String(row.branch_name || ""),
      role,
      branches: access.length ? access.map((b) => String(b.branch_name)) : [String(row.branch_name || "")],
      permissions: moduleRows.length ? moduleRows.filter((p) => p.can_access === true).map((p) => String(p.module_code)) : defaults[role],
    };
  } catch {
    return null;
  }
}

export function canAccessBranch(user: OpsUser, branchName: string) {
  return user.role === "OWNER" || user.branches.includes(branchName);
}

export function hasRole(user: OpsUser, roles: OpsRole[]) {
  return roles.includes(user.role);
}

export function canAccessModule(user: OpsUser, module: string) {
  return user.role === "OWNER" || user.permissions.includes(module);
}

export function authError(message: string, status = 401) {
  return Object.assign(new Error(message), { status });
}

export async function requireUser(request: NextRequest, roles?: OpsRole[]) {
  const user = await getUser(request);
  if (!user) throw authError("กรุณาเข้าสู่ระบบ", 401);
  if (roles && !hasRole(user, roles)) throw authError("คุณไม่มีสิทธิ์ทำรายการนี้", 403);
  return user;
}

export function routeError(error: unknown) {
  const status = Number((error as { status?: number })?.status) || 500;
  const message = status < 500 ? (error as Error).message : "เกิดข้อผิดพลาดในการทำรายการ";
  return NextResponse.json({ error: message }, { status });
}
