import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type * as THREE from "three";

import {
  hasActiveStudioSpatialPoseTransport,
  isLocalStudioSpatialPoseActor,
  publishLocalStudioSpatialPose,
  subscribeRemoteStudioSpatialPose,
} from "../live/studio-live-spatial-pose-bridge";
import type { StudioSpatialPoseDatagram } from "../live/studio-live-spatial-pose-datagram";
import {
  computeStudioSpatialEntityTag16,
  StudioSpatialPoseInterpolator,
} from "../live/studio-live-spatial-pose-interpolator";

export const STUDIO_BG3D_SCENE_OBJECT_TAG_PREFIX = "bg3d-object:" as const;
export const STUDIO_BG3D_SCENE_OBJECT_AXIS_MIN = -10_000 as const;
export const STUDIO_BG3D_SCENE_OBJECT_AXIS_MAX = 10_000 as const;
export const STUDIO_BG3D_SCENE_OBJECT_MAX_INTERPOLATORS = 16 as const;
export const STUDIO_BG3D_SCENE_OBJECT_MAX_MULTI_PUBLISH = 4 as const;

const QUAT_MIN_NORM_SQ = 1e-24;
const EMPTY_CANONICAL_ENTITIES: readonly StudioBg3dCanonicalSceneEntityTransform[] = Object.freeze([]);
const EMPTY_ENTITY_ID_SET: ReadonlySet<string> = new Set();
const multiSelectPublishCursorByObjects = new WeakMap<object, number>();

const _scratchPublishPos = { x: 0, y: 0, z: 0 };
const _scratchPublishQuat = { x: 0, y: 0, z: 0, w: 1 };
const _scratchPublishInput = {
  kind: "gizmo-transform" as const,
  position: _scratchPublishPos,
  quaternion: _scratchPublishQuat,
  scalarParam: 1,
};

const _scratchIncomingPos = { x: 0, y: 0, z: 0 };
const _scratchIncomingQuat = { x: 0, y: 0, z: 0, w: 1 };
const _scratchIncomingPose: {
  kind: "gizmo-transform";
  actorId: number;
  sequence: number;
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  scalarParam: number;
} = {
  kind: "gizmo-transform",
  actorId: 0,
  sequence: 0,
  position: _scratchIncomingPos,
  quaternion: _scratchIncomingQuat,
  scalarParam: 1,
};

interface EntityInterpolatorEntry {
  readonly interpolator: StudioSpatialPoseInterpolator;
  lastSampleMs: number;
}

interface CanonicalTransformSignature {
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface StudioBg3dCanonicalSceneEntityTransform {
  readonly id: string;
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
}

export interface StudioBg3dLiveSceneObjectGizmoSyncOptions {
  readonly primitiveObjectsRef: RefObject<ReadonlyMap<string, THREE.Object3D> | null>;
  readonly draggingEntityIdsRef?: RefObject<ReadonlySet<string> | null>;
  readonly draggingEntityIdRef?: RefObject<string | null>;
  readonly canonicalEntities?: readonly StudioBg3dCanonicalSceneEntityTransform[];
  readonly invalidate: () => void;
  readonly enabled: boolean;
  readonly localActorId?: number | null;
}

export interface StudioBg3dLiveSceneObjectGizmoSyncHandle {
  /** 모든 씬 오브젝트 원격 보간기와 대기 rAF를 즉시 중단·초기화하고 정본 위치·회전으로 복원한다. */
  readonly cancelAllRemotePreviews: () => void;
  /** 지정 엔티티(또는 전체)의 원격 미리보기 보간을 중단하고 정본 위치·회전으로 즉시 복원한다. */
  readonly cancelAndRestoreEntities: (entityIds?: Iterable<string>) => void;
}

export interface StudioBg3dSceneObjectLiveGizmoBridgeProps {
  readonly primitiveObjectsRef: RefObject<ReadonlyMap<string, THREE.Object3D> | null>;
  readonly draggingEntityIdsRef?: RefObject<ReadonlySet<string> | null>;
  readonly draggingEntityIdRef?: RefObject<string | null>;
  readonly canonicalEntities?: readonly StudioBg3dCanonicalSceneEntityTransform[];
  readonly primitives?: readonly StudioBg3dCanonicalSceneEntityTransform[];
  readonly customModels?: readonly StudioBg3dCanonicalSceneEntityTransform[];
  readonly cancelAndRestoreRef?: { current: ((entityIds?: Iterable<string>) => void) | null };
  readonly enabled: boolean;
  readonly localActorId?: number | null;
}

const readNowMs = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

const isDocumentHidden = (): boolean =>
  typeof document !== "undefined" &&
  (document.hidden === true || document.visibilityState === "hidden");

const clampAxis = (value: number): number =>
  Math.min(STUDIO_BG3D_SCENE_OBJECT_AXIS_MAX, Math.max(STUDIO_BG3D_SCENE_OBJECT_AXIS_MIN, value));

const isSameActor = (remoteActorId: number, localActorId: number | null | undefined): boolean =>
  typeof localActorId === "number" &&
  Number.isInteger(localActorId) &&
  localActorId >= 0 &&
  (remoteActorId >>> 0) === (localActorId >>> 0);

function readFiniteQuatInvNorm(qx: number, qy: number, qz: number, qw: number): number | null {
  const normSq = qx * qx + qy * qy + qz * qz + qw * qw;
  if (
    !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw) ||
    !Number.isFinite(normSq) || normSq <= QUAT_MIN_NORM_SQ
  ) {
    return null;
  }
  return 1 / Math.sqrt(normSq);
}

