import { useEffect, useState } from "react";
import { tabDocumentVisits } from "../studio-shell/tab-document-visit";
import { useProjectReturnHref } from "../studio-shell/use-project-return-href";

const visits = tabDocumentVisits(() => window.sessionStorage);

export const noteDocumentRoute = visits.record;

/** 첫 방문에는 편집기 코드를 받지 않고, 로그아웃·계정 변경 때는 직전 결과를 바로 감춘다. */
export function useTabManuscript(owner: string | null, ready: boolean) {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!ready || visits.current()) return;
    let active = true;
    void visits.restore(owner).then(() => {
      if (active && visits.current()) refresh((revision) => revision + 1);
    });
    return () => { active = false; };
  }, [ready, owner]);
  const visit = visits.current();
  const current = ready && visit?.owner === owner ? visit : null;
  return useProjectReturnHref(current?.project, current?.document, owner);
}
