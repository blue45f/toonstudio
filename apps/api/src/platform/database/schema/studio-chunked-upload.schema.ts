import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

import { users } from "./auth.schema";

/**
 * 대용량 업로드 이어 올리기 세션.
 *
 * 청크 바이트는 이 테이블에 두지 않는다. 각 청크는 private object storage에
 * 콘텐츠 주소 지정 derived 객체(`sha256/<앞 2자리>/<해시>`)로 저장되고,
 * 이 테이블은 세션 상태와 받은 청크 목록(해시 포함)만 기록한다.
 * 최종 조립은 청크를 순서대로 읽어 sha256을 계산한 뒤 source 객체로 등록한다.
 *
 * 1차 상한은 512MiB(64청크)이다. 조립이 전체 바이트를 메모리에 적재하므로
 * 저장소 상한 5GB까지의 스트리밍 조립은 S3 multipart 포트 확장이 필요하며 후속 작업이다.
 */
export const studioUploadSessions = pgTable(
  "studio_upload_session",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("ownerUserId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: text("organizationId"),
    fileName: text("fileName").notNull(),
    contentType: text("contentType").notNull(),
    totalBytes: bigint("totalBytes", { mode: "number" }).notNull(),
    chunkSizeBytes: integer("chunkSizeBytes").notNull(),
    totalChunks: integer("totalChunks").notNull(),
    expectedSha256: text("expectedSha256"),
    state: text("state").notNull().default("uploading"),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expiresAt", { mode: "date", withTimezone: true }).notNull(),
  },
  (table) => [
    index("idx_studio_upload_session_owner_state").on(
      table.ownerUserId,
      table.state,
      table.updatedAt,
    ),
    index("idx_studio_upload_session_expiry").on(table.state, table.expiresAt),
    check(
      "studio_upload_session_total_bytes_check",
      sql`${table.totalBytes} between 1 and 536870912`,
    ),
    check(
      "studio_upload_session_chunk_size_check",
      sql`${table.chunkSizeBytes} = 8388608`,
    ),
    check(
      "studio_upload_session_total_chunks_check",
      sql`${table.totalChunks} between 1 and 64`,
    ),
    check(
      "studio_upload_session_state_check",
      sql`${table.state} in ('uploading', 'completed', 'aborted', 'expired')`,
    ),
    check(
      "studio_upload_session_digest_check",
      sql`${table.expectedSha256} is null or ${table.expectedSha256} ~ '^sha256:[a-f0-9]{64}$'`,
    ),
    check(
      "studio_upload_session_content_type_check",
      sql`length(${table.contentType}) between 3 and 160
        and ${table.contentType} ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'`,
    ),
    check(
      "studio_upload_session_file_name_check",
      sql`length(${table.fileName}) between 1 and 255 and ${table.fileName} !~ '[[:cntrl:]]'`,
    ),
    check(
      "studio_upload_session_expiry_check",
      sql`${table.expiresAt} > ${table.createdAt} and ${table.updatedAt} >= ${table.createdAt}`,
    ),
  ],
);

export const studioUploadSessionChunks = pgTable(
  "studio_upload_session_chunk",
  {
    sessionId: text("sessionId")
      .notNull()
      .references(() => studioUploadSessions.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunkIndex").notNull(),
    byteLength: integer("byteLength").notNull(),
    sha256: text("sha256").notNull(),
    // 청크 객체가 저장된 제공자. 재개·조립·정리 시 located 참조를 다시 만들 때 필요하다.
    providerId: text("providerId").notNull(),
    receivedAt: timestamp("receivedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "studio_upload_session_chunk_pkey",
      columns: [table.sessionId, table.chunkIndex],
    }),
    check(
      "studio_upload_session_chunk_index_check",
      sql`${table.chunkIndex} between 0 and 63`,
    ),
    check(
      "studio_upload_session_chunk_length_check",
      sql`${table.byteLength} between 1 and 8388608`,
    ),
    check(
      "studio_upload_session_chunk_hash_check",
      sql`${table.sha256} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      "studio_upload_session_chunk_provider_check",
      sql`${table.providerId} in ('supabase', 'cloudflare-r2', 'backblaze-b2')`,
    ),
  ],
);

export type StudioUploadSessionState =
  | "uploading"
  | "completed"
  | "aborted"
  | "expired";
