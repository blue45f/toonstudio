-- 팀 댓글 공개 범위(내부/외부)와 대상 버전·회차·컷 고정.
-- 기존 스레드는 내부 댓글로 본다(기본값 internal). 외부 댓글만 게스트
-- 검토자(댓글·열람 역할)에게 보이며, 차단은 API 리포지토리가 강제한다.
-- 대상은 버전·회차·컷 식별자 중 하나 이상을 담은 객체이거나 NULL이다.
-- 공개 범위 변경도 활동·멱등 영수증에 남도록 허용 집합만 넓힌다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 열과 값을 보존하고 쓰기
-- 경로만 되돌린다(이전 앱은 새 열을 읽지 않는다).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

ALTER TABLE public.creator_work_team_comment_thread
  ADD COLUMN IF NOT EXISTS "visibility" text NOT NULL DEFAULT 'internal';
ALTER TABLE public.creator_work_team_comment_thread
  ADD COLUMN IF NOT EXISTS "target" jsonb;

ALTER TABLE public.creator_work_team_comment_thread
  DROP CONSTRAINT IF EXISTS "creator_work_team_comment_thread_visibility_check";
ALTER TABLE public.creator_work_team_comment_thread
  ADD CONSTRAINT "creator_work_team_comment_thread_visibility_check"
  CHECK ("visibility" IN ('internal', 'external'));

ALTER TABLE public.creator_work_team_comment_thread
  DROP CONSTRAINT IF EXISTS "creator_work_team_comment_thread_target_check";
ALTER TABLE public.creator_work_team_comment_thread
  ADD CONSTRAINT "creator_work_team_comment_thread_target_check"
  CHECK ((
    "target" IS NULL
    OR (
      jsonb_typeof("target") = 'object'
      AND "target" - ARRAY['versionId', 'episodeId', 'cutId'] = '{}'::jsonb
      AND (
        "target" ? 'versionId' OR "target" ? 'episodeId' OR "target" ? 'cutId'
      )
      AND (
        NOT ("target" ? 'versionId')
        OR (
          jsonb_typeof("target"->'versionId') = 'string'
          AND length("target"->>'versionId') BETWEEN 1 AND 120
          AND "target"->>'versionId' = btrim("target"->>'versionId')
        )
      )
      AND (
        NOT ("target" ? 'episodeId')
        OR (
          jsonb_typeof("target"->'episodeId') = 'string'
          AND length("target"->>'episodeId') BETWEEN 1 AND 120
          AND "target"->>'episodeId' = btrim("target"->>'episodeId')
        )
      )
      AND (
        NOT ("target" ? 'cutId')
        OR (
          jsonb_typeof("target"->'cutId') = 'string'
          AND length("target"->>'cutId') BETWEEN 1 AND 120
          AND "target"->>'cutId' = btrim("target"->>'cutId')
        )
      )
    )
  ) IS TRUE);

CREATE INDEX IF NOT EXISTS idx_creator_work_team_comment_thread_work_visibility
  ON public.creator_work_team_comment_thread
    ("workId", "visibility", "createdAt" DESC, "id" DESC);

ALTER TABLE public.creator_work_team_comment_activity
  DROP CONSTRAINT IF EXISTS "creator_work_team_comment_activity_action_check";
ALTER TABLE public.creator_work_team_comment_activity
  ADD CONSTRAINT "creator_work_team_comment_activity_action_check"
  CHECK ("action" IN (
    'thread_created', 'reply_added', 'resolved', 'reopened', 'reanchored',
    'visibility_changed'
  ));
ALTER TABLE public.creator_work_team_comment_activity
  DROP CONSTRAINT IF EXISTS "creator_work_team_comment_activity_message_state_check";
ALTER TABLE public.creator_work_team_comment_activity
  ADD CONSTRAINT "creator_work_team_comment_activity_message_state_check"
  CHECK ((
    ("action" IN ('thread_created', 'reply_added') AND "messageId" IS NOT NULL)
    OR (
      "action" IN ('resolved', 'reopened', 'reanchored', 'visibility_changed')
      AND "messageId" IS NULL
    )
  ));

ALTER TABLE public.creator_work_team_comment_mutation
  DROP CONSTRAINT IF EXISTS "creator_work_team_comment_mutation_operation_check";
ALTER TABLE public.creator_work_team_comment_mutation
  ADD CONSTRAINT "creator_work_team_comment_mutation_operation_check"
  CHECK ("operation" IN (
    'thread_create', 'reply_add', 'thread_reanchor', 'thread_visibility'
  ));
ALTER TABLE public.creator_work_team_comment_mutation
  DROP CONSTRAINT IF EXISTS "creator_work_team_comment_mutation_message_state_check";
ALTER TABLE public.creator_work_team_comment_mutation
  ADD CONSTRAINT "creator_work_team_comment_mutation_message_state_check"
  CHECK ((
    ("operation" IN ('thread_create', 'reply_add') AND "messageId" IS NOT NULL)
    OR (
      "operation" IN ('thread_reanchor', 'thread_visibility')
      AND "messageId" IS NULL
    )
  ));

COMMIT;
