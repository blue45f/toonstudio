import { createStudioBg3dOutputStylePorts, type StudioBg3dOutputStyleHost, type StudioBg3dOutputStylePorts } from "./studio-bg3d-output-style-ports";
import type { StudioBg3dOrganizationController } from "./studio-bg3d-organization-controller";
import type { Bg3dV11RoomDimensions } from "./studio-bg3d-upper-catalog";
import {
  createStudioBg3dSelectionArrayFromHost,
  inspectStudioBg3dSelectionArrayHost,
  type StudioBg3dExecuteSelectionArray,
  type StudioBg3dSelectionArrayHost,
  type StudioBg3dSelectionArraySummary,
} from "./studio-bg3d-selection-array";
import { createStudioBg3dSkpSourceReaderFromHost, inspectStudioBg3dSkpSourceSelection, type StudioBg3dReadSkpSceneSource, type StudioBg3dSkpSourceSelection } from "./studio-bg3d-skp-source-read-command";
import { createStudioBg3dWorkbenchInsertionFromHost, isStudioBg3dWorkbenchInsertionAvailable, type StudioBg3dInsertScenePrimitives } from "./studio-bg3d-workbench-insertion";
import type { StudioBg3dApplySkpSourceCamera, StudioBg3dImportSkpSourceShots, StudioBg3dSkpCameraRestoreHost } from "./studio-bg3d-skp-camera-restore-types";
import type { StudioBg3dPrimitiveEditPorts } from "./studio-bg3d-primitive-edit-ports";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";
import { readStudioBg3dModelCacheEntry, resolveStudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import { createStudioBg3dAtmospherePorts, type StudioBg3dAtmosphereHost, type StudioBg3dAtmospherePorts } from "./studio-bg3d-atmosphere-ports";

import type { StudioBg3dSceneGlbExportPorts } from "./studio-bg3d-scene-glb-ports";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dMaterialOverride } from "./studio-bg3d-scene-document";
import { buildStudioBg3dSurfaceMaterialOverride, findStudioBg3dSurfaceMaterial } from "./studio-bg3d-surface-material-catalog";
import { STUDIO_BG3D_LT_RENDER_MAX_PIXELS } from "./studio-bg3d-lt-render";
import type { StudioBg3dResolvedDeviceQuality } from "./studio-bg3d-device-quality";
import type { StudioBg3dShotOutputViewport } from "./StudioBg3dShotList";

type StudioBg3dSurfaceMaterialHost = StudioBg3dSelectionArrayHost & StudioBg3dSkpCameraRestoreHost & StudioBg3dOutputStyleHost & StudioBg3dAtmosphereHost & {
  readonly outlinerController?: { readonly organization?: StudioBg3dOrganizationController };
  readonly roomBuilderSpec?: Bg3dV11RoomDimensions;
  readonly captureInFlightRef?: { readonly current: boolean };
  readonly viewportBoxSize?: Pick<StudioBg3dShotOutputViewport, "width" | "height"> | null;
  readonly deviceQuality?: Pick<StudioBg3dResolvedDeviceQuality, "renderWidth" | "renderHeight" | "maxRenderPixels">;
  readonly updateColor?: (id: string, color: string) => void;
  readonly applySurfacePreset?: (id: string, presetId: string | null) => void;
  readonly updateCustomModelMaterial?: (id: string, override: StudioBg3dMaterialOverride) => void;
};

type SurfaceMaterialTarget =
  | { readonly kind: "primitive"; readonly entity: BgPrimitive }
  | { readonly kind: "model"; readonly entity: BgCustomModelInstance };

function readSurfaceMaterialTargets(
  host: StudioBg3dSurfaceMaterialHost,
): readonly SurfaceMaterialTarget[] | null {
  const ids = host.selectedIdsRef?.current ?? host.selectedIds;
  const source = host.physicsRuntimeSourceRef?.current;
  if (!source || !ids || ids.size === 0) return null;
  const entities = [...source.primitives, ...source.customModels];
  if (entities.some(({ id }) => !id) || new Set(entities.map(({ id }) => id)).size !== entities.length) return null;
  const primitiveById = new Map(source.primitives.map((entity) => [entity.id, entity] as const));
  const modelById = new Map(source.customModels.map((entity) => [entity.id, entity] as const));
  const targets: SurfaceMaterialTarget[] = [];
  for (const id of ids) {
    const primitive = primitiveById.get(id);
    if (primitive) {
      targets.push({ kind: "primitive", entity: primitive });
      continue;
    }
    const model = modelById.get(id);
    if (model) {
      targets.push({ kind: "model", entity: model });
      continue;
    }
    return null;
  }
  return targets.length > 0 ? targets : null;
}

function canApplySurfaceMaterialTarget(
  host: StudioBg3dSurfaceMaterialHost,
  target: SurfaceMaterialTarget,
  byId: ReadonlyMap<string, BgPrimitive | BgCustomModelInstance>,
): boolean {
  if (target.entity.linkedSourceId) return false;
  const seen = new Set<string>();
  let cursor: BgPrimitive | BgCustomModelInstance | undefined = target.entity;
  while (cursor) {
    if (cursor.locked || seen.has(cursor.id)) return false;
    seen.add(cursor.id);
    if (!cursor.parentId) break;
    cursor = byId.get(cursor.parentId);
    if (!cursor) return false;
  }
  return target.kind === "primitive"
    ? Boolean(host.updateColor && host.applySurfacePreset)
    : Boolean(host.updateCustomModelMaterial);
}

