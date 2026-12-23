import { randomBytes } from "node:crypto";

const ENCODING = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ULID_RE = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

function encodeTime(nowMs: number, len = 10): string {
  let time = Math.max(0, Math.floor(nowMs));
  let out = "";
  for (let i = len; i > 0; i--) {
    const mod = time % 32;
    out = ENCODING[mod]! + out;
    time = Math.floor(time / 32);
  }
  return out;
}

function encodeRandom(len = 16): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += ENCODING[bytes[i]! & 31]!;
  }
  return out;
}

/** Generates a 26-character Crockford Base32 ULID using UTC epoch ms + CSPRNG entropy. */
export function ulid(nowMs = Date.now()): string {
  return `${encodeTime(nowMs, 10)}${encodeRandom(16)}`;
}

export function isUlid(value: string): boolean {
  return ULID_RE.test(value);
}
