import { describe, expect, it, vi } from "vitest";
import { bagReducer, type BagLine } from "./bag-context";
import { syncBagWithServerCart } from "./sync-cart";

const WASH_LINE: BagLine = {
  variantId: "01VAR_WASH",
  productSlug: "gentle-face-wash",
  name: "Gentle Face Wash",
  variantLabel: "100ml",
  displayPricePaise: 44900,
  packStyle: "pump",
  tint: "olive",
  quantity: 2,
};

describe("syncBagWithServerCart", () => {
  it("pushes guest LocalStorage items to server and pulls non-duplicate server items", async () => {
    let state = { lines: [WASH_LINE], hydrated: true };
    const calls: { url: string; method: string; body?: unknown }[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });

      if (url === "/api/cart" && method === "GET") {
        return new Response(
          JSON.stringify({
            cart: {
              items: [
                {
                  variantId: "01VAR_SERUM",
                  productSlug: "radiance-serum",
                  name: "Radiance Serum",
                  variantLabel: "30ml",
                  unitPricePaise: 69900,
                  packStyle: "dropper",
                  tint: "gold",
                  imageUrl: null,
                  quantity: 1,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await syncBagWithServerCart(
      {
        lines: state.lines,
        add: (line, quantity = 1) => {
          state = bagReducer(state, { type: "add", line, quantity });
        },
      },
      mockFetch as unknown as typeof fetch,
    );

    expect(calls).toEqual([
      { url: "/api/cart", method: "GET", body: undefined },
      { url: "/api/cart/items", method: "POST", body: { variantId: "01VAR_WASH", quantity: 2 } },
    ]);
    expect(state.lines).toHaveLength(2);
    expect(state.lines.find((l) => l.variantId === "01VAR_WASH")?.quantity).toBe(2);
    expect(state.lines.find((l) => l.variantId === "01VAR_SERUM")?.quantity).toBe(1);
  });

  it("syncs differing quantity to server via PATCH without duplicating LocalStorage variants", async () => {
    let state = { lines: [WASH_LINE], hydrated: true };
    const calls: { url: string; method: string; body?: unknown }[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });

      if (url === "/api/cart" && method === "GET") {
        return new Response(
          JSON.stringify({
            cart: {
              items: [
                {
                  variantId: "01VAR_WASH",
                  productSlug: "gentle-face-wash",
                  name: "Gentle Face Wash",
                  variantLabel: "100ml",
                  unitPricePaise: 44900,
                  packStyle: "pump",
                  tint: "olive",
                  imageUrl: null,
                  quantity: 1,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await syncBagWithServerCart(
      {
        lines: state.lines,
        add: (line, quantity = 1) => {
          state = bagReducer(state, { type: "add", line, quantity });
        },
      },
      mockFetch as unknown as typeof fetch,
    );

    expect(calls).toEqual([
      { url: "/api/cart", method: "GET", body: undefined },
      { url: "/api/cart/items/01VAR_WASH", method: "PATCH", body: { quantity: 2 } },
    ]);
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]?.quantity).toBe(2);
  });

  it("preserves LocalStorage items when server cart endpoint fails", async () => {
    let state = { lines: [WASH_LINE], hydrated: true };
    const mockFetch = vi.fn(async () => {
      throw new Error("Network error");
    });

    await syncBagWithServerCart(
      {
        lines: state.lines,
        add: (line, quantity = 1) => {
          state = bagReducer(state, { type: "add", line, quantity });
        },
      },
      mockFetch as unknown as typeof fetch,
    );

    expect(state.lines).toEqual([WASH_LINE]);
  });
});
