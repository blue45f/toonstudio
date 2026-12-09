-- 후기 전용 사진 원장. 계정/후기 삭제 후에도 물리 객체 정리에 필요한 주소는 남긴다.
-- 기존 source/derived/export 객체 정본과 Work GC에는 연결하지 않는다.
CREATE TABLE IF NOT EXISTS public.creator_marketplace_review_attachment (
  "id" text PRIMARY KEY,
  "ownerId" text REFERENCES public."user"("id") ON DELETE SET NULL,
  "operationId" text NOT NULL,
  "titleId" text NOT NULL,
  "resourceId" text NOT NULL,
  "reviewId" text REFERENCES public.review("id") ON DELETE SET NULL,
  "reviewKey" text,
  "position" integer NOT NULL DEFAULT 0,
  "state" text NOT NULL DEFAULT 'reserved',
  "providerId" text,
  "bucket" text,
  "objectPath" text,
  "digest" text,
  "contentType" text,
  "byteLength" integer,
  "width" integer,
  "height" integer,
  "leaseToken" text,
  "leaseExpiresAt" timestamptz(3),
  "expiresAt" timestamptz(3) NOT NULL,
  "cleanupAt" timestamptz(3) NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "deletedAt" timestamptz(3),
  CONSTRAINT creator_marketplace_review_attachment_owner_operation_unique UNIQUE ("ownerId", "operationId"),
  CONSTRAINT market_review_attachment_state_check CHECK ("state" IN ('reserved','uploading','ready','deleting','deleted')),
  CONSTRAINT market_review_attachment_scope_check CHECK (char_length("titleId") BETWEEN 1 AND 400 AND char_length("resourceId") = 36),
  CONSTRAINT market_review_attachment_position_check CHECK ("position" BETWEEN 0 AND 4),
  CONSTRAINT market_review_attachment_bound_check CHECK ("reviewId" IS NULL OR ("state" = 'ready' AND "reviewKey" IS NOT NULL AND "reviewKey" = "reviewId")),
  CONSTRAINT market_review_attachment_object_check CHECK (
    ("digest" IS NULL AND "providerId" IS NULL AND "bucket" IS NULL AND "objectPath" IS NULL
      AND "contentType" IS NULL AND "byteLength" IS NULL AND "width" IS NULL AND "height" IS NULL AND "state" <> 'ready')
    OR
    (num_nonnulls("providerId", "bucket", "objectPath", "digest", "contentType", "byteLength", "width", "height") = 8 AND "providerId" = 'cloudflare-r2' AND "bucket" ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'
      AND "digest" ~ '^[a-f0-9]{64}$'
      AND "objectPath" = 'market-review-images/' || "id" || '/' || "digest" || '.png'
      AND "contentType" = 'image/png' AND "byteLength" BETWEEN 1 AND 4194304
      AND "width" BETWEEN 1 AND 1600 AND "height" BETWEEN 1 AND 1600)
  )
);
CREATE INDEX IF NOT EXISTS idx_market_review_attachment_owner_created
  ON public.creator_marketplace_review_attachment ("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS idx_market_review_attachment_review_position
  ON public.creator_marketplace_review_attachment ("reviewId", "state", "position");
CREATE INDEX IF NOT EXISTS idx_market_review_attachment_cleanup
  ON public.creator_marketplace_review_attachment ("cleanupAt", "id");

-- 공개 경로는 API가 후기 공개 여부/상품 범위/계정 권한을 검사한 뒤에만 사용한다.
ALTER TABLE public.creator_marketplace_review_attachment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.creator_marketplace_review_attachment FROM PUBLIC;
DO $review_attachment_acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.creator_marketplace_review_attachment FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.creator_marketplace_review_attachment FROM authenticated;
  END IF;
END
$review_attachment_acl$;
