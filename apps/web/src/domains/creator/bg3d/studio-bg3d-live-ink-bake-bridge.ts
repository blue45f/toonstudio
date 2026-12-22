/**
 * 3D 스테이지 원클릭 '원고 컷에 바로 굽기' & 실시간 Split-Wipe Live Ink 브리지 (AC-004 / F08).
 *
 * 단순 라우트 이동 링크나 가짜 로컬 토글이 아니라,
 * 실제 WebGL/Three.js 멀티패스 캡처 결과(선화·음영·깊이·AO)·3D 카메라·조명/분위기 프리셋·
 * Rights BOM 출처 ID를 비파괴 2D 원고 컷 레이어 페이로드로 조립·영속화하고,
 * 2D 에디터 삽입 및 3D 재촬영 복원(Re-shoot Restore) 계약을 제공한다.
 */

import type { StudioBg3dWebtoonAtmospherePresetId } from "./studio-bg3d-lighting-studio";
import type {
  StudioBg3dLineOutputSettings,
  StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document";
import {
  dispatchStudioBg3dCanonicalLtWebGpu,
  type StudioBg3dCanonicalLtWebGpuInput,
  type StudioBg3dCanonicalLtWebGpuResult,
} from "./studio-bg3d-webgpu-canonical-lt-compute";
import {
  checkStudioBg3dLiveInkWebGpuCapability,
  dispatchStudioBg3dLiveInkWebGpuCompute,
  validateStudioBg3dLiveInkComputeWgsl,
  type StudioBg3dLiveInkComputeWgslValidation,
  type StudioBg3dLiveInkGiFogHarmonyParams,
  type StudioBg3dLiveInkWebGpuCapabilityCheck,
  type StudioBg3dLiveInkWebGpuDispatchResult,
  type StudioBg3dLiveInkWebGpuGbufferInput,
  type StudioBg3dLiveInkWebGpuUnavailableReason,
  type StudioBg3dWebGpuComputeDeviceLike,
} from "./studio-bg3d-webgpu-live-ink-compute";

export type Stage3DMode = "build" | "pose" | "shot" | "live-ink";
export type LiveInkPreviewMode = "shaded-3d" | "split-wipe" | "live-ink-only";

export interface Scene3DCaptureCameraSnapshot {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fovDegrees: number;
}

export interface Scene3DCaptureLightingSummary {
  readonly ambientColor: string;
  readonly ambientIntensity: number;
  readonly keyColor: string;
  readonly keyIntensity: number;
  readonly exposure: number;
  readonly fogActive: boolean;
  readonly fogDensity: number;
}

export interface Scene3DCaptureInkAudit {
  readonly strategy: string;
  readonly expectedOnPageInkPx: number;
  readonly measuredMedianInkSpanPx: number;
  readonly passesInkWeightInvariant: boolean;
}

export interface LiveInkWebGpuComputeReceipt {
  readonly status: "dispatched" | "unavailable";
  readonly backend: "webgpu-compute";
  readonly entryPoint: string;
  readonly workgroups?: readonly [number, number, 1];
  readonly reason?: StudioBg3dLiveInkWebGpuUnavailableReason;
  readonly autoFallbackOccurred: false;
}

export interface Scene3DCaptureSnapshot {
  readonly sceneId: string;
  readonly cameraId: string;
  readonly stage: Stage3DMode;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly inkPassRef: string;
  readonly shadedPassRef: string;
  readonly depthPassRef?: string | null;
  readonly aoPassRef?: string | null;
  readonly normalPassRef?: string | null;
  readonly inkLineWeightPx: number;
  readonly assetIds: readonly string[];
  readonly capturedAt: string;
  readonly camera?: Scene3DCaptureCameraSnapshot;
  readonly atmospherePresetId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly lightingSummary?: Scene3DCaptureLightingSummary;
  readonly inkAudit?: Scene3DCaptureInkAudit;
  readonly sceneDocumentJson?: string | null;
  readonly computeDispatchReceipt?: LiveInkWebGpuComputeReceipt;
}

export interface BakedManuscriptCutLayer {
  readonly layerId: string;
  readonly targetDocumentId: string;
  readonly targetCutIndex: number;
  readonly nonDestructive: true;
  readonly sourceSceneId: string;
  readonly sourceCameraId: string;
  readonly previewMode: LiveInkPreviewMode;
  readonly splitWipeRatio: number;
  readonly inkLineWeightPx: number;
  readonly inkPassRef: string;
  readonly shadedPassRef: string;
  readonly depthPassRef?: string | null;
  readonly aoPassRef?: string | null;
  readonly normalPassRef?: string | null;
  readonly rightsBomAssetIds: readonly string[];
  readonly createdAt: string;
  readonly camera?: Scene3DCaptureCameraSnapshot;
  readonly atmospherePresetId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly lightingSummary?: Scene3DCaptureLightingSummary;
  readonly inkAudit?: Scene3DCaptureInkAudit;
  readonly sceneDocumentJson?: string | null;
  readonly computeDispatchReceipt?: LiveInkWebGpuComputeReceipt;
}

export interface ReshootRestorePayload {
  readonly layerId: string;
  readonly sourceSceneId: string;
  readonly sourceCameraId: string;
  readonly camera: Scene3DCaptureCameraSnapshot | null;
  readonly atmospherePresetId: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly inkLineWeightPx: number;
  readonly rightsBomAssetIds: readonly string[];
  readonly sceneDocumentJson: string | null;
}

export type BakeToCutResult =
  | { readonly ok: true; readonly layer: BakedManuscriptCutLayer }
  | { readonly ok: false; readonly code: "INVALID_DIMENSIONS" | "MISSING_CAPTURE" | "INVALID_TARGET"; readonly messageKo: string };

export const STUDIO_BG3D_BAKED_CUT_STORAGE_KEY_PREFIX = "toonstudio:bg3d:baked-manuscript-cuts:v1:";
export const STUDIO_BG3D_BAKED_CUT_HANDOFF_EVENT = "toonstudio:bg3d:baked-manuscript-cut";

const MAX_PERSISTED_LAYERS_PER_DOCUMENT = 24;
const inMemoryBakedCutRegistry = new Map<string, readonly BakedManuscriptCutLayer[]>();
const pendingBakedCutRegistry = new Map<string, readonly BakedManuscriptCutLayer[]>();

export function clampSplitWipeRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  if (ratio <= 0) return 0;
  if (ratio >= 1) return 1;
  return Number(ratio.toFixed(3));
}

