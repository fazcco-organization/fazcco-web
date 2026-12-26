import { and, eq, gt, isNull } from "drizzle-orm";
import { classifyDbError, getDb, isDatabaseConfigured, isDuplicateKeyError, withTransaction, type FazccoDb } from "@/lib/db";
import { customerSessions, passwordResets, users } from "@/lib/db/schema";
import { getServerEnv } from "@/lib/env";
import { AuthenticationError, ConflictError, ValidationError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";
import { getCustomerSessionCookie } from "./cookies";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "./password";
import { enforceRateLimit } from "./rate-limit";
import { generateOpaqueToken, hashIp, sha256Hex } from "./tokens";

export type AuthenticatedCustomer = {
  id: number;
  publicId: string;
  email: string;
  name: string;
  phone: string | null;
  emailVerifiedAt: Date | null;
};

export type SessionMeta = { ip?: string | null; userAgent?: string | null };

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function createCustomerSession(
  userId: number,
  meta: SessionMeta = {},
  db: FazccoDb = getDb(),
  ttlDays = getServerEnv().SESSION_TTL_DAYS,
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.insert(customerSessions).values({
    tokenHash,
    userId,
    expiresAt,
    ipHash: hashIp(meta.ip),
    userAgent: meta.userAgent?.slice(0, 255) ?? null,
  });

  return { rawToken, expiresAt };
}

export async function registerCustomer(
  input: { name: string; email: string; password: string; phone?: string | null },
  meta: SessionMeta = {},
  db: FazccoDb = getDb(),
): Promise<{ customer: AuthenticatedCustomer; session: { rawToken: string; expiresAt: Date } }> {
  const email = normalizeEmail(input.email);
  await enforceRateLimit({ scope: "customer_register", identifier: meta.ip ?? email, maxRequests: 10, windowMs: 15 * 60_000, db });

  const passwordHash = await hashPassword(input.password);
  const publicId = ulid();

  try {
    const inserted = await db
      .insert(users)
      .values({
        publicId,
        email,
        name: input.name.trim(),
        phone: input.phone?.trim() || null,
        passwordHash,
      })
      .$returningId();

    const userId = inserted[0]!.id;
    const session = await createCustomerSession(userId, meta, db);
    return {
      customer: { id: userId, publicId, email, name: input.name.trim(), phone: input.phone?.trim() || null, emailVerifiedAt: null },
      session,
    };
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("Unable to create account with the provided details.");
    }
    throw err;
  }
}

/**
 * Authenticates a customer. Always returns a generic error on failure and runs scrypt
 * even when the email does not exist so timing cannot reveal registered accounts.
 */
export async function loginCustomer(
  input: { email: string; password: string },
  meta: SessionMeta = {},
  db: FazccoDb = getDb(),
): Promise<{ customer: AuthenticatedCustomer; session: { rawToken: string; expiresAt: Date } }> {
  const email = normalizeEmail(input.email);
  await enforceRateLimit({ scope: "customer_login_ip", identifier: meta.ip ?? email, maxRequests: 15, windowMs: 15 * 60_000, db });
  await enforceRateLimit({ scope: "customer_login_email", identifier: email, maxRequests: 8, windowMs: 15 * 60_000, db });

  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0];

  if (!user || !user.isActive) {
    await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
    throw new AuthenticationError("Invalid email or password.");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new AuthenticationError("Invalid email or password.");
  }

  const session = await createCustomerSession(user.id, meta, db);
  return {
    customer: {
      id: user.id,
      publicId: user.publicId,
      email: user.email,
      name: user.name,
      phone: user.phone,
      emailVerifiedAt: user.emailVerifiedAt,
    },
    session,
  };
}

