import "server-only";
import { createHmac } from "node:crypto";
import { timingSafeEqualStrings } from "@/lib/auth/tokens";
import { getServerEnv } from "@/lib/env";
import { AppError, AuthenticationError } from "@/lib/errors";

export type RazorpayOrderResponse = {
  id: string;
  entity: "order";
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string | null;
  status: string;
};

export type RazorpayPaymentResponse = {
  id: string;
  entity: "payment";
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  order_id: string | null;
  method?: string;
  error_description?: string | null;
};

function getRazorpayCredentials(): { keyId: string; keySecret: string } {
  const env = getServerEnv();
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new AppError("INTERNAL_ERROR", "Razorpay is not configured on the server.", 503);
  }
  return { keyId: env.RAZORPAY_KEY_ID, keySecret: env.RAZORPAY_KEY_SECRET };
}

function authHeader(keyId: string, keySecret: string): string {
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

/** Creates a server-side Razorpay order with amount in integer paise. */
export async function createRazorpayOrder(input: {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrderResponse> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader(keyId, keySecret),
    },
    body: JSON.stringify({
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt,
      payment_capture: 1,
      notes: input.notes ?? {},
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new AppError(
      "INTERNAL_ERROR",
      `Failed to create Razorpay order (${res.status}).`,
      502,
      text ? { upstream: [text.slice(0, 300)] } : undefined,
    );
  }

  return (await res.json()) as RazorpayOrderResponse;
}

/** Fetches authoritative payment details from Razorpay API. */
export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPaymentResponse> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    method: "GET",
    headers: {
      Authorization: authHeader(keyId, keySecret),
    },
  });

  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", `Failed to verify payment with Razorpay (${res.status}).`, 502);
  }

  return (await res.json()) as RazorpayPaymentResponse;
}

/** Verifies Razorpay Checkout signature (`order_id|payment_id`) with constant-time comparison. */
export function verifyRazorpayCheckoutSignature(input: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  const { keySecret } = getRazorpayCredentials();
  const expected = createHmac("sha256", keySecret)
    .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`, "utf8")
    .digest("hex");
  return timingSafeEqualStrings(expected, input.razorpaySignature.trim());
}

/** Verifies Razorpay webhook `x-razorpay-signature` against raw request body. */
export function verifyRazorpayWebhookSignature(rawBody: string, signature: string | null): void {
  const secret = getServerEnv().RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new AppError("INTERNAL_ERROR", "Razorpay webhook secret is not configured.", 503);
  }
  if (!signature?.trim()) {
    throw new AuthenticationError("Missing Razorpay webhook signature.");
  }
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  if (!timingSafeEqualStrings(expected, signature.trim())) {
    throw new AuthenticationError("Invalid Razorpay webhook signature.");
  }
}
