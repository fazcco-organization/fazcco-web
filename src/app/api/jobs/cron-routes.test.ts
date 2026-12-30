import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetServerEnv = vi.fn();
const mockReleaseExpiredReservations = vi.fn();
const mockProcessMediaDeletionQueue = vi.fn();
const mockCleanupExpiredRateLimits = vi.fn();

vi.mock("@/lib/env", () => ({
  getServerEnv: () => mockGetServerEnv(),
}));

vi.mock("@/features/inventory/service", () => ({
  releaseExpiredReservations: (...args: unknown[]) => mockReleaseExpiredReservations(...args),
}));

vi.mock("@/features/media/service", () => ({
  processMediaDeletionQueue: (...args: unknown[]) => mockProcessMediaDeletionQueue(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  cleanupExpiredRateLimits: (...args: unknown[]) => mockCleanupExpiredRateLimits(...args),
}));

import { GET as releaseGet, POST as releasePost } from "./release-reservations/route";
import { GET as mediaGet, POST as mediaPost } from "./process-media-deletions/route";

describe("cron job routes (/api/jobs/*)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerEnv.mockReturnValue({ CRON_SECRET: "test-cron-secret-value" });
    mockCleanupExpiredRateLimits.mockResolvedValue({ deletedCount: 0, hasMore: false });
  });

  describe("authentication & authorization", () => {
    it("rejects missing, malformed, or wrong CRON_SECRET on GET and POST", async () => {
      const requests = [
        () => releaseGet(new Request("https://fazcco.com/api/jobs/release-reservations", { method: "GET" })),
        () =>
          releasePost(
            new Request("https://fazcco.com/api/jobs/release-reservations", {
              method: "POST",
              headers: { authorization: "Basic abc" },
            }),
          ),
        () =>
          mediaGet(
            new Request("https://fazcco.com/api/jobs/process-media-deletions", {
              method: "GET",
              headers: { authorization: "Bearer wrong-secret" },
            }),
          ),
        () =>
          mediaPost(
            new Request("https://fazcco.com/api/jobs/process-media-deletions", {
              method: "POST",
              headers: { authorization: "Bearer " },
            }),
          ),
      ];

      for (const invoke of requests) {
        const res = await invoke();
        expect(res.status).toBe(401);
        const json = await res.json();
        expect(json.error?.code).toBe("UNAUTHENTICATED");
      }

      expect(mockReleaseExpiredReservations).not.toHaveBeenCalled();
      expect(mockProcessMediaDeletionQueue).not.toHaveBeenCalled();
    });

    it("rejects requests when CRON_SECRET is not configured", async () => {
      mockGetServerEnv.mockReturnValue({ CRON_SECRET: undefined });

      const res = await releaseGet(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "GET",
          headers: { authorization: "Bearer anything" },
        }),
      );
      expect(res.status).toBe(401);
      expect(mockReleaseExpiredReservations).not.toHaveBeenCalled();
    });
  });

  describe("supported HTTP methods & idempotent execution", () => {
    it("supports both GET (Vercel Cron) and POST (manual) for release-reservations", async () => {
      mockReleaseExpiredReservations
        .mockResolvedValueOnce({ ordersCancelled: 2, reservationsReleased: 3 })
        .mockResolvedValueOnce({ ordersCancelled: 0, reservationsReleased: 0 });

      const getRes = await releaseGet(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "GET",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );
      expect(getRes.status).toBe(200);
      expect(await getRes.json()).toEqual({
        ok: true,
        ordersCancelled: 2,
        reservationsReleased: 3,
        rateLimitsDeleted: 0,
      });

      // Idempotent second run
      const postRes = await releasePost(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "POST",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );
      expect(postRes.status).toBe(200);
      expect(await postRes.json()).toEqual({
        ok: true,
        ordersCancelled: 0,
        reservationsReleased: 0,
        rateLimitsDeleted: 0,
      });
    });

    it("supports both GET (Vercel Cron) and POST (manual) for process-media-deletions", async () => {
      mockProcessMediaDeletionQueue.mockResolvedValue({
        claimed: 1,
        deleted: 1,
        rescheduled: 0,
        failed: 0,
      });

      const getRes = await mediaGet(
        new Request("https://fazcco.com/api/jobs/process-media-deletions", {
          method: "GET",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );
      expect(getRes.status).toBe(200);
      expect(await getRes.json()).toEqual({ ok: true, claimed: 1, deleted: 1, rescheduled: 0, failed: 0 });
      expect(mockProcessMediaDeletionQueue).toHaveBeenCalledWith({ batchSize: 10 });
    });
  });

  describe("concurrent execution protection", () => {
    it("skips overlapping in-flight execution and releases lock afterward", async () => {
      let resolveFirst!: (val: { ordersCancelled: number; reservationsReleased: number }) => void;
      mockReleaseExpiredReservations.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      );

      const req1 = releaseGet(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "GET",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );
      const req2 = releasePost(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "POST",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );

      const res2 = await req2;
      expect(res2.status).toBe(200);
      expect(await res2.json()).toEqual({ ok: true, skipped: true, reason: "already_running" });
      expect(mockReleaseExpiredReservations).toHaveBeenCalledTimes(1);

      resolveFirst({ ordersCancelled: 1, reservationsReleased: 2 });
      const res1 = await req1;
      expect(res1.status).toBe(200);
      expect(await res1.json()).toEqual({
        ok: true,
        ordersCancelled: 1,
        reservationsReleased: 2,
        rateLimitsDeleted: 0,
      });

      // Subsequent run after completion executes normally
      mockReleaseExpiredReservations.mockResolvedValueOnce({ ordersCancelled: 0, reservationsReleased: 0 });
      const res3 = await releaseGet(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "GET",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );
      expect(res3.status).toBe(200);
      expect(await res3.json()).toEqual({
        ok: true,
        ordersCancelled: 0,
        reservationsReleased: 0,
        rateLimitsDeleted: 0,
      });
    });

    it("does not fail release-reservations if expired rate-limit cleanup throws", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      mockReleaseExpiredReservations.mockResolvedValueOnce({ ordersCancelled: 1, reservationsReleased: 1 });
      mockCleanupExpiredRateLimits.mockRejectedValueOnce(new Error("rate_limits lock timeout for bucket secret_key"));

      const res = await releaseGet(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "GET",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: true,
        ordersCancelled: 1,
        reservationsReleased: 1,
        rateLimitsDeleted: 0,
      });
      expect(warnSpy).toHaveBeenCalledWith(
        "[cron:release-reservations] Expired rate-limit cleanup failed",
        { errorName: "Error" },
      );
      expect(JSON.stringify(warnSpy.mock.calls)).not.toContain("secret_key");
      warnSpy.mockRestore();
    });
  });

  describe("database unavailability handling", () => {
    it("returns HTTP 503 without leaking internal DB errors on connection exhaustion", async () => {
      const dbErr = Object.assign(new Error("Too many connections for db user secret_user"), {
        code: "ER_CON_COUNT_ERROR",
        errno: 1040,
      });
      mockReleaseExpiredReservations.mockRejectedValueOnce(dbErr);

      const res = await releaseGet(
        new Request("https://fazcco.com/api/jobs/release-reservations", {
          method: "GET",
          headers: { authorization: "Bearer test-cron-secret-value" },
        }),
      );

      expect(res.status).toBe(503);
      const json = await res.json();
      expect(json.error?.code).toBe("DATABASE_UNAVAILABLE");
      expect(JSON.stringify(json)).not.toContain("secret_user");
    });
  });
});
