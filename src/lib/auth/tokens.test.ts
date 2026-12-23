import { describe, expect, it } from "vitest";
import { generateOpaqueToken, sha256Hex, timingSafeEqualStrings } from "./tokens";

describe("auth token utilities", () => {
  it("generates high-entropy URL-safe tokens and deterministic 64-char SHA-256 hashes", () => {
    const t1 = generateOpaqueToken(32);
    const t2 = generateOpaqueToken(32);
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    const h1 = sha256Hex(t1);
    expect(h1).toHaveLength(64);
    expect(sha256Hex(t1)).toBe(h1);
  });

  it("compares strings in constant time", () => {
    expect(timingSafeEqualStrings("secret-123", "secret-123")).toBe(true);
    expect(timingSafeEqualStrings("secret-123", "secret-124")).toBe(false);
    expect(timingSafeEqualStrings("short", "much-longer")).toBe(false);
  });
});
