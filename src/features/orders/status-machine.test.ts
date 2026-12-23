import { describe, expect, it } from "vitest";
import { ConflictError } from "@/lib/errors";
import { assertOrderStatusTransition, canTransitionOrderStatus } from "./status-machine";

describe("order status machine", () => {
  it("allows valid fulfillment progression", () => {
    expect(canTransitionOrderStatus("pending_payment", "confirmed")).toBe(true);
    expect(canTransitionOrderStatus("confirmed", "processing")).toBe(true);
    expect(canTransitionOrderStatus("processing", "packed")).toBe(true);
    expect(canTransitionOrderStatus("packed", "shipped")).toBe(true);
    expect(canTransitionOrderStatus("shipped", "delivered")).toBe(true);
  });

  it("blocks invalid transitions", () => {
    expect(canTransitionOrderStatus("pending_payment", "delivered")).toBe(false);
    expect(canTransitionOrderStatus("delivered", "pending_payment")).toBe(false);
    expect(canTransitionOrderStatus("refunded", "confirmed")).toBe(false);
    expect(() => assertOrderStatusTransition("pending_payment", "shipped")).toThrow(ConflictError);
  });
});