/** BG3D 씬 오브젝트용 16비트 태그(`"bg3d-object:"` 접두사로 공유 VRM 캐릭터 태그와 충돌 회피). */
export function computeStudioBg3dSceneObjectTag16(entityId: string): number {
  return computeStudioSpatialEntityTag16(`${STUDIO_BG3D_SCENE_OBJECT_TAG_PREFIX}${entityId}`);
}

function findEntityIdByTag(
  objects: ReadonlyMap<string, THREE.Object3D> | null | undefined,
  tag16: number,
): string | null {
  if (!objects || objects.size === 0) return null;
  for (const entityId of objects.keys()) {
    if (computeStudioBg3dSceneObjectTag16(entityId) === tag16) return entityId;
  }
  return null;
}

/**
 * 단일 선택 BG3D 씬 오브젝트의 6-DOF 위치(`[-10_000, 10_000]`)와
 * 완전 3D 단위 쿼터니언을 `"gizmo-transform"` 휘발성 포즈로 무할당 발행한다.
 */
export function publishLocalStudioBg3dSceneObjectGizmoPose(
  entityId: string | null | undefined,
  object: THREE.Object3D | null | undefined,
  nowMs?: number,
): boolean {
  if (!entityId || !object || !hasActiveStudioSpatialPoseTransport()) return false;
  const { x: px, y: py, z: pz } = object.position;
  const { x: qx, y: qy, z: qz, w: qw } = object.quaternion;
  const invNorm = readFiniteQuatInvNorm(qx, qy, qz, qw);
  if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz) || invNorm === null) {
    return false;
  }
  _scratchPublishPos.x = clampAxis(px);
  _scratchPublishPos.y = clampAxis(py);
  _scratchPublishPos.z = clampAxis(pz);
  _scratchPublishQuat.x = qx * invNorm;
  _scratchPublishQuat.y = qy * invNorm;
  _scratchPublishQuat.z = qz * invNorm;
  _scratchPublishQuat.w = qw * invNorm;
  _scratchPublishInput.scalarParam = computeStudioBg3dSceneObjectTag16(entityId);
  return publishLocalStudioSpatialPose(_scratchPublishInput, nowMs);
}

function isEntityLocallyDragged(
  options: StudioBg3dLiveSceneObjectGizmoSyncOptions,
  entityId: string,
): boolean {
  if (options.draggingEntityIdsRef?.current?.has(entityId)) return true;
  if (options.draggingEntityIdRef?.current === entityId) return true;
  return false;
}

function applyCanonicalTransformToObject(
  object: THREE.Object3D,
  entity: StudioBg3dCanonicalSceneEntityTransform,
): boolean {
  const px = entity.position[0];
  const py = entity.position[1];
  const pz = entity.position[2];
  const rx = entity.rotation[0];
  const ry = entity.rotation[1];
  const rz = entity.rotation[2];
  if (
    !Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz) ||
    !Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rz)
  ) {
    return false;
  }
  object.position.set(px, py, pz);
  object.rotation.set(rx, ry, rz, "XYZ");
  object.updateMatrixWorld(true);
  return true;
}

/**
 * 단일/다중 선택된 BG3D 씬 오브젝트(최대 4개, `firstSelectedId` 우선)의 로컬 6-DOF 기즈모 포즈를 발행한다.
 * 다중 선택 시 33ms 공용 `"gizmo-transform"` 스로틀 슬롯이 첫 번째 엔티티에 독점되지 않도록
 * 직전 발행 성공 엔티티 다음부터 라운드로빈으로 순회한다.
 */
