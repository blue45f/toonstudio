import { createStudioBg3dSectionPlane, parseStudioBg3dSectionPlanes, type StudioBg3dSectionPlane, type StudioBg3dSectionVector } from "../contracts/studio-bg3d-section-planes";
import { normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dSceneSnapshotHostBag } from "./studio-bg3d-scene-snapshot-host";
import type { StudioBg3dSectionStatus } from "./studio-bg3d-section-runtime";
import { studioBg3dSectionFrontView } from "./studio-bg3d-section-transform";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export interface StudioBg3dSectionHost extends Partial<Pick<StudioBg3dSceneSnapshotHostBag, "cameraLensInteractionLocked" | "readCurrentCanonicalSceneForShot" | "commitImmediateHistoryTransition" | "setSceneBaseDocument" | "finishCameraLensGesture" | "setError" | "modalAssetSessionRef">> {
  readonly open?: boolean;
  readonly captureInFlightRef?: { readonly current: boolean };
  readonly materialBackend?: "webgl" | "webgpu";
  readonly effectiveIsQuadView?: boolean;
  readonly immersiveSceneActive?: boolean;
  readonly physicsRuntimeSourceRef?: { readonly current: Pick<StudioBg3dSceneSnapshotHostBag, "primitives" | "customModels"> & { readonly document: StudioBg3dSceneSnapshotHostBag["sceneBaseDocument"] } };
  readonly finishLtDocumentGesture?: () => void;
  readonly cancelCustomModelPlacement?: () => void;
  readonly setMeasurementActive?: (value: boolean) => void;
  readonly setSectionCapSummary?: (summary: import("./studio-bg3d-section-cap-coordination").StudioBg3dSectionCapSummary) => void;
  readonly updateCameraLens?: (patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => boolean;
  readonly isTransforming?: boolean;
  readonly setIsTransforming?: (value: boolean) => void;
  readonly setActivePanelTab?: (tab: "view") => void;
  readonly modalDialogRef?: { readonly current: HTMLElement | null };
}
export interface StudioBg3dSectionCommands {
  readonly planes: readonly StudioBg3dSectionPlane[];
  readonly disabled: boolean;
  readonly add: (origin: StudioBg3dSectionVector, normal: StudioBg3dSectionVector) => string | null;
  readonly addAxis: (axis: "x" | "y" | "z") => string | null;
  readonly update: (id: string, patch: Partial<Omit<StudioBg3dSectionPlane, "id">>) => string | null;
  readonly remove: (id: string) => string | null;
  readonly faceCamera: (id: string) => string | null;
}
export type StudioBg3dSectionPickMode = "face" | "three-points";
export interface StudioBg3dSectionPorts extends StudioBg3dSectionCommands {
  readonly editor?: {
    readonly active: boolean; readonly dragging: boolean; readonly selectedId: string | null; readonly mode: "translate" | "rotate";
    setActive(active: boolean): string | null;
    select(id: string): string | null;
    setMode(mode: "translate" | "rotate"): void;
  };
  readonly pick: { readonly mode: StudioBg3dSectionPickMode; readonly count: number } | null;
  readonly pickDisabled: boolean;
  readonly beginPick: (mode: StudioBg3dSectionPickMode) => string | null;
  readonly cancelPick: () => void;
  readonly status: StudioBg3dSectionStatus;
}
export function studioBg3dSectionEditingAvailable(host: StudioBg3dSectionHost): boolean {
  return host.open === true && host.cameraLensInteractionLocked?.() === false && !host.captureInFlightRef?.current
    && Boolean(host.physicsRuntimeSourceRef && host.readCurrentCanonicalSceneForShot && host.commitImmediateHistoryTransition && host.setSceneBaseDocument);
}
/** 모든 편집은 호출 시점의 정본에서 시작해 기존 명령 타임라인에 한 번만 기록한다. */
export function createStudioBg3dSectionCommands(host: StudioBg3dSectionHost, createId: () => string = () => `section-${crypto.randomUUID()}`): StudioBg3dSectionCommands {
  const mutate = (change: (planes: readonly StudioBg3dSectionPlane[], document: StudioBg3dSceneSnapshotHostBag["sceneBaseDocument"]) => readonly StudioBg3dSectionPlane[]): string | null => {
    if (!studioBg3dSectionEditingAvailable(host)) return "캡처·복원·물리 작업이 끝난 뒤 단면을 편집해 주세요.";
    try {
      host.finishCameraLensGesture?.(); host.finishLtDocumentGesture?.();
      const current = host.readCurrentCanonicalSceneForShot?.(), source = host.physicsRuntimeSourceRef?.current;
      if (!current || !source || !studioBg3dSectionEditingAvailable(host)) return "현재 장면을 읽지 못해 단면을 변경하지 않았어요.";
      const planes = parseStudioBg3dSectionPlanes(change(current.render.sectionPlanes ?? [], current));
      if (JSON.stringify(planes) === JSON.stringify(current.render.sectionPlanes ?? [])) return null;
      const next = normalizeStudioBg3dSceneDocument({ ...current, render: { ...current.render, sectionPlanes: planes } });
      const before = createStudioBg3dHistorySnapshot({ document: current, primitives: source.primitives, customModels: source.customModels });
      host.commitImmediateHistoryTransition?.(source.primitives, source.customModels, next, before, { preserveBeforeCamera: true, commandId: "set-background", label: "단면 평면", source: "inspector" });
      host.setSceneBaseDocument?.(next); host.setError?.(null); return null;
    } catch (cause) { return cause instanceof Error ? cause.message : "단면을 저장하지 못했어요."; }
  };
  return {
    planes: host.physicsRuntimeSourceRef?.current.document.render.sectionPlanes ?? [], disabled: !studioBg3dSectionEditingAvailable(host),
    add: (origin, normal) => mutate((planes) => [...planes, createStudioBg3dSectionPlane(createId(), `단면 ${planes.length + 1}`, origin, normal)]),
    addAxis: (axis) => mutate((planes, document) => [...planes, createStudioBg3dSectionPlane(createId(), `단면 ${planes.length + 1}`, document.camera.target,
      axis === "x" ? [-1, 0, 0] : axis === "y" ? [0, -1, 0] : [0, 0, -1])]),
    update: (id, patch) => mutate((planes) => {
      if (!planes.some((plane) => plane.id === id)) throw new Error("선택한 단면이 없어졌어요.");
      return planes.map((plane) => plane.id === id ? { ...plane, ...patch, id: plane.id } : plane);
    }),
    remove: (id) => mutate((planes) => planes.filter((plane) => plane.id !== id)),
    faceCamera(id) {
      if (!studioBg3dSectionEditingAvailable(host) || host.isTransforming || !host.updateCameraLens) return "현재 카메라를 조작할 수 없어요.";
      const plane = host.physicsRuntimeSourceRef?.current.document.render.sectionPlanes?.find((item) => item.id === id);
      if (!plane) return "선택한 단면이 없어졌어요.";
      try { return host.updateCameraLens((view) => studioBg3dSectionFrontView(view, plane)) ? null : "단면 정면 카메라를 적용하지 못했어요."; }
      catch (cause) { return cause instanceof Error ? cause.message : "단면 정면 카메라를 계산하지 못했어요."; }
    },
  };
}