function canApplySurfaceMaterialTargets(
  host: StudioBg3dSurfaceMaterialHost,
  targets: readonly SurfaceMaterialTarget[] | null,
): boolean {
  if (!targets || targets.length === 0 || !isStudioBg3dWorkbenchInsertionAvailable(host) || host.captureInFlightRef?.current
    || host.cameraLensInteractionLocked?.() || host.isMaterialBackendCurrent?.() === false) return false;
  const source = host.physicsRuntimeSourceRef?.current;
  if (!source) return false;
  const byId = new Map<string, BgPrimitive | BgCustomModelInstance>([...source.primitives, ...source.customModels].map((entity) => [entity.id, entity] as const));
  return targets.every((target) => canApplySurfaceMaterialTarget(host, target, byId));
}

export interface StudioBg3dWorkbenchHostPorts extends StudioBg3dPrimitiveEditPorts, StudioBg3dSceneGlbExportPorts {
  readonly outputStyle?: StudioBg3dOutputStylePorts;
  readonly shotOutputViewport?: StudioBg3dShotOutputViewport;
  readonly atmospherePorts?: StudioBg3dAtmospherePorts;
  readonly organization?: StudioBg3dOrganizationController;
  readonly roomDimensions?: Bg3dV11RoomDimensions;
  readonly selectedMaterialId?: string | null;
  readonly applyReady?: boolean;
  readonly stageObjectCount?: number;
  readonly selectedObjectCount?: number;
  /** 최신 선택을 검사하고 기존 장면 명령을 수락했을 때만 true다. */
  readonly onApplySurfaceMaterial?: (id: string) => boolean;
  readonly onInsertScenePrimitives?: StudioBg3dInsertScenePrimitives;
  readonly arraySelection?: StudioBg3dSelectionArraySummary;
  readonly onExecuteSelectionArray?: StudioBg3dExecuteSelectionArray;
  readonly skpSourceSelection?: StudioBg3dSkpSourceSelection;
  readonly onReadSkpSceneSource?: StudioBg3dReadSkpSceneSource;
  readonly onApplySkpSourceCamera?: StudioBg3dApplySkpSourceCamera;
  readonly onImportSkpSourceShots?: StudioBg3dImportSkpSourceShots;
}

/** 지연 모듈 준비 중 닫힌 편집기나 교체된 컷·선택·카메라에는 쓰지 않는다. */
function createSkpShotImporter(host: StudioBg3dSurfaceMaterialHost): StudioBg3dImportSkpSourceShots {
  const sourceRef = host.physicsRuntimeSourceRef, sessionRef = host.modalAssetSessionRef;
  const source = sourceRef?.current, session = sessionRef?.current, document = host.sceneBaseDocument;
  return async (request) => {
    try {
      const viewportRef = host.viewportApiRef, viewport = viewportRef?.current, renderer = host.modelRenderer;
      const navigation = host.cameraNavigation?.controller, isMaterialBackendCurrent = host.isMaterialBackendCurrent;
      const selection = inspectStudioBg3dSkpSourceSelection(host);
      if (!selection.scopeKey || selection.scopeKey !== request.scopeKey) {
        return { ok: false, code: "selection-changed", messageKo: "모델을 다시 선택하고 원본 정보를 확인하세요." };
      }
      const model = source?.customModels.find(({ id }) => (host.selectedIdsRef?.current ?? host.selectedIds)?.has(id));
      if (!viewport || !model || !document || session == null || selection.blockedReason || host.cameraLensInteractionLocked?.()) {
        return { ok: false, code: "unavailable", messageKo: "모델과 카메라가 준비된 뒤 다시 시도하세요." };
      }
      const backend = resolveStudioBg3dMaterialBackend({ renderer, materialBackend: host.materialBackend });
      const readEntry = () => host.modelRootCacheRef && readStudioBg3dModelCacheEntry(host.modelRootCacheRef.current, model.modelId, backend);
      const entry = readEntry(), root = entry?.root, view = JSON.stringify(viewport.readView());
      const revision = readStudioBg3dViewportMutationRevision(viewport);
      const snapshot = { ...request, pageKeys: [...request.pageKeys] };
      const owns = () => host.open === true && host.sceneBaseDocument === document
        && host.physicsRuntimeSourceRef === sourceRef && sourceRef?.current === source
        && host.modalAssetSessionRef === sessionRef && sessionRef?.current === session
        && host.viewportApiRef === viewportRef && viewportRef?.current === viewport && host.cameraNavigation?.controller === navigation
        && revision === readStudioBg3dViewportMutationRevision(viewport) && JSON.stringify(viewport.readView()) === view
        && isMaterialBackendCurrent?.() !== false && host.modelRenderer === renderer
        && resolveStudioBg3dMaterialBackend({ renderer: host.modelRenderer, materialBackend: host.materialBackend }) === backend
        && root !== undefined && readEntry() === entry && entry?.root === root
        && inspectStudioBg3dSkpSourceSelection(host).scopeKey === snapshot.scopeKey;
      const { importStudioBg3dSkpSourceShots } = await import("./studio-bg3d-skp-shot-import-command");
      return importStudioBg3dSkpSourceShots(host, snapshot, owns);
    } catch {
      return { ok: false, code: "commit-rejected", messageKo: "원본 장면을 컷으로 가져오지 못했어요. 모델과 현재 장면을 확인하세요." };
    }
  };
}

