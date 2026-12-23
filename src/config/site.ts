export const siteConfig = {
  name: "FAZCCO",
  tagline: "The Art of Everyday Skincare",
  description: "Discover FAZCCO skincare, from daily cleansing to your evening ritual.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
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
