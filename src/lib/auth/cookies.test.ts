import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
};

vi.mock("next/headers", () => ({
  cookies: async () => mockCookieStore,
}));

import { clearAdminSessionCookie, setAdminSessionCookie } from "./cookies";

describe("admin session cookie security attributes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sets HttpOnly, SameSite=Lax, Path=/, and Secure=true in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const expiresAt = new Date(Date.now() + 3600_000);

    await setAdminSessionCookie("raw-admin-token", expiresAt);

    expect(mockCookieStore.set).toHaveBeenCalledWith(
      "fazcco_admin_session",
      "raw-admin-token",
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
      }),
    );
    vi.unstubAllEnvs();
  });

  it("clears the admin session cookie with maxAge=0", async () => {
    await clearAdminSessionCookie();

    expect(mockCookieStore.set).toHaveBeenCalledWith(
      "fazcco_admin_session",
      "",
      expect.objectContaining({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      }),
    );
  });
});
