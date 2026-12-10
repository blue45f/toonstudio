import { parseStudioBg3dRenderEffects, type StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dSceneSnapshotHostBag } from "./studio-bg3d-scene-snapshot-host";

export interface StudioBg3dRenderEffectsPorts {
  readonly settings: StudioBg3dRenderEffects | null;
  readonly disabled: boolean;
  readonly onChange: (settings: StudioBg3dRenderEffects | null) => string | null;
}
type Host = Partial<Pick<StudioBg3dSceneSnapshotHostBag, "cameraLensInteractionLocked" | "readCurrentCanonicalSceneForShot" | "commitImmediateHistoryTransition" | "setSceneBaseDocument" | "finishCameraLensGesture" | "setError">> & {
  readonly open?: boolean;
  readonly captureInFlightRef?: { readonly current: boolean };
  readonly physicsRuntimeSourceRef?: { readonly current: {
    readonly document: StudioBg3dSceneSnapshotHostBag["sceneBaseDocument"];
    readonly primitives: StudioBg3dSceneSnapshotHostBag["primitives"];
    readonly customModels: StudioBg3dSceneSnapshotHostBag["customModels"];
  } };
  readonly finishLtDocumentGesture?: () => void;
};

/** 호출할 때마다 최신 문서·캡처 잠금을 읽으며 두 번째 문서 저장소를 만들지 않는다. */
export function createStudioBg3dRenderEffectsPorts(host: Host): StudioBg3dRenderEffectsPorts {
  const available = () => host.open === true && host.cameraLensInteractionLocked?.() === false && !host.captureInFlightRef?.current
    && Boolean(host.physicsRuntimeSourceRef && host.readCurrentCanonicalSceneForShot && host.commitImmediateHistoryTransition && host.setSceneBaseDocument);
  return {
    settings: host.physicsRuntimeSourceRef?.current.document.render.effects ?? null,
    disabled: !available(),
    onChange(settings) {
      if (!available()) return "캡처·복원·물리 작업이 끝난 뒤 화면 효과를 편집해 주세요.";
      try {
        const parsed = parseStudioBg3dRenderEffects(settings);
        host.finishCameraLensGesture?.(); host.finishLtDocumentGesture?.();
        const current = host.readCurrentCanonicalSceneForShot?.(), source = host.physicsRuntimeSourceRef?.current;
        if (!current || !source || !available()) return "현재 장면을 읽지 못해 화면 효과를 변경하지 않았어요.";
        if (parsed?.dof.enabled && current.camera.projection === "orthographic") return "아웃포커싱은 원근 카메라에서 켤 수 있어요.";
        const next = normalizeStudioBg3dSceneDocument({ ...current, render: { ...current.render, effects: parsed } });
        if (JSON.stringify(next.render) === JSON.stringify(current.render)) return null;
        const before = createStudioBg3dHistorySnapshot({ document: current, primitives: source.primitives, customModels: source.customModels });
        host.commitImmediateHistoryTransition?.(source.primitives, source.customModels, next, before, { preserveBeforeCamera: true, commandId: "set-background", label: "화면 효과", source: "inspector" });
        host.setSceneBaseDocument?.(next); host.setError?.(null); return null;
      } catch (cause) { return cause instanceof Error ? cause.message : "화면 효과를 저장하지 못했어요."; }
    },
  };
}
