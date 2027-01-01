import { readDrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { frameStudioBg3dPlacedEnvironmentCamera } from "./studio-bg3d-environment-camera";
import type { StudioBg3dLocationHost } from "./studio-bg3d-location-offer";
import { canFrameIncomingCast } from "./studio-stage-linked-cast";
import { getStudioBg3dBundledAssetKind, getStudioBg3dEnvironmentAssetByHash } from "./studio-bg3d-environment-catalog";
import type { StudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import { StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";
import type { planStageRecast } from "./studio-stage-recast";
import { studioStageLocationLight } from "./studio-stage-location-light";
import { planStageHandProp } from "./studio-stage-hand-prop";
import type { StudioStageScenery } from "../contracts/studio-bg3d-scene-document-constants";
import { resolveStudioBg3dEnvironmentSettings } from "../contracts/studio-bg3d-environment-settings";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { normalizeLighting } from "../contracts/studio-bg3d-scene-document-sections";
import { studioLocationSky } from "./studio-stage-setting-backdrop";
import { studioStageBackdrop, type StudioStageSkyId } from "./studio-stage-sky";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgViewportApi, StudioBg3dViewportFramingState } from "./studio-bg3d-camera-application";
import { applyOrDeferStudioBg3dHistoryCamera, type StudioBg3dPendingCameraTarget } from "./studio-bg3d-camera-history-transition";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import {
  isFiniteStudioBg3dNavigationView,
  isStillStudioBg3dNavigationView,
  sameStudioBg3dNavigationView,
} from "./studio-bg3d-camera-navigation-history";
import {
  isStudioBg3dCameraNearClip,
  isStudioBg3dOrthographicHeight,
  resolveStudioBg3dCameraUpVector,
} from "./studio-bg3d-camera-orientation";
import { resolveStudioBg3dCaptureFrame, type StudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { hasStudioBg3dTemplateContent } from "./studio-bg3d-measurement-template";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dCameraSettings, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

type ImportBindings = Pick<StudioBg3dModelImportActionsContext,
  "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef">;

/** 실행 취소가 참조하는 두 맵의 객체는 유지하고, 기록에 실패하면 양쪽 연결을 함께 돌린다. */
export function commitWithStageModelBindings(
  ctx: ImportBindings,
  attachments: ReadonlyMap<string, StudioBg3dModelAttachment>,
  storageIds: ReadonlyMap<string, string>,
  commit: () => void,
) {
  const previous = new Map(ctx.attachmentByStorageModelIdRef.current);
  const previousIds = new Map(ctx.storageModelIdByAttachmentIdRef.current);
  function apply(next: ReadonlyMap<string, StudioBg3dModelAttachment>, ids: ReadonlyMap<string, string>) {
    ctx.attachmentByStorageModelIdRef.current.clear();
    ctx.storageModelIdByAttachmentIdRef.current.clear();
    for (const [key, item] of next) ctx.attachmentByStorageModelIdRef.current.set(key, item);
    for (const [key, id] of ids) ctx.storageModelIdByAttachmentIdRef.current.set(key, id);
  }
  try {
    apply(attachments, storageIds);
    commit();
  } catch (error) {
    apply(previous, previousIds);
    throw error;
  }
}

export type StudioStageInitialCamera = Pick<StudioBg3dCameraSettings, "position" | "target" | "fovDegrees"> & {
  /** 첫 가구가 실제로 놓일 위치를 정한 뒤에만 계산한다. 원고에는 결과 구도만 남긴다. */
  readonly fitArrivingFloorProp?: (model: BgCustomModelInstance, cached: StudioBg3dModelRootCacheEntry,
    frame: StudioBg3dViewportFramingState) => StudioBg3dCameraSettings | null;
  readonly atmosphere?: StudioStageSkyId;
  readonly scenery?: StudioStageScenery;
  readonly backdropOnly?: true;
  readonly frameInsideSet?: true;
  /** 포즈 편집기에서 보던 실제 구도. 장면에는 이 화면에 맞춘 카메라 설정만 저장한다. */
  readonly sourceFrame?: {
    readonly aspect: number;
    readonly projection: "orthographic" | "perspective";
    readonly zoom: number;
    readonly orthographicHeight?: number;
    readonly nearClip: number;
    readonly up: readonly [number, number, number];
  };
  /** 카드의 세로 화각을 기준으로 한 투영 범위와 가장 먼 꼭짓점까지의 깊이(m). 첫 배치에만 쓴다. */
  readonly bundleFrame?: { readonly width: number; readonly height: number; readonly farDepth: number };
  readonly castGuide?: readonly [minX: number, maxX: number, cardLeft: number, cardRight: number, bottom: number, top: number];
};

export interface StudioStageImportSession {
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
  readonly allowInitialCamera: boolean;
  readonly allowInitialBackdrop?: boolean;
}

export interface StudioStageImportCameraContext {
  readonly viewportApiRef: { readonly current: Pick<BgViewportApi, "readFramingState" | "applyView"> | null };
  readonly pendingInitialCameraRef: StudioBg3dPendingCameraTarget;
  readonly isFresh: () => boolean;
  readonly canFrameEmptyStage?: () => boolean;
  readonly canDressIncomingCast?: (scene: ImportScene) => boolean;
  readonly readHistoryCamera?: () => StudioBg3dCameraSettings | undefined;
  readonly readOpeningCamera?: () => StudioBg3dCameraSettings | undefined;
}

type ImportScene = StudioBg3dModelImportActionsContext["physicsRuntimeSourceRef"]["current"];
type ImportCommitContext = Pick<StudioBg3dModelImportActionsContext,
  "stageCamera" | "commitImmediateHistoryTransition" | "replaceCanonicalDocumentState" | "setSelectedIds" | "setRefTick"
> & Partial<Pick<StudioBg3dModelImportActionsContext, "modelRootCacheRef" | "materialBackend">>;

/** 파일을 읽는 동안 구도를 조작했어도 모델 자체는 가져온다. 직접 지정한 카메라는 별도 경로다. */
export function stageOpeningView(ctx: Pick<ImportCommitContext, "stageCamera">,
  placements: StudioBg3dImportPlacements, camera: StudioStageInitialCamera | undefined) {
  const placement = placements[0];
  // 원화 입체 소품의 자동 확대는 빈 장면에만 적용한다. 연결 인물의 기존 구도와 명시적 카메라는 건드리지 않는다.
  const requiresEmptyStage = placement?.frameFirstActor
    || (placement?.source === "studio-generated" && placement.classification === "prop");
  return camera && requiresEmptyStage && ctx.stageCamera?.canFrameEmptyStage?.() === false ? undefined : camera;
}

const CARD_ASPECT = 960 / 612;
const DEFAULT_CAMERA = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;

/** 다운로드를 시작할 때와 장면을 바꾸기 직전에 모두 검사한다. 궤도 조작은 문서에 아직 없을 수 있다. */
export function readUneditedStudioStageView(ctx: StudioStageImportCameraContext, scene: ImportScene, strictLens = false) {
  const opening = ctx.readOpeningCamera?.();
  const initial = opening ?? DEFAULT_CAMERA;
  const matches = (view: StudioBg3dCameraSettings) => opening || strictLens
    ? isStillStudioBg3dNavigationView(view, initial) : sameStudioBg3dNavigationView(view, initial);
  if (!ctx.isFresh() || hasStudioBg3dTemplateContent(scene) || scene.document.nodes.length
    || scene.document.shots?.length || !matches(scene.document.camera)) return null;
  const pending = ctx.pendingInitialCameraRef.current;
  if (pending && !matches(pending)) return null;
  const viewport = ctx.viewportApiRef.current;
  if (!viewport) return { view: pending ?? scene.document.camera, viewportAspect: CARD_ASPECT };
  const frame = viewport.readFramingState();
  return frame && matches(frame.view) ? frame : null;
}

/** 최초 구도와 첫 장소는 같은 조건을 쓴다. 궤도 카메라의 최초 좌표 변환 오차만 허용한다. */
export function readIncomingActorAspect(h: StudioBg3dLocationHost, live: ImportScene, view: StudioBg3dCameraSettings) {
  if (h.cameraFrameLocked || h.initialScene || h.initialDataUrl || (h.cameraNavigation?.state.count ?? 0) > 1) return;
  const frame = readUneditedStudioStageView({
    viewportApiRef: h.viewportApiRef, pendingInitialCameraRef: h.pendingInitialCameraRef,
    isFresh: () => canFrameIncomingCast(h),
  }, live);
  if (!frame || !isStillStudioBg3dNavigationView(frame.view, view)
    || !isStillStudioBg3dNavigationView(view, DEFAULT_CAMERA)
    || !sameStudioBg3dNavigationView(live.document.camera, DEFAULT_CAMERA, 0)
    || h.pendingInitialCameraRef.current && !sameStudioBg3dNavigationView(h.pendingInitialCameraRef.current, DEFAULT_CAMERA, 0)) return;
  return frame.viewportAspect;
}

/**
 * 인물 전체가 들어가는 카메라 평행이동 범위를 구한다. 배역별 스킨을 매번 다시 읽지 않도록
 * 각 자리에서 가능한 모든 인물의 투영 경계를 카드 제작 시 미터 단위로 측정해 둔다.
 * 좌우 한계는 화면 폭 0과 카드 폭에서 잰 두 직선을 보간한다. 중간 폭에서도 안전한 쪽의 근사다.
 */
function fitPortraitCast(camera: StudioStageInitialCamera, ratio: number, scaleY: number): StudioBg3dCameraSettings | null {
  const { castGuide, position, target, fovDegrees } = camera;
  if (!castGuide || !castGuide.every(Number.isFinite)) return null;
  const [x0, x1, cardLeft, cardRight, bottom, top] = castGuide;
  const dy = position[1] - target[1];
  const dx = position[0] - target[0], dz = position[2] - target[2];
  const horizontal = Math.hypot(dx, dz), distance = Math.hypot(horizontal, dy);
  if (horizontal < 1e-6 || x1 < x0 || 1 / scaleY < 0.1) return null;
  // 양쪽에 5.5%씩 비운다. 인물을 옮기거나 렌즈를 기울이지 않는다.
  const v = Math.tan(fovDegrees * Math.PI / 360) * 0.89;
  const u = v * ratio;
  const left = x0 + (cardLeft - x0) * ratio / CARD_ASPECT;
  const right = x1 + (cardRight - x1) * ratio / CARD_ASPECT;
  const back = Math.max(0, (right - left) / (2 * u), (top - bottom) / (2 * v));
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  const center = clamp((CARD_ASPECT - ratio) / (CARD_ASPECT - 9 / 16), 0, 1);
  const sx = clamp((left + right) / 2 * center, right - u * back, left + u * back);
  // 뒤로 빠질 때 바닥과 천장 양쪽에 여유를 남긴다.
  const ideal = clamp((bottom + top) / 2 + 0.1, -0.05 * back, 0.05 * back);
  const sy = clamp(ideal, top - v * back, bottom + v * back);
  const x = dx / horizontal, z = dz / horizontal;
  const offset = [sx * z - sy * x * dy / distance, sy * horizontal / distance, -sx * x - sy * z * dy / distance];
  const eye = (i: 0 | 1 | 2) => position[i] + offset[i] + (position[i] - target[i]) * back / distance;
  const view: StudioBg3dCameraSettings = {
    ...DEFAULT_CAMERA, fovDegrees, zoom: 1 / scaleY,
    position: [eye(0), eye(1), eye(2)],
    target: [target[0] + offset[0], target[1] + offset[1], target[2] + offset[2]],
  };
  return isFiniteStudioBg3dNavigationView(view) ? view : null;
}

/** 인물과 카메라 사이의 거리를 바꾸면 앞뒤 인물 비례가 달라진다. 원래 화면 전체를 촬영 영역에 맞춘다. */
function fitPosedFigureCamera(
  camera: StudioStageInitialCamera,
  source: NonNullable<StudioStageInitialCamera["sourceFrame"]>,
  frame: StudioBg3dCaptureFrame,
): StudioBg3dCameraSettings | null {
  if (!source || !Number.isFinite(source.aspect) || source.aspect <= 0
    || !Number.isFinite(source.zoom) || source.zoom <= 0
    || (source.projection !== "orthographic" && source.projection !== "perspective")
    || !isStudioBg3dCameraNearClip(source.nearClip)
    || !Array.isArray(source.up) || source.up.length !== 3 || !source.up.every(Number.isFinite)
    || Math.abs(Math.hypot(...source.up) - 1) > 1e-6) return null;
  const { position, target } = camera;
  const { projection, nearClip, orthographicHeight } = source;
  const up = resolveStudioBg3dCameraUpVector({ position, target, up: source.up });
  const scale = frame.scaleY * Math.max(1, source.aspect / frame.aspectRatio);
  const requestedZoom = source.zoom / scale;
  if (!Number.isFinite(requestedZoom) || requestedZoom <= 0) return null;
  const zoom = Math.max(0.1, Math.min(100, requestedZoom));
  const view: StudioBg3dCameraSettings = {
    ...DEFAULT_CAMERA, position, target, fovDegrees: camera.fovDegrees, projection, nearClip, up, zoom,
  };
  // 원고의 확대 범위를 벗어나는 분량만 직교 높이 또는 세로 화각으로 옮긴다.
  const correction = zoom / requestedZoom;
  if (projection === "orthographic") {
    if (!isStudioBg3dOrthographicHeight(orthographicHeight)) return null;
    const height = orthographicHeight * correction;
    return isStudioBg3dOrthographicHeight(height) ? { ...view, orthographicHeight: height } : null;
  }
  if (correction === 1) return view;
  const fovDegrees = Math.atan(Math.tan(camera.fovDegrees * Math.PI / 360) * correction) * 360 / Math.PI;
  return fovDegrees >= 10 && fovDegrees <= 120 ? { ...view, fovDegrees } : null;
}

/** 세로 컷은 배역을 기준으로, 배경 단독과 가로 컷은 원래 카드 전체를 기준으로 잡는다. */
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
  if (camera.sourceFrame !== undefined) return fitPosedFigureCamera(camera, camera.sourceFrame, frame);
  if (camera.bundleFrame) {
    const { width, height, farDepth } = camera.bundleFrame;
    if (![width, height, farDepth].every(value => Number.isFinite(value) && value > 0)) return null;
    // 묶음의 가까운 소품과 먼 배경 사이 원근을 지킨다. 카메라를 뒤로 빼면 세로 컷에서 안개 너머로 이동한다.
    const scale = Math.max(width / frame.aspectRatio, height) * frame.scaleY;
    const zoom = Math.min(100, Math.max(0.1, 1 / scale));
    // 아주 좁은 창에서 가로로 내보내면 원고의 최소 줌을 넘는 분량만 화각으로 보정한다.
    const fovDegrees = scale <= 10 ? camera.fovDegrees
      : Math.atan(Math.tan(camera.fovDegrees * Math.PI / 360) * scale * zoom) * 360 / Math.PI;
    if (fovDegrees > 120) return null;
    return { ...DEFAULT_CAMERA, position: camera.position, target: camera.target, fovDegrees, zoom };
  }
  if (frame.aspectRatio <= 1 && camera.castGuide) {
    const portrait = fitPortraitCast(camera, frame.aspectRatio, frame.scaleY);
    if (portrait) return portrait;
  }
  // 실내에서 배경만 촬영하면 옆벽까지 넣으려고 카메라가 세트 밖으로 빠져나가지 않게 한다.
  const inside = camera.frameInsideSet && frame.scaleY <= 10;
  const distanceScale = inside ? Math.min(1.3, Math.max(1, CARD_ASPECT / frame.aspectRatio))
    : Math.max(1, frame.scaleY, CARD_ASPECT * frame.scaleX / viewportAspect);
  const { position, target, fovDegrees } = camera;
  const coordinate = (axis: 0 | 1 | 2) => target[axis] + (position[axis] - target[axis]) * distanceScale;
  const view: StudioBg3dCameraSettings = {
    ...DEFAULT_CAMERA,
    ...(inside ? { zoom: 1 / frame.scaleY } : {}),
    position: distanceScale === 1 ? position : [coordinate(0), coordinate(1), coordinate(2)],
    target,
    fovDegrees,
  };
  return isFiniteStudioBg3dNavigationView(view) ? view : null;
}

function planArrivingFloorPropView(ctx: ImportCommitContext, scene: ImportScene, model: BgCustomModelInstance,
  fit: NonNullable<StudioStageInitialCamera["fitArrivingFloorProp"]>) {
  const { stageCamera, modelRootCacheRef } = ctx;
  const cache = modelRootCacheRef?.current;
  if (!stageCamera?.viewportApiRef.current || !cache || stageCamera.pendingInitialCameraRef.current) return null;
  const cached = readStudioBg3dModelCacheEntry(cache, model.modelId, ctx.materialBackend);
  const frame = cached && readUneditedStudioStageView(stageCamera, scene, true);
  if (!cached || !frame) return null;
  const after = fit(model, cached, frame);
  const anchor = stageCamera.readHistoryCamera?.();
  const before = anchor && isStillStudioBg3dNavigationView(anchor, frame.view) ? anchor : scene.document.camera;
  return after && { before, after };
}

function applyInitialView(ctx: StudioStageImportCameraContext, scene: ImportScene, camera: StudioStageInitialCamera) {
  const frame = readUneditedStudioStageView(ctx, scene, camera.sourceFrame !== undefined);
  if (!frame) return null;
  const viewport = ctx.viewportApiRef.current;
  const { exportAspectRatio } = scene.document.output;
  const aspect = !viewport && camera.sourceFrame ? exportAspectRatio ?? camera.sourceFrame.aspect : frame.viewportAspect;
  const next = fitStudioStageInitialCamera(camera, aspect, exportAspectRatio);
  if (!next) return null;
  const anchor = ctx.readHistoryCamera?.();
  const previousPending = ctx.pendingInitialCameraRef.current;
  // 투영이 달라지면 장면 갱신과 함께 카메라도 교체된다. 기존 카메라에 적용하거나 실패한 조작을 재시도하지 않는다.
  const defer = !viewport || (camera.sourceFrame !== undefined
    && (frame.view.projection ?? "perspective") !== next.projection);
  if (viewport && !defer && !viewport.applyView(next)) return null;
  // 궤도 이동이 이미 기록된 경우 같은 구도에서 생긴 소수점 오차를 추가 편집으로 남기지 않는다.
  const before = anchor && sameStudioBg3dNavigationView(anchor, frame.view) ? anchor : scene.document.camera;
  return { before, after: next, previousPending, pending: defer ? next : null };
}

function hasDefaultStageLight(document: ImportScene["document"]) {
  const defaults = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  return !document.output.transparentBackground
    && jsonStructuresEqual(document.background, defaults.background)
    && jsonStructuresEqual(document.lighting, defaults.lighting);
}

interface IncomingCastState {
  readonly operation?: "insert" | "update";
  readonly initialScene?: unknown;
  readonly initialDataUrl?: string;
  readonly canRedo?: boolean;
  readonly liveSharedSceneSession?: {
    readonly characters?: readonly unknown[];
    readonly omittedCharacterCount?: number;
    readonly castBlocked?: boolean;
    readonly enteringElementId?: string;
    readonly enteringCast?: { readonly guests: readonly unknown[] };
  };
  readonly sharedCharacters?: readonly { readonly elementId: string }[];
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly genericModelClassifications?: ReadonlyMap<string, string>;
  readonly historyRef?: StudioBg3dModelImportActionsContext["historyRef"];
}

/** 상대역 배치도 실행 취소 이력을 만든다. 인물과 카메라는 그대로 두고 첫 장소의 환경만 허용한다. */
export function canDressIncomingStageCast(host: IncomingCastState, scene: ImportScene): boolean {
  const session = host.liveSharedSceneSession;
  const lead = session?.enteringElementId;
  const guests = session?.enteringCast?.guests.length;
  const { document, customModels } = scene;
  // 포즈 편집기에서 두 인형을 함께 보냈거나 첫 인물만 가져온 새 장면도 같은 기준으로 꾸민다.
  const standalone = !lead && !session?.enteringCast && !session?.castBlocked && !session?.characters?.length
    && !session?.omittedCharacterCount && !host.sharedCharacters?.length && !host.sharedCharacterCaptureElementIds?.length
    && customModels.length >= 1 && customModels.length <= 2 && customModels.every(model => model.visible !== false);
  const connected = lead && host.sharedCharacters?.length === 1 && host.sharedCharacters[0].elementId === lead
    && host.sharedCharacterCaptureElementIds?.length === 1 && host.sharedCharacterCaptureElementIds[0] === lead
    && guests && guests <= 2 && guests === customModels.length;
  if (host.operation !== "insert" || host.initialScene || host.initialDataUrl || host.canRedo
    || (!standalone && !connected) || document.shots?.length
    || !hasDefaultStageLight(document) || hasStudioBg3dTemplateContent({ ...scene, customModels: [] })) return false;
  if (customModels.some(model => host.genericModelClassifications?.get(model.modelId) !== "character")
    || document.nodes.some(node => node.kind !== "model" || !customModels.some(model => model.id === node.id))) return false;
  // 기존 배경을 지운 뒤 다시 장소를 넣어도 첫 추가로 간주하지 않는다.
  return !host.historyRef?.current.some(state => state.primitives.length || state.customModels.some(previous =>
    !customModels.some(model => previous.id === model.id && (
      previous.modelId === model.modelId
      || (standalone && host.genericModelClassifications?.get(previous.modelId) === "character")
    ))));
}

type FirstLocationHost = IncomingCastState & {
  readonly canUndo?: boolean;
  readonly transparentInsert?: boolean;
  readonly cameraFrameLocked?: boolean;
};

/** 천장이나 벽 안에서 시작하지 않게 한다. 원고나 뷰포트에 남은 수동 구도가 우선이다. */
export function frameFirstStudioLocation(
  host: FirstLocationHost,
  scene: ImportScene,
  ctx: Pick<StudioStageImportCameraContext, "viewportApiRef" | "pendingInitialCameraRef">,
  model: BgCustomModelInstance,
  source: Parameters<typeof frameStudioBg3dPlacedEnvironmentCamera>[3] | undefined,
  hash: string,
) {
  if (!source || host.cameraFrameLocked || host.sharedCharacters?.length
    || host.liveSharedSceneSession?.enteringElementId) return null;
  const asset = getStudioBg3dEnvironmentAssetByHash(hash);
  if (!asset || getStudioBg3dBundledAssetKind(asset.id) !== "environment") return null;
  const frame = readUneditedStudioStageView({
    ...ctx,
    isFresh: () => host.operation === "insert" && !host.initialScene && !host.initialDataUrl && !host.canUndo && !host.canRedo,
  }, scene);
  if (!frame) return null;
  const after = frameStudioBg3dPlacedEnvironmentCamera(asset.camera, frame.view, model, source);
  return after && isFiniteStudioBg3dNavigationView(after) ? { before: frame.view, after, rotation: model.rotation } : null;
}

type LocationSetting = Pick<StudioStageInitialCamera, "atmosphere" | "scenery" | "backdropOnly" | "bundleFrame"> & {
  readonly fog?: readonly [near: number, far: number];
};

/** 첫 장소와 원경을 함께 한 번만 기록한다. 원고를 다시 열거나 이전 편집을 되돌린 뒤에는 개입하지 않는다. */
export function firstStudioLocationLight(
  host: FirstLocationHost,
  scene: ImportScene,
  hash: string,
  initialView?: ReturnType<typeof frameFirstStudioLocation>,
) {
  if (host.operation !== "insert" || host.initialScene || host.initialDataUrl || host.canRedo || host.transparentInsert
    || scene.document.shots?.length || !hasDefaultStageLight(scene.document)) return null;
  const asset = getStudioBg3dEnvironmentAssetByHash(hash);
  const preset = asset && studioLocationSky(asset);
  // 장소별 조명은 추천 구도를 잡을 수 있는 빈 원고에 한 번만 적용한다.
  const hasContent = host.canUndo || scene.document.nodes.length > 0 || hasStudioBg3dTemplateContent(scene);
  const studioLight = asset && initialView && !host.cameraFrameLocked && !hasContent
    && jsonStructuresEqual(scene.document.render, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.render)
    ? studioStageLocationLight(asset.id, initialView.rotation, scene.document) : null;
  if (!preset) return studioLight;
  if (hasContent && !canDressIncomingStageCast(host, scene)) return null;
  const light = initialStageLight(scene.document, preset);
  if (light && studioLight) return { ...light, lighting: studioLight.lighting };
  if (light && asset && preset.scenery === "mountains" && Math.hypot(asset.bounds[0], asset.bounds[2]) > 16) {
    // 대형 실내에서는 창밖으로 물러난 산자락까지 안개가 닿아야 한다.
    return { ...light, background: { ...light.background, fogNear: 14, fogFar: 58 } };
  }
  return light;
}

/** 사용자가 이미 손본 조명이나 배경은 빈 원고라도 그대로 유지한다. */
function initialStageLight(document: ImportScene["document"], camera: LocationSetting | undefined) {
  const { atmosphere, scenery } = camera ?? {};
  if (!atmosphere || !hasDefaultStageLight(document)) return null;
  const { lighting } = document;
  const backdrop = studioStageBackdrop(atmosphere, scenery, camera?.backdropOnly ? 0 : camera?.bundleFrame?.farDepth);
  return {
    background: {
      ...document.background, ...backdrop, ...(scenery && { stageScenery: scenery }),
      ...(camera?.fog && { fogNear: camera.fog[0], fogFar: camera.fog[1] }),
    },
    lighting: normalizeLighting({
      ...lighting,
      // 하늘의 색을 약하게 반사해 흰 털과 밝은 의상에도 명암이 남도록 한다.
      environment: { ...resolveStudioBg3dEnvironmentSettings(lighting), intensity: 0.2 },
      ambientColor: "#fff6ee", ambientIntensity: 1.25,
      key: { ...lighting.key, direction: [-3.2, 5.8, 3.2], color: "#ffe5c6", intensity: 1.8 },
      fill: { ...lighting.fill, direction: [2, 1.2, -2], color: "#d5e3ff", intensity: 0.93 },
    }),
  };
}

/** 첨부 목록을 교체하기 전 인물까지 검증해 실패할 때 소품만 남지 않도록 한다. */
export function planImportedStageGrip(
  ctx: Pick<Parameters<typeof planStageHandProp>[0], "modelRootCacheRef" | "physicsRuntimeSourceRef">
    & Pick<StudioBg3dModelImportActionsContext, "materialBackend">,
  requested: StudioBg3dImportPlacements,
  placements: readonly BgCustomModelInstance[],
  guarded: boolean,
) {
  const target = requested[0]?.gripTarget;
  if (!target) return;
  const prop = placements[0];
  const pair = guarded && requested.length === 1 && placements.length === 1 && prop && planStageHandProp({
    physicsRuntimeSourceRef: ctx.physicsRuntimeSourceRef, modelRootCacheRef: ctx.modelRootCacheRef,
    backend: ctx.materialBackend, blocked: false,
  }, { ...target, propId: prop.id, propModelId: prop.modelId }, prop);
  if (!pair) throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
    "선택한 인물과 손이 바뀌었거나 소품을 들 수 없어요. 인물을 확인하고 다시 시도해 주세요.");
  return pair;
}

/** 자세를 맞춘 두 인형이 한쪽만 움직이지 않게 한다. 소품 묶음은 기존 선택 방식을 따른다. */
function importedDrawingPair(ctx: ImportCommitContext, placements: readonly BgCustomModelInstance[]) {
  const cache = ctx.modelRootCacheRef?.current;
  if (!cache || placements.length !== 2) return null;
  const members = new Map<string, string>();
  for (const model of placements) {
    const entry = readStudioBg3dModelCacheEntry(cache, model.modelId, ctx.materialBackend);
    const figure = entry && readDrawingFigure(entry.root);
    if (!figure || model.parentId || model.locked || model.visible === false) return null;
    members.set(figure.id, model.id);
  }
  const lead = members.get("lead"), partner = members.get("partner");
  return lead && partner && lead !== partner ? new Set([lead, partner]) : null;
}

/** 영구 보관함과 세션 임시 배치가 모델 묶음과 구도를 한 번에 적용하고 되돌린다. */
export function commitStudioBg3dModelImport(
  ctx: ImportCommitContext,
  current: ImportScene,
  placements: readonly BgCustomModelInstance[],
  initialCamera?: StudioStageInitialCamera,
  beforeReplacement?: ImportScene,
  grip?: ReturnType<typeof planImportedStageGrip>,
  recast?: ReturnType<typeof planStageRecast>,
): void {
  if (recast) {
    const { before, customModels, command, document, instanceId } = recast;
    ctx.commitImmediateHistoryTransition(before.primitives, customModels, document, before, command);
    ctx.replaceCanonicalDocumentState({ customModels, document });
    ctx.setSelectedIds(new Set([instanceId]));
    ctx.setRefTick(n => n + 1);
    return;
  }
  const selected = grip?.[0] ?? placements[placements.length - 1];
  if (!selected) return;
  const pair = grip || beforeReplacement ? null : importedDrawingPair(ctx, placements);
  const selection = pair ?? new Set([selected.id]);
  const customModels = grip
    ? [...current.customModels.map(item => item.id === selected.id ? selected : item), grip[1]]
    : [...current.customModels, ...placements];
  const floorPropView = !beforeReplacement && !grip && placements.length === 1 && initialCamera?.fitArrivingFloorProp
    ? planArrivingFloorPropView(ctx, current, selected, initialCamera.fitArrivingFloorProp) : null;
  const initialView = !beforeReplacement && initialCamera && !initialCamera.fitArrivingFloorProp && !initialCamera.backdropOnly && ctx.stageCamera
    ? applyInitialView(ctx.stageCamera, current, initialCamera) : null;
  const view = floorPropView ?? initialView;
  const backdropOnly = !beforeReplacement && initialCamera?.backdropOnly && ctx.stageCamera?.canDressIncomingCast?.(current);
  const light = initialView || backdropOnly ? initialStageLight(current.document, initialCamera) : null;
  const document = view || light
    ? { ...current.document, ...light, ...(view ? { camera: view.after } : {}) }
    : current.document;
  const before = beforeReplacement ?? {
    primitives: current.primitives, customModels: current.customModels,
    document: view ? { ...current.document, camera: view.before } : current.document,
  };
  ctx.commitImmediateHistoryTransition(current.primitives, customModels, document, before, {
    commandId: grip ? "studio.bg3d.hand.prop" : beforeReplacement ? "studio.bg3d.model.replace-background" : "studio.bg3d.model.import",
    label: grip ? "손에 소품 들기" : beforeReplacement ? "선택한 배경 교체" : "3D 모델 가져오기", source: "menu",
    ...(!beforeReplacement && !grip && { selectionAfter: selection }),
    ...(view ? { preserveBeforeCamera: true } : {}),
  });
  // 이력 기록에 성공하고 그동안 새 복원 요청이 들어오지 않은 경우에만 다음 뷰포트로 넘긴다.
  if (initialView && ctx.stageCamera && ctx.stageCamera.pendingInitialCameraRef.current === initialView.previousPending) {
    ctx.stageCamera.pendingInitialCameraRef.current = initialView.pending;
  }
  ctx.replaceCanonicalDocumentState({
    ...(beforeReplacement && beforeReplacement.primitives.length !== current.primitives.length && { primitives: current.primitives }),
    customModels, ...(view || light || beforeReplacement ? { document } : {}),
  });
  if (floorPropView && ctx.stageCamera && !ctx.stageCamera.pendingInitialCameraRef.current) {
    applyOrDeferStudioBg3dHistoryCamera(ctx.stageCamera.viewportApiRef.current, ctx.stageCamera.pendingInitialCameraRef, floorPropView.after);
  }
  ctx.setSelectedIds(selection);
  ctx.setRefTick((n) => n + 1);
}
