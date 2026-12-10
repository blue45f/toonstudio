import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

import { users } from "./auth.schema";
import { communityCafes, fanPosts } from "./community.schema";

export const COMMUNITY_ATTACHMENT_STATES = ["reserved", "uploading", "ready", "deleting", "deleted"] as const;
export type CommunityAttachmentState = (typeof COMMUNITY_ATTACHMENT_STATES)[number];
const date = (name: string) => timestamp(name, { mode: "date", precision: 3, withTimezone: true });

/** 글·그룹·회원 삭제 후에도 전용 객체 정리 주소와 결합 이력을 남긴다. */
export const communityPostAttachments = pgTable("community_post_attachment", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  ownerId: text("ownerId").references(() => users.id, { onDelete: "set null" }),
  operationId: text("operationId").notNull(),
  cafeId: text("cafeId").references(() => communityCafes.id, { onDelete: "set null" }),
  cafeKey: text("cafeKey").notNull(),
  targetSlug: text("targetSlug").notNull(),
  postId: text("postId").references(() => fanPosts.id, { onDelete: "set null" }),
  postKey: text("postKey"),
  position: integer("position").notNull().default(0),
  state: text("state").$type<CommunityAttachmentState>().notNull().default("reserved"),
  fileName: text("fileName").notNull(),
  contentType: text("contentType").notNull(),
  byteLength: integer("byteLength").notNull(),
  providerId: text("providerId"),
  bucket: text("bucket"),
  objectPath: text("objectPath"),
  digest: text("digest"),
  leaseToken: text("leaseToken"),
  leaseExpiresAt: date("leaseExpiresAt"),
  expiresAt: date("expiresAt").notNull(),
  cleanupAt: date("cleanupAt").notNull(),
  createdAt: date("createdAt").notNull().defaultNow(),
  updatedAt: date("updatedAt").notNull().defaultNow(),
  deletedAt: date("deletedAt"),
}, (table) => [
  unique("community_attachment_owner_operation_unique").on(table.ownerId, table.operationId),
  index("idx_community_attachment_owner_created").on(table.ownerId, table.createdAt),
  index("idx_community_attachment_post_position").on(table.postId, table.state, table.position),
  index("idx_community_attachment_cleanup").on(table.cleanupAt, table.id),
  check("community_attachment_state_check", sql`${table.state} in ('reserved','uploading','ready','deleting','deleted')`),
  check("community_attachment_position_check", sql`${table.position} between 0 and 2`),
  check("community_attachment_scope_check", sql`char_length(${table.cafeKey}) = 36 and char_length(${table.targetSlug}) between 1 and 160`),
  check("community_attachment_name_check", sql`char_length(${table.fileName}) between 1 and 120`),
  check("community_attachment_file_check", sql`
    (${table.contentType} in ('video/mp4','video/webm') and ${table.byteLength} between 1 and 16777216)
    or (${table.contentType} = 'application/pdf' and ${table.byteLength} between 1 and 4194304)
    or (${table.contentType} in ('text/plain','text/markdown') and ${table.byteLength} between 1 and 1048576)
  `),
  check("community_attachment_bound_check", sql`${table.postId} is null or (${table.state} = 'ready' and ${table.postKey} is not null and ${table.postKey} = ${table.postId})`),
  check("community_attachment_object_check", sql`
    (num_nonnulls(${table.providerId}, ${table.bucket}, ${table.objectPath}, ${table.digest}) = 0 and ${table.state} <> 'ready')
    or (num_nonnulls(${table.providerId}, ${table.bucket}, ${table.objectPath}, ${table.digest}) = 4
      and ${table.providerId} = 'cloudflare-r2' and ${table.bucket} ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'
      and ${table.digest} ~ '^[a-f0-9]{64}$'
      and ${table.objectPath} = 'community-attachments/' || ${table.id} || '/' || ${table.digest})
  `),
]);

export type CommunityAttachmentRow = typeof communityPostAttachments.$inferSelect;