export async function getCustomerFromSessionToken(rawToken: string | null | undefined, db: FazccoDb = getDb()): Promise<AuthenticatedCustomer | null> {
  if (!rawToken?.trim()) return null;
  const tokenHash = sha256Hex(rawToken.trim());
  const now = new Date();

  const rows = await db
    .select({
      id: users.id,
      publicId: users.publicId,
      email: users.email,
      name: users.name,
      phone: users.phone,
      emailVerifiedAt: users.emailVerifiedAt,
      isActive: users.isActive,
    })
    .from(customerSessions)
    .innerJoin(users, eq(customerSessions.userId, users.id))
    .where(and(eq(customerSessions.tokenHash, tokenHash), isNull(customerSessions.revokedAt), gt(customerSessions.expiresAt, now)))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) return null;
  return {
    id: row.id,
    publicId: row.publicId,
    email: row.email,
    name: row.name,
    phone: row.phone,
    emailVerifiedAt: row.emailVerifiedAt,
  };
}

export async function getCurrentCustomer(db: FazccoDb = getDb()): Promise<AuthenticatedCustomer | null> {
  const token = await getCustomerSessionCookie();
  return getCustomerFromSessionToken(token, db);
}

/** Safe Server-Component helper: returns null instead of throwing when DB is unconfigured/unavailable. */
export async function getOptionalCustomer(): Promise<AuthenticatedCustomer | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    return await getCurrentCustomer();
  } catch (err) {
    if (classifyDbError(err) === "unavailable") return null;
    throw err;
  }
}

export async function requireCustomer(db: FazccoDb = getDb()): Promise<AuthenticatedCustomer> {
  const customer = await getCurrentCustomer(db);
  if (!customer) throw new AuthenticationError("Please sign in to continue.");
  return customer;
}

export async function revokeCustomerSession(rawToken: string | null | undefined, db: FazccoDb = getDb()): Promise<void> {
  if (!rawToken?.trim()) return;
  const tokenHash = sha256Hex(rawToken.trim());
  await db.update(customerSessions).set({ revokedAt: new Date() }).where(and(eq(customerSessions.tokenHash, tokenHash), isNull(customerSessions.revokedAt)));
}

export async function revokeAllCustomerSessions(userId: number, db: FazccoDb = getDb()): Promise<void> {
  await db.update(customerSessions).set({ revokedAt: new Date() }).where(and(eq(customerSessions.userId, userId), isNull(customerSessions.revokedAt)));
}

/**
 * Creates a single-use password reset token if an active customer exists.
 * Callers must ALWAYS return a generic response regardless of whether `resetToken` is null.
 */
export async function requestPasswordReset(
  emailInput: string,
  meta: SessionMeta = {},
  db: FazccoDb = getDb(),
  ttlMinutes = 30,
): Promise<{ resetToken: string | null; expiresAt: Date | null }> {
  const email = normalizeEmail(emailInput);
  await enforceRateLimit({ scope: "customer_reset_ip", identifier: meta.ip ?? email, maxRequests: 5, windowMs: 15 * 60_000, db });
  await enforceRateLimit({ scope: "customer_reset_email", identifier: email, maxRequests: 3, windowMs: 15 * 60_000, db });

  const rows = await db.select({ id: users.id, isActive: users.isActive }).from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0];
  if (!user || !user.isActive) {
    return { resetToken: null, expiresAt: null };
  }

  const resetToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(resetToken);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

  await db.insert(passwordResets).values({ userId: user.id, tokenHash, expiresAt });
  return { resetToken, expiresAt };
}

/** Validates a reset token, updates the password hash, marks the token used, and revokes all sessions. */
export async function resetPasswordWithToken(rawToken: string, newPassword: string, db: FazccoDb = getDb()): Promise<void> {
  const tokenHash = sha256Hex(rawToken.trim());
  const now = new Date();
  const newHash = await hashPassword(newPassword);

  await withTransaction(async (tx) => {
    const rows = await tx
      .select()
      .from(passwordResets)
      .where(and(eq(passwordResets.tokenHash, tokenHash), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, now)))
      .limit(1);

    const reset = rows[0];
    if (!reset) {
      throw new ValidationError("This password reset link is invalid or has expired.");
    }

    await tx.update(users).set({ passwordHash: newHash, updatedAt: now }).where(eq(users.id, reset.userId));
    await tx.update(passwordResets).set({ usedAt: now }).where(eq(passwordResets.id, reset.id));
    await tx.update(customerSessions).set({ revokedAt: now }).where(and(eq(customerSessions.userId, reset.userId), isNull(customerSessions.revokedAt)));
  }, db);
}