export function clampInkLineWeight(weightPx: number): number {
  if (!Number.isFinite(weightPx)) return 1.5;
  return Number(Math.max(0.25, Math.min(8, weightPx)).toFixed(2));
}

function freezeCameraSnapshot(
  camera: Scene3DCaptureCameraSnapshot | undefined,
): Scene3DCaptureCameraSnapshot | undefined {
  if (!camera) return undefined;
  return Object.freeze({
    position: Object.freeze([camera.position[0], camera.position[1], camera.position[2]] as const),
    target: Object.freeze([camera.target[0], camera.target[1], camera.target[2]] as const),
    fovDegrees: Number.isFinite(camera.fovDegrees) ? camera.fovDegrees : 50,
  });
}

/**
 * 3D 컷 캡처 스냅샷을 비파괴 2D 원고 컷 레이어 페이로드로 변환한다.
 * Rights BOM 추적을 위해 장면에 포함된 모든 3D 에셋 ID를 중복 제거해 보존하고,
 * 3D 재촬영 복원을 위한 카메라·조명·분위기 프리셋 메타데이터를 함께 봉인한다.
 */
export function buildBakedManuscriptCutLayer(input: {
  readonly capture: Scene3DCaptureSnapshot;
  readonly targetDocumentId: string;
  readonly targetCutIndex: number;
  readonly previewMode: LiveInkPreviewMode;
  readonly splitWipeRatio: number;
}): BakeToCutResult {
  const { capture, targetDocumentId, targetCutIndex } = input;
  if (!targetDocumentId.trim() || !Number.isInteger(targetCutIndex) || targetCutIndex < 0) {
    return {
      ok: false,
      code: "INVALID_TARGET",
      messageKo: "유효한 대상 원고 문서와 컷 번호를 먼저 선택해 주세요.",
    };
  }
  if (!Number.isFinite(capture.widthPx) || !Number.isFinite(capture.heightPx) || capture.widthPx <= 0 || capture.heightPx <= 0) {
    return {
      ok: false,
      code: "INVALID_DIMENSIONS",
      messageKo: "3D 뷰포트 캡처 해상도가 유효하지 않아요. 장면을 다시 렌더해 주세요.",
    };
  }
  if (!capture.inkPassRef.trim() || !capture.shadedPassRef.trim()) {
    return {
      ok: false,
      code: "MISSING_CAPTURE",
      messageKo: "선화(Live Ink) 또는 3D 음영 캡처 결과가 준비되지 않았어요.",
    };
  }

  const uniqueAssets = Array.from(new Set(capture.assetIds.filter((id) => id.trim().length > 0)));
  const frozenCamera = freezeCameraSnapshot(capture.camera);

  return {
    ok: true,
    layer: Object.freeze({
      layerId: `baked-3d-${capture.sceneId}-${capture.cameraId}-cut${targetCutIndex}`,
      targetDocumentId: targetDocumentId.trim(),
      targetCutIndex,
      nonDestructive: true,
      sourceSceneId: capture.sceneId,
      sourceCameraId: capture.cameraId,
      previewMode: input.previewMode,
      splitWipeRatio: clampSplitWipeRatio(input.splitWipeRatio),
      inkLineWeightPx: clampInkLineWeight(capture.inkLineWeightPx),
      inkPassRef: capture.inkPassRef,
      shadedPassRef: capture.shadedPassRef,
      ...(capture.depthPassRef !== undefined ? { depthPassRef: capture.depthPassRef } : {}),
      ...(capture.aoPassRef !== undefined ? { aoPassRef: capture.aoPassRef } : {}),
      ...(capture.normalPassRef !== undefined ? { normalPassRef: capture.normalPassRef } : {}),
      rightsBomAssetIds: Object.freeze(uniqueAssets),
      createdAt: capture.capturedAt,
      ...(frozenCamera ? { camera: frozenCamera } : {}),
      ...(capture.atmospherePresetId !== undefined ? { atmospherePresetId: capture.atmospherePresetId } : {}),
      ...(capture.lightingSummary ? { lightingSummary: Object.freeze({ ...capture.lightingSummary }) } : {}),
      ...(capture.inkAudit ? { inkAudit: Object.freeze({ ...capture.inkAudit }) } : {}),
      ...(capture.sceneDocumentJson !== undefined ? { sceneDocumentJson: capture.sceneDocumentJson } : {}),
      ...(capture.computeDispatchReceipt
        ? {
            computeDispatchReceipt: Object.freeze({
              ...capture.computeDispatchReceipt,
              ...(capture.computeDispatchReceipt.workgroups
                ? { workgroups: Object.freeze([...capture.computeDispatchReceipt.workgroups] as const) }
                : {}),
            }),
          }
        : {}),
    }),
  };
}

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function storageKeyForDocument(targetDocumentId: string): string {
  return `${STUDIO_BG3D_BAKED_CUT_STORAGE_KEY_PREFIX}${encodeURIComponent(targetDocumentId.trim())}`;
}

