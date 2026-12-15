import { STUDIO_EXACT_RESUME_UPDATED_EVENT } from "../workspace/exact-resume-context";
import { readStudioProjectDocuments, STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT } from "../project/project-document-reader";
import { readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_UPDATED_EVENT } from "../project/project-library-reader";
import { resolveStudioProjectResumeTarget } from "../project/project-resume-target";

/** 주소를 그대로 재생하지 않는다. 활성 작품의 문서가 실제로 남아 있는지 보고 정규 주소를 만든다. */
export function watchManuscriptReturn(projectId: string, documentId: string, update: (href: string | null, title: string | null) => void) {
  const refresh = () => {
    let href: string | null = null;
    let title: string | null = null;
    try {
      const storage = window.localStorage;
      const project = readStudioProjectLibrary(storage).projects.find((entry) =>
        entry.id === projectId && entry.status === "active" && entry.lastOpenedDocumentId === documentId);
      const page = project && readStudioProjectDocuments(storage, projectId).documents
        .find((item) => item.id === documentId && item.status === "active");
      if (project && page) {
        const target = resolveStudioProjectResumeTarget(storage, project, "ko");
        if (target.documentId === documentId) {
          href = target.href;
          // 제목은 같은 작품과 활성 원고를 확인한 뒤 화면에만 전달한다. 방문 기록에 쓰지 않는다.
          title = page.title === project.title || page.title === `${project.title} 작업 문서`
            ? project.title
            : `${project.title} · ${page.title}`;
        }
      }
    } catch {
      // 시크릿 모드 등에서 원고를 읽지 못하면 홈의 기본 시작 행동만 유지한다.
    }
    update(href, title);
  };
  const events = ["pageshow", "storage", STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT, STUDIO_EXACT_RESUME_UPDATED_EVENT];
  refresh();
  for (const name of events) window.addEventListener(name, refresh);
  return () => {
    for (const name of events) window.removeEventListener(name, refresh);
  };
}
