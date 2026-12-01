import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const prefix = "scrypt:v1:";
const maxBytes = 1024;
const keyLength = 32;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export function isNewPasswordValid(password: string) {
  return password.length >= 8 && Buffer.byteLength(password, "utf8") <= maxBytes;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return prefix + salt.toString("hex") + ":" + key.toString("hex");
}

export async function verifyPassword(password: string, stored: string) {
  if (!password || !stored || Buffer.byteLength(password, "utf8") > maxBytes) return { valid: false, upgrade: false };
  if (stored.startsWith("scrypt:")) {
    const match = /^scrypt:v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(stored);
    if (!match) return { valid: false, upgrade: false };
    const key = await derive(password, Buffer.from(match[1], "hex"));
    return { valid: timingSafeEqual(key, Buffer.from(match[2], "hex")), upgrade: false };
  }
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const saved = digest(stored);
  const raw = timingSafeEqual(saved, digest(password));
  const tagged = timingSafeEqual(saved, digest("plain:" + password));
  return { valid: raw || tagged, upgrade: raw || tagged };
}
