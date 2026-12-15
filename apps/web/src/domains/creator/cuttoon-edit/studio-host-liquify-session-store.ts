/**
 * 리퀴파이 복원·매끄럽게 세션 보관소(상태 훅). 호스트가 정적으로 읽는 유일한 세션 모듈이고, 커밋 본문
 * `studio-host-liquify-session-helpers.ts` 는 리퀴파이를 처음 확정할 때 지연 로드된다.
 */
import { useMemo, useRef, useState } from "react";

import type { MutableRefObject } from "react";
import type { StudioLiquifyRefinementSession } from "../liquify/studio-liquify-session-state";

type Sessions = readonly StudioLiquifyRefinementSession[];

export interface StudioLiquifySessionStore {
  /** 렌더용 값(패널의 사용 가능 상태). 최신 세션 상태가 맨 앞이다. */
  readonly sessions: Sessions;
  /** 비동기 커밋이 읽는 최신 값. */
  readonly sessionsRef: MutableRefObject<Sessions>;
  readonly publish: (sessions: Sessions) => void;
}

const NO_SESSIONS: Sessions = Object.freeze([]);

/** 세션 상태 목록을 ref(비동기 커밋)와 state(렌더) 두 곳에 같은 값으로 둔다. */
export function useStudioLiquifySessionStore(): StudioLiquifySessionStore {
  const sessionsRef = useRef<Sessions>(NO_SESSIONS);
  const [sessions, setSessions] = useState<Sessions>(NO_SESSIONS);
  return useMemo(() => ({
    sessions,
    sessionsRef,
    publish: (next: Sessions) => {
      sessionsRef.current = next;
      setSessions(next);
    },
  }), [sessions]);
}

type SessionElement = Readonly<{ id: string; type: string; src?: unknown }> | null | undefined;

/** 요소의 현재 src 를 결과로 가진 세션 상태(실행 취소로 돌아간 이전 상태 포함). 없으면 null. */
export function findStudioLiquifySession(
  sessions: readonly StudioLiquifyRefinementSession[],
  pageId: string,
  element: SessionElement,
): StudioLiquifyRefinementSession | null {
  if (!element || element.type !== "image") return null;
  return sessions.find((session) =>
    session.pageId === pageId && session.elementId === element.id && session.resultSrc === element.src) ?? null;
}

/**
 * 선택 요소가 어떤 세션 상태의 결과 그대로이고 되돌릴 변위가 남아 있거나, 효과 양으로 만든 상태라 다시
 * 올릴 수 있을 때만 복원·매끄럽게·효과 양을 연다.
 */
export function studioLiquifySessionCanRefine(
  sessions: readonly StudioLiquifyRefinementSession[],
  pageId: string,
  element: SessionElement,
): boolean {
  const session = findStudioLiquifySession(sessions, pageId, element);
  return session?.hasDisplacement === true || session?.adjust !== undefined;
}
