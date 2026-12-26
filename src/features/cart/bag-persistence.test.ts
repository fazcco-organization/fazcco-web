import { describe, expect, it } from "vitest";
import { BAG_STORAGE_KEY, bagReducer, parseStoredBag, type BagLine } from "./bag-context";

const SAMPLE_LINE: Omit<BagLine, "quantity"> = {
  variantId: "01VAR_WASH",
  productSlug: "gentle-face-wash",
  name: "Gentle Face Wash",
  variantLabel: "100ml",
  displayPricePaise: 44900,
  packStyle: "bottle",
  tint: "olive",
};

describe("LocalStorage cart persistence & login preservation", () => {
  it("adds items, updates quantities, removes items, and survives JSON round-trip", () => {
    let state = bagReducer({ lines: [], hydrated: true }, { type: "add", line: SAMPLE_LINE, quantity: 1 });
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]?.quantity).toBe(1);

    state = bagReducer(state, { type: "setQuantity", variantId: "01VAR_WASH", quantity: 3 });
    expect(state.lines[0]?.quantity).toBe(3);

    // Simulate page refresh via LocalStorage JSON serialization
    const serialized = JSON.stringify(state.lines);
    const rehydrated = parseStoredBag(serialized);
    expect(rehydrated).toEqual([{ ...SAMPLE_LINE, quantity: 3 }]);

    // Remove item by setting quantity to 0
    state = bagReducer({ lines: rehydrated, hydrated: true }, { type: "setQuantity", variantId: "01VAR_WASH", quantity: 0 });
    expect(state.lines).toHaveLength(0);
    expect(BAG_STORAGE_KEY).toBe("fazcco.bag.v1");
  });

  it("ignores malformed LocalStorage payloads safely", () => {
    expect(parseStoredBag(null)).toEqual([]);
    expect(parseStoredBag("not-json")).toEqual([]);
    expect(parseStoredBag(JSON.stringify([{ variantId: "x", quantity: 0 }]))).toEqual([]);
  });

  it("preserves existing guest cart items when merging non-duplicate server cart items after login", () => {
    const guestState = bagReducer({ lines: [], hydrated: true }, { type: "add", line: SAMPLE_LINE, quantity: 2 });

    const serverItems: BagLine[] = [
      { ...SAMPLE_LINE, quantity: 1 }, // already in guest LocalStorage -> must not overwrite or duplicate
      {
        variantId: "01VAR_SERUM",
        productSlug: "radiance-serum",
        name: "Radiance Serum",
        variantLabel: "30ml",
        displayPricePaise: 69900,
        packStyle: "dropper",
        tint: "gold",
        quantity: 1,
      },
    ];

    const existingIds = new Set(guestState.lines.map((l) => l.variantId));
    let merged = guestState;
    for (const item of serverItems) {
      if (!existingIds.has(item.variantId)) {
        const { quantity, ...rest } = item;
        merged = bagReducer(merged, { type: "add", line: rest, quantity });
      }
    }

    expect(merged.lines).toHaveLength(2);
    expect(merged.lines.find((l) => l.variantId === "01VAR_WASH")?.quantity).toBe(2);
    expect(merged.lines.find((l) => l.variantId === "01VAR_SERUM")?.quantity).toBe(1);
  });
});
