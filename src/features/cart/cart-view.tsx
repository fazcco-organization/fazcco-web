"use client";

import { LinkButton } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import { useBag } from "./bag-context";
import { BagLines, BagPending, EmptyBag, OrderSummary } from "./bag-parts";

export default function CartView() {
  const bag = useBag();
  if (!bag.hydrated) return <BagPending />;
  if (bag.lines.length === 0) return <EmptyBag />;
  return (
    <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1.6fr_1fr] lg:gap-14">
      <BagLines />
      <OrderSummary>
        <LinkButton href="/checkout" className="mt-5 w-full">Continue to checkout <Icon name="arrow" /></LinkButton>
        <LinkButton href="/products" variant="outline" className="mt-3 w-full">Keep shopping</LinkButton>
      </OrderSummary>
    </div>
  );
}