export function publishLocalStudioBg3dSelectedSceneObjectGizmoPoses(
  selectedIds: ReadonlySet<string>,
  firstSelectedId: string | null | undefined,
  objects: ReadonlyMap<string, THREE.Object3D> | null | undefined,
  fallbackFirstObject?: THREE.Object3D | null,
  nowMs?: number,
): number {
  if (!hasActiveStudioSpatialPoseTransport()) return 0;
  const targets: string[] = [];
  if (firstSelectedId) targets.push(firstSelectedId);
  for (const id of selectedIds) {
    if (targets.length >= STUDIO_BG3D_SCENE_OBJECT_MAX_MULTI_PUBLISH) break;
    if (id && id !== firstSelectedId) targets.push(id);
  }
  if (targets.length === 0) return 0;
  if (targets.length === 1) {
    const onlyId = targets[0]!;
    const onlyObj =
      objects?.get(onlyId) ?? (onlyId === firstSelectedId ? fallbackFirstObject : null);
    return publishLocalStudioBg3dSceneObjectGizmoPose(onlyId, onlyObj, nowMs) ? 1 : 0;
  }

  const cursorKey: object = objects ?? selectedIds;
  const start = (multiSelectPublishCursorByObjects.get(cursorKey) ?? 0) % targets.length;
  let publishedCount = 0;
  for (let offset = 0; offset < targets.length; offset += 1) {
    const idx = (start + offset) % targets.length;
    const id = targets[idx]!;
    const obj = objects?.get(id) ?? (id === firstSelectedId ? fallbackFirstObject : null);
    if (publishLocalStudioBg3dSceneObjectGizmoPose(id, obj, nowMs)) {
      publishedCount += 1;
      multiSelectPublishCursorByObjects.set(cursorKey, (idx + 1) % targets.length);
    }
  }
  return publishedCount;
}

function applyPoseToSceneObject(object: THREE.Object3D, pose: StudioSpatialPoseDatagram): boolean {
  const { x: rx, y: ry, z: rz } = pose.position;
  const { x: qx, y: qy, z: qz, w: qw } = pose.quaternion;
  const invNorm = readFiniteQuatInvNorm(qx, qy, qz, qw);
  if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rz) || invNorm === null) {
    return false;
  }
  object.position.set(clampAxis(rx), clampAxis(ry), clampAxis(rz));
  object.quaternion.set(qx * invNorm, qy * invNorm, qz * invNorm, qw * invNorm);
  object.updateMatrixWorld(true);
  return true;
}

/**
 * 원격 6-DOF `"gizmo-transform"` 포즈를 BG3D 씬 오브젝트 맵에 엔티티별 LRU(최대 16개) 보간기로
 * 120Hz 수요 구동 적용한다. 로컬 드래그 중인 엔티티는 스킵하며 유휴 시 rAF·React 리렌더 0건을 유지한다.
 */
