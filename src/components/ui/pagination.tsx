import Link from "next/link";
import Icon from "./icon";

/** Server-rendered pagination driven by `?page=`. */
export default function Pagination({ page, totalPages, basePath, params = {} }: { page: number; totalPages: number; basePath: string; params?: Record<string, string | undefined> }) {
  if (totalPages <= 1) return null;
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const link = "grid size-11 place-items-center rounded-full border border-olive/30 text-sm font-semibold hover:bg-olive hover:text-white";
  return (
    <nav aria-label="Pagination" className="mt-12 flex items-center justify-center gap-3">
      {page > 1 ? <Link href={href(page - 1)} aria-label="Previous page" className={link}><Icon name="back" className="size-4" /></Link> : <span className={`${link} opacity-40`} aria-hidden="true"><Icon name="back" className="size-4" /></span>}
      <span className="min-w-24 text-center text-sm" aria-live="polite">Page {page} of {totalPages}</span>
      {page < totalPages ? <Link href={href(page + 1)} aria-label="Next page" className={link}><Icon name="arrow" className="size-4" /></Link> : <span className={`${link} opacity-40`} aria-hidden="true"><Icon name="arrow" className="size-4" /></span>}
    </nav>
  );
}
