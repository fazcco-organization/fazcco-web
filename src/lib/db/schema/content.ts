import {
  boolean,
  index,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { createdAt, fkId, pk, publicId, updatedAt, utcDatetime } from "./common";
import { adminUsers } from "./identity";

export const CMS_PAGE_KIND_VALUES = ["editorial", "legal", "guide"] as const;

export const cmsPages = mysqlTable(
  "cms_pages",
  {
    id: pk(),
    publicId: publicId(),
    slug: varchar("slug", { length: 120 }).notNull(),
    kind: mysqlEnum("kind", CMS_PAGE_KIND_VALUES).notNull().default("editorial"),
    eyebrow: varchar("eyebrow", { length: 120 }),
    title: varchar("title", { length: 180 }).notNull(),
    intro: text("intro"),
    sectionsJson: text("sections_json").notNull(),
    seoTitle: varchar("seo_title", { length: 160 }),
    seoDescription: varchar("seo_description", { length: 320 }),
    isPublished: boolean("is_published").notNull().default(false),
    publishedAt: utcDatetime("published_at"),
    isSystem: boolean("is_system").notNull().default(false),
    createdByAdminId: fkId("created_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    updatedByAdminId: fkId("updated_by_admin_id").references(() => adminUsers.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_cms_pages_slug").on(t.slug),
    index("idx_cms_pages_published_slug").on(t.isPublished, t.slug),
    index("idx_cms_pages_kind").on(t.kind),
  ],
);
