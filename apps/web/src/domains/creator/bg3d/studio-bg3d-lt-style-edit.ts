import { normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dLineOutputSettings, StudioBg3dSceneDocument, StudioBg3dToneOutputSettings } from "./studio-bg3d-scene-document-types";

export interface StudioBg3dLtStylePatch {
  readonly line?: Partial<StudioBg3dLineOutputSettings>;
  readonly tone?: Partial<StudioBg3dToneOutputSettings>;
}

/** 선과 톤을 함께 바꿀 때도 장면 이력에는 한 번만 기록할 문서를 만든다. */
export function patchStudioBg3dLtStyle(document: StudioBg3dSceneDocument, patch: StudioBg3dLtStylePatch): StudioBg3dSceneDocument {
  return normalizeStudioBg3dSceneDocument({ ...document, output: { ...document.output,
    line: { ...document.output.line, ...patch.line }, tone: { ...document.output.tone, ...patch.tone },
  } });
}
