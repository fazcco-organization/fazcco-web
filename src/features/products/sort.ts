export const PRODUCT_SORT_OPTIONS = [
  { value: "featured", label: "Featured" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "name_asc", label: "Name: A–Z" },
] as const;

export type ProductSortOption = (typeof PRODUCT_SORT_OPTIONS)[number]["value"];

const VALID_SORTS = new Set<string>(PRODUCT_SORT_OPTIONS.map((o) => o.value));

export function parseProductSort(raw: string | undefined | null): ProductSortOption {
  if (!raw) return "featured";
  return VALID_SORTS.has(raw) ? (raw as ProductSortOption) : "featured";
}
