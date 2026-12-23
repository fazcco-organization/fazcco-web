import { sql } from "drizzle-orm";
import { bigint, char, datetime, int } from "drizzle-orm/mysql-core";

export const pk = () => bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey();

export const fkId = (name: string) => bigint(name, { mode: "number", unsigned: true });

export const publicId = () => char("public_id", { length: 26 }).notNull().unique();

export const paise = (name: string) => int(name, { unsigned: true });

export const utcDatetime = (name: string) => datetime(name, { mode: "date", fsp: 3 });

export const createdAt = () =>
  utcDatetime("created_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`);

export const updatedAt = () =>
  utcDatetime("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .$onUpdate(() => new Date());
