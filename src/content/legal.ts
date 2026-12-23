export type LegalSection = { heading: string; body: string[] };
export type LegalDoc = { slug: string; title: string; description: string; sections: LegalSection[] };

/**
 * TEMPLATE LEGAL COPY. Written without store-specific facts (no business address, GSTIN,
 * return windows, courier names or prices). The store owner and legal counsel must review
 * and complete these before launch. Phase 3 moves this content into the `pages` table
 * so it can be edited in the admin panel.
 */
export const legalDocs: LegalDoc[] = [
  {
    slug: "shipping-policy",
    title: "Shipping policy",
    description: "How FAZCCO ships orders, what shipping costs and what to expect.",
    sections: [
      { heading: "Where we deliver", body: ["We ship to addresses within India. Delivery availability may depend on your PIN code and state."] },
      { heading: "Shipping charges", body: ["Shipping charges depend on your delivery state and are shown at checkout before you pay. Any free-shipping offer will be shown at checkout when your order qualifies."] },
      { heading: "Processing and delivery", body: ["Orders are processed after payment is confirmed. You will receive updates by email as your order is packed and shipped, and can follow it on the Track an order page.", "Delivery times vary by location and courier. Estimates are not guaranteed."] },
      { heading: "Delivery problems", body: ["If your order is delayed, damaged or incomplete, contact us with your order number and we will help resolve it."] },
    ],
  },
  {
    slug: "returns-refunds",
    title: "Returns and refunds",
    description: "FAZCCO's returns, cancellations and refunds policy.",
    sections: [
      { heading: "Cancellations", body: ["You can ask us to cancel an order before it is shipped. Once an order has shipped it can no longer be cancelled."] },
      { heading: "Returns", body: ["Because skincare products are personal-care items, eligibility for return depends on the product's condition and the reason for the return. Contact us with your order number and photos if an item arrives damaged, defective or incorrect."] },
      { heading: "Refunds", body: ["Approved refunds are returned to the original payment method. The time your bank takes to show the refund may vary. We will email you when a refund is initiated."] },
      { heading: "How to start", body: ["Use the Contact page and include your order number and email."] },
    ],
  },
  {
    slug: "privacy-policy",
    title: "Privacy policy",
    description: "How FAZCCO collects, uses and protects your personal information.",
    sections: [
      { heading: "Information we collect", body: ["We collect information you give us, such as your name, email, phone number, delivery address and order details, and limited technical data needed to run the site securely."] },
      { heading: "How we use it", body: ["We use your information to process and deliver orders, send order and account emails, provide support and prevent fraud. We send marketing only where you have agreed."] },
      { heading: "Payments", body: ["Payments are processed by our payment provider. We do not store your full card details."] },
      { heading: "Sharing", body: ["We share information only with service providers who help us operate the store (for example payment, email and delivery partners), or where the law requires."] },
      { heading: "Your choices", body: ["You can ask to access, correct or delete your personal information by contacting us."] },
    ],
  },
  {
    slug: "terms",
    title: "Terms and conditions",
    description: "The terms that apply when you use the FAZCCO website and place orders.",
    sections: [
      { heading: "Using this site", body: ["By using this website and placing an order you agree to these terms. Please do not use the site if you do not agree."] },
      { heading: "Products and pricing", body: ["We try to describe products and prices accurately. The price you pay is the price confirmed at checkout. We may cancel and refund an order if there is a pricing or stock error."] },
      { heading: "Orders and payment", body: ["An order is accepted once payment has been confirmed. Payments are processed securely by our payment provider."] },
      { heading: "Product use", body: ["Read product labels and directions before use. Stop using a product and seek advice if you experience irritation."] },
      { heading: "Changes", body: ["We may update these terms from time to time. The version on this page applies when you place your order."] },
    ],
  },
];

export const getLegalDoc = (slug: string) => legalDocs.find((d) => d.slug === slug);
