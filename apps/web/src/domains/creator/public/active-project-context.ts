/**
 * 마켓·리서치·학습 등 외부 도메인이 현재 활성 프로젝트 맥락과
 * 해당 작품의 최신 원고 경로를 안전하게 조회하는 공개 경계.
 */
import { readStudioProjectDocuments } from "../project/project-document-reader";
import { readStudioProjectLibrary } from "../project/project-library-reader";

export {
  activeProjectContextBadge,
  activeProjectIdFromLocation,
  activeProjectReturnHref,
  contextualProjectHref,
  readActiveProjectContext,
  supportsActiveProjectBridge,
  writeActiveProjectContext,
} from "../studio-shell/active-project-context";

export interface ActiveProjectStudioTarget {
  readonly projectId: string;
  readonly projectTitle: string | null;
  readonly documentHref: string | null;
}

/** 활성 프로젝트의 최근 연 원고(또는 첫 편집 가능 원고) 주소를 읽기 전용으로 조회한다. */
export function resolveActiveProjectStudioTarget(
  projectId: string | null | undefined,
): ActiveProjectStudioTarget | null {
  const normalized = projectId?.trim();
  if (!normalized || typeof window === "undefined") return null;
  try {
    const library = readStudioProjectLibrary(window.localStorage);
    const project = library.projects.find((item) => item.id === normalized && item.status === "active");
    if (!project) {
      return { projectId: normalized, projectTitle: null, documentHref: null };
    }
    const documents = readStudioProjectDocuments(window.localStorage, project.id).documents.filter(
      (doc) => doc.status === "active",
    );
    const preferred = documents.find((doc) => doc.id === project.lastOpenedDocumentId) ?? documents[0];
    const documentHref = preferred
      ? `/studio/p/${encodeURIComponent(project.id)}/d/${encodeURIComponent(preferred.id)}`
      : null;
    return { projectId: project.id, projectTitle: project.title, documentHref };
  } catch {
    return { projectId: normalized, projectTitle: null, documentHref: null };
  }
}
