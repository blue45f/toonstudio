import { useEffect, useSyncExternalStore } from "react";
import { tabDocumentVisits } from "../studio-shell/tab-document-visit";
import { useProjectReturn } from "../studio-shell/use-project-return-href";

const visits = tabDocumentVisits();

export const noteDocumentRoute = visits.record;

/** 첫 방문에는 편집기 코드를 받지 않고, 로그아웃·계정 변경 때는 직전 결과를 바로 감춘다. */
export function useTabManuscriptDetails(owner: string | null, ready: boolean) {
  const visit = useSyncExternalStore(visits.subscribe, visits.current, () => null);
  useEffect(() => {
    if (ready) void visits.restore(owner);
  }, [ready, owner]);
  const current = ready && visit?.owner === owner ? visit : null;
  return useProjectReturn(current?.project, current?.document, owner);
}

export function useTabManuscript(owner: string | null, ready: boolean) {
  return useTabManuscriptDetails(owner, ready)?.href ?? null;
}
