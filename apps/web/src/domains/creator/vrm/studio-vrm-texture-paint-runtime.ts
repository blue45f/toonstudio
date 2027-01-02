import type * as THREE from "three";

import { StudioVrmPaintMaterialView } from "./studio-vrm-paint-material-view";
import { runStudioVrmTextureFillWorker } from "./studio-vrm-texture-fill-worker-client";
import { precomputeStudioVrmTextureGeometryIndex } from "./studio-vrm-texture-geometry-index";
import { canonicalizeStudioVrmTexturePaintChannel, type StudioVrmTexturePaintChannel } from "./studio-vrm-texture-paint-channel";
import { createStudioVrmOpRectScratch } from "./studio-vrm-texture-paint-fill-bake";
import { createStudioVrmTexturePaintDirtyRectSync } from "./studio-vrm-texture-paint-gpu-upload";
import {
  DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS,
  STUDIO_VRM_TEXTURE_PAINT_STANDARD_GEOMETRY_MAX_TRIANGLES,
  STUDIO_VRM_TEXTURE_PAINT_TARGET_RESIDENT_RGBA_COPIES,
  boundedByteBudget,
  boundedInteger,
  canonicalizeStudioVrmSurfaceIslandId,
  estimateStudioVrmTexturePaintTargetResidentBytes,
  logicalRgbaToResidentBytes,
  saturatedByteSum,
  success,
  type StudioVrmTexturePaintHistorySnapshot,
  type StudioVrmTexturePaintRuntimeError,
  type StudioVrmTexturePaintRuntimeErrorCode,
  type StudioVrmTexturePaintRuntimeGuidance,
  type StudioVrmTexturePaintRuntimeGuidanceCode,
  type StudioVrmTexturePaintRuntimeResult,
  type StudioVrmTexturePaintRuntimeSnapshot,
  type StudioVrmTexturePaintRuntimeStatus,
  type StudioVrmTexturePaintTargetSnapshot,
} from "./studio-vrm-texture-paint-history-snapshot";
import { StudioVrmTexturePaintMaterialChannels, studioVrmMaterialSupportsPaintChannel } from "./studio-vrm-texture-paint-material";
import { collectSceneMaterialBindings, rebindPaintedTargetsToScene, type BaseColorMaterial } from "./studio-vrm-texture-paint-material-bindings";
import type { StudioVrmSurfacePaintSettings } from "./studio-vrm-scene-document";
import type { StudioVrmPaintPresentation } from "./studio-vrm-texture-paint-presentation";
import {
  createDefaultImageReader,
  defaultCanvasFactory,
  markMaterialChanged,
  pixelsEqual,
  type StudioVrmTexturePaintCanvasFactory,
  type StudioVrmTexturePaintColorSample,
  type StudioVrmTexturePaintImageReader,
  type StudioVrmTexturePaintReadableImage,
  type StudioVrmTexturePaintSurfaceProjection,
} from "./studio-vrm-texture-paint-projection";
import {
  exportPaintedTargetsFromState,
  rehydrateTargetInState,
  replaceDocumentTargetsInState,
} from "./texture-paint-runtime/document-sync";
import {
  cancelSurfaceBrushSessionInState,
  commitSurfaceBrushSessionInState,
  fillOnSurfaceInState,
  prepareBrushOnSurfaceInState,
  resolveSurfaceBrushHitInState,
} from "./texture-paint-runtime/fill-and-surface-session";
import { prewarmSceneGeometry, resolveBaseColorHit, sampleBaseColorInState } from "./texture-paint-runtime/hit-resolution";
import {
  presentationBytesOf,
  type CreateStudioVrmTexturePaintRuntimeOptions,
  type NormalizedRuntimeOptions,
  type RuntimeState,
  type StudioVrmTextureFillRunner,
  type StudioVrmTexturePaintColorSampleInput,
  type StudioVrmTexturePaintExportTarget,
  type StudioVrmTexturePaintFillInput,
  type StudioVrmTexturePaintGeometryPrecomputer,
  type StudioVrmTexturePaintPreparedSurface,
  type StudioVrmTexturePaintRayHit,
  type StudioVrmTexturePaintRehydrateTarget,
  type StudioVrmTexturePaintRuntimeListener,
  type StudioVrmTexturePaintStrokeBegin,
  type StudioVrmTexturePaintStrokeMove,
  type StudioVrmTexturePaintSurfaceCommitInput,
  type StudioVrmTexturePaintSurfaceCommitReceipt,
  type StudioVrmTexturePaintSurfacePrepareInput,
  type StudioVrmTexturePaintSurfaceSession,
} from "./texture-paint-runtime/runtime-contracts";
import {
  beginStrokeOnSurfaceInState,
  cancelStrokeInState,
  commitStrokeInState,
  moveStrokeInState,
} from "./texture-paint-runtime/stroke-operations";
import {
  createRuntimeSnapshot,
  disposeRuntimeState,
  failRuntime,
  publishRuntimeState,
  redoRuntimeHistory,
  resetActiveTargetState,
  undoRuntimeHistory,
} from "./texture-paint-runtime/target-lifecycle";

