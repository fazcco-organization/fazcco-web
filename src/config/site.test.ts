import { describe, expect, it } from "vitest";
import { resolveSiteUrl } from "./site";

describe("resolveSiteUrl", () => {
  it("falls back to http://localhost:3000 when NEXT_PUBLIC_SITE_URL is undefined", () => {
    expect(resolveSiteUrl(undefined)).toBe("http://localhost:3000");
  });

  it("accepts a valid HTTPS URL", () => {
    expect(resolveSiteUrl("https://shop.example.com")).toBe("https://shop.example.com");
  });

  it("accepts a valid HTTP localhost URL", () => {
    expect(resolveSiteUrl("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("normalizes a URL containing a path to its origin", () => {
    expect(resolveSiteUrl("https://shop.example.com/products/cleanser?ref=nav")).toBe("https://shop.example.com");
  });

  it("rejects empty and whitespace-only values", () => {
    expect(() => resolveSiteUrl("")).toThrow("NEXT_PUBLIC_SITE_URL is empty");
    expect(() => resolveSiteUrl("   \t\n  ")).toThrow("NEXT_PUBLIC_SITE_URL is empty");
  });

  it("rejects malformed URLs without echoing the raw value", () => {
    expect(() => resolveSiteUrl("not-a-valid-url")).toThrow("Invalid NEXT_PUBLIC_SITE_URL");
    expect(() => resolveSiteUrl("not-a-valid-url")).not.toThrow("not-a-valid-url");
  });

  it("rejects unsupported protocols without echoing the raw value", () => {
    expect(() => resolveSiteUrl("ftp://shop.example.com")).toThrow("Only http and https protocols are supported");
    expect(() => resolveSiteUrl("ftp://shop.example.com")).not.toThrow("ftp://shop.example.com");
  });

  describe("when requireCanonical is true (production)", () => {
    it("accepts a canonical HTTPS production origin", () => {
      expect(resolveSiteUrl("https://fazcco-web-two.vercel.app/", { requireCanonical: true })).toBe(
        "https://fazcco-web-two.vercel.app",
      );
    });

    it("never falls back to localhost when undefined", () => {
      expect(() => resolveSiteUrl(undefined, { requireCanonical: true })).toThrow(
        "NEXT_PUBLIC_SITE_URL is required in production",
      );
    });

    it("rejects localhost and loopback origins", () => {
      expect(() => resolveSiteUrl("http://localhost:3000", { requireCanonical: true })).toThrow(
        "Localhost and loopback origins are not allowed in production",
      );
      expect(() => resolveSiteUrl("https://localhost:3000", { requireCanonical: true })).toThrow(
        "Localhost and loopback origins are not allowed in production",
      );
      expect(() => resolveSiteUrl("http://127.0.0.1:3000", { requireCanonical: true })).toThrow(
        "Localhost and loopback origins are not allowed in production",
      );
      expect(() => resolveSiteUrl("http://[::1]:3000", { requireCanonical: true })).toThrow(
        "Localhost and loopback origins are not allowed in production",
      );
    });

    it("rejects non-HTTPS production origins", () => {
      expect(() => resolveSiteUrl("http://fazcco-web-two.vercel.app", { requireCanonical: true })).toThrow(
        "Production site URL must use https://",
      );
    });
  });
});
