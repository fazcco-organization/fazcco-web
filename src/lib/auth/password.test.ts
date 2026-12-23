import { describe, expect, it } from "vitest";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "./password";

describe("scrypt password hashing", () => {
  it("hashes with unique random salts and verifies accurately", async () => {
    const h1 = await hashPassword("StrongPass#2026");
    const h2 = await hashPassword("StrongPass#2026");
    expect(h1).not.toBe(h2);
    expect(h1.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(await verifyPassword("StrongPass#2026", h1)).toBe(true);
    expect(await verifyPassword("WrongPass#2026", h1)).toBe(false);
  });

  it("rejects short passwords and malformed hashes cleanly", async () => {
    await expect(hashPassword("short")).rejects.toThrow();
    expect(await verifyPassword("anything123", "not-a-valid-hash")).toBe(false);
    expect(await verifyPassword("anything123", DUMMY_PASSWORD_HASH)).toBe(false);
  });
});
