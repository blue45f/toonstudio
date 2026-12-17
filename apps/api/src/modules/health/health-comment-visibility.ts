/** 댓글 공개 범위·대상 열과 활동 제약이 적용됐는지 확인한다(마이그레이션 0169). */
export const COMMENT_VISIBILITY_READY_SQL = `EXISTS (
  SELECT 1
  FROM pg_catalog.pg_attribute AS attribute
  WHERE attribute.attrelid =
    to_regclass('public.creator_work_team_comment_thread')
    AND attribute.attname = 'visibility'
    AND attribute.attnotnull = true
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped
) AND EXISTS (
  SELECT 1
  FROM pg_catalog.pg_attribute AS attribute
  WHERE attribute.attrelid =
    to_regclass('public.creator_work_team_comment_thread')
    AND attribute.attname = 'target'
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped
) AND EXISTS (
  SELECT 1
  FROM pg_catalog.pg_constraint AS constraint_record
  WHERE constraint_record.conrelid =
    to_regclass('public.creator_work_team_comment_activity')
    AND constraint_record.conname =
      'creator_work_team_comment_activity_action_check'
    AND pg_catalog.pg_get_constraintdef(
      constraint_record.oid,
      true
    ) LIKE '%visibility_changed%'
)`;
