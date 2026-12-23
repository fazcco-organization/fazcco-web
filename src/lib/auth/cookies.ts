import "server-only";
import { cookies } from "next/headers";
import { getServerEnv, isProduction } from "@/lib/env";

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function getCustomerSessionCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(getServerEnv().SESSION_COOKIE_NAME)?.value ?? null;
}

export async function setCustomerSessionCookie(rawToken: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  store.set(getServerEnv().SESSION_COOKIE_NAME, rawToken, cookieOptions(maxAge));
}

export async function clearCustomerSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(getServerEnv().SESSION_COOKIE_NAME, "", cookieOptions(0));
}

export async function getAdminSessionCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(getServerEnv().ADMIN_SESSION_COOKIE_NAME)?.value ?? null;
}

export async function setAdminSessionCookie(rawToken: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  store.set(getServerEnv().ADMIN_SESSION_COOKIE_NAME, rawToken, cookieOptions(maxAge));
}

export async function clearAdminSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(getServerEnv().ADMIN_SESSION_COOKIE_NAME, "", cookieOptions(0));
}

export async function getGuestCartCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(getServerEnv().GUEST_CART_COOKIE_NAME)?.value ?? null;
}

export async function setGuestCartCookie(rawToken: string, days = 30): Promise<void> {
  const store = await cookies();
  store.set(getServerEnv().GUEST_CART_COOKIE_NAME, rawToken, cookieOptions(days * 24 * 60 * 60));
}

export async function clearGuestCartCookie(): Promise<void> {
  const store = await cookies();
  store.set(getServerEnv().GUEST_CART_COOKIE_NAME, "", cookieOptions(0));
}
