import { useProjectReturnHref } from "../studio-shell/use-project-return-href";

type Owner = string | null;
interface DocumentVisit {
  readonly project: string;
  readonly document: string;
  readonly owner: Owner;
}

// 실제 편집기를 방문한 탭에서만 사용한다. 제목, 원고 데이터, 계정 식별자를 새 저장소에 남기지 않는다.
let visit: DocumentVisit | null = null;

export function noteDocumentRoute(pathname: string, owner: Owner): void {
  if (visit && visit.owner !== owner) {
    visit = null;
    return;
  }
  const match = /^\/studio\/p\/([^/]{1,720})\/d\/([^/]{1,720})\/?$/u.exec(pathname);
  if (!match?.[1] || !match[2]) return;
  try {
    const project = decodeURIComponent(match[1]);
    const document = decodeURIComponent(match[2]);
    visit = project && document && project.length <= 160 && document.length <= 160
      ? { project, document, owner }
      : null;
  } catch {
    visit = null;
  }
}

/** 첫 방문에는 편집기 코드를 받지 않고, 로그아웃·계정 변경 때는 직전 결과를 바로 감춘다. */
export function useTabManuscript(owner: Owner, ready: boolean) {
  const current = ready && visit?.owner === owner ? visit : null;
  return useProjectReturnHref(current?.project, current?.document, owner);
}