function isScopedBakedLayer(value: unknown, documentId: string): value is BakedManuscriptCutLayer {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const layer = value as Partial<BakedManuscriptCutLayer>;
  return typeof layer.layerId === "string" && layer.layerId.length > 0
    && layer.targetDocumentId === documentId
    && typeof layer.targetCutIndex === "number" && Number.isInteger(layer.targetCutIndex) && layer.targetCutIndex >= 0
    && layer.nonDestructive === true
    && typeof layer.sourceSceneId === "string" && typeof layer.sourceCameraId === "string"
    && typeof layer.inkPassRef === "string" && layer.inkPassRef.length > 0
    && typeof layer.shadedPassRef === "string" && layer.shadedPassRef.length > 0
    && Array.isArray(layer.rightsBomAssetIds) && layer.rightsBomAssetIds.every(id => typeof id === "string")
    && typeof layer.createdAt === "string"
    && (layer.previewMode === "shaded-3d" || layer.previewMode === "split-wipe" || layer.previewMode === "live-ink-only")
    && typeof layer.splitWipeRatio === "number" && Number.isFinite(layer.splitWipeRatio)
    && typeof layer.inkLineWeightPx === "number" && Number.isFinite(layer.inkLineWeightPx);
}

function parsePersistedLayers(raw: string | null, documentId: string): readonly BakedManuscriptCutLayer[] | null {
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || !parsed.every(item => isScopedBakedLayer(item, documentId))) return null;
    return parsed.slice(0, MAX_PERSISTED_LAYERS_PER_DOCUMENT);
  } catch {
    return null;
  }
}

