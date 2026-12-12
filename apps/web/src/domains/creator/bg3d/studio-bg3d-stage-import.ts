import type { StudioStageScenery } from "../contracts/studio-bg3d-scene-document-constants";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { normalizeLighting } from "../contracts/studio-bg3d-scene-document-sections";
import { studioStageBackdrop, type StudioStageSkyId } from "./studio-stage-sky";
import type { BgCustomModelInstance } from "../studio-background-3d-model";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import type { StudioBg3dPendingCameraTarget } from "./studio-bg3d-camera-history-transition";
import {
  isFiniteStudioBg3dNavigationView,
  sameStudioBg3dNavigationView,
} from "./studio-bg3d-camera-navigation-history";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { hasStudioBg3dTemplateContent } from "./studio-bg3d-measurement-template";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export type StudioStageInitialCamera = Pick<StudioBg3dCameraSettings, "position" | "target" | "fovDegrees"> & {
  readonly atmosphere?: StudioStageSkyId;
  readonly scenery?: StudioStageScenery;
};

export interface StudioStageImportSession {
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
  readonly allowInitialCamera: boolean;
}

export interface StudioStageImportCameraContext {
  readonly viewportApiRef: { readonly current: Pick<BgViewportApi, "readFramingState" | "applyView"> | null };
  readonly pendingInitialCameraRef: StudioBg3dPendingCameraTarget;
  readonly isFresh: () => boolean;
  readonly readHistoryCamera?: () => StudioBg3dCameraSettings | undefined;
}

type ImportScene = StudioBg3dModelImportActionsContext["physicsRuntimeSourceRef"]["current"];
type ImportCommitContext = Pick<StudioBg3dModelImportActionsContext,
  "stageCamera" | "commitImmediateHistoryTransition" | "replaceCanonicalDocumentState" | "setSelectedIds" | "setRefTick"
>;

const CARD_ASPECT = 960 / 612;
const DEFAULT_CAMERA = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;

/** 다운로드를 시작할 때와 장면을 바꾸기 직전에 모두 검사한다. 궤도 조작은 문서에 아직 없을 수 있다. */
export function readUneditedStudioStageView(ctx: StudioStageImportCameraContext, scene: ImportScene) {
  if (!ctx.isFresh() || hasStudioBg3dTemplateContent(scene) || scene.document.nodes.length
    || scene.document.shots?.length || !sameStudioBg3dNavigationView(scene.document.camera, DEFAULT_CAMERA)) return null;
  const pending = ctx.pendingInitialCameraRef.current;
  if (pending && !sameStudioBg3dNavigationView(pending, DEFAULT_CAMERA)) return null;
  const viewport = ctx.viewportApiRef.current;
  if (!viewport) return { view: pending ?? scene.document.camera, viewportAspect: CARD_ASPECT };
  const frame = viewport.readFramingState();
  return frame && sameStudioBg3dNavigationView(frame.view, DEFAULT_CAMERA) ? frame : null;
}

/** 카드와 같은 시선·화각을 유지하고, 캡처 사각형에서 잘리는 만큼만 시선을 따라 물러난다. */
export function fitStudioStageInitialCamera(
  camera: StudioStageInitialCamera,
  viewportAspect: number,
  exportAspectRatio?: number | null,
): StudioBg3dCameraSettings | null {
  const frame = resolveStudioBg3dCaptureFrame({
    viewportWidth: viewportAspect * 1_000,
    viewportHeight: 1_000,
    aspectRatio: exportAspectRatio,
  });
  if (!frame || camera.fovDegrees < 10 || camera.fovDegrees > 120
    || !isFiniteStudioBg3dNavigationView(camera)) return null;
  const distanceScale = Math.max(1, frame.scaleY, CARD_ASPECT * frame.scaleX / viewportAspect);
  const { position, target, fovDegrees } = camera;
  const coordinate = (axis: 0 | 1 | 2) => target[axis] + (position[axis] - target[axis]) * distanceScale;
  const view: StudioBg3dCameraSettings = {
    ...DEFAULT_CAMERA,
    position: distanceScale === 1 ? position : [coordinate(0), coordinate(1), coordinate(2)],
    target,
    fovDegrees,
  };
  return isFiniteStudioBg3dNavigationView(view) ? view : null;
}

