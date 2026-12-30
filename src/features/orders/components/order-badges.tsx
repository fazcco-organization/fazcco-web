import type { BadgeTone } from "@/components/ui/badge";
import type { OrderStatus, PaymentStatus } from "@/lib/db/schema/commerce";

export function orderStatusTone(status: OrderStatus): BadgeTone {
  switch (status) {
    case "delivered":
      return "success";
    case "cancelled":
    case "refunded":
      return "error";
    case "pending_payment":
    case "payment_review":
      return "gold";
    case "shipped":
    case "out_for_delivery":
      return "olive";
    default:
      return "neutral";
  }
}

export function paymentStatusTone(status: PaymentStatus): BadgeTone {
  switch (status) {
    case "paid":
      return "success";
    case "failed":
    case "refunded":
      return "error";
    case "pending":
      return "gold";
    default:
      return "neutral";
  }
}

export function formatStatusLabel(value: string): string {
  const text = value.replaceAll("_", " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

export function formatOrderDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatOrderDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
