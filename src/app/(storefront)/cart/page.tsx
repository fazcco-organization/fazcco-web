import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-frame";
import CartView from "@/features/cart/cart-view";

export const metadata: Metadata = { title: "Your bag", robots: { index: false, follow: true } };

export default function CartPage() {
  return <PageFrame eyebrow="Your bag" title="Review your bag"><CartView /></PageFrame>;
}