/**
 * 구워진 비파괴 3D 원고 컷 레이어를 문서 단위 영속 브리지에 기록하고
 * 2D 에디터 수신 이벤트를 발행한다.
 */
export function saveBakedManuscriptCutLayer(
  layer: BakedManuscriptCutLayer,
  storage: Storage | null = defaultStorage(),
): { readonly persistedToStorage: boolean; readonly totalLayers: number } {
  const docId = layer.targetDocumentId.trim();
  if (!docId || !isScopedBakedLayer(layer, docId)) return { persistedToStorage: false, totalLayers: 0 };
  const key = storageKeyForDocument(docId);
  let stored: readonly BakedManuscriptCutLayer[] | null = null;
  if (storage) {
    try { stored = parsePersistedLayers(storage.getItem(key), docId); }
    catch { /* 읽지 못한 원본은 이번 저장에서 덮어쓰지 않는다. */ }
  }
  const pending = pendingBakedCutRegistry.get(docId) ?? [];
  const seen = new Set<string>();
  // 미저장 캡처는 우선 보존하되, 이미 저장했던 오래된 캐시가 최신 저장본을 덮지 않게 한다.
  const next = [
    layer, ...pending, ...(stored ?? []), ...(inMemoryBakedCutRegistry.get(docId) ?? []),
  ].filter(entry => {
    const identity = JSON.stringify([entry.layerId, entry.targetCutIndex]);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).slice(0, MAX_PERSISTED_LAYERS_PER_DOCUMENT);
  inMemoryBakedCutRegistry.set(docId, Object.freeze(next));

  let persistedToStorage = false;
  if (storage && stored !== null) {
    try {
      const serialized = JSON.stringify(next);
      storage.setItem(key, serialized);
      persistedToStorage = storage.getItem(key) === serialized;
    } catch {
      // 저장 거부 때 이전 재촬영 사본을 잘라 덮지 않고 새 인계 사본은 메모리에 유지한다.
      persistedToStorage = false;
    }
  }
  if (persistedToStorage) pendingBakedCutRegistry.delete(docId);
  else pendingBakedCutRegistry.set(docId, Object.freeze([
    layer,
    ...pending.filter(entry => entry.layerId !== layer.layerId || entry.targetCutIndex !== layer.targetCutIndex),
  ].slice(0, MAX_PERSISTED_LAYERS_PER_DOCUMENT)));

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent<BakedManuscriptCutLayer>(STUDIO_BG3D_BAKED_CUT_HANDOFF_EVENT, {
          detail: layer,
        }),
      );
    } catch {
      // CustomEvent를 지원하지 않는 환경에서도 영속 저장은 성공으로 유지한다.
    }
  }

  return { persistedToStorage, totalLayers: next.length };
}

export function listBakedManuscriptCutLayers(
  targetDocumentId: string,
  storage: Storage | null = defaultStorage(),
): readonly BakedManuscriptCutLayer[] {
  const docId = targetDocumentId.trim();
  if (!docId) return [];
  const inMemory = inMemoryBakedCutRegistry.get(docId);
  if (inMemory && inMemory.length > 0) return inMemory;
  if (!storage) return [];
  try {
    const parsed = parsePersistedLayers(storage.getItem(storageKeyForDocument(docId)), docId) ?? [];
    if (parsed.length > 0) {
      inMemoryBakedCutRegistry.set(docId, Object.freeze(parsed));
    }
    return parsed;
  } catch {
    return [];
  }
}

