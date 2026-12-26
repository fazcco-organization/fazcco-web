"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { MAX_LINE_QUANTITY } from "@/config/site";

/**
 * Client-side bag. IMPORTANT: names/prices stored here are a DISPLAY SNAPSHOT only.
 * The server re-reads variants and recalculates prices, discounts, shipping, tax and
 * stock at checkout (Phase 2). Nothing in this file is authoritative for money.
 */
export type BagLine = {
  variantId: string;
  productSlug: string;
  name: string;
  variantLabel: string;
  displayPricePaise: number;
  packStyle: string;
  tint: string;
  imageUrl?: string;
  quantity: number;
};

type State = { lines: BagLine[]; hydrated: boolean };
type Action =
  | { type: "hydrate"; lines: BagLine[] }
  | { type: "add"; line: Omit<BagLine, "quantity">; quantity: number }
  | { type: "setQuantity"; variantId: string; quantity: number }
  | { type: "clear" };

export const BAG_STORAGE_KEY = "fazcco.bag.v1";
const clamp = (n: number) => Math.max(0, Math.min(MAX_LINE_QUANTITY, Math.floor(n)));

export function bagReducer(state: State, action: Action): State {
  switch (action.type) {
    case "hydrate":
      return { lines: action.lines, hydrated: true };
    case "add": {
      const existing = state.lines.find((l) => l.variantId === action.line.variantId);
      const lines = existing
        ? state.lines.map((l) => (l.variantId === existing.variantId ? { ...l, ...action.line, quantity: clamp(l.quantity + action.quantity) } : l))
        : [...state.lines, { ...action.line, quantity: clamp(action.quantity) }];
      return { ...state, lines: lines.filter((l) => l.quantity > 0) };
    }
    case "setQuantity":
      return {
        ...state,
        lines: state.lines.map((l) => (l.variantId === action.variantId ? { ...l, quantity: clamp(action.quantity) } : l)).filter((l) => l.quantity > 0),
      };
    case "clear":
      return { ...state, lines: [] };
  }
}

export function parseStoredBag(raw: string | null): BagLine[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(
      (l): l is BagLine =>
        !!l && typeof l.variantId === "string" && typeof l.name === "string" && Number.isInteger(l.displayPricePaise) && Number.isInteger(l.quantity) && l.quantity > 0,
    );
  } catch {
    return [];
  }
}

type BagContextValue = {
  lines: BagLine[];
  hydrated: boolean;
  count: number;
  displaySubtotalPaise: number;
  add: (line: Omit<BagLine, "quantity">, quantity?: number) => void;
  setQuantity: (variantId: string, quantity: number) => void;
  remove: (variantId: string) => void;
  clear: () => void;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
};

const BagContext = createContext<BagContextValue | null>(null);

export function BagProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(bagReducer, { lines: [], hydrated: false });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const skipFirstWrite = useRef(true);

  useEffect(() => {
    dispatch({ type: "hydrate", lines: parseStoredBag(window.localStorage.getItem(BAG_STORAGE_KEY)) });
    const onStorage = (e: StorageEvent) => {
      if (e.key === BAG_STORAGE_KEY) dispatch({ type: "hydrate", lines: parseStoredBag(e.newValue) });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!state.hydrated) return;
    if (skipFirstWrite.current) {
      skipFirstWrite.current = false;
      return;
    }
    try {
      window.localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(state.lines));
    } catch {
      /* storage unavailable (private mode / quota): bag still works for this session */
    }
  }, [state.lines, state.hydrated]);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const value = useMemo<BagContextValue>(
    () => ({
      lines: state.lines,
      hydrated: state.hydrated,
      count: state.lines.reduce((n, l) => n + l.quantity, 0),
      displaySubtotalPaise: state.lines.reduce((n, l) => n + l.quantity * l.displayPricePaise, 0),
      add: (line, quantity = 1) => dispatch({ type: "add", line, quantity }),
      setQuantity: (variantId, quantity) => dispatch({ type: "setQuantity", variantId, quantity }),
      remove: (variantId) => dispatch({ type: "setQuantity", variantId, quantity: 0 }),
      clear: () => dispatch({ type: "clear" }),
      drawerOpen,
      openDrawer,
      closeDrawer,
    }),
    [state, drawerOpen, openDrawer, closeDrawer],
  );

  return <BagContext.Provider value={value}>{children}</BagContext.Provider>;
}

export function useBag(): BagContextValue {
  const ctx = useContext(BagContext);
  if (!ctx) throw new Error("useBag must be used inside <BagProvider>");
  return ctx;
}
