-- 작품 휴지통: creator_work 소프트 삭제 컬럼.
-- 1차 범위는 본인 소유 작품의 서버 휴지통이다. 삭제된 작품은 일반 목록·공개 보드·검색에서
-- 제외되고, 휴지통에서 30일 뒤 자동 완전 삭제된다(복원 가능 기간).
-- 추가형만: deletedAt/deletedBy 추가 + 휴지통 목록 인덱스. 기존 행·기본값 변경 없음.
-- 롤백: DROP INDEX IF EXISTS "idx_creator_work_trash";
--   ALTER TABLE "creator_work" DROP COLUMN IF EXISTS "deletedBy";
--   ALTER TABLE "creator_work" DROP COLUMN IF EXISTS "deletedAt";

BEGIN;

SET LOCAL search_path = public, pg_catalog;

ALTER TABLE "creator_work"
  ADD COLUMN IF NOT EXISTS "deletedAt" timestamptz;

ALTER TABLE "creator_work"
  ADD COLUMN IF NOT EXISTS "deletedBy" text REFERENCES "user"("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "idx_creator_work_trash"
  ON "creator_work" ("deletedAt", "updatedAt");

COMMIT;