export function getBakedManuscriptCutLayerForCut(
  targetDocumentId: string,
  targetCutIndex: number,
  storage: Storage | null = defaultStorage(),
): BakedManuscriptCutLayer | null {
  const layers = listBakedManuscriptCutLayers(targetDocumentId, storage);
  return layers.find((layer) => layer.targetCutIndex === targetCutIndex) ?? null;
}

export function clearBakedManuscriptCutLayers(
  targetDocumentId: string,
  storage: Storage | null = defaultStorage(),
): void {
  const docId = targetDocumentId.trim();
  if (!docId) return;
  inMemoryBakedCutRegistry.delete(docId);
  pendingBakedCutRegistry.delete(docId);
  if (storage) {
    try {
      storage.removeItem(storageKeyForDocument(docId));
    } catch {
      // 스토리지 접근 실패는 무시한다.
    }
  }
}

export type BakedManuscriptPassKind = "ink" | "shaded" | "ao" | "depth" | "normal";

export interface BakedManuscriptLayerEntry {
  readonly passKind: BakedManuscriptPassKind;
  readonly layerNameKo: string;
  readonly assetRef: string;
  readonly blendMode: "normal" | "multiply";
  readonly opacity: number;
  readonly visibleByDefault: boolean;
}

export interface BakedManuscriptCutLayerStack {
  readonly layerId: string;
  readonly targetDocumentId: string;
  readonly targetCutIndex: number;
  readonly nonDestructive: true;
  readonly inkLineWeightPx: number;
  readonly rightsBomAssetIds: readonly string[];
  readonly layers: readonly BakedManuscriptLayerEntry[];
  readonly hasDepthPass: boolean;
  readonly hasShadowPass: boolean;
  readonly hasNormalPass: boolean;
}

/**
 * 구워진 비파괴 3D 원고 컷 레이어를 2D 컷 편집기용 분리 레이어 스택
 * (선화 · 접지 그림자 · 채색/음영 · 원근 깊이 가이드 · 빛 방향 가이드)으로 정규화한다.
 */
export function buildBakedCutLayerStack(
  layer: BakedManuscriptCutLayer,
): BakedManuscriptCutLayerStack {
  const cutLabel = `컷 #${layer.targetCutIndex + 1}`;
  const entries: BakedManuscriptLayerEntry[] = [];

  if (layer.shadedPassRef.trim()) {
    entries.push(
      Object.freeze({
        passKind: "shaded",
        layerNameKo: `${cutLabel} · 3D 채색·음영`,
        assetRef: layer.shadedPassRef,
        blendMode: "normal",
        opacity: layer.previewMode === "live-ink-only" ? 0 : 1,
        visibleByDefault: layer.previewMode !== "live-ink-only",
      }),
    );
  }

  const hasShadowPass = typeof layer.aoPassRef === "string" && layer.aoPassRef.trim().length > 0;
  if (hasShadowPass) {
    entries.push(
      Object.freeze({
        passKind: "ao",
        layerNameKo: `${cutLabel} · 접지 그림자`,
        assetRef: layer.aoPassRef!,
        blendMode: "multiply",
        opacity: 0.45,
        visibleByDefault: layer.previewMode !== "live-ink-only",
      }),
    );
  }

  if (layer.inkPassRef.trim()) {
    entries.push(
      Object.freeze({
        passKind: "ink",
        layerNameKo: `${cutLabel} · 선화 (${layer.inkLineWeightPx.toFixed(1)}px)`,
        assetRef: layer.inkPassRef,
        blendMode: "multiply",
        opacity: 1,
        visibleByDefault: true,
      }),
    );
  }

  const hasDepthPass = typeof layer.depthPassRef === "string" && layer.depthPassRef.trim().length > 0;
  if (hasDepthPass) {
    entries.push(
      Object.freeze({
        passKind: "depth",
        layerNameKo: `${cutLabel} · 원근 깊이 가이드`,
        assetRef: layer.depthPassRef!,
        blendMode: "normal",
        opacity: 0.5,
        visibleByDefault: false,
      }),
    );
  }

  const hasNormalPass = typeof layer.normalPassRef === "string" && layer.normalPassRef.trim().length > 0;
  if (hasNormalPass) {
    entries.push(
      Object.freeze({
        passKind: "normal",
        layerNameKo: `${cutLabel} · 빛 방향 가이드`,
        assetRef: layer.normalPassRef!,
        blendMode: "normal",
        opacity: 0.5,
        visibleByDefault: false,
      }),
    );
  }

  return Object.freeze({
    layerId: layer.layerId,
    targetDocumentId: layer.targetDocumentId,
    targetCutIndex: layer.targetCutIndex,
    nonDestructive: true,
    inkLineWeightPx: layer.inkLineWeightPx,
    rightsBomAssetIds: layer.rightsBomAssetIds,
    layers: Object.freeze(entries),
    hasDepthPass,
    hasShadowPass,
    hasNormalPass,
  });
}

