import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Generates a URL-safe cryptographically random opaque token (256 bits by default). */
export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Returns lowercase 64-char SHA-256 hex digest. Used to store session/reset/tracking tokens safely. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function hashIp(ip: string | null | undefined): string | null {
  const clean = ip?.trim();
  if (!clean) return null;
  return sha256Hex(`ip:${clean}`);
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
