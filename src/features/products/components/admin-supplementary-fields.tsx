"use client";

import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/fields";
import { adminType } from "@/features/admin/typography";
import type { ProductFaqItem } from "@/features/products/supplementary";

type Props = {
  ingredients: string[];
  onChangeIngredients: (next: string[]) => void;
  howToUse: string[];
  onChangeHowToUse: (next: string[]) => void;
  additionalInfo: string;
  onChangeAdditionalInfo: (next: string) => void;
  faqs: ProductFaqItem[];
  onChangeFaqs: (next: ProductFaqItem[]) => void;
  disabled?: boolean;
};

function moveItem<T>(arr: T[], idx: number, dir: -1 | 1): T[] {
  const target = idx + dir;
  if (target < 0 || target >= arr.length) return arr;
  const copy = [...arr];
  const [item] = copy.splice(idx, 1);
  copy.splice(target, 0, item!);
  return copy;
}

export default function AdminSupplementaryFields({
  ingredients,
  onChangeIngredients,
  howToUse,
  onChangeHowToUse,
  additionalInfo,
  onChangeAdditionalInfo,
  faqs,
  onChangeFaqs,
  disabled = false,
}: Props) {
  return (
    <section className="space-y-6 border border-ink/20 bg-paper p-5 sm:p-6">
      <div>
        <p className={adminType.eyebrow}>Supplementary Information</p>
        <h2 className={`mt-1 ${adminType.sectionHeading}`}>Ingredients, Usage &amp; FAQs</h2>
        <p className="mt-1 text-xs text-ink/70">
          All fields below are optional. Empty sections are automatically hidden on the storefront product page.
        </p>
      </div>

      {/* Ingredients */}
      <div className="space-y-3 border-t border-ink/15 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">Ingredients</h3>
            <p className="text-xs text-ink/65">Add key or full-formula ingredients one per row.</p>
          </div>
          {!disabled && (
            <Button
              type="button"
              variant="outline"
              disabled={ingredients.length >= 50}
              onClick={() => onChangeIngredients([...ingredients, ""])}
            >
              + Add ingredient
            </Button>
          )}
        </div>
        {ingredients.length > 0 && (
          <div className="space-y-2">
            {ingredients.map((item, idx) => (
              <div key={`ing-${idx}`} className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label={`Ingredient ${idx + 1}`}
                  disabled={disabled}
                  placeholder="e.g. Niacinamide"
                  value={item}
                  onChange={(e) => {
                    const next = [...ingredients];
                    next[idx] = e.target.value;
                    onChangeIngredients(next);
                  }}
                  className="block min-h-11 w-full border border-ink/30 bg-white/60 px-3.5 text-sm text-ink placeholder:text-ink/45"
                />
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => onChangeIngredients(ingredients.filter((_, i) => i !== idx))}
                    className="min-h-11 shrink-0 border border-error/30 px-3 text-xs font-semibold text-error"
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* How to Use */}
      <div className="space-y-3 border-t border-ink/15 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">How to Use (Steps)</h3>
            <p className="text-xs text-ink/65">Ordered application steps displayed in sequence.</p>
          </div>
          {!disabled && (
            <Button
              type="button"
              variant="outline"
              disabled={howToUse.length >= 20}
              onClick={() => onChangeHowToUse([...howToUse, ""])}
            >
              + Add step
            </Button>
          )}
        </div>
        {howToUse.length > 0 && (
          <div className="space-y-2">
            {howToUse.map((step, idx) => (
              <div key={`step-${idx}`} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <span className="w-12 shrink-0 text-xs font-semibold uppercase tracking-[.12em] text-olive">
                  Step {idx + 1}
                </span>
                <input
                  type="text"
                  aria-label={`Usage step ${idx + 1}`}
                  disabled={disabled}
                  placeholder="Describe this usage step…"
                  value={step}
                  onChange={(e) => {
                    const next = [...howToUse];
                    next[idx] = e.target.value;
                    onChangeHowToUse(next);
                  }}
                  className="block min-h-11 w-full border border-ink/30 bg-white/60 px-3.5 text-sm text-ink placeholder:text-ink/45"
                />
                {!disabled && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onChangeHowToUse(moveItem(howToUse, idx, -1))}
                      className="min-h-11 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      disabled={idx === howToUse.length - 1}
                      onClick={() => onChangeHowToUse(moveItem(howToUse, idx, 1))}
                      className="min-h-11 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeHowToUse(howToUse.filter((_, i) => i !== idx))}
                      className="min-h-11 border border-error/30 px-2.5 text-xs font-semibold text-error"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Additional Information */}
      <div className="border-t border-ink/15 pt-4">
        <TextAreaField
          id="product-additional-info"
          label="Additional information"
          rows={3}
          disabled={disabled}
          placeholder="Optional storage instructions, skin-type notes, or packaging details."
          value={additionalInfo}
          onChange={(e) => onChangeAdditionalInfo(e.target.value)}
        />
      </div>

      {/* FAQs */}
      <div className="space-y-3 border-t border-ink/15 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">Frequently Asked Questions</h3>
            <p className="text-xs text-ink/65">Product-specific questions and factual answers.</p>
          </div>
          {!disabled && (
            <Button
              type="button"
              variant="outline"
              disabled={faqs.length >= 20}
              onClick={() =>
                onChangeFaqs([
                  ...faqs,
                  { id: `faq-${Date.now()}-${faqs.length}`, question: "", answer: "" },
                ])
              }
            >
              + Add FAQ
            </Button>
          )}
        </div>
        {faqs.length > 0 && (
          <div className="space-y-3">
            {faqs.map((faq, idx) => (
              <div key={faq.id} className="space-y-3 border border-ink/15 bg-linen/40 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[.14em] text-olive">
                    FAQ {idx + 1}
                  </span>
                  {!disabled && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onChangeFaqs(moveItem(faqs, idx, -1))}
                        className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        disabled={idx === faqs.length - 1}
                        onClick={() => onChangeFaqs(moveItem(faqs, idx, 1))}
                        className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeFaqs(faqs.filter((_, i) => i !== idx))}
                        className="min-h-9 border border-error/30 px-2.5 text-xs font-semibold text-error"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
                <TextField
                  id={`faq-q-${faq.id}`}
                  label="Question"
                  disabled={disabled}
                  value={faq.question}
                  onChange={(e) => {
                    const next = [...faqs];
                    next[idx] = { ...next[idx]!, question: e.target.value };
                    onChangeFaqs(next);
                  }}
                />
                <TextAreaField
                  id={`faq-a-${faq.id}`}
                  label="Answer"
                  rows={2}
                  disabled={disabled}
                  value={faq.answer}
                  onChange={(e) => {
                    const next = [...faqs];
                    next[idx] = { ...next[idx]!, answer: e.target.value };
                    onChangeFaqs(next);
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
