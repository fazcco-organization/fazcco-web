import { eq } from "drizzle-orm";
import { z } from "zod";
import { hashPassword } from "../../src/lib/auth/password";
import { isDuplicateKeyError, runWithTransaction, type FazccoDb } from "../../src/lib/db/tx";
import { adminUsers, auditLogs, roles } from "../../src/lib/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "../../src/lib/errors";
import { ulid } from "../../src/lib/ulid";
import { emailSchema, passwordSchema } from "../../src/lib/validation/schemas";

export const createAdminInputSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export type CreateAdminInput = z.infer<typeof createAdminInputSchema>;

export type CreatedAdminSummary = {
  publicId: string;
  name: string;
  email: string;
  roleSlug: "super_admin";
};

/**
 * Validated, non-overwriting super_admin bootstrap core.
 * - Uses existing Zod schemas and `scrypt` password hashing.
 * - Refuses to overwrite an existing admin account.
 * - Writes an `audit_logs` event inside the same transaction (never logging passwords or hashes).
 */
export async function bootstrapSuperAdmin(rawInput: CreateAdminInput, db: FazccoDb): Promise<CreatedAdminSummary> {
  const parsed = createAdminInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid admin input.");
  }

  const { name, email, password } = parsed.data;
  const passwordHash = await hashPassword(password);
  const publicId = ulid();

  try {
    await runWithTransaction(db, async (tx) => {
      const roleRows = await tx.select().from(roles).where(eq(roles.slug, "super_admin")).limit(1);
      const superAdminRole = roleRows[0];
      if (!superAdminRole) {
        throw new NotFoundError('Role "super_admin" does not exist yet. Run `pnpm db:seed` before creating an admin.');
      }

      const existing = await tx.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
      if (existing[0]) {
        throw new ConflictError("An admin account with this email already exists. Refusing to overwrite.");
      }

      await tx.insert(adminUsers).values({
        publicId,
        email,
        name,
        passwordHash,
        roleId: superAdminRole.id,
        isActive: true,
      });

      await tx.insert(auditLogs).values({
        actorType: "system",
        actorId: "cli:create-admin",
        action: "admin.bootstrap_created",
        entityType: "admin_user",
        entityId: publicId,
        metadataJson: JSON.stringify({ roleSlug: "super_admin" }),
        ipHash: null,
      });
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictError("An admin account with this email already exists. Refusing to overwrite.");
    }
    throw err;
  }

  return { publicId, name, email, roleSlug: "super_admin" };
}
