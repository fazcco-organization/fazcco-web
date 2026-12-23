import { formatMoney } from "@/lib/money";

/** Price display with optional strike-through when a sale price exists. */
export default function Price({ pricePaise, salePricePaise, className = "" }: { pricePaise: number; salePricePaise?: number; className?: string }) {
  if (salePricePaise !== undefined && salePricePaise < pricePaise) {
    return (
      <span className={className}>
        <span className="sr-only">Sale price </span>{formatMoney(salePricePaise)}{" "}
        <s className="ml-1 font-normal opacity-60"><span className="sr-only">Original price </span>{formatMoney(pricePaise)}</s>
      </span>
    );
  }
  return <span className={className}>{formatMoney(pricePaise)}</span>;
}
