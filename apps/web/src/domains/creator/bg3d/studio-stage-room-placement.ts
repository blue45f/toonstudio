import type { StudioRoomPlacementObject } from "../workspace/multi-object-layout";
import { combineStudioBg3dAbortSignals } from "./studio-bg3d-modal-operation-coordinator";
import { captureStudioBg3dPlacementRequest } from "./studio-bg3d-placement-request";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { resolveStageLayoutCatalog } from "./studio-stage-layout-catalog";
import { arrangeStageRoom, createStageRoomHeightResolver, type StageRoomSpec } from "./studio-stage-room-clearance";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type RoomMark = {
  readonly position: StudioRoomPlacementObject["position"];
  readonly tablePosition?: StudioRoomPlacementObject["position"];
  readonly rotationYRadians: number;
};

function validCoordinate(n: number) {
  return Number.isFinite(n) && Math.abs(n) <= 10_000;
}

function validTriple(values: readonly number[]) {
  return Array.isArray(values) && values.length === 3
    && validCoordinate(values[0]) && validCoordinate(values[1]) && validCoordinate(values[2]);
}

// 목록의 이름·ID는 원고에 가져오지 않는다. 다운로드 전에 확정한 각 자리의 바닥 중심과 방향만 복사한다.
function roomMarks(objects: readonly StudioRoomPlacementObject[]) {
  if (!Array.isArray(objects) || !objects.length || objects.length > 32) return null;
  const ids = new Set<string>();
  const groups = new Map<string, RoomMark[]>();
  for (const item of objects) {
    const id = typeof item?.id === "string" ? item.id.trim() : "";
    if (!id || ids.has(id)
      || typeof item.modelUrl !== "string" || !item.modelUrl || item.visible !== true
      || (item.tablePosition !== undefined && !validTriple(item.tablePosition))
      || !validTriple(item.position) || !validTriple(item.rotation) || item.rotation[0] !== 0 || item.rotation[2] !== 0
      || !validTriple(item.scale) || item.scale[0] !== 1 || item.scale[1] !== 1 || item.scale[2] !== 1) return null;
    ids.add(id);
    const marks = groups.get(item.modelUrl) ?? [];
    if (marks.length >= 3) return null;
    marks.push({
      position: [...item.position], rotationYRadians: item.rotation[1],
      ...(item.tablePosition && { tablePosition: [...item.tablePosition] as const }),
    });
    groups.set(item.modelUrl, marks);
  }
  return groups;
}

function canPlace(host: StudioStageSpawnerHostLike & Pick<StudioUnifiedStageHostLike, "captureInFlightRef">) {
  return host.open !== false && !host.isRestoringScene && !host.frozenCut && !host.sceneRecoveryError
    && !host.physicsInteractionLocked && !host.isTransforming && !host.immersiveSceneActive && !host.placementActive
    && host.placementSessionRef?.current.phase !== "preview" && !host.applyingTemplateId && !host.deletingModelId
    && !host.isCapturing && !host.captureInFlightRef?.current && !host.isBatchRenderingShots && !host.sharedStageUpdateBlockedReason;
}

// 원고 인물의 이동은 배경 문서나 선택을 바꾸지 않는다. 렌더마다 새로 만들어지는 배열 대신 실측한 배역을 비교한다.
function roomCastKey(host: StudioStageSpawnerHostLike) {
  return JSON.stringify((host.sharedCharacters ?? []).map(actor => [
    actor.elementId, actor.runtimeKey, actor.sourceHash, actor.placementHash,
    host.sharedCharacterStatuses ? host.sharedCharacterStatuses[actor.runtimeKey] : "ready",
  ]));
}

/** 원본마다 한 번만 검증하고, 기존 장면에 모든 자리를 한 번의 실행 취소 단위로 추가한다. */
export async function placeStageRoomLayout(
  host: StudioStageSpawnerHostLike, objects: readonly StudioRoomPlacementObject[], signal: AbortSignal,
  onPlacementCommitted?: () => void, autoArrange = false,
): Promise<boolean> {
  const importer = host.importMarketplaceModelFiles;
  if (signal.aborted || !importer || !canPlace(host) || host.isUploadingModel) return false;
  const groups = roomMarks(objects);
  if (!groups) return false;
  const session = host.beginStageImport?.();
  if (!session?.isCurrent() || session.signal.aborted) return false;
  const scene = host.physicsRuntimeSourceRef?.current;
  const document = scene?.document, primitives = scene?.primitives;
  const models = () => host.getCustomModels?.() ?? scene?.customModels ?? host.customModels;
  const originalModels = models();
  const cast = autoArrange ? roomCastKey(host) : undefined;
  const selection = captureStudioBg3dPlacementRequest(host);
  const downloads = new AbortController();
  const combined = combineStudioBg3dAbortSignals([signal, session.signal, downloads.signal]);
  const active = () => !combined.signal.aborted && session.isCurrent();
  const current = () => active() && canPlace(host) && selection()
    && host.physicsRuntimeSourceRef?.current === scene && scene?.document === document
    && scene?.primitives === primitives && models() === originalModels
    && (cast === undefined || roomCastKey(host) === cast);
  let committed = false;
  const markPlaced = () => {
    if (committed) return;
    // 이력에 반영한 뒤의 표기 저장은 패널을 닫아도 끝까지 진행한다.
    committed = true;
    combined.dispose();
    onPlacementCommitted?.();
  };
  try {
    const catalog = await resolveStageLayoutCatalog([...groups.keys()], combined.signal);
    if (!current()) return false;
    const heightAt = autoArrange ? null : createStageRoomHeightResolver(host);
    const positionOf = (mark: RoomMark) => heightAt ? heightAt(mark.position, mark.tablePosition) : mark.position;
    const specs: StageRoomSpec[] = [];
    for (const [url, [first, ...rest]] of groups) {
      const entry = catalog.get(url);
      if (!entry || entry.assetUrl !== url || entry.kind !== "stage-prop" || entry.rightsLicenseTier !== "CC0-1.0") return false;
      // 충돌 검사에 쓰는 높이는 배율이 아니다. 카탈로그가 실제 크기를 지정한 경우에만 복제본에도 적용한다.
      const heightMeters = entry.defaultHeightMeters ?? entry.furnitureHeightMeters;
      specs.push({
        entry, positionOffset: positionOf(first), rotationYRadians: first.rotationYRadians,
        ...(rest.length > 0 && {
          additionalPlacements: rest.map(mark => ({
            position: positionOf(mark), rotationYRadians: mark.rotationYRadians,
            ...(heightMeters === undefined ? {} : { heightMeters }),
          })),
        }),
      });
    }
    const placements = autoArrange ? arrangeStageRoom(host, specs) : specs;
    const added = await importStageActors({
      sharedCharacters: host.sharedCharacters,
      customModels: host.customModels,
      physicsRuntimeSourceRef: host.physicsRuntimeSourceRef,
      getCustomModels: host.getCustomModels,
      beginStageImport: () => ({ signal: combined.signal, isCurrent: active, allowInitialCamera: false }),
      importMarketplaceModelFiles(...args) {
        if (!current() || host.isUploadingModel) return Promise.resolve(false);
        args[8] = markPlaced;
        return importer(...args);
      },
    }, placements, undefined, current);
    if (added) markPlaced();
    return committed;
  } catch (error) {
    if (committed) return true;
    if (!current()) return false;
    throw error;
  } finally {
    // 한 원본의 검증만 실패해도 Promise.all은 아직 받는 중인 나머지 파일보다 먼저 끝난다.
    if (!committed) downloads.abort();
    combined.dispose();
  }
}
