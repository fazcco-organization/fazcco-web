import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, type FazccoDb } from "@/lib/db";
import { adminSessions, adminUsers, rolePermissions, roles } from "@/lib/db/schema";
import { getServerEnv } from "@/lib/env";
import { AuthenticationError } from "@/lib/errors";
import { getAdminSessionCookie } from "./cookies";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "./password";
import { assertAdminPermission, type AdminPermission, type AuthenticatedAdmin } from "./permissions";
import { enforceRateLimit } from "./rate-limit";
import { generateOpaqueToken, hashIp, sha256Hex } from "./tokens";

export type AdminSessionMeta = { ip?: string | null; userAgent?: string | null };

const normalizeEmail = (email: string) => email.trim().toLowerCase();

async function loadAdminPermissions(roleId: number, db: FazccoDb): Promise<AdminPermission[]> {
  const rows = await db.select({ permission: rolePermissions.permission }).from(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  return rows.map((r) => r.permission as AdminPermission);
}

export async function createAdminSession(
  adminUserId: number,
  meta: AdminSessionMeta = {},
  db: FazccoDb = getDb(),
  ttlHours = getServerEnv().ADMIN_SESSION_TTL_HOURS,
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await db.insert(adminSessions).values({
    tokenHash,
    adminUserId,
    expiresAt,
    ipHash: hashIp(meta.ip),
    userAgent: meta.userAgent?.slice(0, 255) ?? null,
  });

  return { rawToken, expiresAt };
}

/**
 * Authenticates an admin user strictly against `admin_users` / `admin_sessions`.
 * Completely separate from customer auth; never creates or trusts default credentials.
 */
export async function loginAdmin(
  input: { email: string; password: string },
  meta: AdminSessionMeta = {},
  db: FazccoDb = getDb(),
): Promise<{ admin: AuthenticatedAdmin; session: { rawToken: string; expiresAt: Date } }> {
  const email = normalizeEmail(input.email);
  await enforceRateLimit({ scope: "admin_login_ip", identifier: meta.ip ?? email, maxRequests: 10, windowMs: 15 * 60_000, db });
  await enforceRateLimit({ scope: "admin_login_email", identifier: email, maxRequests: 5, windowMs: 15 * 60_000, db });

  const rows = await db
    .select({
      id: adminUsers.id,
      publicId: adminUsers.publicId,
      email: adminUsers.email,
      name: adminUsers.name,
      passwordHash: adminUsers.passwordHash,
      isActive: adminUsers.isActive,
      roleId: roles.id,
      roleSlug: roles.slug,
    })
    .from(adminUsers)
    .innerJoin(roles, eq(adminUsers.roleId, roles.id))
    .where(eq(adminUsers.email, email))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) {
    await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
    throw new AuthenticationError("Invalid email or password.");
  }

  const valid = await verifyPassword(input.password, row.passwordHash);
  if (!valid) {
    throw new AuthenticationError("Invalid email or password.");
  }

  const [permissions, session] = await Promise.all([
    loadAdminPermissions(row.roleId, db),
    createAdminSession(row.id, meta, db),
  ]);

  await db.update(adminUsers).set({ lastLoginAt: new Date() }).where(eq(adminUsers.id, row.id));

  return {
    admin: {
      id: row.id,
      publicId: row.publicId,
      email: row.email,
      name: row.name,
      roleId: row.roleId,
      roleSlug: row.roleSlug,
      permissions,
    },
    session,
  };
}

export async function getAdminFromSessionToken(rawToken: string | null | undefined, db: FazccoDb = getDb()): Promise<AuthenticatedAdmin | null> {
  if (!rawToken?.trim()) return null;
  const tokenHash = sha256Hex(rawToken.trim());
  const now = new Date();

  const rows = await db
    .select({
      id: adminUsers.id,
      publicId: adminUsers.publicId,
      email: adminUsers.email,
      name: adminUsers.name,
      isActive: adminUsers.isActive,
      roleId: roles.id,
      roleSlug: roles.slug,
    })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminSessions.adminUserId, adminUsers.id))
    .innerJoin(roles, eq(adminUsers.roleId, roles.id))
    .where(and(eq(adminSessions.tokenHash, tokenHash), isNull(adminSessions.revokedAt), gt(adminSessions.expiresAt, now)))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) return null;

  const permissions = await loadAdminPermissions(row.roleId, db);
  return {
    id: row.id,
    publicId: row.publicId,
    email: row.email,
    name: row.name,
    roleId: row.roleId,
    roleSlug: row.roleSlug,
    permissions,
  };
}

export async function getCurrentAdmin(db: FazccoDb = getDb()): Promise<AuthenticatedAdmin | null> {
  const token = await getAdminSessionCookie();
  return getAdminFromSessionToken(token, db);
}

export async function requireAdmin(db: FazccoDb = getDb()): Promise<AuthenticatedAdmin> {
  const admin = await getCurrentAdmin(db);
  if (!admin) throw new AuthenticationError("Admin authentication required.");
  return admin;
}

/** Server-side RBAC guard for every protected admin route/action. */
export async function requireAdminPermission(permission: AdminPermission, db: FazccoDb = getDb()): Promise<AuthenticatedAdmin> {
  const admin = await requireAdmin(db);
  assertAdminPermission(admin, permission);
  return admin;
}

export async function revokeAdminSession(rawToken: string | null | undefined, db: FazccoDb = getDb()): Promise<void> {
  if (!rawToken?.trim()) return;
  const tokenHash = sha256Hex(rawToken.trim());
  await db.update(adminSessions).set({ revokedAt: new Date() }).where(and(eq(adminSessions.tokenHash, tokenHash), isNull(adminSessions.revokedAt)));
}

export async function revokeAllAdminSessions(adminUserId: number, db: FazccoDb = getDb()): Promise<void> {
  await db.update(adminSessions).set({ revokedAt: new Date() }).where(and(eq(adminSessions.adminUserId, adminUserId), isNull(adminSessions.revokedAt)));
}
