import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ProductSupplementaryAccordions from "./components/product-supplementary-accordions";
import {
  parseProductFaqsJson,
  parseProductHowToUseJson,
  parseProductIngredientsJson,
} from "./supplementary";
import { createProductSchema, updateProductSchema } from "@/lib/validation/schemas";

describe("product supplementary validation and parsing", () => {
  it("accepts valid supplementary fields and empty optional fields", () => {
    const valid = createProductSchema.safeParse({
      name: "Gentle Cleanser",
      description: "A calm everyday cleanser for morning and evening routines.",
      status: "draft",
      variants: [{ label: "100 ml", sku: "FZC-CLN-100", pricePaise: 49900 }],
      ingredients: ["Glycerin", "Oat Extract"],
      howToUse: ["Dampen face with lukewarm water.", "Massage gently and rinse."],
      additionalInfo: "Store in a cool, dry place.",
      faqs: [
        {
          id: "f1",
          question: "Can I use it twice daily?",
          answer: "Yes, it is formulated for morning and evening use.",
        },
      ],
    });
    expect(valid.success).toBe(true);

    const emptyOptional = updateProductSchema.safeParse({
      ingredients: [],
      howToUse: [],
      additionalInfo: "",
      faqs: [],
    });
    expect(emptyOptional.success).toBe(true);
    if (emptyOptional.success) {
      expect(emptyOptional.data.additionalInfo).toBeNull();
    }
  });

  it("rejects invalid FAQ entries", () => {
    const badFaq = updateProductSchema.safeParse({
      faqs: [{ id: "f1", question: "No", answer: "OK" }],
    });
    expect(badFaq.success).toBe(false);
  });

  it("parses JSON safely and falls back to empty arrays on malformed data", () => {
    expect(parseProductIngredientsJson("{bad")).toEqual([]);
    expect(parseProductHowToUseJson(null)).toEqual([]);
    expect(parseProductFaqsJson("123")).toEqual([]);

    expect(parseProductIngredientsJson('["Glycerin","Niacinamide"]')).toEqual([
      "Glycerin",
      "Niacinamide",
    ]);
    expect(parseProductHowToUseJson('["Step 1","Step 2"]')).toEqual(["Step 1", "Step 2"]);
    expect(
      parseProductFaqsJson('[{"id":"1","question":"Question?","answer":"Answer."}]'),
    ).toEqual([{ id: "1", question: "Question?", answer: "Answer." }]);
  });
});

describe("ProductSupplementaryAccordions rendering", () => {
  it("renders null when all supplementary fields are empty", () => {
    const html = renderToStaticMarkup(
      ProductSupplementaryAccordions({
        ingredients: [],
        howToUse: [],
        additionalInfo: null,
        faqs: [],
      }),
    );
    expect(html).toBe("");
  });

  it("renders only populated sections and escapes HTML-like strings", () => {
    const html = renderToStaticMarkup(
      ProductSupplementaryAccordions({
        ingredients: ["Niacinamide <script>alert(1)</script>"],
        howToUse: [],
        additionalInfo: "Store away from direct sunlight.",
        faqs: [{ id: "f1", question: "Patch test?", answer: "Recommended before first use." }],
      }),
    );

    expect(html).toContain("Ingredients");
    expect(html).not.toContain("How to use");
    expect(html).toContain("Additional information");
    expect(html).toContain("FAQs");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