export {
  DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS,
  STUDIO_VRM_TEXTURE_PAINT_STANDARD_GEOMETRY_MAX_TRIANGLES,
  STUDIO_VRM_TEXTURE_PAINT_TARGET_RESIDENT_RGBA_COPIES,
  canonicalizeStudioVrmSurfaceIslandId,
  estimateStudioVrmTexturePaintTargetResidentBytes,
};
export {
  STUDIO_VRM_TEXTURE_PAINT_BASE_COLOR_SLOT,
  STUDIO_VRM_TEXTURE_PAINT_MATERIAL_LOCATOR_USER_DATA_KEY,
  stampStudioVrmTexturePaintMaterialLocator,
} from "./studio-vrm-texture-paint-binding";
export type { StudioVrmTexturePaintBindingDescriptor } from "./studio-vrm-texture-paint-binding";
export type {
  CreateStudioVrmTexturePaintRuntimeOptions,
  StudioVrmTextureFillRunner,
  StudioVrmTexturePaintCanvasFactory,
  StudioVrmTexturePaintColorSample,
  StudioVrmTexturePaintColorSampleInput,
  StudioVrmTexturePaintExportTarget,
  StudioVrmTexturePaintFillInput,
  StudioVrmTexturePaintGeometryPrecomputer,
  StudioVrmTexturePaintHistorySnapshot,
  StudioVrmTexturePaintImageReader,
  StudioVrmTexturePaintPreparedSurface,
  StudioVrmTexturePaintRayHit,
  StudioVrmTexturePaintReadableImage,
  StudioVrmTexturePaintRehydrateTarget,
  StudioVrmTexturePaintRuntimeError,
  StudioVrmTexturePaintRuntimeErrorCode,
  StudioVrmTexturePaintRuntimeGuidance,
  StudioVrmTexturePaintRuntimeGuidanceCode,
  StudioVrmTexturePaintRuntimeListener,
  StudioVrmTexturePaintRuntimeResult,
  StudioVrmTexturePaintRuntimeSnapshot,
  StudioVrmTexturePaintRuntimeStatus,
  StudioVrmTexturePaintStrokeBegin,
  StudioVrmTexturePaintStrokeMove,
  StudioVrmTexturePaintSurfaceCommitInput,
  StudioVrmTexturePaintSurfaceCommitReceipt,
  StudioVrmTexturePaintSurfacePrepareInput,
  StudioVrmTexturePaintSurfaceProjection,
  StudioVrmTexturePaintSurfaceSession,
  StudioVrmTexturePaintTargetSnapshot,
};

