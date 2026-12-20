import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import {
  createBg3dWallCutawayRuntime,
  indexBg3dCutawayTargets,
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

/** 회전한 방의 월드 축 경계가 부풀지 않도록 각 벽의 로컬 박스를 방 좌표로 바로 옮긴다. */
function resolveCutawayRoomBounds(
  root: THREE.Object3D,
  targets: readonly Bg3dCutawayIndexedTarget[],
): Bg3dCutawayRoomBounds {
  root.updateWorldMatrix(true, false);
  const inverse = root.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const local = new THREE.Matrix4();
  const part = new THREE.Box3();
  for (const { object } of targets) {
    if (!(object instanceof THREE.Mesh)) continue;
    const shape = object instanceof THREE.InstancedMesh ? object : object.geometry;
    if (!shape.boundingBox) shape.computeBoundingBox();
    if (!shape.boundingBox) continue;
    object.updateWorldMatrix(true, false);
    local.multiplyMatrices(inverse, object.matrixWorld);
    box.union(part.copy(shape.boundingBox).applyMatrix4(local));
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
): CutawayRoom[] {
  const named = indexBg3dCutawayTargets(scene);
  const targets = (inferWalls ?? named.length === 0)
    ? indexBg3dCutawayTargets(scene, {
        room: named.length ? resolveCutawayRoomBounds(scene, named) : DEFAULT_CUTAWAY_ROOM_BOUNDS,
        includeUnlabeledWalls: true,
      })
    : named;
  // 중첩된 모델의 벽은 가장 가까운 인스턴스만 소유한다.
  const groups = new Map<THREE.Object3D, Bg3dCutawayIndexedTarget[]>();
  for (const entry of targets) {
    if (!(entry.object instanceof THREE.Object3D)) continue;
    let root: THREE.Object3D = entry.object;
    while (root.parent && root !== scene && root.userData.studioBg3dEntityKind !== "model") {
      root = root.parent;
    }
    if (root !== scene && !readyCloneIds.has(root.userData.studioBg3dEntityId)) continue;
    const group = groups.get(root);
    if (group) group.push(entry);
    else groups.set(root, [entry]);
  }
  return Array.from(groups, ([root, walls]) => ({
    root,
    // 무태그 벽은 추론 기준이던 방 경계를 유지한다. 얇은 한 면 자체를 방으로 만들지 않는다.
    bounds: named.length ? resolveCutawayRoomBounds(root, walls) : DEFAULT_CUTAWAY_ROOM_BOUNDS,
    runtime: createBg3dWallCutawayRuntime(root, walls),
  }));
}

export interface StudioBg3dWallCutawayControllerProps {
  readonly cutawayConfig: Bg3dWallCutawayConfig;
  readonly target: readonly [number, number, number];
  readonly models: readonly BgCustomModelInstance[];
  readonly readyCloneIds: ReadonlySet<string>;
}

/** 실제 장면의 가림 벽 자동 투명화만 담당한다. 단면 채움은 정본 section producer가 계산한다. */
export function StudioBg3dWallCutawayController({
  cutawayConfig,
  target,
  models,
  readyCloneIds,
}: StudioBg3dWallCutawayControllerProps) {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const roomsRef = useRef<CutawayRoom[]>([]);
  const activeRef = useRef(false);
  // 위치와 포즈가 바뀔 때는 메시를 다시 훑지 않는다. 같은 인스턴스의 모델 교체는 구분한다.
  const topology = useMemo(() => JSON.stringify(models.map(m => [m.id, m.modelId, m.parentId])), [models]);
  const inferWalls = cutawayConfig.autoDetectUnlabeledWalls;
  const config = useMemo(() => ({ ...cutawayConfig, autoDetectUnlabeledWalls: false }), [cutawayConfig]);
  const scratch = useMemo(() => {
    const view: { position: THREE.Vector3Tuple; target: THREE.Vector3Tuple } = {
      position: [0, 0, 0], target: [0, 0, 0],
    };
    return { inverse: new THREE.Matrix4(), eye: new THREE.Vector3(), point: new THREE.Vector3(), view };
  }, []);

  useLayoutEffect(() => {
    const rooms = indexCutawayRooms(scene, readyCloneIds, inferWalls);
    roomsRef.current = rooms;
    return () => {
      for (const room of rooms) room.runtime.restoreAll();
      roomsRef.current = [];
      activeRef.current = false;
    };
  }, [scene, readyCloneIds, topology, inferWalls]);

  useFrame(() => {
    const rooms = roomsRef.current;
    if (rooms.length === 0) return;
    if (!config.enabled && !config.forcedHiddenWalls?.length) {
      if (activeRef.current) {
        for (const room of rooms) room.runtime.restoreAll();
        activeRef.current = false;
      }
      return;
    }
    activeRef.current = true;
    const { inverse, eye, point, view } = scratch;
    camera.getWorldPosition(eye);
    for (const { root, bounds, runtime } of rooms) {
      root.updateWorldMatrix(true, false);
      inverse.copy(root.matrixWorld).invert();
      point.copy(eye).applyMatrix4(inverse).toArray(view.position);
      point.fromArray(target).applyMatrix4(inverse).toArray(view.target);
      runtime.update(view, bounds, config);
    }
  });

  return null;
}
