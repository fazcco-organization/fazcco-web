import { describe, expect, it } from "vitest";
import { ADMIN_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from "../../src/lib/auth/permissions";
import { createAdminInputSchema } from "../lib/create-admin-core";
import { INITIAL_CATEGORIES } from "./data/categories.seed";
import { DRAFT_PRODUCTS, validateDraftProductsForSeeding } from "./data/products.draft";
import { ALLOWED_PERMISSION_SET, INITIAL_SITE_SETTINGS, SYSTEM_ROLES } from "./data/system.seed";

describe("Phase 2.5 system & category seed definitions", () => {
  it("matches roles and permissions in src/lib/auth/permissions.ts exactly", () => {
    const roleSlugs = SYSTEM_ROLES.map((r) => r.slug).sort();
    const expectedSlugs = Object.keys(DEFAULT_ROLE_PERMISSIONS).sort();
    expect(roleSlugs).toEqual(expectedSlugs);

    for (const role of SYSTEM_ROLES) {
      expect([...role.permissions]).toEqual([...DEFAULT_ROLE_PERMISSIONS[role.slug]!]);
      for (const perm of role.permissions) {
        expect(ALLOWED_PERMISSION_SET.has(perm)).toBe(true);
      }
    }

    const superRole = SYSTEM_ROLES.find((r) => r.slug === "super_admin");
    expect(superRole?.permissions).toHaveLength(ADMIN_PERMISSIONS.length);
  });

  it("includes confirmed official FAZCCO details in initial site_settings with optional fields null", () => {
    expect(INITIAL_SITE_SETTINGS).toHaveLength(1);
    const storeProfile = INITIAL_SITE_SETTINGS[0];
    expect(storeProfile.key).toBe("store_profile");
    expect(storeProfile.value).toEqual({
      businessName: "FAZCCO",
      tagline: "The Art of Everyday Skincare",
      websiteUrl: "https://www.fazcco.com",
      supportEmail: "info@fazcco.com",
      supportPhone: "+91 9645117229",
      businessAddress: "Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India",
      googleMapsUrl: "https://maps.app.goo.gl/y3npFe5oULpC1cbE8",
      whatsapp: null,
      supportHours: null,
      socialLinks: {
        instagram: null,
        facebook: null,
        youtube: null,
      },
      gstin: null,
      currency: "INR",
    });
  });

  it("defines the two approved design categories with NULL image assets and unique slugs", () => {
    expect(INITIAL_CATEGORIES).toEqual([
      { slug: "daily-essentials", name: "Daily essentials", description: null, sortOrder: 1, isActive: true, imageAssetId: null },
      { slug: "treatments", name: "Treatments", description: null, sortOrder: 2, isActive: true, imageAssetId: null },
    ]);
  });
});

describe("Phase 2.5 draft product catalog safeguards", () => {
  it("keeps all 8 design products in draft with zero stock, no fake images, and blocks premature seeding", () => {
    expect(DRAFT_PRODUCTS).toHaveLength(8);
    const validCatSlugs = new Set(INITIAL_CATEGORIES.map((c) => c.slug));
    const slugs = new Set<string>();

    for (const p of DRAFT_PRODUCTS) {
      expect(p.status).toBe("draft");
      expect(p.images).toHaveLength(0);
      expect(p.defaultVariant.initialOnHand).toBe(0);
      expect(p.defaultVariant.sku).toBeNull();
      expect(p.defaultVariant.confirmedPricePaise).toBeNull();
      expect(validCatSlugs.has(p.primaryCategorySlug)).toBe(true);
      slugs.add(p.slug);
    }
    expect(slugs.size).toBe(8);

    const validation = validateDraftProductsForSeeding(DRAFT_PRODUCTS);
    expect(validation.ready).toBe(false);
    expect(validation.missingFields.length).toBe(16); // 8 missing SKUs + 8 missing confirmed prices
  });
});

describe("create-admin input validation", () => {
  it("accepts valid admin bootstrap input and normalizes email", () => {
    const parsed = createAdminInputSchema.parse({
      name: "  Store Owner ",
      email: "Owner@FAZCCO.com ",
      password: "StrongAdmin#2026",
      confirmPassword: "StrongAdmin#2026",
    });
    expect(parsed.name).toBe("Store Owner");
    expect(parsed.email).toBe("owner@fazcco.com");
  });

  it("rejects mismatched confirmation, weak passwords, and invalid emails", () => {
    expect(
      createAdminInputSchema.safeParse({
        name: "Owner",
        email: "owner@fazcco.com",
        password: "StrongAdmin#2026",
        confirmPassword: "Different#2026",
      }).success,
    ).toBe(false);

    expect(
      createAdminInputSchema.safeParse({
        name: "Owner",
        email: "not-an-email",
        password: "short",
        confirmPassword: "short",
      }).success,
    ).toBe(false);
  });
});
