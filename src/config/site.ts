function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower === "127.0.0.1" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower === "[::1]"
  );
}

export type ResolveSiteUrlOptions = {
  /** When true (production runtime), forbids undefined fallback, localhost/loopback hosts, and non-HTTPS origins. */
  requireCanonical?: boolean;
};

export function resolveSiteUrl(
  raw: string | undefined = process.env.NEXT_PUBLIC_SITE_URL,
  options: ResolveSiteUrlOptions = {},
): string {
  if (raw === undefined) {
    if (options.requireCanonical) {
      throw new Error(
        "NEXT_PUBLIC_SITE_URL is required in production. Configure a valid https:// origin (for example, https://your-domain.com).",
      );
    }
    return "http://localhost:3000";
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(
      "NEXT_PUBLIC_SITE_URL is empty. Configure a valid http(s) origin (for example, https://your-domain.com).",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      "Invalid NEXT_PUBLIC_SITE_URL. Expected a full http(s) URL (for example, https://your-domain.com).",
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Invalid NEXT_PUBLIC_SITE_URL. Only http and https protocols are supported.");
  }

  if (options.requireCanonical) {
    if (isLocalHostname(parsed.hostname)) {
      throw new Error(
        "Invalid production NEXT_PUBLIC_SITE_URL. Localhost and loopback origins are not allowed in production.",
      );
    }
    if (parsed.protocol !== "https:") {
      throw new Error("Invalid production NEXT_PUBLIC_SITE_URL. Production site URL must use https://.");
    }
  }

  return parsed.origin;
}

export const siteConfig = {
  name: "FAZCCO",
  tagline: "The Art of Everyday Skincare",
  description: "Discover FAZCCO skincare, from daily cleansing to your evening ritual.",
  url: resolveSiteUrl(),
  contact: {
    email: process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null,
    phone: process.env.NEXT_PUBLIC_CONTACT_PHONE?.trim() || null,
    whatsapp: process.env.NEXT_PUBLIC_CONTACT_WHATSAPP?.trim() || null,
    address: process.env.NEXT_PUBLIC_BUSINESS_ADDRESS?.trim() || null,
  },
} as const;

export const navLinks = [
  { href: "/#story", label: "About us" },
  { href: "/products", label: "Catalog" },
  { href: "/#routine", label: "Skincare" },
  { href: "/#ingredients", label: "Ingredients" },
  { href: "/#collection", label: "Recommended" },
] as const;

export const footerLinks = {
  shop: [
    { href: "/products", label: "All skincare" },
    { href: "/search", label: "Search" },
    { href: "/cart", label: "Your bag" },
    { href: "/track-order", label: "Track an order" },
  ],
  company: [
    { href: "/about", label: "About FAZCCO" },
    { href: "/contact", label: "Contact" },
    { href: "/account", label: "Your account" },
  ],
  policies: [
    { href: "/shipping-policy", label: "Shipping" },
    { href: "/returns-refunds", label: "Returns & refunds" },
    { href: "/privacy-policy", label: "Privacy" },
    { href: "/terms", label: "Terms" },
  ],
} as const;

export const MAX_LINE_QUANTITY = 99;
