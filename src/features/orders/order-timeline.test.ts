import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OrderTimeline, {
  mapOrderStatusToStageIndex,
  TERMINAL_ORDER_STATUSES,
} from "./order-timeline";

describe("order timeline status mapping and rendering", () => {
  it("maps fulfillment statuses to expected stage indices", () => {
    expect(mapOrderStatusToStageIndex("pending_payment", "pending")).toBe(0);
    expect(mapOrderStatusToStageIndex("confirmed", "paid")).toBe(1);
    expect(mapOrderStatusToStageIndex("processing", "paid")).toBe(2);
    expect(mapOrderStatusToStageIndex("packed", "paid")).toBe(3);
    expect(mapOrderStatusToStageIndex("shipped", "paid")).toBe(4);
    expect(mapOrderStatusToStageIndex("out_for_delivery", "paid")).toBe(5);
    expect(mapOrderStatusToStageIndex("delivered", "paid")).toBe(6);
  });

  it("returns undefined for terminal cancelled/failed/refunded statuses", () => {
    for (const status of ["cancelled", "failed", "refunded"]) {
      expect(TERMINAL_ORDER_STATUSES.has(status)).toBe(true);
      expect(mapOrderStatusToStageIndex(status, "failed")).toBeUndefined();
    }
  });

  it("highlights the current stage with aria-current and Current label", () => {
    const html = renderToStaticMarkup(React.createElement(OrderTimeline, { current: 4 }));
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("Current");
    expect(html).toContain("(completed)");
  });
});
