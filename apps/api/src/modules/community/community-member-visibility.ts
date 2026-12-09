import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { memberMessageBlocks } from "../../platform/database/schema/messaging.schema";

/** 메시지·채용과 동일하게 기존 계정 차단 관계를 로그인 독자에게 양방향 적용한다. */
export function communityMemberVisibilityCondition(
  authorId: SQLWrapper,
  viewerId?: string | null,
): SQL | undefined {
  if (!viewerId) return undefined;
  return sql`NOT EXISTS (
    SELECT 1 FROM ${memberMessageBlocks}
    WHERE (${memberMessageBlocks.blockerId} = ${viewerId} AND ${memberMessageBlocks.blockedUserId} = ${authorId})
       OR (${memberMessageBlocks.blockerId} = ${authorId} AND ${memberMessageBlocks.blockedUserId} = ${viewerId})
  )`;
}
