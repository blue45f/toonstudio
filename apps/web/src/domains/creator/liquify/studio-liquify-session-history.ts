/**
 * 리퀴파이 세션 상태 이력 — 실행 취소로 돌아간 결과에서도 복원·매끄럽게를 이어 쓰도록 몇 개를 보관한다.
 *
 * 커밋 헬퍼와 함께 지연 로드된다(진입 그래프에는 `studio-liquify-session-state.ts` 만 있다).
 */
import { LIQUIFY_MAX_FIELD_CELLS } from "../studio-liquify-contract";

import type { LiquifyDisplacementField } from "../studio-liquify";
import type { StudioLiquifyRefinementSession } from "./studio-liquify-session-state";

/**
 * 실행 취소로 돌아갈 수 있게 보관하는 세션 수(가장 최근 것 포함). 세션마다 누적 필드를 하나씩 가지므로
 * 메모리와 맞바꾼 작은 수다. 한 번 잘못 누른 매끄럽게를 되돌려도 원형 복원을 잃지 않는다.
 */
export const STUDIO_LIQUIFY_SESSION_HISTORY_LIMIT = 4;

/**
 * 이전 상태들이 함께 쥘 수 있는 변위 셀 수 합(최신 상태는 늘 남긴다). 최대 크기 필드 하나(약 128 MiB)
 * 만큼이라, 큰 이미지 전체를 덮는 세션이면 이력 대신 최신 상태만 남는다.
 */
export const STUDIO_LIQUIFY_SESSION_HISTORY_CELL_BUDGET = LIQUIFY_MAX_FIELD_CELLS;

/** 세션 상태가 쥔 필드들 — 누적 필드와, 효과 양으로 만든 상태면 그 기준 필드. */
function heldFields(session: StudioLiquifyRefinementSession): readonly LiquifyDisplacementField[] {
  return session.adjust ? [session.field, session.adjust.reference] : [session.field];
}

/**
 * 새 세션 상태를 맨 앞에 두고, 같은 결과 src 의 오래된 상태는 지우며, 개수·셀 수 한도를 지킨다.
 * 효과 양 상태들은 같은 기준 필드를 함께 쥐므로 이미 센 필드(최신 상태가 쥔 것 포함)는 다시 세지 않는다.
 */
export function pushStudioLiquifySession(
  sessions: readonly StudioLiquifyRefinementSession[],
  next: StudioLiquifyRefinementSession,
): readonly StudioLiquifyRefinementSession[] {
  const rest = sessions.filter((session) => !(
    session.pageId === next.pageId && session.elementId === next.elementId && session.resultSrc === next.resultSrc
  ));
  const kept = [next];
  const counted = new Set<LiquifyDisplacementField>(heldFields(next));
  let cells = 0;
  for (const session of rest) {
    if (kept.length >= STUDIO_LIQUIFY_SESSION_HISTORY_LIMIT) break;
    const fresh = new Set(heldFields(session).filter((field) => !counted.has(field)));
    let sessionCells = 0;
    for (const field of fresh) sessionCells += field.width * field.height;
    if (cells + sessionCells > STUDIO_LIQUIFY_SESSION_HISTORY_CELL_BUDGET) break;
    cells += sessionCells;
    for (const field of fresh) counted.add(field);
    kept.push(session);
  }
  return kept;
}
