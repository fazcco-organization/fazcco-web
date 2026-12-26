import { and, desc, eq, ne } from "drizzle-orm";
import type { AuthenticatedCustomer } from "@/lib/auth/customer-auth";
import { getDb, withTransaction, type FazccoDb } from "@/lib/db";
import { addresses, users } from "@/lib/db/schema";
import { NotFoundError } from "@/lib/errors";
import { ulid } from "@/lib/ulid";

export type CustomerAddressDto = {
  publicId: string;
  label: string | null;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  district: string;
  stateCode: string;
  pincode: string;
  isDefault: boolean;
};

export type CustomerAddressInput = {
  label?: string;
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  district: string;
  stateCode: string;
  pincode: string;
  isDefault?: boolean;
};

function toAddressDto(row: typeof addresses.$inferSelect): CustomerAddressDto {
  return {
    publicId: row.publicId,
    label: row.label,
    fullName: row.fullName,
    phone: row.phone,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    district: row.district,
    stateCode: row.stateCode,
    pincode: row.pincode,
    isDefault: row.isDefault,
  };
}

/** Updates the authenticated customer's own name and phone without touching email or credentials. */
export async function updateCustomerProfile(
  userId: number,
  input: { name: string; phone?: string },
  db: FazccoDb = getDb(),
): Promise<AuthenticatedCustomer> {
  const now = new Date();
  const name = input.name.trim();
  const phone = input.phone?.trim() || null;

  await db.update(users).set({ name, phone, updatedAt: now }).where(eq(users.id, userId));

  const rows = await db
    .select({
      id: users.id,
      publicId: users.publicId,
      email: users.email,
      name: users.name,
      phone: users.phone,
      emailVerifiedAt: users.emailVerifiedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const user = rows[0];
  if (!user) throw new NotFoundError("Customer account not found.");
  return user;
}

/** Lists saved addresses belonging strictly to `userId`, default first. */
export async function listCustomerAddresses(userId: number, db: FazccoDb = getDb()): Promise<CustomerAddressDto[]> {
  const rows = await db
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.updatedAt));
  return rows.map(toAddressDto);
}

/** Creates a saved address for `userId`, promoting to default if requested or if it is the first address. */
export async function createCustomerAddress(
  userId: number,
  input: CustomerAddressInput,
  db: FazccoDb = getDb(),
): Promise<CustomerAddressDto> {
  const publicId = ulid();

  const created = await withTransaction(async (tx) => {
    const existing = await tx.select({ id: addresses.id }).from(addresses).where(eq(addresses.userId, userId)).limit(1);
    const shouldBeDefault = Boolean(input.isDefault) || existing.length === 0;

    if (shouldBeDefault) {
      await tx.update(addresses).set({ isDefault: false, updatedAt: new Date() }).where(eq(addresses.userId, userId));
    }

    const inserted = await tx
      .insert(addresses)
      .values({
        publicId,
        userId,
        label: input.label?.trim() || null,
        fullName: input.fullName.trim(),
        phone: input.phone.trim(),
        line1: input.line1.trim(),
        line2: input.line2?.trim() || null,
        city: input.city.trim(),
        district: input.district.trim(),
        stateCode: input.stateCode.trim().toUpperCase(),
        pincode: input.pincode.trim(),
        isDefault: shouldBeDefault,
      })
      .$returningId();

    const rows = await tx.select().from(addresses).where(eq(addresses.id, inserted[0]!.id)).limit(1);
    return rows[0]!;
  }, db);

  return toAddressDto(created);
}

/** Updates an address only if owned by `userId`. */
export async function updateCustomerAddress(
  userId: number,
  addressPublicId: string,
  input: CustomerAddressInput,
  db: FazccoDb = getDb(),
): Promise<CustomerAddressDto> {
  const updated = await withTransaction(async (tx) => {
    const rows = await tx
      .select()
      .from(addresses)
      .where(and(eq(addresses.publicId, addressPublicId), eq(addresses.userId, userId)))
      .limit(1);
    const current = rows[0];
    if (!current) {
      throw new NotFoundError("Address not found.");
    }

    const nextDefault = input.isDefault !== undefined ? input.isDefault : current.isDefault;
    if (nextDefault) {
      await tx
        .update(addresses)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(and(eq(addresses.userId, userId), ne(addresses.id, current.id)));
    }

    await tx
      .update(addresses)
      .set({
        label: input.label?.trim() || null,
        fullName: input.fullName.trim(),
        phone: input.phone.trim(),
        line1: input.line1.trim(),
        line2: input.line2?.trim() || null,
        city: input.city.trim(),
        district: input.district.trim(),
        stateCode: input.stateCode.trim().toUpperCase(),
        pincode: input.pincode.trim(),
        isDefault: nextDefault,
        updatedAt: new Date(),
      })
      .where(and(eq(addresses.id, current.id), eq(addresses.userId, userId)));

    const refreshed = await tx.select().from(addresses).where(eq(addresses.id, current.id)).limit(1);
    return refreshed[0]!;
  }, db);

  return toAddressDto(updated);
}

/** Deletes an address only if owned by `userId`. Promotes another address to default if needed. */
export async function deleteCustomerAddress(userId: number, addressPublicId: string, db: FazccoDb = getDb()): Promise<void> {
  await withTransaction(async (tx) => {
    const rows = await tx
      .select()
      .from(addresses)
      .where(and(eq(addresses.publicId, addressPublicId), eq(addresses.userId, userId)))
      .limit(1);
    const current = rows[0];
    if (!current) {
      throw new NotFoundError("Address not found.");
    }

    await tx.delete(addresses).where(and(eq(addresses.id, current.id), eq(addresses.userId, userId)));

    if (current.isDefault) {
      const nextRows = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(eq(addresses.userId, userId))
        .orderBy(desc(addresses.updatedAt))
        .limit(1);
      if (nextRows[0]) {
        await tx.update(addresses).set({ isDefault: true, updatedAt: new Date() }).where(eq(addresses.id, nextRows[0].id));
      }
    }
  }, db);
}
