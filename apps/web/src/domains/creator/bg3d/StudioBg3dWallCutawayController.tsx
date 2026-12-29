import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { getStudioBg3dEnvironmentAssetByHash, isStudioBg3dEnvironmentAssetId } from "./studio-bg3d-environment-catalog";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import {
  createBg3dWallCutawayRuntime,
  indexBg3dCutawayTargets,
  inferUnlabeledCutawayWallRole,
  type Bg3dCutawayIndexedTarget,
  type Bg3dCutawayRoomBounds,
  type Bg3dWallCutawayConfig,
  type Bg3dWallCutawayRuntimeController,
} from "./studio-bg3d-wall-cutaway-runtime";

const DEFAULT_CUTAWAY_ROOM_BOUNDS: Bg3dCutawayRoomBounds = {
  center: [0, 1.5, 0],
  size: [6, 3, 6],
};

interface CutawayRoom {
  readonly root: THREE.Object3D;
  readonly bounds: Bg3dCutawayRoomBounds;
  readonly runtime: Bg3dWallCutawayRuntimeController;
}

/** 지오메트리의 로컬 박스를 방 좌표로 옮긴다. 원점, 부모 회전, 내보내기 축이 달라도 같은 면을 판별한다. */
function roomBoxReader(root: THREE.Object3D) {
  root.updateWorldMatrix(true, false);
  const inverse = root.matrixWorld.clone().invert();
  const transform = new THREE.Matrix4();
  const part = new THREE.Box3();
  return (mesh: THREE.Mesh) => {
    const shape = mesh instanceof THREE.InstancedMesh ? mesh : mesh.geometry;
    if (!shape.boundingBox) shape.computeBoundingBox();
    if (!shape.boundingBox || shape.boundingBox.isEmpty()) return null;
    mesh.updateWorldMatrix(true, false);
    transform.multiplyMatrices(inverse, mesh.matrixWorld);
    return part.copy(shape.boundingBox).applyMatrix4(transform);
  };
}

function resolveCutawayRoomBounds(
  readBox: ReturnType<typeof roomBoxReader>,
  targets: readonly Bg3dCutawayIndexedTarget[],
): Bg3dCutawayRoomBounds {
  const box = new THREE.Box3();
  for (const { object } of targets) {
    if (!(object instanceof THREE.Mesh)) continue;
    const part = readBox(object);
    if (part) box.union(part);
  }
  const size = box.getSize(new THREE.Vector3());
  if (size.toArray().some(value => !Number.isFinite(value) || value < 0.1)) return DEFAULT_CUTAWAY_ROOM_BOUNDS;
  const center = box.getCenter(new THREE.Vector3());
  return { center: [center.x, center.y, center.z], size: [size.x, size.y, size.z] };
}

function indexCutawayRooms(
  scene: THREE.Scene,
  readyCloneIds: ReadonlySet<string>,
  inferWalls: boolean | undefined,
  bundled: ReadonlySet<string>,
): CutawayRoom[] {
  // 중첩 모델의 벽은 가장 가까운 인스턴스가 소유한다. 명시된 벽과 추론 대상도 방별로 구분한다.
  const owner = (object: THREE.Object3D) => {
    let root = object;
    while (root.parent && root !== scene && root.userData.studioBg3dEntityKind !== "model") root = root.parent;
    return root === scene || readyCloneIds.has(root.userData.studioBg3dEntityId) ? root : null;
  };
  const groups = new Map<THREE.Object3D, Bg3dCutawayIndexedTarget[]>();
  const groupWalls = (entries: readonly Bg3dCutawayIndexedTarget[]) => {
    groups.clear();
    for (const entry of entries) {
      if (!(entry.object instanceof THREE.Object3D)) continue;
      const root = owner(entry.object);
      if (!root) continue;
      const group = groups.get(root);
      if (group) group.push(entry);
      else groups.set(root, [entry]);
    }
  };
  groupWalls(indexBg3dCutawayTargets(scene));
  const bounds = new Map<THREE.Object3D, Bg3dCutawayRoomBounds>();
  for (const [root, walls] of groups) bounds.set(root, resolveCutawayRoomBounds(roomBoxReader(root), walls));

  if (inferWalls !== false) {
    const readers = new Map<THREE.Object3D, ReturnType<typeof roomBoxReader>>();
    groupWalls(indexBg3dCutawayTargets(scene, {
      resolveUnlabeledMesh(node) {
        if (!(node instanceof THREE.Mesh) || node instanceof THREE.SkinnedMesh) return null;
        const root = owner(node);
        // 기본 배경은 재질별로 건물·꽃·기둥이 묶여 있다. 벽으로 지정한 메시만 숨긴다.
        if (!root || bundled.has(root.userData.studioBg3dEntityId) || (bounds.has(root) && !inferWalls)) return null;
        if (root === scene && node.userData.studioBg3dEntityKind) return null;
        let read = readers.get(root);
        if (!read) {
          read = roomBoxReader(root);
          readers.set(root, read);
        }
        const box = read(node);
        if (!box) return null;
        return inferUnlabeledCutawayWallRole(node, bounds.get(root) ?? DEFAULT_CUTAWAY_ROOM_BOUNDS, {
          min: box.min.toArray(), max: box.max.toArray(),
        });
      },
    }));
  }
  return Array.from(groups, ([root, walls]) => ({
    root,
    bounds: bounds.get(root) ?? DEFAULT_CUTAWAY_ROOM_BOUNDS,
    runtime: createBg3dWallCutawayRuntime(root, walls),
  }));
}

