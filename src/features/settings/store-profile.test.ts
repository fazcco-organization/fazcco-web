import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildGoogleMapsEmbedUrl,
  DEFAULT_STORE_PROFILE,
  parseStoreProfileJson,
  storeProfileInputSchema,
} from "./store-profile";
import { renderOrderStatusEmail, type OrderEmailPayload } from "@/features/notifications/order-email-templates";

const mockIsDatabaseConfigured = vi.fn();
const mockGetDb = vi.fn();

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => mockIsDatabaseConfigured(),
  getDb: () => mockGetDb(),
  classifyDbError: () => "unavailable",
}));

import { readStoreProfileUncached } from "./service";

describe("store-profile schema and parsing", () => {
  it("provides confirmed official FAZCCO defaults with optional fields null", () => {
    expect(DEFAULT_STORE_PROFILE.businessName).toBe("FAZCCO");
    expect(DEFAULT_STORE_PROFILE.websiteUrl).toBe("https://www.fazcco.com");
    expect(DEFAULT_STORE_PROFILE.supportEmail).toBe("info@fazcco.com");
    expect(DEFAULT_STORE_PROFILE.supportPhone).toBe("+91 9645117229");
    expect(DEFAULT_STORE_PROFILE.businessAddress).toContain("Puthanathani Thirunnavaya Road");
    expect(DEFAULT_STORE_PROFILE.googleMapsUrl).toBe("https://maps.app.goo.gl/y3npFe5oULpC1cbE8");
    expect(DEFAULT_STORE_PROFILE.whatsapp).toBeNull();
    expect(DEFAULT_STORE_PROFILE.supportHours).toBeNull();
    expect(DEFAULT_STORE_PROFILE.gstin).toBeNull();
    expect(DEFAULT_STORE_PROFILE.socialLinks).toEqual({
      instagram: null,
      facebook: null,
      youtube: null,
    });
  });

  it("fills legacy null store_profile records with confirmed official defaults", () => {
    const legacyJson = JSON.stringify({
      name: "FAZCCO",
      currency: "INR",
      supportEmail: null,
      supportPhone: null,
      businessAddress: null,
      gstin: null,
    });

    const parsed = parseStoreProfileJson(legacyJson);
    expect(parsed.businessName).toBe("FAZCCO");
    expect(parsed.supportEmail).toBe("info@fazcco.com");
    expect(parsed.supportPhone).toBe("+91 9645117229");
    expect(parsed.websiteUrl).toBe("https://www.fazcco.com");
    expect(parsed.googleMapsUrl).toBe("https://maps.app.goo.gl/y3npFe5oULpC1cbE8");
  });

  it("falls back to defaults on malformed JSON", () => {
    expect(parseStoreProfileJson("{not-json")).toEqual(DEFAULT_STORE_PROFILE);
    expect(parseStoreProfileJson(null)).toEqual(DEFAULT_STORE_PROFILE);
  });

  it("rejects invalid URLs, emails, and GSTIN in storeProfileInputSchema", () => {
    const invalid = storeProfileInputSchema.safeParse({
      businessName: "FAZCCO",
      tagline: "Skincare",
      websiteUrl: "javascript:alert(1)",
      supportEmail: "not-an-email",
      supportPhone: "123",
      businessAddress: "Kerala",
      googleMapsUrl: "not-a-url",
      whatsapp: null,
      supportHours: null,
      socialLinks: { instagram: "ftp://bad.url", facebook: null, youtube: null },
      gstin: "INVALIDGSTIN",
    });

    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      const fields = invalid.error.issues.map((i) => i.path.join("."));
      expect(fields).toContain("websiteUrl");
      expect(fields).toContain("supportEmail");
      expect(fields).toContain("supportPhone");
      expect(fields).toContain("googleMapsUrl");
      expect(fields).toContain("socialLinks.instagram");
      expect(fields).toContain("gstin");
    }
  });

  it("accepts valid updated store profile values", () => {
    const valid = storeProfileInputSchema.safeParse({
      businessName: "FAZCCO",
      tagline: "The Art of Everyday Skincare",
      websiteUrl: "https://www.fazcco.com",
      supportEmail: "info@fazcco.com",
      supportPhone: "+91 9645117229",
      businessAddress: "Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India",
      googleMapsUrl: "https://maps.app.goo.gl/y3npFe5oULpC1cbE8",
      whatsapp: "+91 9645117229",
      supportHours: "Mon-Sat, 9:30 AM - 6:00 PM IST",
      socialLinks: {
        instagram: "https://instagram.com/fazcco",
        facebook: "",
        youtube: null,
      },
      gstin: "",
    });

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.whatsapp).toBe("+91 9645117229");
      expect(valid.data.socialLinks.instagram).toBe("https://instagram.com/fazcco");
      expect(valid.data.socialLinks.facebook).toBeNull();
      expect(valid.data.gstin).toBeNull();
    }
  });

  it("builds an API-key-free Google Maps embed URL from businessAddress", () => {
    const embedUrl = buildGoogleMapsEmbedUrl(DEFAULT_STORE_PROFILE.businessAddress);
    expect(embedUrl).toContain("https://maps.google.com/maps?q=");
    expect(embedUrl).toContain("output=embed");
    expect(embedUrl).toContain(encodeURIComponent(DEFAULT_STORE_PROFILE.businessAddress));
    expect(embedUrl).not.toContain("maps.app.goo.gl");
  });
});

describe("readStoreProfileUncached fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns confirmed defaults when database is not configured", async () => {
    mockIsDatabaseConfigured.mockReturnValue(false);
    const profile = await readStoreProfileUncached();
    expect(profile).toEqual(DEFAULT_STORE_PROFILE);
  });

  it("returns confirmed defaults when database query throws", async () => {
    mockIsDatabaseConfigured.mockReturnValue(true);
    mockGetDb.mockImplementation(() => {
      throw new Error("Connection lost");
    });

    const profile = await readStoreProfileUncached();
    expect(profile).toEqual(DEFAULT_STORE_PROFILE);
  });
});

describe("order email templates with storeProfile", () => {
  it("renders official support email, phone, and address in order email footer", () => {
    const payload: OrderEmailPayload = {
      orderNumber: "FZC-20261230-000001",
      orderDateIso: "2026-12-30T10:00:00.000Z",
      customerName: "Asha",
      paymentMethod: "razorpay",
      currency: "INR",
      subtotalPaise: 59900,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 59900,
      items: [
        {
          productName: "Rice Water Toner",
          variantLabel: "100 ml",
          quantity: 1,
          lineTotalPaise: 59900,
        },
      ],
      shippingAddress: null,
      siteUrl: "https://www.fazcco.com",
      storeProfile: {
        businessName: "FAZCCO",
        websiteUrl: "https://www.fazcco.com",
        supportEmail: "info@fazcco.com",
        supportPhone: "+91 9645117229",
        businessAddress: "Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India",
      },
    };

    const rendered = renderOrderStatusEmail("order_confirmed", payload);
    expect(rendered.htmlContent).toContain("info@fazcco.com");
    expect(rendered.htmlContent).toContain("+91 9645117229");
    expect(rendered.htmlContent).toContain("Puthanathani Thirunnavaya Road");
    expect(rendered.htmlContent).toContain("https://www.fazcco.com");
  });
});
