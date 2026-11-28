import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "repairops_session";
const TTL_SECONDS = 12 * 60 * 60;

export type RepairOpsSession = {
  userId: string;
  username: string;
  displayName: string;
  role: string;
  permissions: string[];
  mustChangePassword: boolean;
  exp: number;
};

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return value;
}

export function createSessionToken(input: Omit<RepairOpsSession, "exp">) {
  const payload = Buffer.from(JSON.stringify({ ...input, exp: Math.floor(Date.now() / 1000) + TTL_SECONDS })).toString("base64url");
  const signature = createHmac("sha256", secret()).update(payload).digest("base64url");
  return payload + "." + signature;
}

export function readSessionToken(token?: string): RepairOpsSession | null {
  if (!token) return null;
  try {
    const [payload, signature, ...extra] = token.split(".");
    if (!payload || !signature || extra.length) return null;
    const expected = createHmac("sha256", secret()).update(payload).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<RepairOpsSession>;
    if (!data.userId || !data.username || !Number.isFinite(Number(data.exp)) || Number(data.exp) <= Math.floor(Date.now() / 1000)) return null;
    return {
      userId: String(data.userId),
      username: String(data.username),
      displayName: String(data.displayName || data.username),
      role: String(data.role || "TECHNICIAN"),
      permissions: Array.isArray(data.permissions) ? data.permissions.map(String) : (data.role === "OWNER" ? ["*"] : []),
      mustChangePassword: Boolean(data.mustChangePassword),
      exp: Number(data.exp),
    };
  } catch {
    return null;
  }
}

export function verifySessionToken(token?: string) {
  return readSessionToken(token) !== null;
}
