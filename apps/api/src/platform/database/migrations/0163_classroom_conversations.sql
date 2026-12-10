-- 0163: 학생이 명시 제출한 대화 사본만 저장한다.
-- 적용 순서: 이 추가형 migration → 새 API → 새 Web.
-- 앱 롤백 시 이 테이블은 보존한다. 사용자 사본이 있으므로 자동 DROP하지 않는다.
CREATE TABLE IF NOT EXISTS public.education_conversation_share (
  "id" text PRIMARY KEY,
  "classId" text NOT NULL REFERENCES public.education_class("id") ON DELETE CASCADE,
  "studentId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
  "studentMembershipId" text NOT NULL REFERENCES public.education_class_member("id") ON DELETE CASCADE,
  -- 기존 회원 joinedAt의 마이크로초를 그대로 보존한다. timestamptz(3)으로 좁히지 않는다.
  "membershipJoinedAt" timestamptz NOT NULL,
  "requestId" text NOT NULL,
  "requestDigest" text,
  "title" text NOT NULL,
  "messages" jsonb NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "revision" integer NOT NULL DEFAULT 1,
  "consentVersion" integer NOT NULL,
  "consentedAt" timestamptz NOT NULL,
  "revokedAt" timestamptz,
  "reviewedBy" text REFERENCES public."user"("id") ON DELETE SET NULL,
  "reviewedAt" timestamptz,
  "reviewReason" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT education_conversation_status_check CHECK ("status" IN ('pending', 'approved', 'rejected', 'revoked')),
  CONSTRAINT education_conversation_revision_check CHECK ("revision" > 0),
  CONSTRAINT education_conversation_consent_check CHECK ("consentVersion" = 1),
  CONSTRAINT education_conversation_title_check CHECK (char_length("title") BETWEEN 2 AND 100),
  CONSTRAINT education_conversation_reason_check CHECK (char_length("reviewReason") <= 1000),
  CONSTRAINT education_conversation_messages_check CHECK (
    jsonb_typeof("messages") = 'array'
    AND jsonb_array_length("messages") <= 50
    AND octet_length("messages"::text) <= 200000
  ),
  CONSTRAINT education_conversation_revocation_check CHECK (
    ("status" = 'revoked' AND "revokedAt" IS NOT NULL AND "messages" = '[]'::jsonb
      AND "requestDigest" IS NULL AND "reviewReason" = '' AND "reviewedBy" IS NULL AND "reviewedAt" IS NULL)
    OR ("status" <> 'revoked' AND "revokedAt" IS NULL AND jsonb_array_length("messages") BETWEEN 1 AND 50
      AND "requestDigest" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_education_conversation_request
  ON public.education_conversation_share ("classId", "studentId", "requestId");
CREATE INDEX IF NOT EXISTS idx_education_conversation_class_created
  ON public.education_conversation_share ("classId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS idx_education_conversation_student_created
  ON public.education_conversation_share ("studentId", "createdAt", "id");

-- 공개 브라우저 DB 역할에서 직접 열람하지 못하게 한다. API 저장소 SQL이 반·역할·동의 세대를 재검증한다.
ALTER TABLE public.education_conversation_share ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.education_conversation_share FROM PUBLIC;
DO $education_conversation_acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.education_conversation_share FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.education_conversation_share FROM authenticated;
  END IF;
END
$education_conversation_acl$;
