import { describe, expect, it } from "vitest";
import { isUlid, ulid } from "./ulid";

describe("ulid", () => {
  it("generates valid 26-char Crockford Base32 ULIDs", () => {
    const id1 = ulid();
    const id2 = ulid();
    expect(id1).toHaveLength(26);
    expect(isUlid(id1)).toBe(true);
    expect(isUlid(id2)).toBe(true);
    expect(id1).not.toBe(id2);
  });

  it("rejects malformed ULIDs", () => {
    expect(isUlid("short")).toBe(false);
    expect(isUlid("01ARZ3NDEKTSV4RRFFQ69G5FAI")).toBe(false); // I is excluded from Crockford Base32
    expect(isUlid("81ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(false); // first char must be 0-7
  });
});
