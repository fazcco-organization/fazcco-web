import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import BulkActionBar, { BulkActionButton } from "./bulk-action-bar";

describe("BulkActionBar", () => {
  it("hides when selectedCount is 0 and renders count, clear button, and actions when > 0", () => {
    const emptyHtml = renderToStaticMarkup(
      React.createElement(BulkActionBar, {
        selectedCount: 0,
        onClear: () => {},
        actions: React.createElement(BulkActionButton, null, "Print Shipping Slips"),
      }),
    );
    expect(emptyHtml).toBe("");

    const activeHtml = renderToStaticMarkup(
      React.createElement(BulkActionBar, {
        selectedCount: 3,
        onClear: () => {},
        actions: React.createElement(BulkActionButton, null, "Print Shipping Slips"),
      }),
    );
    expect(activeHtml).toContain("3 orders selected");
    expect(activeHtml).toContain("Clear selection");
    expect(activeHtml).toContain("Print Shipping Slips");
  });
});
