import { normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dLineOutputSettings, StudioBg3dSceneDocument, StudioBg3dToneOutputSettings } from "./studio-bg3d-scene-document-types";

/** 한 번의 스타일 편집·붙여넣기를 정본 문서 하나로 만들어 기존 장면 undo에 제출한다. */
export function patchStudioBg3dLtStyle(document: StudioBg3dSceneDocument, patch: {
  readonly line?: Partial<StudioBg3dLineOutputSettings>;
  readonly tone?: Partial<StudioBg3dToneOutputSettings>;
}): StudioBg3dSceneDocument {
  return normalizeStudioBg3dSceneDocument({ ...document, output: { ...document.output,
    line: { ...document.output.line, ...patch.line }, tone: { ...document.output.tone, ...patch.tone },
  } });
}
