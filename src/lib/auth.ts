import { cookies } from "next/headers";
import crypto from "crypto";

export type UserRole = "owner" | "admin" | "branch_manager" | "supervisor" | "staff";

export interface SessionUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  department: string;
  branch_id: number | null;
}

const SESSION_COOKIE = "repairops_session";
export const DEVICE_COOKIE = "device_id";

function getSecret(): string {
  return process.env.AUTH_SECRET || "repairops-dev-secret-change-me";
}

export function signSession(payload: SessionUser): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function verifySession(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac("sha256", getSecret()).update(data).digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionUser;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return verifySession(token);
}

export function isManagerOrHR(role: UserRole): boolean {
  return role === "owner" || role === "admin" || role === "branch_manager" || role === "supervisor";
}

export function isGlobalAdmin(role: UserRole): boolean {
  return role === "owner" || role === "admin";
}

export { SESSION_COOKIE };