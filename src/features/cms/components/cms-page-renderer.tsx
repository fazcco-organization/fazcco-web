import type { CmsSection } from "@/features/cms/pages";

export type CmsPageRendererProps = {
  eyebrow?: string | null;
  title: string;
  intro?: string | null;
  sections: CmsSection[];
  publishedAt?: string | null;
  showDraftNotice?: boolean;
};

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
}

/**
 * Safe structured renderer for CMS pages.
 * Renders plain text paragraphs into semantic React elements without HTML injection.
 */
export default function CmsPageRenderer({
  eyebrow,
  title,
  intro,
  sections,
  publishedAt,
  showDraftNotice = false,
}: CmsPageRendererProps) {
  const formattedDate = formatDate(publishedAt);

  return (
    <article className="max-w-3xl">
      {eyebrow && (
        <p className="text-sm font-semibold uppercase tracking-[.2em] text-olive">{eyebrow}</p>
      )}
      <h1 className="mt-4 font-display text-[clamp(2.2rem,5vw,4.2rem)] leading-none tracking-[-.04em]">
        {title}
      </h1>
      {formattedDate && (
        <p className="mt-3 text-xs uppercase tracking-[.14em] text-ink/65">
          Last published: {formattedDate}
        </p>
      )}
      {showDraftNotice && (
        <p role="note" className="mt-6 border border-gold/40 bg-linen/70 p-3 text-sm text-ink">
          Draft preview — this content is not visible to visitors until published.
        </p>
      )}
      {intro && <p className="mt-6 leading-7 text-ink/85">{intro}</p>}

      <div className="mt-8 space-y-8 border-t border-ink/15 pt-8">
        {sections.map((section) => (
          <section key={section.id} className="space-y-3">
            <h2 className="font-display text-2xl">{section.heading}</h2>
            {section.body.map((paragraph, idx) => (
              <p key={`${section.id}-p-${idx}`} className="leading-7 text-ink/90">
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </div>
    </article>
  );
}
