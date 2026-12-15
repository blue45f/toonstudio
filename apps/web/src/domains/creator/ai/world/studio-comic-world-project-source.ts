import type { StudioProjectLibraryStorage } from "../../project/project-library-reader";
import type { StudioProjectDiagnosticSourceStorage } from "../../project/project-diagnostic-source-store";
import type { StudioWorldLore } from "../../planning/studio-world-lore";

export interface StudioComicWorldProjectChoice {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly status: "active" | "archived";
}

export interface StudioComicWorldProjectSource {
  readonly project: StudioComicWorldProjectChoice;
  readonly lore: StudioWorldLore;
}

/** 계정 동기화를 시작하지 않는다. 사용자가 고를 기기의 native 프로젝트 정본만 읽는다. */
export async function listStudioComicWorldProjects(storage: StudioProjectLibraryStorage): Promise<readonly StudioComicWorldProjectChoice[]> {
  const { readStudioProjectLibrary } = await import("../../project/project-library-reader");
  return readStudioProjectLibrary(storage).projects.flatMap(project => project.status === "trashed" ? [] : [{
    id: project.id, title: project.title, createdAt: project.createdAt, status: project.status,
  }]);
}

export async function readStudioComicWorldProjectSource(storage: StudioProjectDiagnosticSourceStorage, projectId: string): Promise<StudioComicWorldProjectSource> {
  const { validProjectId } = await import("../../project/project-library-reader");
  if (!validProjectId(projectId)) throw new Error("올바른 기획 프로젝트를 선택해 주세요.");
  const { readStudioWorldLore } = await import("../../planning/studio-world-lore-store");
  const project = (await listStudioComicWorldProjects(storage)).find(item => item.id === projectId);
  if (!project) throw new Error("선택한 기획 프로젝트가 삭제되었거나 이 기기에 없어요. 목록을 다시 불러와 주세요.");
  const lore = readStudioWorldLore(storage, project.id);
  if (!lore || lore.projectId !== project.id) throw new Error("이 기획 프로젝트의 세계관을 읽지 못했어요. 프로젝트에서 장소와 규칙을 저장한 뒤 다시 시도해 주세요.");
  return { project, lore };
}

/** 미리 본 원본이 바뀌거나 삭제되면 새 내용을 묵시적으로 복사하지 않는다. */
export async function verifyStudioComicWorldProjectSource(storage: StudioProjectDiagnosticSourceStorage, expected: StudioComicWorldProjectSource): Promise<void> {
  const current = await readStudioComicWorldProjectSource(storage, expected.project.id);
  if (current.project.createdAt !== expected.project.createdAt || JSON.stringify(current.lore) !== JSON.stringify(expected.lore)) {
    throw new Error("기획 프로젝트의 세계관이 바뀌었어요. 입력은 보존했으니 세계관을 다시 미리 보고 가져올 항목을 선택해 주세요.");
  }
}
