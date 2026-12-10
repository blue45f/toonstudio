-- 영상·문서 전용 비공개 객체 원장. 글 삭제 후에도 정리 주소와 결합 이력을 남긴다.
CREATE TABLE IF NOT EXISTS public.community_post_attachment (
  "id" text PRIMARY KEY,
  "ownerId" text REFERENCES public."user"("id") ON DELETE SET NULL,
  "operationId" text NOT NULL,
  "cafeId" text REFERENCES public.community_cafe("id") ON DELETE SET NULL,
  "cafeKey" text NOT NULL,
  "targetSlug" text NOT NULL,
  "postId" text REFERENCES public.fan_post("id") ON DELETE SET NULL,
  "postKey" text,
  "position" integer NOT NULL DEFAULT 0,
  "state" text NOT NULL DEFAULT 'reserved',
  "fileName" text NOT NULL,
  "contentType" text NOT NULL,
  "byteLength" integer NOT NULL,
  "providerId" text,
  "bucket" text,
  "objectPath" text,
  "digest" text,
  "leaseToken" text,
  "leaseExpiresAt" timestamptz(3),
  "expiresAt" timestamptz(3) NOT NULL,
  "cleanupAt" timestamptz(3) NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "deletedAt" timestamptz(3),
  CONSTRAINT community_attachment_owner_operation_unique UNIQUE ("ownerId", "operationId"),
  CONSTRAINT community_attachment_state_check CHECK ("state" IN ('reserved','uploading','ready','deleting','deleted')),
  CONSTRAINT community_attachment_position_check CHECK ("position" BETWEEN 0 AND 2),
  CONSTRAINT community_attachment_scope_check CHECK (char_length("cafeKey") = 36 AND char_length("targetSlug") BETWEEN 1 AND 160),
  CONSTRAINT community_attachment_name_check CHECK (char_length("fileName") BETWEEN 1 AND 120),
  CONSTRAINT community_attachment_file_check CHECK (
    ("contentType" IN ('video/mp4','video/webm') AND "byteLength" BETWEEN 1 AND 16777216)
    OR ("contentType" = 'application/pdf' AND "byteLength" BETWEEN 1 AND 4194304)
    OR ("contentType" IN ('text/plain','text/markdown') AND "byteLength" BETWEEN 1 AND 1048576)
  ),
  CONSTRAINT community_attachment_bound_check CHECK ("postId" IS NULL OR ("state" = 'ready' AND "postKey" IS NOT NULL AND "postKey" = "postId")),
  CONSTRAINT community_attachment_object_check CHECK (
    (num_nonnulls("providerId", "bucket", "objectPath", "digest") = 0 AND "state" <> 'ready')
    OR (num_nonnulls("providerId", "bucket", "objectPath", "digest") = 4
      AND "providerId" = 'cloudflare-r2' AND "bucket" ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'
      AND "digest" ~ '^[a-f0-9]{64}$'
      AND "objectPath" = 'community-attachments/' || "id" || '/' || "digest")
  )
);
CREATE INDEX IF NOT EXISTS idx_community_attachment_owner_created
  ON public.community_post_attachment ("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS idx_community_attachment_post_position
  ON public.community_post_attachment ("postId", "state", "position");
CREATE INDEX IF NOT EXISTS idx_community_attachment_cleanup
  ON public.community_post_attachment ("cleanupAt", "id");
ALTER TABLE public.community_post_attachment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.community_post_attachment FROM PUBLIC;
DO $community_attachment_acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.community_post_attachment FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.community_post_attachment FROM authenticated;
  END IF;
END
$community_attachment_acl$;
