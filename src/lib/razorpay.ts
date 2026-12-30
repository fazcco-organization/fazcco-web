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
  created_at?: number;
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

export type RazorpayRefundResponse = {
  id: string;
  entity: "refund";
  amount: number;
  currency: string;
  payment_id: string;
  status: "pending" | "processed" | "failed";
  notes?: Record<string, string>;
};

export class RazorpayUncertainError extends AppError {
  constructor(message = "Razorpay request outcome is uncertain; reconciliation required.") {
    super("INTERNAL_ERROR", message, 504);
    this.name = "RazorpayUncertainError";
  }
}

export class RazorpayRefundRejectedError extends AppError {
  constructor(message = "Razorpay rejected the refund request.") {
    super("CONFLICT", message, 409);
    this.name = "RazorpayRefundRejectedError";
  }
}

export class RazorpayOrderRejectedError extends AppError {
  constructor(message = "Razorpay rejected the order creation request.") {
    super("CONFLICT", message, 409);
    this.name = "RazorpayOrderRejectedError";
  }
}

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

  let res: Response;
  try {
    res = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader(keyId, keySecret),
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        payment_capture: 1,
        notes: input.notes ?? {},
      }),
    });
  } catch {
    throw new RazorpayUncertainError("Razorpay order creation timed out or failed due to a network error.");
  }

  if (!res.ok) {
    if (res.status >= 500 || res.status === 408 || res.status === 429) {
      throw new RazorpayUncertainError(`Razorpay order creation returned HTTP ${res.status}.`);
    }
    throw new RazorpayOrderRejectedError(`Failed to create Razorpay order (${res.status}).`);
  }

  return (await res.json()) as RazorpayOrderResponse;
}

/**
 * Fetches Razorpay orders matching a receipt (application orderNumber) for safe timeout recovery.
 * Requests `count=100` per page and paginates (bounded) if more than 100 items exist.
 */
export async function fetchRazorpayOrdersByReceipt(receipt: string): Promise<RazorpayOrderResponse[]> {
  const { keyId, keySecret } = getRazorpayCredentials();
  const pageSize = 100;
  const maxPages = 5;
  const collected: RazorpayOrderResponse[] = [];

  for (let page = 0; page < maxPages; page++) {
    const skip = page * pageSize;
    let res: Response;
    try {
      res = await fetch(
        `https://api.razorpay.com/v1/orders?receipt=${encodeURIComponent(receipt)}&count=${pageSize}&skip=${skip}`,
        {
          method: "GET",
          headers: {
            Authorization: authHeader(keyId, keySecret),
          },
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch {
      throw new RazorpayUncertainError("Failed to query Razorpay orders by receipt due to a network/timeout error.");
    }

    if (!res.ok) {
      if (res.status >= 500 || res.status === 408 || res.status === 429) {
        throw new RazorpayUncertainError(`Razorpay order lookup returned HTTP ${res.status}.`);
      }
      throw new AppError("INTERNAL_ERROR", `Failed to lookup Razorpay orders (${res.status}).`, 502);
    }

    const data = (await res.json()) as { items?: unknown; count?: number };
    const items = Array.isArray(data?.items) ? (data.items as RazorpayOrderResponse[]) : [];
    collected.push(...items);

    if (items.length < pageSize) {
      break;
    }
    if (typeof data?.count === "number" && collected.length >= data.count) {
      break;
    }
  }

  return collected;
}

/** Fetches authoritative payment details from Razorpay API. */
export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPaymentResponse> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    method: "GET",
    headers: {
      Authorization: authHeader(keyId, keySecret),
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", `Failed to verify payment with Razorpay (${res.status}).`, 502);
  }

  return (await res.json()) as RazorpayPaymentResponse;
}

/**
 * Initiates or retries an idempotent Razorpay full refund using `X-Refund-Idempotency`.
 * Throws `RazorpayUncertainError` on timeouts, network errors, 5xx, or 409 Conflict,
 * and `RazorpayRefundRejectedError` on confirmed 4xx rejections.
 */
export async function createRazorpayRefund(input: {
  paymentId: string;
  idempotencyKey: string;
  payloadJson: string;
}): Promise<RazorpayRefundResponse> {
  const { keyId, keySecret } = getRazorpayCredentials();

  let res: Response;
  try {
    res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(input.paymentId)}/refund`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader(keyId, keySecret),
        "X-Refund-Idempotency": input.idempotencyKey,
      },
      signal: AbortSignal.timeout(15_000),
      body: input.payloadJson,
    });
  } catch {
    throw new RazorpayUncertainError("Razorpay refund request timed out or failed to connect.");
  }

  if (res.status === 409 || res.status >= 500) {
    throw new RazorpayUncertainError(`Razorpay refund returned uncertain status (${res.status}).`);
  }

  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: { description?: string } } | null;
    const desc = errJson?.error?.description?.slice(0, 200) || `Razorpay rejected refund (${res.status}).`;
    throw new RazorpayRefundRejectedError(desc);
  }

  return (await res.json()) as RazorpayRefundResponse;
}

/** Fetches authoritative refund status from Razorpay API. */
export async function fetchRazorpayRefund(refundId: string): Promise<RazorpayRefundResponse> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const res = await fetch(`https://api.razorpay.com/v1/refunds/${encodeURIComponent(refundId)}`, {
    method: "GET",
    headers: {
      Authorization: authHeader(keyId, keySecret),
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", `Failed to fetch Razorpay refund (${res.status}).`, 502);
  }

  return (await res.json()) as RazorpayRefundResponse;
}

/** Lists refunds for a Razorpay payment (used to reconcile uncertain refund timeouts). */
export async function fetchRazorpayPaymentRefunds(paymentId: string): Promise<RazorpayRefundResponse[]> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const res = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refunds?count=20`,
    {
      method: "GET",
      headers: {
        Authorization: authHeader(keyId, keySecret),
      },
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", `Failed to fetch Razorpay payment refunds (${res.status}).`, 502);
  }

  const json = (await res.json()) as { items?: RazorpayRefundResponse[] };
  return Array.isArray(json.items) ? json.items : [];
}

/** Lists payments attempted for a Razorpay order (used for authorized/pending reconciliation). */
export async function fetchRazorpayOrderPayments(razorpayOrderId: string): Promise<RazorpayPaymentResponse[]> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const res = await fetch(
    `https://api.razorpay.com/v1/orders/${encodeURIComponent(razorpayOrderId)}/payments`,
    {
      method: "GET",
      headers: {
        Authorization: authHeader(keyId, keySecret),
      },
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!res.ok) {
    throw new AppError("INTERNAL_ERROR", `Failed to fetch Razorpay order payments (${res.status}).`, 502);
  }

  const json = (await res.json()) as { items?: RazorpayPaymentResponse[] };
  return Array.isArray(json.items) ? json.items : [];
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
