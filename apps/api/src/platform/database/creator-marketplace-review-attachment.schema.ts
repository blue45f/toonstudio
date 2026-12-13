import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

import { users } from "./schema/auth.schema";
import { reviews } from "./schema/catalog.schema";

export const MARKETPLACE_REVIEW_ATTACHMENT_STATES = ["reserved", "uploading", "ready", "deleting", "deleted"] as const;
export type MarketplaceReviewAttachmentState = (typeof MARKETPLACE_REVIEW_ATTACHMENT_STATES)[number];
const date = (name: string) => timestamp(name, { mode: "date", precision: 3, withTimezone: true });

/** FK 삭제 후에도 객체 정리 주소를 보존한다. Work/source 객체 원장과 합치거나 CASCADE로 없애지 않는다. */
export const creatorMarketplaceReviewAttachments = pgTable("creator_marketplace_review_attachment", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  ownerId: text("ownerId").references(() => users.id, { onDelete: "set null" }),
  operationId: text("operationId").notNull(),
  titleId: text("titleId").notNull(),
  resourceId: text("resourceId").notNull(),
  reviewId: text("reviewId").references(() => reviews.id, { onDelete: "set null" }),
  // 커서는 FK 삭제 후에도 이 불변 경계 키를 이용한다. 공개 응답에는 포함하지 않는다.
  reviewKey: text("reviewKey"),
  position: integer("position").notNull().default(0),
  state: text("state").$type<MarketplaceReviewAttachmentState>().notNull().default("reserved"),
  providerId: text("providerId"),
  bucket: text("bucket"),
  objectPath: text("objectPath"),
  digest: text("digest"),
  contentType: text("contentType"),
  byteLength: integer("byteLength"),
  width: integer("width"),
  height: integer("height"),
  leaseToken: text("leaseToken"),
  leaseExpiresAt: date("leaseExpiresAt"),
  expiresAt: date("expiresAt").notNull(),
  cleanupAt: date("cleanupAt").notNull(),
  createdAt: date("createdAt").notNull().defaultNow(),
  updatedAt: date("updatedAt").notNull().defaultNow(),
  deletedAt: date("deletedAt"),
}, (table) => [
  unique("creator_marketplace_review_attachment_owner_operation_unique").on(table.ownerId, table.operationId),
  index("idx_market_review_attachment_owner_created").on(table.ownerId, table.createdAt),
  index("idx_market_review_attachment_review_position").on(table.reviewId, table.state, table.position),
  index("idx_market_review_attachment_cleanup").on(table.cleanupAt, table.id),
  check("market_review_attachment_state_check", sql`${table.state} in ('reserved','uploading','ready','deleting','deleted')`),
  check("market_review_attachment_scope_check", sql`char_length(${table.titleId}) between 1 and 400 and char_length(${table.resourceId}) = 36`),
  check("market_review_attachment_position_check", sql`${table.position} between 0 and 4`),
  check("market_review_attachment_bound_check", sql`${table.reviewId} is null or (${table.state} = 'ready' and ${table.reviewKey} is not null and ${table.reviewKey} = ${table.reviewId})`),
  check("market_review_attachment_object_check", sql`
    (${table.digest} is null and ${table.providerId} is null and ${table.bucket} is null
      and ${table.objectPath} is null and ${table.contentType} is null and ${table.byteLength} is null
      and ${table.width} is null and ${table.height} is null and ${table.state} <> 'ready')
    or
    (num_nonnulls(${table.providerId}, ${table.bucket}, ${table.objectPath}, ${table.digest}, ${table.contentType}, ${table.byteLength}, ${table.width}, ${table.height}) = 8 and ${table.providerId} = 'cloudflare-r2' and ${table.bucket} ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'
      and ${table.digest} ~ '^[a-f0-9]{64}$'
      and ${table.objectPath} = 'market-review-images/' || ${table.id} || '/' || ${table.digest} || '.png'
      and ${table.contentType} = 'image/png' and ${table.byteLength} between 1 and 4194304
      and ${table.width} between 1 and 1600 and ${table.height} between 1 and 1600)
  `),
]).enableRLS();

export type MarketplaceReviewAttachmentRow = typeof creatorMarketplaceReviewAttachments.$inferSelect;
