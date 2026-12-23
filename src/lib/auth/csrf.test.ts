import { describe, expect, it } from "vitest";
import { AuthorizationError } from "@/lib/errors";
import { assertSameOrigin } from "./csrf";

function makeReq(method: string, headers: Record<string, string> = {}, url = "https://fazcco.com/api/orders") {
  return new Request(url, { method, headers });
}

describe("assertSameOrigin CSRF protection", () => {
  it("allows safe HTTP methods without Origin headers", () => {
    expect(() => assertSameOrigin(makeReq("GET"), "https://fazcco.com")).not.toThrow();
    expect(() => assertSameOrigin(makeReq("HEAD"), "https://fazcco.com")).not.toThrow();
  });

  it("allows same-origin POST/PATCH/DELETE via Origin or Referer (including reverse-proxied hosts)", () => {
    expect(() =>
      assertSameOrigin(makeReq("POST", { origin: "https://fazcco.com", host: "fazcco.com" }), "https://fazcco.com"),
    ).not.toThrow();

    expect(() =>
      assertSameOrigin(
        makeReq("PATCH", { origin: "https://shop.fazcco.com", "x-forwarded-host": "shop.fazcco.com", "x-forwarded-proto": "https" }, "http://127.0.0.1:3000/api/cart/items/1"),
        "https://fazcco.com",
      ),
    ).not.toThrow();

    expect(() =>
      assertSameOrigin(makeReq("DELETE", { referer: "https://fazcco.com/cart", host: "fazcco.com" }), "https://fazcco.com"),
    ).not.toThrow();
  });

  it("rejects cross-site Origin, opaque null Origin, cross-site Referer, and Sec-Fetch-Site: cross-site", () => {
    expect(() => assertSameOrigin(makeReq("POST", { origin: "https://evil.example", host: "fazcco.com" }), "https://fazcco.com")).toThrow(AuthorizationError);
    expect(() => assertSameOrigin(makeReq("POST", { origin: "null", host: "fazcco.com" }), "https://fazcco.com")).toThrow(AuthorizationError);
    expect(() => assertSameOrigin(makeReq("POST", { referer: "https://evil.example/phish", host: "fazcco.com" }), "https://fazcco.com")).toThrow(AuthorizationError);
    expect(() => assertSameOrigin(makeReq("POST", { "sec-fetch-site": "cross-site", host: "fazcco.com" }), "https://fazcco.com")).toThrow(AuthorizationError);
  });

  it("rejects cookie-authenticated state changes when both Origin and Referer are missing", () => {
    expect(() =>
      assertSameOrigin(makeReq("POST", { cookie: "fazcco_session=abc123", host: "fazcco.com" }), "https://fazcco.com"),
    ).toThrow(AuthorizationError);

    // Allowed if Fetch Metadata proves same-origin
    expect(() =>
      assertSameOrigin(makeReq("POST", { cookie: "fazcco_session=abc123", "sec-fetch-site": "same-origin", host: "fazcco.com" }), "https://fazcco.com"),
    ).not.toThrow();
  });
});
