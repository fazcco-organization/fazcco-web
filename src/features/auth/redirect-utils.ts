/** Ensures post-auth redirects stay on same-origin relative paths. */
export function sanitizeNextPath(raw: string | null | undefined, fallback = "/account"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  return trimmed;
}