/**
 * 2D 원고 컷에 구워진 비파괴 3D 레이어로부터 3D 재촬영 복원 페이로드를 추출한다.
 */
export function buildReshootRestorePayload(
  layer: BakedManuscriptCutLayer,
): ReshootRestorePayload {
  return Object.freeze({
    layerId: layer.layerId,
    sourceSceneId: layer.sourceSceneId,
    sourceCameraId: layer.sourceCameraId,
    camera: layer.camera ?? null,
    atmospherePresetId: layer.atmospherePresetId ?? null,
    inkLineWeightPx: layer.inkLineWeightPx,
    rightsBomAssetIds: layer.rightsBomAssetIds,
    sceneDocumentJson: layer.sceneDocumentJson ?? null,
  });
}

export interface LiveInkWebGpuComputeReadinessReport {
  readonly wgsl: StudioBg3dLiveInkComputeWgslValidation;
  readonly capability: StudioBg3dLiveInkWebGpuCapabilityCheck;
  readonly ready: boolean;
}

export type LiveInkPassRgbaEncoder = (
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  passKind: "ink" | "tone" | "gi-fog",
) => string;

export interface BakeLiveInkCutWithWebGpuComputeInput {
  readonly device: StudioBg3dWebGpuComputeDeviceLike | null | undefined;
  readonly gbuffer: StudioBg3dLiveInkWebGpuGbufferInput;
  readonly line: StudioBg3dLineOutputSettings;
  readonly tone: StudioBg3dToneOutputSettings;
  readonly giFog?: StudioBg3dLiveInkGiFogHarmonyParams;
  readonly captureBase: Omit<
    Scene3DCaptureSnapshot,
    "widthPx" | "heightPx" | "inkPassRef" | "shadedPassRef" | "computeDispatchReceipt"
  > & {
    readonly inkPassRef?: string;
    readonly shadedPassRef?: string;
  };
  readonly targetDocumentId: string;
  readonly targetCutIndex: number;
  readonly previewMode: LiveInkPreviewMode;
  readonly splitWipeRatio: number;
  readonly encodePassRgba?: LiveInkPassRgbaEncoder;
  readonly persist?: boolean;
  readonly storage?: Storage | null;
}

export type BakeLiveInkCutWithWebGpuComputeResult =
  | {
      readonly ok: true;
      readonly layer: BakedManuscriptCutLayer;
      readonly layerStack: BakedManuscriptCutLayerStack;
      readonly computeResult: Extract<StudioBg3dLiveInkWebGpuDispatchResult, { readonly status: "dispatched" }>;
      readonly persistedToStorage: boolean;
      readonly totalLayers: number;
    }
  | {
      readonly ok: false;
      readonly code: "WEBGPU_UNAVAILABLE" | "INVALID_DIMENSIONS" | "MISSING_CAPTURE" | "INVALID_TARGET";
      readonly messageKo: string;
      readonly computeResult: StudioBg3dLiveInkWebGpuDispatchResult;
    };