/** 가변 편집기 호스트의 최신 읽기와 실제 장면 명령을 작업대에 연결한다. */
export function createStudioBg3dWorkbenchHostPorts(host: StudioBg3dSurfaceMaterialHost): StudioBg3dWorkbenchHostPorts {
  const applySkpCamera: StudioBg3dApplySkpSourceCamera = async (request) => {
    const renderer = host.modelRenderer, isMaterialBackendCurrent = host.isMaterialBackendCurrent;
    try {
      const backend = resolveStudioBg3dMaterialBackend({ renderer, materialBackend: host.materialBackend });
      if (isMaterialBackendCurrent?.() === false) return { ok: false, code: "unavailable", messageKo: "현재 재질 backend를 준비 중이에요." };
      const { applyStudioBg3dSkpSourceCamera } = await import("./studio-bg3d-skp-camera-restore-command");
      if (isMaterialBackendCurrent?.() === false || host.modelRenderer !== renderer || resolveStudioBg3dMaterialBackend({ renderer: host.modelRenderer, materialBackend: host.materialBackend }) !== backend) {
        return { ok: false, code: "selection-changed", messageKo: "카메라 도구를 준비하는 동안 재질 backend가 바뀌었어요." };
      }
      return applyStudioBg3dSkpSourceCamera(host, request);
    } catch {
      return { ok: false, code: "unavailable", messageKo: "원본 카메라 도구를 준비하지 못했어요. 다시 시도하세요." };
    }
  };
  const selectedTargets = readSurfaceMaterialTargets(host);
  const selectedIds = host.selectedIdsRef?.current ?? host.selectedIds;
  const runtimeSource = host.physicsRuntimeSourceRef?.current;
  const stageObjectCount = runtimeSource
    ? runtimeSource.primitives.length + runtimeSource.customModels.length
    : undefined;
  const selectedObjectCount = selectedIds?.size ?? 0;
  const firstMaterialId = selectedTargets?.[0]?.entity.materialOverride?.surfaceMaterialId ?? null;
  const sharedMaterialId = selectedTargets && selectedTargets.every(
    (target) => (target.entity.materialOverride?.surfaceMaterialId ?? null) === firstMaterialId,
  )
    ? firstMaterialId
    : null;
  const { deviceQuality, viewportBoxSize } = host;
  return {
    outputStyle: createStudioBg3dOutputStylePorts(host),
    shotOutputViewport: deviceQuality ? {
      width: viewportBoxSize?.width ?? deviceQuality.renderWidth,
      height: viewportBoxSize?.height ?? deviceQuality.renderHeight,
      maxPixels: Math.min(deviceQuality.maxRenderPixels, STUDIO_BG3D_LT_RENDER_MAX_PIXELS),
    } : undefined,
    atmospherePorts: createStudioBg3dAtmospherePorts(host),
    organization: host.outlinerController?.organization,
    roomDimensions: host.roomBuilderSpec,
    selectedMaterialId: sharedMaterialId,
    applyReady: canApplySurfaceMaterialTargets(host, selectedTargets),
    stageObjectCount,
    selectedObjectCount,
    onApplySurfaceMaterial: (id) => {
      const entry = findStudioBg3dSurfaceMaterial(id), override = buildStudioBg3dSurfaceMaterialOverride(id);
      const targets = readSurfaceMaterialTargets(host);
      if (!entry || !override || !targets || !canApplySurfaceMaterialTargets(host, targets)) return false;
      for (const target of targets) {
        if (target.kind === "primitive") {
          host.updateColor!(target.entity.id, entry.tintHex);
          host.applySurfacePreset!(target.entity.id, entry.id);
        } else {
          host.updateCustomModelMaterial!(target.entity.id, override);
        }
      }
      return true;
    },
    onInsertScenePrimitives: createStudioBg3dWorkbenchInsertionFromHost(host, { selectAllInserted: true, immediateHistory: true }),
    arraySelection: inspectStudioBg3dSelectionArrayHost(host),
    onExecuteSelectionArray: createStudioBg3dSelectionArrayFromHost(host),
    skpSourceSelection: inspectStudioBg3dSkpSourceSelection(host),
    onReadSkpSceneSource: createStudioBg3dSkpSourceReaderFromHost(host),
    onApplySkpSourceCamera: applySkpCamera,
    onImportSkpSourceShots: host.readCurrentCanonicalSceneForShot && host.commitAppliedShot ? createSkpShotImporter(host) : undefined,
  };
}
