import { describe, expect, it } from "vitest";
import { safeOrderRef } from "./payment-result";

describe("safeOrderRef", () => {
  it("accepts clean order references", () => {
    expect(safeOrderRef("FZC-2026-0001")).toBe("FZC-2026-0001");
    expect(safeOrderRef("ORD12345")).toBe("ORD12345");
  });

  it("rejects malformed or unsafe strings", () => {
    expect(safeOrderRef(undefined)).toBeUndefined();
    expect(safeOrderRef("abc")).toBeUndefined();
    expect(safeOrderRef("<script>alert(1)</script>")).toBeUndefined();
    expect(safeOrderRef("ORD 1234")).toBeUndefined();
  });
});
