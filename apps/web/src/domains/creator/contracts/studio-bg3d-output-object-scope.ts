import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES } from "./studio-bg3d-scene-document-constants";

/** 객체 ID는 선택 당시 저장하며 부모를 고르면 현재 하위 계층도 함께 포함한다. */
export interface StudioBg3dOutputObjectScope {
  readonly mode: "selected" | "excluded";
  readonly nodeIds: readonly string[];
}

/** null은 명시적 전체 출력, 누락은 기존 문서의 전체 출력 또는 이전 컷의 상속이다. */
export function parseStudioBg3dOutputObjectScope(value: unknown): StudioBg3dOutputObjectScope | null {
  if (value === null || value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2
    || !Object.hasOwn(value, "mode") || !("mode" in value) || (value.mode !== "selected" && value.mode !== "excluded")
    || !Object.hasOwn(value, "nodeIds") || !("nodeIds" in value)
    || !Array.isArray(value.nodeIds) || value.nodeIds.length < 1 || value.nodeIds.length > STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES) {
    throw new TypeError("출력 객체 범위가 손상됐어요.");
  }
  const ids: string[] = [];
  for (const id of value.nodeIds) {
    if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/u.test(id) || ids.includes(id)) {
      throw new TypeError("출력 객체 ID가 올바르지 않거나 중복됐어요.");
    }
    ids.push(id);
  }
  return Object.freeze({ mode: value.mode, nodeIds: Object.freeze(ids.sort()) });
}
