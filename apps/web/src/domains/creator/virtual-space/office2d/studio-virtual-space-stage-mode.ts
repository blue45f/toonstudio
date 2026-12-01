/**
 * 가상 스튜디오 스테이지 선택 (순수 2D 단일화 정책).
 *
 * - office2d(기본): ToonOffice 2D 엔진(StudioOffice2dCanvas). 모든 일반 입장과 `?stage=3d` 요청을 2D로 정규화한다.
 * - legacy: 월드 편집(저작 모드 `worldEdit=1`) 및 `?stage=legacy` 호환 경로 전용(점진 제거 대상).
 */
export type StudioVirtualStageMode = "2d" | "legacy";
export type StudioVirtualStageKind = "office2d" | "legacy";

export const STUDIO_VIRTUAL_STAGE_QUERY = "stage";
export const STUDIO_VIRTUAL_STAGE_STORAGE_KEY = "toonstudio:virtual-space-stage-mode:v1";

/** 어떤 URL 쿼리나 과거 저장값이 남아 있어도 가상 스튜디오 기본 엔진은 항상 순수 2D로 정규화한다. */
export function readStudioVirtualPreferredEngineMode(_search?: string): "2d" {
  return "2d";
}

/** 허용된 enum 입력만 받아 2D 선호 상태로 정규화 저장한다(잘못된 값·저장 거부는 false). */
export function writeStudioVirtualPreferredEngineMode(mode: "2d" | "3d"): boolean {
  if ((mode !== "2d" && mode !== "3d") || typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STUDIO_VIRTUAL_STAGE_STORAGE_KEY, "2d");
    return true;
  } catch {
    return false;
  }
}

/** `?stage=3d`나 `?stage=legacy` 쿼리를 제거해 순수 2D URL로 정규화한다. */
export function applyStudioVirtualStageSearch(search: string, _mode: "2d" | "3d" = "2d"): string {
  const params = new URLSearchParams(search);
  params.delete(STUDIO_VIRTUAL_STAGE_QUERY);
  const value = params.toString();
  return value ? `?${value}` : "";
}

export function readStudioVirtualStageMode(search: string): StudioVirtualStageMode {
  const value = new URLSearchParams(search).get(STUDIO_VIRTUAL_STAGE_QUERY);
  if (value === "legacy") return "legacy";
  return "2d";
}

export function normalizeStudioVirtualStageKind(stageKind?: string | null): StudioVirtualStageKind {
  return stageKind === "legacy" ? "legacy" : "office2d";
}

export function resolveStudioVirtualStageKind(input: {
  readonly engineMode?: "2d" | "3d";
  readonly authoringMode: boolean;
  readonly search: string;
}): StudioVirtualStageKind {
  if (input.authoringMode || readStudioVirtualStageMode(input.search) === "legacy") return "legacy";
  return "office2d";
}