export interface StudioBg3dWallCutawayControllerProps {
  readonly cutawayConfig: Bg3dWallCutawayConfig;
  readonly target: readonly [number, number, number];
  readonly models: readonly BgCustomModelInstance[];
  readonly attachments?: ReadonlyMap<string, { readonly hash: string }>;
  readonly readyCloneIds: ReadonlySet<string>;
}

/** 실제 장면의 가림 벽 자동 투명화만 담당한다. 단면 채움은 정본 section producer가 계산한다. */
export function StudioBg3dWallCutawayController({
  cutawayConfig,
  target,
  models,
  attachments,
  readyCloneIds,
}: StudioBg3dWallCutawayControllerProps) {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const roomsRef = useRef<CutawayRoom[]>([]);
  const activeRef = useRef(false);
  const hiddenWallsKeyRef = useRef("");
  // 위치와 포즈가 바뀔 때는 메시를 다시 훑지 않는다. 같은 인스턴스의 모델 교체는 구분한다.
  const topology = useMemo(() => JSON.stringify(models.map(m =>
    [m.id, m.modelId, m.parentId, attachments?.get(m.modelId)?.hash],
  )), [models, attachments]);
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const inferWalls = cutawayConfig.autoDetectUnlabeledWalls;
  const config = useMemo(() => ({ ...cutawayConfig, autoDetectUnlabeledWalls: false }), [cutawayConfig]);
  const scratch = useMemo(() => {
    const view: { position: THREE.Vector3Tuple; target: THREE.Vector3Tuple } = {
      position: [0, 0, 0], target: [0, 0, 0],
    };
    return { inverse: new THREE.Matrix4(), eye: new THREE.Vector3(), point: new THREE.Vector3(), view };
  }, []);

  useLayoutEffect(() => {
    // 원고에서 다시 열면 저장소 키가 달라도 같은 첨부 파일의 해시로 기본 배경을 찾는다.
    const bundled = new Set<string>();
    for (const model of modelsRef.current) {
      const hash = attachments?.get(model.modelId)?.hash;
      if (hash ? getStudioBg3dEnvironmentAssetByHash(hash) : isStudioBg3dEnvironmentAssetId(model.modelId)) {
        bundled.add(model.id);
      }
    }
    const rooms = indexCutawayRooms(scene, readyCloneIds, inferWalls, bundled);
    roomsRef.current = rooms;
    return () => {
      for (const room of rooms) room.runtime.restoreAll();
      if (activeRef.current) markStudioBg3dShadowMapDirty(gl);
      roomsRef.current = [];
      activeRef.current = false;
      hiddenWallsKeyRef.current = "";
    };
  }, [scene, readyCloneIds, topology, inferWalls, attachments, gl]);

  useFrame(() => {
    const rooms = roomsRef.current;
    if (rooms.length === 0) return;
    if (!config.enabled && !config.forcedHiddenWalls?.length) {
      if (activeRef.current) {
        for (const room of rooms) room.runtime.restoreAll();
        activeRef.current = false;
        hiddenWallsKeyRef.current = "";
        markStudioBg3dShadowMapDirty(gl);
      }
      return;
    }
    activeRef.current = true;
    const { inverse, eye, point, view } = scratch;
    camera.getWorldPosition(eye);
    let hiddenWallsKey = "";
    for (const { root, bounds, runtime } of rooms) {
      root.updateWorldMatrix(true, false);
      inverse.copy(root.matrixWorld).invert();
      point.copy(eye).applyMatrix4(inverse).toArray(view.position);
      point.fromArray(target).applyMatrix4(inverse).toArray(view.target);
      const result = runtime.update(view, bounds, config);
      hiddenWallsKey += `${root.uuid}:${result.evaluation.hiddenWalls.join(",")}|`;
    }
    if (hiddenWallsKey !== hiddenWallsKeyRef.current) {
      hiddenWallsKeyRef.current = hiddenWallsKey;
      markStudioBg3dShadowMapDirty(gl);
    }
  });

  return null;
}
