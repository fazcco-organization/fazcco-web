import { describe, expect, it } from "vitest";
import { assertSafeTestDatabaseUrl, buildDrizzleCredentials, buildPoolOptions } from "./config";

describe("buildPoolOptions (canonical DB_* config for TiDB Cloud & Hostinger MySQL)", () => {
  it("configures TiDB Cloud DB_* variables with TLSv1.2 certificate verification and UTC timezone", () => {
    const opts = buildPoolOptions({
      DB_HOST: "gateway01.ap-southeast-1.prod.aws.tidbcloud.com",
      DB_PORT: "4000",
      DB_USERNAME: "fazcco_user",
      DB_PASSWORD: "placeholder-password",
      DB_DATABASE: "fazcco-web-db",
      DB_SSL: "true",
      VERCEL: "1",
    });
    expect(opts.host).toBe("gateway01.ap-southeast-1.prod.aws.tidbcloud.com");
    expect(opts.port).toBe(4000);
    expect(opts.user).toBe("fazcco_user");
    expect(opts.database).toBe("fazcco-web-db");
    expect(opts.timezone).toBe("Z");
    expect(opts.charset).toBe("utf8mb4");
    expect(opts.connectionLimit).toBe(3); // serverless default
    expect(opts.queueLimit).toBe(10); // bounded serverless queue
    expect(opts.maxIdle).toBe(2);
    expect(opts.idleTimeout).toBe(30_000);
    expect(opts.ssl).toMatchObject({ minVersion: "TLSv1.2", rejectUnauthorized: true });
  });

  it("bounds DB_QUEUE_LIMIT within safe limits", () => {
    expect(
      buildPoolOptions({
        DB_HOST: "gateway01.ap-southeast-1.prod.aws.tidbcloud.com",
        DB_DATABASE: "fazcco-web-db",
        DB_QUEUE_LIMIT: "500",
        VERCEL: "1",
      }).queueLimit,
    ).toBe(100);
  });

  it("auto-enables TLSv1.2 for *.tidbcloud.com hosts even if DB_SSL is omitted", () => {
    const opts = buildPoolOptions({
      DB_HOST: "gateway01.us-east-1.prod.aws.tidbcloud.com",
      DB_PORT: "4000",
      DB_USERNAME: "user",
      DB_PASSWORD: "pw",
      DB_DATABASE: "fazcco-web-db",
    });
    expect(opts.ssl).toMatchObject({ minVersion: "TLSv1.2", rejectUnauthorized: true });
  });

  it("supports Hostinger MySQL 8 with DB_SSL=false and Node pool size", () => {
    const opts = buildPoolOptions({
      DB_HOST: "127.0.0.1",
      DB_PORT: "3306",
      DB_USERNAME: "u123_fazcco",
      DB_PASSWORD: "placeholder-password",
      DB_DATABASE: "u123_fazcco",
      DB_SSL: "false",
    });
    expect(opts.host).toBe("127.0.0.1");
    expect(opts.port).toBe(3306);
    expect(opts.database).toBe("u123_fazcco");
    expect(opts.timezone).toBe("Z");
    expect(opts.connectionLimit).toBe(5);
    expect(opts.ssl).toBeUndefined();
  });

  it("rejects conflicting DB_HOST and DATABASE_URL set simultaneously", () => {
    expect(() =>
      buildPoolOptions({
        DB_HOST: "gateway01.prod.aws.tidbcloud.com",
        DB_DATABASE: "fazcco-web-db",
        DATABASE_URL: "mysql://user:pw@127.0.0.1:3306/other",
      }),
    ).toThrow(/conflicting database configuration/i);
  });

  it("builds Drizzle credentials safely from DB_* variables", () => {
    const creds = buildDrizzleCredentials({
      DB_HOST: "gateway01.ap-southeast-1.prod.aws.tidbcloud.com",
      DB_PORT: "4000",
      DB_USERNAME: "u",
      DB_PASSWORD: "p",
      DB_DATABASE: "fazcco-web-db",
      DB_SSL: "true",
    });
    expect(creds).toMatchObject({
      host: "gateway01.ap-southeast-1.prod.aws.tidbcloud.com",
      port: 4000,
      user: "u",
      database: "fazcco-web-db",
      ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    });
    expect(buildDrizzleCredentials({})).toBeNull();
  });
});

describe("assertSafeTestDatabaseUrl (protects shared TiDB / Hostinger databases)", () => {
  it("allows localhost disposable test databases", () => {
    expect(assertSafeTestDatabaseUrl("mysql://root:pass@127.0.0.1:3306/fazcco_test").hostname).toBe("127.0.0.1");
    expect(assertSafeTestDatabaseUrl("mysql://root:pass@localhost:3306/fazcco_unit_test").hostname).toBe("localhost");
  });

  it("refuses TiDB Cloud, Hostinger, non-local hosts, and non-test database names including fazcco-web-db", () => {
    expect(() => assertSafeTestDatabaseUrl(undefined)).toThrow();
    expect(() => assertSafeTestDatabaseUrl("mysql://u:p@gateway01.prod.aws.tidbcloud.com:4000/fazcco-web-db")).toThrow(/cloud\/hosted/i);
    expect(() => assertSafeTestDatabaseUrl("mysql://u:p@gateway01.prod.aws.tidbcloud.com:4000/fazcco_test")).toThrow(/cloud\/hosted/i);
    expect(() => assertSafeTestDatabaseUrl("mysql://u:p@srv123.hstgr.io:3306/fazcco_test")).toThrow(/cloud\/hosted/i);
    expect(() => assertSafeTestDatabaseUrl("mysql://u:p@10.0.0.5:3306/fazcco_test")).toThrow(/non-local/i);
    expect(() => assertSafeTestDatabaseUrl("mysql://root:p@127.0.0.1:3306/fazcco-web-db")).toThrow(/must contain "test"/i);
  });
});