function normalizeOptions(
  options: CreateStudioVrmTexturePaintRuntimeOptions,
): NormalizedRuntimeOptions {
  const createCanvas = options.createCanvas ?? defaultCanvasFactory;
  const maxHistoryBytes = boundedByteBudget(
    options.maxHistoryBytes,
    DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxHistoryBytes,
  );
  const legacyTargetRgbaBytes = boundedByteBudget(
    options.maxTargetRgbaBytes,
    DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxTargetRgbaBytes,
  );
  const maxTargetResidentBytes =
    options.maxTargetResidentBytes === undefined
      ? logicalRgbaToResidentBytes(legacyTargetRgbaBytes)
      : boundedByteBudget(
          options.maxTargetResidentBytes,
          DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxTargetResidentBytes,
        );
  const legacyAggregateRgbaBytes = boundedByteBudget(
    options.maxAggregateRgbaBytes,
    DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxAggregateRgbaBytes,
  );
  const aggregateResidentFallback = options.maxAggregateRgbaBytes === undefined
    ? saturatedByteSum(maxTargetResidentBytes, maxTargetResidentBytes, maxHistoryBytes)
    : saturatedByteSum(logicalRgbaToResidentBytes(legacyAggregateRgbaBytes), maxHistoryBytes);
  return Object.freeze({
    maxTargetResidentBytes,
    maxAggregateResidentBytes: boundedByteBudget(
      options.maxAggregateResidentBytes,
      aggregateResidentFallback,
    ),
    maxGeometryIndexTriangles: boundedInteger(
      options.maxGeometryIndexTriangles,
      DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxGeometryIndexTriangles,
      0,
    ),
    maxConcurrentReads: boundedInteger(
      options.maxConcurrentReads,
      DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxConcurrentReads,
      1,
    ),
    maxHistoryEntries: boundedInteger(
      options.maxHistoryEntries,
      DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxHistoryEntries,
      1,
    ),
    maxHistoryBytes,
    maxStrokeSamples: boundedInteger(
      options.maxStrokeSamples,
      DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.maxStrokeSamples,
      2,
    ),
    undoTileSize: boundedInteger(
      options.undoTileSize,
      DEFAULT_STUDIO_VRM_TEXTURE_PAINT_RUNTIME_LIMITS.undoTileSize,
      1,
    ),
    createCanvas,
    readTextureImage: options.readTextureImage ?? createDefaultImageReader(createCanvas),
    runTextureFill: options.runTextureFill ?? runStudioVrmTextureFillWorker,
    precomputeGeometryIndex: options.precomputeGeometryIndex ?? precomputeStudioVrmTextureGeometryIndex,
    renderer: options.renderer ?? null,
    gpuDevice: options.gpuDevice ?? null,
    resolveGpuTexture: options.resolveGpuTexture ?? null,
  });
}

export class StudioVrmTexturePaintRuntime {
  private readonly state: RuntimeState;

  constructor(
    scene: THREE.Object3D,
    options: CreateStudioVrmTexturePaintRuntimeOptions = {},
  ) {
    const materialChannels = new StudioVrmTexturePaintMaterialChannels();
    const state: RuntimeState = {
      scene,
      materialChannels,
      selectedChannel: "baseColor",
      supportedPaintChannels: Object.freeze([...materialChannels.supportedChannels(scene)]),
      options: normalizeOptions(options),
      dirtyRectSync: createStudioVrmTexturePaintDirtyRectSync(),
      opRectScratch: createStudioVrmOpRectScratch(),
      presentation: null,
      restoredPaint: null,
      promotedBindings: new Set(),
      promoting: new Map(),
      targetsByOriginal: new Map(),
      targetsByPainted: new Map(),
      targets: [],
      listeners: new Set(),
      geometryPrewarmController: new AbortController(),
      inFlightReadControllers: new Set(),
      inFlightReadsBySource: new Map(),
      inFlightReadCount: 0,
      history: { past: [], future: [], bytes: 0 },
      aggregateRgbaBytes: 0,
      aggregateTargetResidentBytes: 0,
      materialView: new StudioVrmPaintMaterialView(collectSceneMaterialBindings(scene)),
      selectedTarget: null,
      sampling: null,
      filling: null,
      pending: null,
      active: null,
      surfaceSession: null,
      surfaceSessionSequence: 0,
      lastError: null,
      lastGuidance: null,
      disposed: false,
      contentRevision: 0,
      snapshot: null!,
    };
    state.snapshot = createRuntimeSnapshot(state);
    this.state = state;
    void prewarmSceneGeometry(this.state);
  }

