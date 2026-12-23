import { catalogueIsFixtureBacked } from "@/features/products/queries";

/** Always visible when sample data is being served, so fixtures can't be mistaken for real data. */
export default function DevFixtureBanner() {
  if (!catalogueIsFixtureBacked()) return null;
  return (
    <div role="status" className="bg-ink px-4 py-2 text-center text-xs text-white">
      Development sample data. These products are not real and orders cannot be placed.
    </div>
  );
}
