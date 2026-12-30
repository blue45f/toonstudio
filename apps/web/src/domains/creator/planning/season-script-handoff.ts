import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { studioProjectSectionHref } from "../studio-project-views";

// 시즌 화면의 접힌 대본은 ‘내 대본’으로 이동하면 다시 열린다. 쓰던 입력이 있다면 먼저 그 자리로 안내한다.
export const SeasonEditor = createContext<{
  readonly pending: HTMLElement | null;
  readonly report: (editor: HTMLElement | null) => void;
} | null>(null);

export function useSeasonScriptEditor(busy: boolean) {
  const ref = useRef<HTMLElement>(null);
  const report = useContext(SeasonEditor)?.report;
  useLayoutEffect(() => {
    if (!busy || !report || !ref.current) return;
    report(ref.current);
    return () => report(null);
  }, [busy, report]);
  return ref;
}

// 다른 기획 탭으로 옮겨도 남는 쿼리에는 가져오기 요청을 싣지 않는다.
export function seasonScriptEnd(hash: string) {
  const end = Number(/^#episode-plans-([1-9]\d{0,15})$/u.exec(hash)?.[1]);
  return Number.isSafeInteger(end) ? end : undefined;
}

export function seasonScriptHref(projectId: string, through: number) {
  return `${studioProjectSectionHref(projectId, "story", "script", "uiMode=focus")}#episode-plans-${through}`;
}
