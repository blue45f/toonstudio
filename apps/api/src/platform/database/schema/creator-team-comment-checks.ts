/** 팀 댓글 스레드 체크 제약 조각. 마이그레이션 0166·0169와 같은 규칙이다. */
import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/** 영역 앵커 case 조각. 앵커 체크의 case 안에 끼워 넣는다. */
export function teamCommentRegionAnchorCase(anchor: AnyPgColumn): SQL {
  return sql`when 'region' then
    ${anchor} - array['type', 'pageId', 'x', 'y', 'width', 'height'] = '{}'::jsonb
    and jsonb_typeof(${anchor}->'x') = 'number'
    and jsonb_typeof(${anchor}->'y') = 'number'
    and jsonb_typeof(${anchor}->'width') = 'number'
    and jsonb_typeof(${anchor}->'height') = 'number'
    and (${anchor}->>'x')::numeric between 0 and 1
    and (${anchor}->>'y')::numeric between 0 and 1
    and (${anchor}->>'width')::numeric between 0.01 and 1
    and (${anchor}->>'height')::numeric between 0.01 and 1
    and (${anchor}->>'x')::numeric + (${anchor}->>'width')::numeric <= 1
    and (${anchor}->>'y')::numeric + (${anchor}->>'height')::numeric <= 1`;
}

/** 대상(버전·회차·컷) 체크 본문. */
export function teamCommentTargetCheck(target: AnyPgColumn): SQL {
  return sql`(
    ${target} is null
    or (
      jsonb_typeof(${target}) = 'object'
      and ${target} - array['versionId', 'episodeId', 'cutId'] = '{}'::jsonb
      and (${target} ? 'versionId' or ${target} ? 'episodeId' or ${target} ? 'cutId')
      and (not (${target} ? 'versionId') or (
        jsonb_typeof(${target}->'versionId') = 'string'
        and length(${target}->>'versionId') between 1 and 120
        and ${target}->>'versionId' = btrim(${target}->>'versionId')))
      and (not (${target} ? 'episodeId') or (
        jsonb_typeof(${target}->'episodeId') = 'string'
        and length(${target}->>'episodeId') between 1 and 120
        and ${target}->>'episodeId' = btrim(${target}->>'episodeId')))
      and (not (${target} ? 'cutId') or (
        jsonb_typeof(${target}->'cutId') = 'string'
        and length(${target}->>'cutId') between 1 and 120
        and ${target}->>'cutId' = btrim(${target}->>'cutId')))
    )
  ) is true`;
}