  /** 같은 모델 세션에서 검증된 PNG만 재사용한다. 작성 중인 세션 위에는 다른 문서를 덮지 않는다. */
  attachPaintPresentation(presentation: StudioVrmPaintPresentation, settings: StudioVrmSurfacePaintSettings) {
    const s = this.state;
    if (s.disposed || s.presentation || s.targets.length || s.inFlightReadCount
      || s.pending || s.active || s.filling || s.surfaceSession || s.sampling) {
      presentation.dispose();
      throw new Error("채색을 복원하는 동안 모델이나 편집 세션이 바뀌었어요.");
    }
    s.presentation = presentation;
    s.restoredPaint = settings;
    publishRuntimeState(s);
  }

  hasPaintPresentation() { return this.state.presentation !== null; }

  hasExportablePaintSurface() {
    return this.hasPaintPresentation() || this.state.targets.some((t) => t.valid && !pixelsEqual(t.imageData.data, t.originalPixels));
  }

  refreshMaterialBindings(): void {
    const s = this.state;
    if (s.disposed) return;
    const bindings = collectSceneMaterialBindings(s.scene);
    const viewChanged = s.materialView.sync(bindings);
    const targetChanged = rebindPaintedTargetsToScene(s.scene, bindings, s.targets, s.materialChannels, markMaterialChanged);
    if (viewChanged || targetChanged) publishRuntimeState(s);
  }

  getRestoredPaintBindings() {
    return this.state.restoredPaint?.textures.map((texture) => ({
      texture,
      promoted: this.state.promotedBindings.has(texture.materialLocator + "\0" + texture.textureSlot),
    })) ?? [];
  }

  get presentationBytes(): number {
    return presentationBytesOf(this.state);
  }

  private get contentRevision(): number { return this.state.contentRevision; }
  private set contentRevision(value: number) { this.state.contentRevision = value; }

  /** 실제 hit에서만 기존 PNG를 브러시 대상으로 전환한다. 준비·취소 실패 시 원래 표시를 복원한다. */
  private async editPresentedSurface<T>(hit: StudioVrmTexturePaintRayHit,
    edit: () => Promise<StudioVrmTexturePaintRuntimeResult<T>>): Promise<StudioVrmTexturePaintRuntimeResult<T>> {
    const s = this.state;
    if (!s.presentation || s.disposed || s.pending || s.active || s.surfaceSession || s.filling || s.sampling) return edit();
    const validated = resolveBaseColorHit(s, hit);
    if (!validated.ok) return failRuntime(s, validated.error.code);
    const { material } = validated.value;
    const lease = s.presentation.release(material, s.selectedChannel);
    if (!lease) return edit();
    let source: THREE.Texture | null = null;
    try {
      source = s.materialChannels.get(material, s.selectedChannel);
      if (!source) return failRuntime(s, "map-missing");
      s.promoting.set(source, lease);
      return await edit();
    } finally {
      if (source) s.promoting.delete(source);
      if (source && s.targetsByOriginal.has(source)) {
        for (const binding of lease.bindings) s.promotedBindings.add(binding.materialLocator + "\0" + binding.textureSlot);
        lease.commit();
      } else {
        lease.restore();
      }
      if (!s.disposed) publishRuntimeState(s);
    }
  }

  getSnapshot = (): StudioVrmTexturePaintRuntimeSnapshot => this.state.snapshot;

