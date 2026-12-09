import type { StudioBg3dModelAttachment } from "../bg3d/studio-bg3d-scene-document-types";
import { normalizeAttachment } from "./studio-bg3d-scene-document-graph";
import { decodeBoundedJson, deepFreeze } from "./studio-bg3d-scene-document-primitives";

/** 공개 모델 attachment의 정본 검증 경계이며 다른 문서 파서를 함께 불러오지 않는다. */
export function normalizeStudioBg3dGlbAttachment(
  raw: unknown,
): StudioBg3dModelAttachment | null {
  const decoded = decodeBoundedJson(raw);
  return deepFreeze(normalizeAttachment(decoded));
}
