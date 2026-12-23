import { AuthorizationError } from "@/lib/errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function safeParseOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "null") return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function deriveAllowedOrigins(req: Request, configuredSiteUrl?: string): Set<string> {
  const allowed = new Set<string>();

  const envOrigin = safeParseOrigin(configuredSiteUrl ?? process.env.NEXT_PUBLIC_SITE_URL);
  if (envOrigin) allowed.add(envOrigin);

  const rawProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  let reqProtocol = rawProto === "https" || rawProto === "http" ? `${rawProto}:` : "";
  try {
    const reqUrl = new URL(req.url);
    if (!reqProtocol) reqProtocol = reqUrl.protocol;
    if (reqUrl.origin && reqUrl.origin !== "null") {
      allowed.add(reqUrl.origin.toLowerCase());
    }
  } catch {
    if (!reqProtocol) reqProtocol = "https:";
  }

  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = forwardedHost || req.headers.get("host")?.trim();
  if (hostHeader && /^[a-zA-Z0-9.\-:[\]]+$/.test(hostHeader)) {
    const derived = safeParseOrigin(`${reqProtocol}//${hostHeader}`);
    if (derived) allowed.add(derived);
  }

  return allowed;
}

/**
 * Enforces Origin/Referer CSRF protection on state-changing browser API requests.
 * Works across localhost, Vercel, and Hostinger reverse proxies without breaking legitimate requests.
 */
export function assertSameOrigin(req: Request, configuredSiteUrl?: string): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) return;

  const secFetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    throw new AuthorizationError("Cross-site request rejected.");
  }

  const allowedOrigins = deriveAllowedOrigins(req, configuredSiteUrl);

  const originHeader = req.headers.get("origin");
  if (originHeader !== null) {
    const origin = safeParseOrigin(originHeader);
    if (!origin || !allowedOrigins.has(origin)) {
      throw new AuthorizationError("Cross-site request rejected.");
    }
    return;
  }

  const refererHeader = req.headers.get("referer");
  if (refererHeader !== null) {
    const refererOrigin = safeParseOrigin(refererHeader);
    if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
      throw new AuthorizationError("Cross-site request rejected.");
    }
    return;
  }

  // Block cookie-authenticated browser state changes if both Origin and Referer were stripped
  // unless Fetch Metadata explicitly confirms a same-origin or direct navigation request.
  const hasCookie = Boolean(req.headers.get("cookie")?.trim());
  if (hasCookie && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new AuthorizationError("Cross-site request rejected.");
  }
}