  setChannel(channel: StudioVrmTexturePaintChannel): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot> {
    const s = this.state;
    if (s.disposed) return failRuntime(s, "disposed");
    if (!canonicalizeStudioVrmTexturePaintChannel(channel)) return failRuntime(s, "channel-unsupported");
    if (s.sampling || s.filling || s.pending || s.active || s.surfaceSession) {
      return failRuntime(s, "pointer-active");
    }
    const selectedMaterial = s.materialView.selectedMaterial();
    if (!s.supportedPaintChannels.includes(channel)
      || (selectedMaterial && !studioVrmMaterialSupportsPaintChannel(selectedMaterial, channel))) {
      return failRuntime(s, "channel-unsupported");
    }
    s.selectedChannel = channel;
    s.selectedTarget = s.targets.find((target) => target.channel === channel
      && (!selectedMaterial || target.bindings.has(selectedMaterial as BaseColorMaterial))) ?? null;
    s.lastError = null;
    publishRuntimeState(s);
    return success(s.snapshot);
  }

  selectMaterial(id: string | null): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot> {
    const s = this.state;
    if (s.disposed) return failRuntime(s, "disposed");
    if (s.sampling || s.filling || s.pending || s.active || s.surfaceSession) return failRuntime(s, "pointer-active");
    if (!s.materialView.select(id)) return failRuntime(s, "material-missing");
    const material = s.materialView.selectedMaterial();
    if (material && !studioVrmMaterialSupportsPaintChannel(material, s.selectedChannel)) {
      s.selectedChannel = s.supportedPaintChannels.find((channel) =>
        studioVrmMaterialSupportsPaintChannel(material, channel)) ?? "baseColor";
    }
    s.selectedTarget = s.targets.find((target) => target.channel === s.selectedChannel
      && (!material || target.bindings.has(material as BaseColorMaterial))) ?? null;
    s.lastError = null;
    publishRuntimeState(s);
    return success(s.snapshot);
  }

  setMaterialSolo(solo: boolean): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot> {
    const s = this.state;
    if (s.disposed) return failRuntime(s, "disposed");
    if (s.sampling || s.filling || s.pending || s.active || s.surfaceSession) return failRuntime(s, "pointer-active");
    if (!s.materialView.setSolo(solo)) return failRuntime(s, "material-missing");
    s.lastError = null;
    publishRuntimeState(s);
    return success(s.snapshot);
  }

  setMaterialVisible(id: string, visible: boolean): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot> {
    const s = this.state;
    if (s.disposed) return failRuntime(s, "disposed");
    if (s.sampling || s.filling || s.pending || s.active || s.surfaceSession) return failRuntime(s, "pointer-active");
    if (!s.materialView.setVisible(id, visible)) return failRuntime(s, "material-missing");
    s.lastError = null;
    publishRuntimeState(s);
    return success(s.snapshot);
  }

  /**
   * Monotonic revision of canvas-visible/export-observable RGBA content. Unlike React snapshots,
   * this advances for every successful incremental dirty-rect upload, including pointer moves that
   * intentionally avoid publishing UI state.
   */
  getContentRevision = (): number => this.state.contentRevision;

  subscribe = (listener: StudioVrmTexturePaintRuntimeListener): (() => void) => {
    if (this.state.disposed) return () => undefined;
    this.state.listeners.add(listener);
    let subscribed = true;
    return () => {
      if (!subscribed) return;
      subscribed = false;
      this.state.listeners.delete(listener);
    };
  };

  clearError(): StudioVrmTexturePaintRuntimeSnapshot {
    if (this.state.lastError || this.state.lastGuidance) {
      this.state.lastError = null;
      this.state.lastGuidance = null;
      publishRuntimeState(this.state);
    }
    return this.state.snapshot;
  }

  exportPaintedTargets(mode: "full" | "paint-only" = "full"): StudioVrmTexturePaintRuntimeResult<readonly StudioVrmTexturePaintExportTarget[]> {
    return exportPaintedTargetsFromState(this.state, mode);
  }

