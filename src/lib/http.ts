import "server-only";
import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import type { CartOwner } from "@/features/cart/service";
import { getGuestCartCookie, setGuestCartCookie } from "@/lib/auth/cookies";
import { getCurrentCustomer } from "@/lib/auth/customer-auth";
import { generateOpaqueToken } from "@/lib/auth/tokens";
import { classifyDbError } from "@/lib/db";
import { AppError, RateLimitError, ValidationError } from "@/lib/errors";

export function getRequestMeta(req: Request): { ip: string | null; userAgent: string | null } {
  const forwarded = req.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0]?.trim() ?? null : req.headers.get("x-real-ip")?.trim() ?? null;
  const userAgent = req.headers.get("user-agent")?.slice(0, 255) ?? null;
  return { ip, userAgent };
}

export async function parseJsonBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON.");
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "_root";
      const list = details[key] ?? [];
      list.push(issue.message);
      details[key] = list;
    }
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid input.", details);
  }
  return parsed.data;
}

/** Resolves the active customer or guest cart owner for an API request. */
export async function resolveCartOwner(opts: { createGuestIfMissing?: boolean } = {}): Promise<{ owner: CartOwner | null; userId: number | null }> {
  const customer = await getCurrentCustomer();
  if (customer) {
    return { owner: { userId: customer.id }, userId: customer.id };
  }
  let guestToken = await getGuestCartCookie();
  if (!guestToken && opts.createGuestIfMissing) {
    guestToken = generateOpaqueToken(32);
    await setGuestCartCookie(guestToken);
  }
  return { owner: guestToken ? { guestToken } : null, userId: null };
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof RateLimitError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message } },
      { status: err.statusCode, headers: { "Retry-After": String(err.retryAfterSeconds) } },
    );
  }
  if (err instanceof AppError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } },
      { status: err.statusCode },
    );
  }
  if (classifyDbError(err) === "unavailable") {
    return NextResponse.json(
      { error: { code: "DATABASE_UNAVAILABLE", message: "Service is temporarily unavailable. Please try again shortly." } },
      { status: 503 },
    );
  }
  // Log minimal server diagnostic without leaking sensitive payload or internal trace to client
  console.error("[api] unexpected error:", err instanceof Error ? err.message : "unknown error");
  return NextResponse.json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } }, { status: 500 });
}