function applyInitialView(ctx: StudioStageImportCameraContext, scene: ImportScene, camera: StudioStageInitialCamera) {
  const frame = readUneditedStudioStageView(ctx, scene);
  if (!frame) return null;
  const next = fitStudioStageInitialCamera(camera, frame.viewportAspect, scene.document.output.exportAspectRatio);
  if (!next) return null;
  const viewport = ctx.viewportApiRef.current;
  const anchor = ctx.readHistoryCamera?.();
  if (viewport && !viewport.applyView(next)) return null;
  ctx.pendingInitialCameraRef.current = viewport ? null : next;
  // 궤도 이동이 이미 기록된 경우 같은 구도에서 생긴 소수점 오차를 추가 편집으로 남기지 않는다.
  const before = anchor && sameStudioBg3dNavigationView(anchor, frame.view) ? anchor : scene.document.camera;
  return { before, after: next };
}

/** 사용자가 이미 손본 조명이나 배경은 빈 원고라도 그대로 유지한다. */
function initialStageLight(document: ImportScene["document"], camera: StudioStageInitialCamera | undefined) {
  const { atmosphere, scenery } = camera ?? {};
  const defaults = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  if (!atmosphere || document.output.transparentBackground
    || !jsonStructuresEqual(document.background, defaults.background)
    || !jsonStructuresEqual(document.lighting, defaults.lighting)) return {};
  const { lighting } = document;
  return {
    background: { ...document.background, ...studioStageBackdrop(atmosphere), ...(scenery && { stageScenery: scenery }) },
    lighting: normalizeLighting({
      ...lighting,
      ambientColor: "#fff6ee", ambientIntensity: 1.55,
      key: { ...lighting.key, direction: [-3.2, 5.8, 3.2], color: "#ffe5c6", intensity: 1.8 },
      fill: { ...lighting.fill, direction: [2, 1.2, -2], color: "#d5e3ff", intensity: 0.93 },
    }),
  };
}

/** 영구 보관함과 세션 임시 배치가 모델 묶음과 구도를 한 번에 적용하고 되돌린다. */
export function commitStudioBg3dModelImport(
  ctx: ImportCommitContext,
  current: ImportScene,
  placements: readonly BgCustomModelInstance[],
  initialCamera?: StudioStageInitialCamera,
  beforeReplacement?: ImportScene,
): void {
  const selected = placements[placements.length - 1];
  if (!selected) return;
  const customModels = [...current.customModels, ...placements];
  const view = !beforeReplacement && initialCamera && ctx.stageCamera ? applyInitialView(ctx.stageCamera, current, initialCamera) : null;
  const document = view
    ? { ...current.document, ...initialStageLight(current.document, initialCamera), camera: view.after }
    : current.document;
  const before = beforeReplacement ?? {
    primitives: current.primitives, customModels: current.customModels,
    document: view ? { ...current.document, camera: view.before } : current.document,
  };
  ctx.commitImmediateHistoryTransition(current.primitives, customModels, document, before, {
    commandId: beforeReplacement ? "studio.bg3d.model.replace-background" : "studio.bg3d.model.import",
    label: beforeReplacement ? "선택한 배경 교체" : "3D 모델 가져오기", source: "menu",
    ...(view ? { preserveBeforeCamera: true } : {}),
  });
  ctx.replaceCanonicalDocumentState({ customModels, ...(view || beforeReplacement ? { document } : {}) });
  ctx.setSelectedIds(new Set([selected.id]));
  ctx.setRefTick((n) => n + 1);
}