export function useStudioBg3dLiveSceneObjectGizmoSync(
  options: StudioBg3dLiveSceneObjectGizmoSyncOptions,
): StudioBg3dLiveSceneObjectGizmoSyncHandle {
  const liveRef = useRef(options);
  liveRef.current = options;

  const interpolatorsRef = useRef<Map<string, EntityInterpolatorEntry>>(new Map());
  const dirtyPreviewEntityIdsRef = useRef<Set<string>>(new Set());
  const canonicalByIdRef = useRef<Map<string, StudioBg3dCanonicalSceneEntityTransform>>(new Map());
  const lastCanonicalSigByIdRef = useRef<Map<string, CanonicalTransformSignature>>(new Map());
  const rafIdRef = useRef<number | null>(null);

  const cancelPendingRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      if (typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = null;
    }
  }, []);

  const resetAllInterpolators = useCallback((clearEntries: boolean) => {
    for (const entry of interpolatorsRef.current.values()) entry.interpolator.reset();
    if (clearEntries) interpolatorsRef.current.clear();
  }, []);

  const hasAnyPendingInterpolator = useCallback((): boolean => {
    for (const entry of interpolatorsRef.current.values()) {
      if (!entry.interpolator.isSettled()) return true;
    }
    return false;
  }, []);

  const restoreEntityIfDirty = useCallback((entityId: string): boolean => {
    if (!dirtyPreviewEntityIdsRef.current.delete(entityId)) return false;
    const canonical = canonicalByIdRef.current.get(entityId);
    const object = liveRef.current.primitiveObjectsRef.current?.get(entityId);
    if (!canonical || !object) return false;
    return applyCanonicalTransformToObject(object, canonical);
  }, []);

  const restoreAllDirtyEntities = useCallback((): boolean => {
    if (dirtyPreviewEntityIdsRef.current.size === 0) return false;
    let restored = false;
    const objects = liveRef.current.primitiveObjectsRef.current;
    for (const entityId of [...dirtyPreviewEntityIdsRef.current]) {
      dirtyPreviewEntityIdsRef.current.delete(entityId);
      const canonical = canonicalByIdRef.current.get(entityId);
      const object = objects?.get(entityId);
      if (canonical && object && applyCanonicalTransformToObject(object, canonical)) {
        restored = true;
      }
    }
    return restored;
  }, []);

  const cancelAllRemotePreviews = useCallback(() => {
    cancelPendingRaf();
    resetAllInterpolators(true);
    if (restoreAllDirtyEntities()) liveRef.current.invalidate();
  }, [cancelPendingRaf, resetAllInterpolators, restoreAllDirtyEntities]);

  const cancelAndRestoreEntities = useCallback((entityIds?: Iterable<string>) => {
    if (entityIds === undefined) {
      cancelAllRemotePreviews();
      return;
    }
    let restored = false;
    for (const entityId of entityIds) {
      const entry = interpolatorsRef.current.get(entityId);
      if (entry) {
        entry.interpolator.reset();
        interpolatorsRef.current.delete(entityId);
      }
      if (restoreEntityIfDirty(entityId)) restored = true;
    }
    if (!hasAnyPendingInterpolator()) cancelPendingRaf();
    if (restored) liveRef.current.invalidate();
  }, [cancelAllRemotePreviews, cancelPendingRaf, hasAnyPendingInterpolator, restoreEntityIfDirty]);

  const getOrCreateEntry = useCallback((entityId: string): EntityInterpolatorEntry => {
    const map = interpolatorsRef.current;
    const existing = map.get(entityId);
    if (existing) {
      map.delete(entityId);
      map.set(entityId, existing);
      return existing;
    }
    if (map.size >= STUDIO_BG3D_SCENE_OBJECT_MAX_INTERPOLATORS) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.get(oldestKey)?.interpolator.reset();
        map.delete(oldestKey);
      }
    }
    const created: EntityInterpolatorEntry = {
      interpolator: new StudioSpatialPoseInterpolator(),
      lastSampleMs: 0,
    };
    map.set(entityId, created);
    return created;
  }, []);

  useLayoutEffect(() => {
    const entities = options.canonicalEntities;
    const canonicalMap = canonicalByIdRef.current;
    const sigMap = lastCanonicalSigByIdRef.current;
    if (!entities) {
      canonicalMap.clear();
      sigMap.clear();
      return;
    }
    const seenIds = new Set<string>();
    const objects = liveRef.current.primitiveObjectsRef.current;
    let anyRestored = false;

    for (let i = 0; i < entities.length; i += 1) {
      const entity = entities[i]!;
      const { id, position, rotation } = entity;
      seenIds.add(id);
      canonicalMap.set(id, entity);
      const px = position[0];
      const py = position[1];
      const pz = position[2];
      const rx = rotation[0];
      const ry = rotation[1];
      const rz = rotation[2];
      const prev = sigMap.get(id);
      if (!prev) {
        sigMap.set(id, { px, py, pz, rx, ry, rz });
        continue;
      }
      const changed =
        !Object.is(prev.px, px) ||
        !Object.is(prev.py, py) ||
        !Object.is(prev.pz, pz) ||
        !Object.is(prev.rx, rx) ||
        !Object.is(prev.ry, ry) ||
        !Object.is(prev.rz, rz);
      if (!changed) continue;
      prev.px = px;
      prev.py = py;
      prev.pz = pz;
      prev.rx = rx;
      prev.ry = ry;
      prev.rz = rz;

      const hadInterpolator = interpolatorsRef.current.has(id);
      if (hadInterpolator) {
        interpolatorsRef.current.get(id)?.interpolator.reset();
        interpolatorsRef.current.delete(id);
      }
      const wasDirty = dirtyPreviewEntityIdsRef.current.delete(id);
      if ((hadInterpolator || wasDirty) && !isEntityLocallyDragged(liveRef.current, id)) {
        const object = objects?.get(id);
        if (object && applyCanonicalTransformToObject(object, entity)) {
          anyRestored = true;
        }
      }
    }

    for (const id of [...canonicalMap.keys()]) {
      if (seenIds.has(id)) continue;
      canonicalMap.delete(id);
      sigMap.delete(id);
      dirtyPreviewEntityIdsRef.current.delete(id);
      const entry = interpolatorsRef.current.get(id);
      if (entry) {
        entry.interpolator.reset();
        interpolatorsRef.current.delete(id);
      }
    }

    if (!hasAnyPendingInterpolator()) cancelPendingRaf();
    if (anyRestored) liveRef.current.invalidate();
  }, [options.canonicalEntities, cancelPendingRaf, hasAnyPendingInterpolator]);

  const enabled = options.enabled;

  useEffect(() => {
    if (!enabled) {
      cancelAllRemotePreviews();
      return;
    }

    const stepFrame = (rafTimestamp: number) => {
      rafIdRef.current = null;
      const current = liveRef.current;
      if (!current.enabled || isDocumentHidden()) {
        cancelPendingRaf();
        resetAllInterpolators(false);
        if (restoreAllDirtyEntities()) current.invalidate();
        return;
      }
      const objects = current.primitiveObjectsRef.current;
      if (!objects) {
        resetAllInterpolators(true);
        dirtyPreviewEntityIdsRef.current.clear();
        return;
      }

      const wallNow = readNowMs();
      let anyApplied = false;
      let anyPending = false;
      for (const [entityId, entry] of [...interpolatorsRef.current.entries()]) {
        if (isEntityLocallyDragged(current, entityId)) {
          entry.interpolator.reset();
          interpolatorsRef.current.delete(entityId);
          dirtyPreviewEntityIdsRef.current.delete(entityId);
          continue;
        }
        if (entry.interpolator.isSettled()) continue;
        const object = objects.get(entityId);
        if (!object) {
          entry.interpolator.reset();
          interpolatorsRef.current.delete(entityId);
          dirtyPreviewEntityIdsRef.current.delete(entityId);
          continue;
        }
        const stepNow =
          Number.isFinite(rafTimestamp) && rafTimestamp >= entry.lastSampleMs
            ? Math.max(rafTimestamp, wallNow)
            : wallNow;
        const stepped = entry.interpolator.step(stepNow);
        if (stepped && applyPoseToSceneObject(object, stepped)) {
          dirtyPreviewEntityIdsRef.current.add(entityId);
          anyApplied = true;
        }
        if (!entry.interpolator.isSettled()) anyPending = true;
      }

      if (anyApplied) current.invalidate();
      if (anyPending && typeof globalThis.requestAnimationFrame === "function") {
        rafIdRef.current = globalThis.requestAnimationFrame(stepFrame);
      }
    };

    const unsubscribe = subscribeRemoteStudioSpatialPose((pose: StudioSpatialPoseDatagram) => {
      if (pose.kind !== "gizmo-transform") return;
      const current = liveRef.current;
      if (
        !current.enabled ||
        isDocumentHidden() ||
        isSameActor(pose.actorId, current.localActorId) ||
        isLocalStudioSpatialPoseActor(pose.actorId)
      ) {
        return;
      }
      const objects = current.primitiveObjectsRef.current;
      const entityId = findEntityIdByTag(objects, pose.scalarParam);
      if (!entityId || !objects) return;
      if (isEntityLocallyDragged(current, entityId)) {
        interpolatorsRef.current.get(entityId)?.interpolator.reset();
        interpolatorsRef.current.delete(entityId);
        return;
      }
      const object = objects.get(entityId);
      if (!object) return;

      const { x: rx, y: ry, z: rz } = pose.position;
      const { x: qx, y: qy, z: qz, w: qw } = pose.quaternion;
      const invNorm = readFiniteQuatInvNorm(qx, qy, qz, qw);
      if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rz) || invNorm === null) {
        return;
      }

      _scratchIncomingPose.actorId = pose.actorId;
      _scratchIncomingPose.sequence = pose.sequence;
      _scratchIncomingPos.x = clampAxis(rx);
      _scratchIncomingPos.y = clampAxis(ry);
      _scratchIncomingPos.z = clampAxis(rz);
      _scratchIncomingQuat.x = qx * invNorm;
      _scratchIncomingQuat.y = qy * invNorm;
      _scratchIncomingQuat.z = qz * invNorm;
      _scratchIncomingQuat.w = qw * invNorm;
      _scratchIncomingPose.scalarParam = pose.scalarParam;

      const nowMs = readNowMs();
      const entry = getOrCreateEntry(entityId);
      const outcome = entry.interpolator.pushSample(_scratchIncomingPose, nowMs);
      if (outcome === "rejected") return;
      entry.lastSampleMs = nowMs;

      if (outcome === "snapped") {
        const snapped = entry.interpolator.getCurrentPose();
        if (snapped && applyPoseToSceneObject(object, snapped)) {
          dirtyPreviewEntityIdsRef.current.add(entityId);
          current.invalidate();
        }
        if (!hasAnyPendingInterpolator()) cancelPendingRaf();
        return;
      }
      if (typeof globalThis.requestAnimationFrame !== "function") {
        const converged =
          entry.interpolator.step(nowMs + 10_000) ?? entry.interpolator.getCurrentPose();
        if (converged && applyPoseToSceneObject(object, converged)) {
          dirtyPreviewEntityIdsRef.current.add(entityId);
          current.invalidate();
        }
        return;
      }
      if (!entry.interpolator.isSettled() && rafIdRef.current === null) {
        rafIdRef.current = globalThis.requestAnimationFrame(stepFrame);
      }
    });

    const onVisibilityChange = () => {
      if (isDocumentHidden()) {
        cancelPendingRaf();
        resetAllInterpolators(false);
        if (restoreAllDirtyEntities()) liveRef.current.invalidate();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      unsubscribe();
      cancelAllRemotePreviews();
    };
  }, [
    cancelAllRemotePreviews,
    cancelPendingRaf,
    enabled,
    getOrCreateEntry,
    hasAnyPendingInterpolator,
    resetAllInterpolators,
    restoreAllDirtyEntities,
  ]);

  return useMemo(
    () => ({ cancelAllRemotePreviews, cancelAndRestoreEntities }),
    [cancelAllRemotePreviews, cancelAndRestoreEntities],
  );
}

