import { EXAMPLE_PROJECT_ID } from "../workspace/example-project-content";
import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { SAMPLE_PROJECT_ID } from "../workspace/sample-manuscript-content";

/** 찾기·정렬·선택·보관함 같은 목록 도구는 작품이 이만큼 모여야 보인다. 그 전에는 카드의 ⋯ 메뉴로 충분하다. */
export const STUDIO_LIBRARY_LIST_TOOLS_MIN_WORKS = 6;

function openedAt(project: StudioProjectLibraryEntry): number {
  const value = Date.parse(project.lastOpenedAt);
  return Number.isFinite(value) ? value : 0;
}

/**
 * 이어 갈 최근 작품. 활성 작품만 마지막으로 연 순서대로 고른다(원본 배열은 바꾸지 않는다).
 * 기본 예제의 시딩은 개인 활동이 아니다. 실제 편집기 사용 맥락이 있으면 같은 원본도 이어한다.
 */
export function studioLibraryRecentWork(
  projects: readonly StudioProjectLibraryEntry[],
  resumeTarget: (project: StudioProjectLibraryEntry) => { readonly exact: boolean },
  limit = 1,
): readonly StudioProjectLibraryEntry[] {
  return projects
    .filter((project) => project.status === "active" && (
      (project.id !== EXAMPLE_PROJECT_ID && project.id !== SAMPLE_PROJECT_ID)
      || resumeTarget(project).exact
    ))
    .toSorted((left, right) => openedAt(right) - openedAt(left))
    .slice(0, limit);
}
