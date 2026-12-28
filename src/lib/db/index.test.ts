import { describe, expect, it } from "vitest";
import { classifyDbError, classifyDbErrorCategory } from "./index";
import { DatabaseUnavailableError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";

describe("classifyDbError & HTTP 503 mapping", () => {
  it("classifies temporary connection-limit and pool-exhaustion errors as unavailable", () => {
    expect(classifyDbError(Object.assign(new Error("Too many connections"), { code: "ER_CON_COUNT_ERROR", errno: 1040 }))).toBe("unavailable");
    expect(classifyDbError(Object.assign(new Error("User limit reached"), { code: "ER_USER_LIMIT_REACHED", errno: 1226 }))).toBe("unavailable");
    expect(classifyDbError(Object.assign(new Error("Too many user connections"), { errno: 1203 }))).toBe("unavailable");
    expect(classifyDbError(Object.assign(new Error("Pool enqueue limit"), { code: "POOL_ENQUEUELIMIT" }))).toBe("unavailable");
    expect(classifyDbError(Object.assign(new Error("Pool closed"), { code: "POOL_CLOSED" }))).toBe("unavailable");
    expect(classifyDbError(new Error("Queue limit reached"))).toBe("unavailable");
    expect(classifyDbError(new Error("Pool is closed"))).toBe("unavailable");
  });

  it("classifies temporary network/DNS failures and DatabaseUnavailableError as unavailable", () => {
    expect(classifyDbError(new DatabaseUnavailableError())).toBe("unavailable");
    expect(classifyDbError(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }))).toBe("unavailable");
    expect(classifyDbError(Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" }))).toBe("unavailable");
    expect(classifyDbError(Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" }))).toBe("unavailable");
    expect(classifyDbError({ cause: { code: "EPIPE" } })).toBe("unavailable");
  });

  it("classifies invalid credentials and invalid database configuration as config_error (not 503 unavailable)", () => {
    const badCreds = Object.assign(new Error("Access denied for user 'fazcco'@'%'"), {
      code: "ER_ACCESS_DENIED_ERROR",
      errno: 1045,
    });
    const badDb = Object.assign(new Error("Unknown database 'wrong_db'"), {
      code: "ER_BAD_DB_ERROR",
      errno: 1049,
    });
    const badHost = Object.assign(new Error("getaddrinfo ENOTFOUND wrong-host.invalid"), {
      code: "ENOTFOUND",
    });

    expect(classifyDbErrorCategory(badCreds)).toBe("config_error");
    expect(classifyDbErrorCategory(badDb)).toBe("config_error");
    expect(classifyDbErrorCategory(badHost)).toBe("config_error");

    expect(classifyDbError(badCreds)).toBe("error");
    expect(classifyDbError(badDb)).toBe("error");
    expect(classifyDbError(badHost)).toBe("error");
  });

  it("classifies permanent SQL/schema errors as error", () => {
    expect(classifyDbErrorCategory(Object.assign(new Error("Duplicate entry"), { code: "ER_DUP_ENTRY", errno: 1062 }))).toBe("error");
    expect(classifyDbErrorCategory(Object.assign(new Error("Table doesn't exist"), { code: "ER_NO_SUCH_TABLE", errno: 1146 }))).toBe("error");
    expect(classifyDbError(new Error("Unexpected query failure"))).toBe("error");
  });

  it("maps temporary connection-limit errors to HTTP 503 without leaking internal DB details", async () => {
    const err = Object.assign(new Error("ER_CON_COUNT_ERROR: host tidb-internal-secret"), {
      code: "ER_CON_COUNT_ERROR",
      errno: 1040,
    });
    const res = handleApiError(err);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Service is temporarily unavailable. Please try again shortly.",
      },
    });
  });

  it("maps invalid credentials/configuration and SQL errors to HTTP 500 without leaking internal messages", async () => {
    const badCreds = Object.assign(new Error("Access denied for user 'secret_db_user'"), {
      code: "ER_ACCESS_DENIED_ERROR",
      errno: 1045,
    });
    const res = handleApiError(badCreds);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
    expect(JSON.stringify(body)).not.toContain("secret_db_user");
  });
});
