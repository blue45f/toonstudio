-- 팀 댓글 영역 앵커 추가. 기존 page·frame·element·point 앵커는 그대로 두고
-- region(0..1 정규화 사각형)만 허용 범위에 더한다. 제약은 기존 허용 집합의
-- 상위집합이라 이미 저장된 스레드는 모두 그대로 통과한다.
-- 영역 최소 크기 0.01은 웹 검토 모델의 핀/영역 구분 기준과 같은 값이다.
-- 재실행 안전: 같은 제약을 다시 만들어도 결과가 같다.
-- 롤백 시 region 스레드가 있으면 이전 제약으로 되돌릴 수 없으므로, 앱만 되돌리고
-- 제약은 유지한다(이전 앱은 region 앵커를 만들지 않는다).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

ALTER TABLE public.creator_work_team_comment_thread
  DROP CONSTRAINT IF EXISTS "creator_work_team_comment_thread_anchor_check";

ALTER TABLE public.creator_work_team_comment_thread
  ADD CONSTRAINT "creator_work_team_comment_thread_anchor_check"
  CHECK ((
    jsonb_typeof("anchor") = 'object'
    AND "anchor" ?& ARRAY['type', 'pageId']
    AND jsonb_typeof("anchor"->'pageId') = 'string'
    AND length("anchor"->>'pageId') BETWEEN 1 AND 120
    AND "anchor"->>'pageId' = btrim("anchor"->>'pageId')
    AND CASE "anchor"->>'type'
      WHEN 'page' THEN
        "anchor" - ARRAY['type', 'pageId'] = '{}'::jsonb
      WHEN 'frame' THEN
        "anchor" - ARRAY['type', 'pageId', 'frameId'] = '{}'::jsonb
        AND jsonb_typeof("anchor"->'frameId') = 'string'
        AND length("anchor"->>'frameId') BETWEEN 1 AND 120
        AND "anchor"->>'frameId' = btrim("anchor"->>'frameId')
      WHEN 'element' THEN
        "anchor" - ARRAY['type', 'pageId', 'frameId', 'elementId'] = '{}'::jsonb
        AND jsonb_typeof("anchor"->'elementId') = 'string'
        AND length("anchor"->>'elementId') BETWEEN 1 AND 120
        AND "anchor"->>'elementId' = btrim("anchor"->>'elementId')
        AND (
          NOT ("anchor" ? 'frameId')
          OR (
            jsonb_typeof("anchor"->'frameId') = 'string'
            AND length("anchor"->>'frameId') BETWEEN 1 AND 120
            AND "anchor"->>'frameId' = btrim("anchor"->>'frameId')
          )
        )
      WHEN 'point' THEN
        "anchor" - ARRAY['type', 'pageId', 'x', 'y'] = '{}'::jsonb
        AND jsonb_typeof("anchor"->'x') = 'number'
        AND ("anchor"->>'x')::numeric BETWEEN 0 AND 1
        AND jsonb_typeof("anchor"->'y') = 'number'
        AND ("anchor"->>'y')::numeric BETWEEN 0 AND 1
      WHEN 'region' THEN
        "anchor" - ARRAY['type', 'pageId', 'x', 'y', 'width', 'height'] = '{}'::jsonb
        AND jsonb_typeof("anchor"->'x') = 'number'
        AND jsonb_typeof("anchor"->'y') = 'number'
        AND jsonb_typeof("anchor"->'width') = 'number'
        AND jsonb_typeof("anchor"->'height') = 'number'
        AND ("anchor"->>'x')::numeric BETWEEN 0 AND 1
        AND ("anchor"->>'y')::numeric BETWEEN 0 AND 1
        AND ("anchor"->>'width')::numeric BETWEEN 0.01 AND 1
        AND ("anchor"->>'height')::numeric BETWEEN 0.01 AND 1
        AND ("anchor"->>'x')::numeric + ("anchor"->>'width')::numeric <= 1
        AND ("anchor"->>'y')::numeric + ("anchor"->>'height')::numeric <= 1
      ELSE FALSE
    END
  ) IS TRUE);

COMMIT;
