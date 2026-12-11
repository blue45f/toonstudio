import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import {
  applyStudioBg3dLtPreset,
  parseStudioBg3dLtPresetPayload,
  serializeStudioBg3dLtPresetPayload,
  STUDIO_BG3D_LT_PRESET_PAYLOAD_KIND,
  STUDIO_BG3D_LT_PRESET_PAYLOAD_VERSION,
  STUDIO_BG3D_LT_PRESET_VERSION,
} from "./studio-bg3d-lt-presets";
import type {
  StudioBg3dLineOutputSettings,
  StudioBg3dSceneDocument,
  StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document";

export type StudioBg3dOutputStyleCommand =
  | { readonly kind: "preset"; readonly id: string }
  | { readonly kind: "line"; readonly patch: Partial<StudioBg3dLineOutputSettings> }
  | { readonly kind: "tone"; readonly patch: Partial<StudioBg3dToneOutputSettings> }
  | { readonly kind: "paste"; readonly payload: string };

export interface StudioBg3dOutputStyleHost {
  readonly open?: boolean;
  readonly sceneBaseDocument?: StudioBg3dSceneDocument;
  readonly webXrSessionState?: { readonly status: string };
  readonly cameraLensInteractionLocked?: () => boolean;
  readonly readCurrentCanonicalSceneForShot?: () => StudioBg3dSceneDocument | null;
  readonly commitAppliedShot?: (before: StudioBg3dSceneDocument, after: StudioBg3dSceneDocument,
    options?: { readonly preserveEditingState?: boolean }) => boolean;
}

export interface StudioBg3dOutputStylePorts {
  readonly available: boolean;
  readonly line: StudioBg3dLineOutputSettings;
  readonly tone: StudioBg3dToneOutputSettings;
  readonly apply: (command: StudioBg3dOutputStyleCommand) => boolean;
  readonly copy: () => string | null;
}

/** 작업대의 설정을 저장 가능한 LT 출력과 현재 컷에 함께 반영한다. */
export function applyStudioBg3dOutputStyle(
  document: StudioBg3dSceneDocument,
  command: StudioBg3dOutputStyleCommand,
): StudioBg3dSceneDocument | null {
  let next: StudioBg3dSceneDocument | null;
  if (command.kind === "preset") {
    next = applyStudioBg3dLtPreset(document, command.id);
  } else if (command.kind === "paste") {
    const payload = parseStudioBg3dLtPresetPayload(command.payload);
    const preset = payload?.presets.length === 1 ? payload.presets[0] : undefined;
    next = preset ? applyStudioBg3dLtPreset(document, preset) : null;
  } else {
    next = { ...document, output: { ...document.output,
      [command.kind]: { ...document.output[command.kind], ...command.patch },
    } };
  }
  if (!next) return null;
  const output = next.output;
  const candidate = {
    ...next,
    ...(next.shots ? { shots: next.shots.map((shot) => shot.id === next.activeShotId
      ? { ...shot, output: { ...shot.output, line: { ...output.line }, tone: { ...output.tone } } }
      : shot) } : {}),
  };
  const serialized = serializeStudioBg3dSceneDocument(candidate);
  return serialized ? parseStudioBg3dSceneDocument(serialized) : null;
}

function available(host: StudioBg3dOutputStyleHost): boolean {
  return host.open === true && (!host.webXrSessionState || host.webXrSessionState.status === "idle") && Boolean(host.sceneBaseDocument && host.readCurrentCanonicalSceneForShot &&
    host.commitAppliedShot && host.cameraLensInteractionLocked && !host.cameraLensInteractionLocked());
}

/** 저장·되돌리기·렌더 상태 복원은 편집기의 기존 명령 경로가 소유한다. */
export function createStudioBg3dOutputStylePorts(host: StudioBg3dOutputStyleHost): StudioBg3dOutputStylePorts {
  const output = host.sceneBaseDocument?.output ?? DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output;
  return {
    available: available(host), line: output.line, tone: output.tone,
    apply: (command) => {
      if (!available(host)) return false;
      const before = host.readCurrentCanonicalSceneForShot?.();
      if (!before) return false;
      const after = applyStudioBg3dOutputStyle(before, command);
      return after !== null && host.commitAppliedShot?.(before, after) === true;
    },
    copy: () => {
      if (!available(host)) return null;
      const document = host.readCurrentCanonicalSceneForShot?.();
      return document ? serializeStudioBg3dLtPresetPayload({
        kind: STUDIO_BG3D_LT_PRESET_PAYLOAD_KIND, version: STUDIO_BG3D_LT_PRESET_PAYLOAD_VERSION,
        presets: [{ id: "copied-output-style", version: STUDIO_BG3D_LT_PRESET_VERSION,
          name: "출력 스타일", description: "복사한 선과 톤 설정", line: document.output.line, tone: document.output.tone }],
      }) : null;
    },
  };
}
