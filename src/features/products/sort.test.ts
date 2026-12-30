import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Pagination from "@/components/ui/pagination";
import { parseProductSort, PRODUCT_SORT_OPTIONS } from "./sort";

describe("product sort options and parsing", () => {
  it("supports all 5 sort options and falls back to featured on invalid values", () => {
    expect(PRODUCT_SORT_OPTIONS.map((o) => o.value)).toEqual([
      "featured",
      "newest",
      "price_asc",
      "price_desc",
      "name_asc",
    ]);
    expect(parseProductSort("price_asc")).toBe("price_asc");
    expect(parseProductSort("name_asc")).toBe("name_asc");
    expect(parseProductSort("invalid_sort")).toBe("featured");
    expect(parseProductSort(undefined)).toBe("featured");
  });

  it("preserves category basePath and sort query param in Pagination links", () => {
    const html = renderToStaticMarkup(
      React.createElement(Pagination, {
        page: 1,
        totalPages: 3,
        basePath: "/categories/treatments",
        params: { sort: "price_asc" },
      }),
    );

    expect(html).toContain("/categories/treatments?sort=price_asc&amp;page=2");
    expect(html).not.toContain("/products");
  });
});
