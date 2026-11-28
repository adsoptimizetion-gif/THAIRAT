import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "repairops_session";
const TTL_SECONDS = 12 * 60 * 60;

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return value;
}

function equalText(a: string, b: string) {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

export function verifyAdminCredentials(username: string, password: string) {
  const expectedUser = process.env.REPAIROPS_ADMIN_USERNAME;
  const expectedPassword = process.env.REPAIROPS_ADMIN_PASSWORD;
  return !!expectedUser && !!expectedPassword && equalText(username, expectedUser) && equalText(password, expectedPassword);
}

export function createSessionToken(username: string) {
  const payload = Buffer.from(JSON.stringify({ username, exp: Math.floor(Date.now() / 1000) + TTL_SECONDS })).toString("base64url");
  const signature = createHmac("sha256", secret()).update(payload).digest("base64url");
  return payload + "." + signature;
}

export function verifySessionToken(token?: string) {
  if (!token) return false;
  try {
    const [payload, signature, ...extra] = token.split(".");
    if (!payload || !signature || extra.length) return false;
    const expected = createHmac("sha256", secret()).update(payload).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { username?: string; exp?: number };
    return data.username === process.env.REPAIROPS_ADMIN_USERNAME && Number(data.exp) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}
