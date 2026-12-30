import Icon from "@/components/ui/icon";
import type { ProductFaqItem } from "@/features/products/supplementary";

type Props = {
  ingredients?: string[];
  howToUse?: string[];
  additionalInfo?: string | null;
  faqs?: ProductFaqItem[];
};

export default function ProductSupplementaryAccordions({
  ingredients = [],
  howToUse = [],
  additionalInfo = null,
  faqs = [],
}: Props) {
  const cleanIngredients = ingredients.map((i) => i.trim()).filter(Boolean);
  const cleanSteps = howToUse.map((s) => s.trim()).filter(Boolean);
  const cleanInfo = additionalInfo?.trim() || null;
  const cleanFaqs = faqs.filter((f) => f.question.trim() && f.answer.trim());

  const hasAny =
    cleanIngredients.length > 0 ||
    cleanSteps.length > 0 ||
    Boolean(cleanInfo) ||
    cleanFaqs.length > 0;

  if (!hasAny) return null;

  return (
    <div className="mt-8 divide-y divide-ink/15 border-y border-ink/15">
      {cleanIngredients.length > 0 && (
        <details className="group py-1">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-semibold uppercase tracking-[.14em] text-olive [&::-webkit-details-marker]:hidden">
            <span>Ingredients</span>
            <Icon
              name="chevron"
              className="size-4 shrink-0 rotate-90 transition-transform group-open:-rotate-90"
            />
          </summary>
          <div className="pb-4 pt-1">
            <ul className="flex flex-wrap gap-2">
              {cleanIngredients.map((item, idx) => (
                <li
                  key={`ing-${idx}`}
                  className="border border-ink/20 bg-linen/60 px-3 py-1.5 text-sm text-ink"
                >
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}

      {cleanSteps.length > 0 && (
        <details className="group py-1">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-semibold uppercase tracking-[.14em] text-olive [&::-webkit-details-marker]:hidden">
            <span>How to use</span>
            <Icon
              name="chevron"
              className="size-4 shrink-0 rotate-90 transition-transform group-open:-rotate-90"
            />
          </summary>
          <ol className="list-decimal space-y-2 pb-4 pl-5 pt-1 text-sm leading-6 text-ink/90">
            {cleanSteps.map((step, idx) => (
              <li key={`step-${idx}`}>{step}</li>
            ))}
          </ol>
        </details>
      )}

      {cleanInfo && (
        <details className="group py-1">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-semibold uppercase tracking-[.14em] text-olive [&::-webkit-details-marker]:hidden">
            <span>Additional information</span>
            <Icon
              name="chevron"
              className="size-4 shrink-0 rotate-90 transition-transform group-open:-rotate-90"
            />
          </summary>
          <div className="space-y-2 pb-4 pt-1 text-sm leading-6 text-ink/90">
            {cleanInfo
              .split(/\n\s*\n/)
              .map((p) => p.trim())
              .filter(Boolean)
              .map((paragraph, idx) => (
                <p key={`info-p-${idx}`}>{paragraph}</p>
              ))}
          </div>
        </details>
      )}

      {cleanFaqs.length > 0 && (
        <details className="group py-1">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-semibold uppercase tracking-[.14em] text-olive [&::-webkit-details-marker]:hidden">
            <span>FAQs</span>
            <Icon
              name="chevron"
              className="size-4 shrink-0 rotate-90 transition-transform group-open:-rotate-90"
            />
          </summary>
          <dl className="space-y-4 pb-4 pt-1 text-sm">
            {cleanFaqs.map((faq) => (
              <div key={faq.id}>
                <dt className="font-semibold text-ink">{faq.question}</dt>
                <dd className="mt-1 leading-6 text-ink/85">{faq.answer}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}
