import { boolean, char, index, mysqlTable, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, fkId, pk, publicId, updatedAt, utcDatetime } from "./common";

export const users = mysqlTable(
  "users",
  {
    id: pk(),
    publicId: publicId(),
    email: varchar("email", { length: 255 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    emailVerifiedAt: utcDatetime("email_verified_at"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_users_email").on(t.email), index("idx_users_created_at").on(t.createdAt)],
);

export const addresses = mysqlTable(
  "addresses",
  {
    id: pk(),
    publicId: publicId(),
    userId: fkId("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 64 }),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    line1: varchar("line1", { length: 255 }).notNull(),
    line2: varchar("line2", { length: 255 }),
    city: varchar("city", { length: 100 }).notNull(),
    district: varchar("district", { length: 100 }).notNull(),
    stateCode: char("state_code", { length: 2 }).notNull(),
    pincode: varchar("pincode", { length: 10 }).notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_addresses_user_id").on(t.userId)],
);

export const roles = mysqlTable(
  "roles",
  {
    id: pk(),
    slug: varchar("slug", { length: 64 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    description: varchar("description", { length: 255 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_roles_slug").on(t.slug)],
);

export const rolePermissions = mysqlTable(
  "role_permissions",
  {
    id: pk(),
    roleId: fkId("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permission: varchar("permission", { length: 64 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("uq_role_permissions_role_perm").on(t.roleId, t.permission)],
);

export const adminUsers = mysqlTable(
  "admin_users",
  {
    id: pk(),
    publicId: publicId(),
    email: varchar("email", { length: 255 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    roleId: fkId("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: utcDatetime("last_login_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("uq_admin_users_email").on(t.email), index("idx_admin_users_role_id").on(t.roleId)],
);

/** Separate from admin_sessions so customer and admin auth domains never share session state. */
export const customerSessions = mysqlTable(
  "customer_sessions",
  {
    id: pk(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    userId: fkId("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: utcDatetime("expires_at").notNull(),
    revokedAt: utcDatetime("revoked_at"),
    ipHash: char("ip_hash", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_customer_sessions_token_hash").on(t.tokenHash),
    index("idx_customer_sessions_user_expires").on(t.userId, t.expiresAt),
  ],
);

export const adminSessions = mysqlTable(
  "admin_sessions",
  {
    id: pk(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    adminUserId: fkId("admin_user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    expiresAt: utcDatetime("expires_at").notNull(),
    revokedAt: utcDatetime("revoked_at"),
    ipHash: char("ip_hash", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_admin_sessions_token_hash").on(t.tokenHash),
    index("idx_admin_sessions_admin_expires").on(t.adminUserId, t.expiresAt),
  ],
);

export const passwordResets = mysqlTable(
  "password_resets",
  {
    id: pk(),
    userId: fkId("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    expiresAt: utcDatetime("expires_at").notNull(),
    usedAt: utcDatetime("used_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_password_resets_token_hash").on(t.tokenHash),
    index("idx_password_resets_user_id").on(t.userId),
  ],
);

export const emailVerifications = mysqlTable(
  "email_verifications",
  {
    id: pk(),
    userId: fkId("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    expiresAt: utcDatetime("expires_at").notNull(),
    usedAt: utcDatetime("used_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uq_email_verifications_token_hash").on(t.tokenHash),
    index("idx_email_verifications_user_id").on(t.userId),
  ],
);