/** Live Ink WebGPU 컴퓨트 WGSL 정적 계약과 장치 capability 준비 상태를 함께 점검한다. */
export function inspectLiveInkWebGpuComputeReadiness(
  device: StudioBg3dWebGpuComputeDeviceLike | null | undefined,
  width = 1920,
  height = 1080,
): LiveInkWebGpuComputeReadinessReport {
  const wgsl = validateStudioBg3dLiveInkComputeWgsl();
  const capability = checkStudioBg3dLiveInkWebGpuCapability(device, width, height);
  return Object.freeze({
    wgsl,
    capability,
    ready: wgsl.valid && capability.supported,
  });
}

/**
 * G-Buffer를 WebGPU `@compute` Live Ink 파이프라인으로 실행해 비파괴 2D 원고 컷 레이어로 굽는다.
 *
 * ADR-0018을 준수해 WebGPU 장치가 없거나 실행 불가할 때 다른 3D 렌더 엔진으로 자동 폴백하지 않고
 * 명시적 `WEBGPU_UNAVAILABLE` 결과와 컴퓨트 진단을 반환한다.
 */
export async function bakeLiveInkCutWithWebGpuCompute(
  input: BakeLiveInkCutWithWebGpuComputeInput,
): Promise<BakeLiveInkCutWithWebGpuComputeResult> {
  const computeResult = await dispatchStudioBg3dLiveInkWebGpuCompute({
    device: input.device,
    gbuffer: input.gbuffer,
    line: input.line,
    tone: input.tone,
    giFog: input.giFog,
    readback: true,
    label: `live-ink-bake:${input.captureBase.sceneId}:${input.captureBase.cameraId}`,
  });

  if (computeResult.status === "unavailable") {
    return {
      ok: false,
      code: "WEBGPU_UNAVAILABLE",
      messageKo: computeResult.messageKo,
      computeResult,
    };
  }

  const inkPassRef =
    input.encodePassRgba && computeResult.mainLineRgba
      ? input.encodePassRgba(computeResult.mainLineRgba, computeResult.width, computeResult.height, "ink")
      : (input.captureBase.inkPassRef ?? "");
  const shadedSource = computeResult.giFogHarmonyRgba ?? computeResult.toneRgba;
  const shadedPassRef =
    input.encodePassRgba && shadedSource
      ? input.encodePassRgba(
          shadedSource,
          computeResult.width,
          computeResult.height,
          computeResult.giFogHarmonyRgba ? "gi-fog" : "tone",
        )
      : (input.captureBase.shadedPassRef ?? "");

  const snapshot: Scene3DCaptureSnapshot = Object.freeze({
    ...input.captureBase,
    widthPx: computeResult.width,
    heightPx: computeResult.height,
    inkPassRef,
    shadedPassRef,
    computeDispatchReceipt: Object.freeze({
      status: "dispatched",
      backend: "webgpu-compute",
      entryPoint: computeResult.entryPoint,
      workgroups: computeResult.workgroups,
      autoFallbackOccurred: false,
    }),
  });

  const baked = buildBakedManuscriptCutLayer({
    capture: snapshot,
    targetDocumentId: input.targetDocumentId,
    targetCutIndex: input.targetCutIndex,
    previewMode: input.previewMode,
    splitWipeRatio: input.splitWipeRatio,
  });

  if (!baked.ok) {
    return {
      ok: false,
      code: baked.code,
      messageKo: baked.messageKo,
      computeResult,
    };
  }

  const persisted = input.persist
    ? saveBakedManuscriptCutLayer(baked.layer, input.storage)
    : { persistedToStorage: false, totalLayers: 0 };

  return {
    ok: true,
    layer: baked.layer,
    layerStack: buildBakedCutLayerStack(baked.layer),
    computeResult,
    persistedToStorage: persisted.persistedToStorage,
    totalLayers: persisted.totalLayers,
  };
}

export interface RunStudioBg3dCanonicalLtWebGpuBakeInput {
  readonly device: StudioBg3dWebGpuComputeDeviceLike | null | undefined;
  readonly input: StudioBg3dCanonicalLtWebGpuInput;
  readonly line: StudioBg3dLineOutputSettings;
  readonly masked?: boolean;
  readonly diagonalMidpoints?: boolean;
  readonly captureBase: Omit<
    Scene3DCaptureSnapshot,
    "widthPx" | "heightPx" | "inkPassRef" | "computeDispatchReceipt"
  > & { readonly inkPassRef?: string };
  readonly targetDocumentId: string;
  readonly targetCutIndex: number;
  readonly previewMode: LiveInkPreviewMode;
  readonly splitWipeRatio: number;
  readonly encodeInkRgba?: (rgba: Uint8ClampedArray, width: number, height: number) => string;
  readonly persist?: boolean;
  readonly storage?: Storage | null;
}