  /** V3 문서의 전체 표면 버전을 교체한다. 모든 비동기 읽기가 끝난 뒤 한 번에 반영한다. */
  async replaceDocumentTargets(
    inputs: readonly StudioVrmTexturePaintRehydrateTarget[],
    signal?: AbortSignal,
  ): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot>> {
    return replaceDocumentTargetsInState(this.state, inputs, signal);
  }

  async rehydrateTarget(
    input: StudioVrmTexturePaintRehydrateTarget,
  ): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot>> {
    return rehydrateTargetInState(this.state, input);
  }

  async sampleBaseColor(
    input: StudioVrmTexturePaintColorSampleInput,
  ): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintColorSample>> {
    return sampleBaseColorInState(this.state, input);
  }

  async beginStroke(input: StudioVrmTexturePaintStrokeBegin): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot>> {
    return this.editPresentedSurface(input.hit, () => beginStrokeOnSurfaceInState(this.state, input));
  }

  async fillBaseColor(input: StudioVrmTexturePaintFillInput): Promise<StudioVrmTexturePaintRuntimeResult<boolean>> {
    return this.editPresentedSurface(input.hit, () => fillOnSurfaceInState(this.state, input));
  }

  /**
   * Prepare the runtime-owned atlas for a package-level surface brush.
   * Ray/triangle classification still runs through the same `resolveHit`
   * path as pointer painting; this seam only leases the resulting target.
   */
  async prepareSurfaceBrushSession(input: StudioVrmTexturePaintSurfacePrepareInput): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintPreparedSurface>> {
    return this.editPresentedSurface(input.hit, () => prepareBrushOnSurfaceInState(this.state, input));
  }

  /** Resolve another Three.js ray hit against an existing runtime-owned lease. */
  resolveSurfaceBrushHit(
    session: StudioVrmTexturePaintSurfaceSession,
    hit: StudioVrmTexturePaintRayHit,
    pressure?: number,
  ): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintSurfaceProjection> {
    return resolveSurfaceBrushHitInState(this.state, session, hit, pressure);
  }

  /**
   * Apply an exact package-generated operation list atomically to the primary
   * Canvas/ImageData owner. The only GPU action is the existing dirty upload;
   * no interactive GPU-to-CPU readback is introduced.
   */
  commitSurfaceBrushSession(
    session: StudioVrmTexturePaintSurfaceSession,
    input: StudioVrmTexturePaintSurfaceCommitInput,
  ): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintSurfaceCommitReceipt> {
    return commitSurfaceBrushSessionInState(this.state, session, input);
  }

  cancelSurfaceBrushSession(
    session: StudioVrmTexturePaintSurfaceSession,
  ): StudioVrmTexturePaintRuntimeResult<boolean> {
    return cancelSurfaceBrushSessionInState(this.state, session);
  }

  moveStroke(input: StudioVrmTexturePaintStrokeMove): StudioVrmTexturePaintRuntimeResult<boolean> {
    return moveStrokeInState(this.state, input);
  }

  commitStroke(pointerId: number): StudioVrmTexturePaintRuntimeResult<boolean> {
    return commitStrokeInState(this.state, pointerId);
  }

  cancelStroke(pointerId: number): StudioVrmTexturePaintRuntimeResult<boolean> {
    return cancelStrokeInState(this.state, pointerId);
  }

  undo(): StudioVrmTexturePaintRuntimeResult<boolean> {
    return undoRuntimeHistory(this.state);
  }

  redo(): StudioVrmTexturePaintRuntimeResult<boolean> {
    return redoRuntimeHistory(this.state);
  }

  resetActiveTarget(): StudioVrmTexturePaintRuntimeResult<boolean> {
    return resetActiveTargetState(this.state);
  }

  dispose(): void {
    disposeRuntimeState(this.state);
  }
}

export function createStudioVrmTexturePaintRuntime(
  scene: THREE.Object3D,
  options: CreateStudioVrmTexturePaintRuntimeOptions = {},
): StudioVrmTexturePaintRuntime {
  return new StudioVrmTexturePaintRuntime(scene, options);
}