/**
 * `TransformControls`가 드래그 도중 언마운트(`isCapturing`·`immersiveSceneActive` 등)되더라도
 * `draggingEntityIdsRef`가 영구 잠금 상태로 남지 않도록 언마운트 시 즉시 비우는 리프 컴포넌트.
 */
export function StudioBg3dGizmoDragCleanup({
  draggingEntityIdsRef,
}: {
  readonly draggingEntityIdsRef: { current: ReadonlySet<string> };
}): null {
  const refHolder = useRef(draggingEntityIdsRef);
  refHolder.current = draggingEntityIdsRef;
  useEffect(
    () => () => {
      if (refHolder.current.current.size > 0) {
        refHolder.current.current = EMPTY_ENTITY_ID_SET;
      }
    },
    [],
  );
  return null;
}

/**
 * `<Canvas>` 내부(`mainScenePresentationNode`)에 단일 마운트되어 R3F `invalidate`를 받아
 * BG3D 씬 오브젝트 원격 6-DOF `"gizmo-transform"` 동기화를 연결하는 얇은 리프 컴포넌트.
 */
export function StudioBg3dSceneObjectLiveGizmoBridge({
  primitiveObjectsRef,
  draggingEntityIdsRef,
  draggingEntityIdRef,
  canonicalEntities,
  primitives,
  customModels,
  cancelAndRestoreRef,
  enabled,
  localActorId = null,
}: StudioBg3dSceneObjectLiveGizmoBridgeProps): null {
  const invalidate = useThree((state) => state.invalidate);
  const resolvedCanonicalEntities = useMemo(() => {
    if (canonicalEntities) return canonicalEntities;
    if (!primitives?.length && !customModels?.length) return EMPTY_CANONICAL_ENTITIES;
    if (!customModels?.length) return primitives!;
    if (!primitives?.length) return customModels;
    return [...primitives, ...customModels];
  }, [canonicalEntities, primitives, customModels]);

  const handle = useStudioBg3dLiveSceneObjectGizmoSync({
    primitiveObjectsRef,
    draggingEntityIdsRef,
    draggingEntityIdRef,
    canonicalEntities: resolvedCanonicalEntities,
    invalidate,
    enabled,
    localActorId,
  });

  useLayoutEffect(() => {
    if (!cancelAndRestoreRef) return;
    cancelAndRestoreRef.current = handle.cancelAndRestoreEntities;
    return () => {
      if (cancelAndRestoreRef.current === handle.cancelAndRestoreEntities) {
        cancelAndRestoreRef.current = null;
      }
    };
  }, [cancelAndRestoreRef, handle.cancelAndRestoreEntities]);

  return null;
}
