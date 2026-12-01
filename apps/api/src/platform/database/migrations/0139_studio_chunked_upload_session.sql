-- 대용량 업로드 이어 올리기 세션 + 청크 기록.
-- 청크 바이트는 DB에 두지 않고 private object storage에 콘텐츠 주소 지정 derived 객체로
-- 저장한다(8MiB 단위, uploadImmutable). 이 테이블은 세션 상태와 받은 청크 목록만 기록한다.
-- 최종 조립은 청크를 순서대로 읽어 sha256을 계산한 뒤 source 객체로 등록한다.
-- 조립이 전체 바이트를 메모리에 적재하므로 1차 상한은 512MiB(64청크)이다.
-- 저장소 상한 5GB까지의 스트리밍 조립은 S3 multipart 포트 확장이 필요하며 후속 작업이다.
-- 추가형만: 신규 테이블 2개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "studio_upload_session_chunk";
--   DROP TABLE IF EXISTS "studio_upload_session";

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "studio_upload_session" (
  "id" text PRIMARY KEY,
  "ownerUserId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "organizationId" text,
  "fileName" text NOT NULL,
  "contentType" text NOT NULL,
  "totalBytes" bigint NOT NULL,
  "chunkSizeBytes" integer NOT NULL,
  "totalChunks" integer NOT NULL,
  "expectedSha256" text,
  "state" text NOT NULL DEFAULT 'uploading',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "expiresAt" timestamptz NOT NULL,
  CONSTRAINT "studio_upload_session_total_bytes_check"
    CHECK ("totalBytes" between 1 and 536870912),
  CONSTRAINT "studio_upload_session_chunk_size_check"
    CHECK ("chunkSizeBytes" = 8388608),
  CONSTRAINT "studio_upload_session_total_chunks_check"
    CHECK ("totalChunks" between 1 and 64),
  CONSTRAINT "studio_upload_session_state_check"
    CHECK ("state" in ('uploading', 'completed', 'aborted', 'expired')),
  CONSTRAINT "studio_upload_session_digest_check"
    CHECK ("expectedSha256" is null or "expectedSha256" ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT "studio_upload_session_content_type_check"
    CHECK (length("contentType") between 3 and 160
      and "contentType" ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'),
  CONSTRAINT "studio_upload_session_file_name_check"
    CHECK (length("fileName") between 1 and 255 and "fileName" !~ '[[:cntrl:]]'),
  CONSTRAINT "studio_upload_session_expiry_check"
    CHECK ("expiresAt" > "createdAt" and "updatedAt" >= "createdAt")
);

CREATE TABLE IF NOT EXISTS "studio_upload_session_chunk" (
  "sessionId" text NOT NULL REFERENCES "studio_upload_session"("id") ON DELETE CASCADE,
  "chunkIndex" integer NOT NULL,
  "byteLength" integer NOT NULL,
  "sha256" text NOT NULL,
  "providerId" text NOT NULL,
  "receivedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("sessionId", "chunkIndex"),
  CONSTRAINT "studio_upload_session_chunk_index_check"
    CHECK ("chunkIndex" between 0 and 63),
  CONSTRAINT "studio_upload_session_chunk_length_check"
    CHECK ("byteLength" between 1 and 8388608),
  CONSTRAINT "studio_upload_session_chunk_hash_check"
    CHECK ("sha256" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "studio_upload_session_chunk_provider_check"
    CHECK ("providerId" in ('supabase', 'cloudflare-r2', 'backblaze-b2'))
);

CREATE INDEX IF NOT EXISTS "idx_studio_upload_session_owner_state"
  ON "studio_upload_session" ("ownerUserId", "state", "updatedAt");

CREATE INDEX IF NOT EXISTS "idx_studio_upload_session_expiry"
  ON "studio_upload_session" ("state", "expiresAt");

COMMIT;