export type RunStudioBg3dCanonicalLtWebGpuBakeResult =
  | {
      readonly ok: true;
      readonly layer: BakedManuscriptCutLayer;
      readonly layerStack: BakedManuscriptCutLayerStack;
      readonly computeResult: Extract<StudioBg3dCanonicalLtWebGpuResult, { readonly status: "dispatched" }>;
      readonly persistedToStorage: boolean;
      readonly totalLayers: number;
      readonly autoFallbackOccurred: false;
    }
  | {
      readonly ok: false;
      readonly code: "WEBGPU_UNAVAILABLE" | "INVALID_DIMENSIONS" | "MISSING_CAPTURE" | "INVALID_TARGET";
      readonly messageKo: string;
      readonly computeResult: StudioBg3dCanonicalLtWebGpuResult;
      readonly autoFallbackOccurred: false;
    };

/**
 * 선택적 정본 LT 3단계 WebGPU `@compute` 파이프라인으로 선화를 베이크해 비파괴 원고 컷 레이어로 조립한다.
 * ADR-0018을 준수해 WebGPU 불가 시 타 렌더 엔진/CPU로 자동 폴백하지 않고 `autoFallbackOccurred: false`를 반환한다.
 */
export async function runStudioBg3dCanonicalLtWebGpuBake(
  options: RunStudioBg3dCanonicalLtWebGpuBakeInput,
): Promise<RunStudioBg3dCanonicalLtWebGpuBakeResult> {
  const computeResult = await dispatchStudioBg3dCanonicalLtWebGpu({
    device: options.device,
    input: options.input,
    line: options.line,
    masked: options.masked,
    diagonalMidpoints: options.diagonalMidpoints,
    packInkRgba: true,
    readback: true,
    label: `canonical-lt-bake:${options.captureBase.sceneId}:${options.captureBase.cameraId}`,
  });
  if (computeResult.status === "unavailable") {
    return { ok: false, code: "WEBGPU_UNAVAILABLE", messageKo: computeResult.messageKo, computeResult, autoFallbackOccurred: false };
  }
  const inkPassRef = options.encodeInkRgba && computeResult.packedInkRgba
    ? options.encodeInkRgba(computeResult.packedInkRgba, computeResult.width, computeResult.height)
    : (options.captureBase.inkPassRef ?? "");
  const snapshot: Scene3DCaptureSnapshot = Object.freeze({
    ...options.captureBase,
    widthPx: computeResult.width,
    heightPx: computeResult.height,
    inkPassRef,
    computeDispatchReceipt: Object.freeze({
      status: "dispatched",
      backend: "webgpu-compute",
      entryPoint: computeResult.entryPoints.join("->"),
      workgroups: computeResult.workgroups,
      autoFallbackOccurred: false,
    }),
  });
  const baked = buildBakedManuscriptCutLayer({
    capture: snapshot,
    targetDocumentId: options.targetDocumentId,
    targetCutIndex: options.targetCutIndex,
    previewMode: options.previewMode,
    splitWipeRatio: options.splitWipeRatio,
  });
  if (!baked.ok) {
    return { ok: false, code: baked.code, messageKo: baked.messageKo, computeResult, autoFallbackOccurred: false };
  }
  const persisted = options.persist
    ? saveBakedManuscriptCutLayer(baked.layer, options.storage)
    : { persistedToStorage: false, totalLayers: 0 };
  return {
    ok: true,
    layer: baked.layer,
    layerStack: buildBakedCutLayerStack(baked.layer),
    computeResult,
    persistedToStorage: persisted.persistedToStorage,
    totalLayers: persisted.totalLayers,
    autoFallbackOccurred: false,
  };
}
