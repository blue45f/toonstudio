import { hasStudioVrmV6Fields } from "@toonstudio/contracts/studio-vrm-scene-fields";

import {
  decodeBoundedDataGraph, isRecord, normalizeDecodedCurrentDocument,
} from "../contracts/studio-vrm-scene-document-normalize";
import { strictDecodedCurrentDocument } from "../contracts/studio-vrm-scene-document-versions";
import { StudioVrmSceneDocumentBudgetError, type StudioVrmSceneDocument } from "./studio-vrm-scene-document";

/** 필수 장면을 먼저 보존하고, 구형 문서의 바이트 상한까지 차 있으면 선택 ID만 PNG에 남긴다. */
export function createStudioVrmCapturedScene(
  raw: Record<string, unknown>, presetSelection: StudioVrmSceneDocument["presetSelection"],
): StudioVrmSceneDocument | null {
  const decoded = decodeBoundedDataGraph(raw);
  if (!hasStudioVrmV6Fields(decoded) || !isRecord(decoded.model)) return null;
  try {
    const scene = normalizeDecodedCurrentDocument(decoded);
    if (!scene || decoded.model.source !== scene.model.source) return null;
    const sameModel = scene.model.source === "bundled"
      ? decoded.model.id === scene.model.id
      : decoded.model.hash === scene.model.hash;
    if (!sameModel) return null;
    if (presetSelection) {
      const selected = strictDecodedCurrentDocument({ ...scene, presetSelection });
      if (selected) return selected;
    }
    return strictDecodedCurrentDocument(scene);
  } catch (cause) {
    if (cause instanceof StudioVrmSceneDocumentBudgetError) return null;
    throw cause;
  }
}

/** 삽입·새로 고침 때 추가되는 정본 문서 ID까지 포함해 최종 컷의 크기를 검사한다. */
export function linkStudioVrmCapturedScene(scene: StudioVrmSceneDocument, characterDocumentId: string) {
  const { presetSelection, ...cut } = scene;
  return createStudioVrmCapturedScene({ ...cut, characterDocumentId }, presetSelection);
}
