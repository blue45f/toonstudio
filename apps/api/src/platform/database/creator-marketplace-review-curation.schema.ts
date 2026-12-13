import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

import type { CreatorMarketplaceReviewPlacement } from "@toonstudio/contracts/creator-marketplace-review-curation-contract";

import { reviews } from "./schema/catalog.schema";

const date = (name: string) => timestamp(name, { mode: "date", precision: 3, withTimezone: true });

/** 현재 위치는 후기 삭제와 함께 사라지며 당시 처리자 식별자는 계정 삭제로 바뀌지 않는다. */
export const creatorMarketplaceReviewCurations = pgTable("creator_marketplace_review_curation", {
  reviewId: text("reviewId").primaryKey().references(() => reviews.id, { onDelete: "cascade" }),
  placement: text("placement").$type<CreatorMarketplaceReviewPlacement>().notNull(),
  revision: integer("revision").notNull(),
  reason: text("reason").notNull(),
  updatedBy: text("updatedBy").notNull(),
  updatedAt: date("updatedAt").notNull().defaultNow(),
}, (table) => [
  check("market_review_curation_placement_check", sql`${table.placement} in ('featured','normal','deprioritized')`),
  check("market_review_curation_revision_check", sql`${table.revision} >= 1`),
  check("market_review_curation_reason_check", sql`char_length(${table.reason}) between 1 and 1000 and ${table.reason} !~ '^[[:space:]]*$'`),
  check("market_review_curation_actor_check", sql`char_length(${table.updatedBy}) between 1 and 200`),
]).enableRLS();

/** 계정/후기 FK를 두지 않아 삭제가 감사 이력을 소거하거나 변경하지 않는다. */
export const creatorMarketplaceReviewCurationAudits = pgTable("creator_marketplace_review_curation_audit", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  reviewId: text("reviewId").notNull(),
  titleId: text("titleId").notNull(),
  previousPlacement: text("previousPlacement").$type<CreatorMarketplaceReviewPlacement>().notNull(),
  placement: text("placement").$type<CreatorMarketplaceReviewPlacement>().notNull(),
  previousRevision: integer("previousRevision").notNull(),
  revision: integer("revision").notNull(),
  actorId: text("actorId").notNull(),
  reason: text("reason").notNull(),
  createdAt: date("createdAt").notNull().defaultNow(),
}, (table) => [
  unique("market_review_curation_audit_revision_unique").on(table.reviewId, table.revision),
  index("idx_market_review_curation_audit_actor_created").on(table.actorId, table.createdAt),
  check("market_review_curation_audit_placement_check", sql`${table.placement} in ('featured','normal','deprioritized') and ${table.previousPlacement} in ('featured','normal','deprioritized')`),
  check("market_review_curation_audit_revision_check", sql`${table.previousRevision} >= 0 and ${table.previousRevision} < 2147483647 and ${table.revision} = ${table.previousRevision} + 1`),
  check("market_review_curation_audit_initial_check", sql`${table.previousRevision} <> 0 or ${table.previousPlacement} = 'normal'`),
  check("market_review_curation_audit_scope_check", sql`char_length(${table.reviewId}) between 1 and 200 and ${table.titleId} like 'toonspectrum:market-package:%'`),
  check("market_review_curation_audit_reason_check", sql`char_length(${table.reason}) between 1 and 1000 and ${table.reason} !~ '^[[:space:]]*$'`),
  check("market_review_curation_audit_actor_check", sql`char_length(${table.actorId}) between 1 and 200`),
]).enableRLS();

export type MarketplaceReviewCurationRow = typeof creatorMarketplaceReviewCurations.$inferSelect;
