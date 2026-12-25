import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | FAZCCO Admin" },
  robots: { index: false, follow: false },
};

/**
 * Root admin layout: metadata only.
 * Protected routes live under `src/app/admin/(protected)/` and enforce server-side
 * session verification unconditionally across development, preview, and production.
 */
export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
