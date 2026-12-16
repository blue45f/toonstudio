import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import {
  createBg3dWallCutawayRuntime,
  type Bg3dCutawayRoomBounds,
  type Bg3dWallCutawayConfig,
  type Bg3dWallCutawayRuntimeController,
} from "./studio-bg3d-wall-cutaway-runtime";

const DEFAULT_CUTAWAY_ROOM_BOUNDS: Bg3dCutawayRoomBounds = {
  center: [0, 1.5, 0],
  size: [6, 3, 6],
};

const _cutawayBox = new THREE.Box3();
const _cutawayCenter = new THREE.Vector3();
const _cutawaySize = new THREE.Vector3();

function resolveCutawayRoomBounds(
  targets: Bg3dWallCutawayRuntimeController["targets"],
): Bg3dCutawayRoomBounds {
  _cutawayBox.makeEmpty();
  for (const entry of targets) {
    if (entry.object instanceof THREE.Object3D) {
      _cutawayBox.expandByObject(entry.object);
    }
  }
  if (_cutawayBox.isEmpty()) return DEFAULT_CUTAWAY_ROOM_BOUNDS;
  _cutawayBox.getCenter(_cutawayCenter);
  _cutawayBox.getSize(_cutawaySize);
  if (_cutawaySize.x < 0.1 || _cutawaySize.y < 0.1 || _cutawaySize.z < 0.1) {
    return DEFAULT_CUTAWAY_ROOM_BOUNDS;
  }
  return {
    center: [_cutawayCenter.x, _cutawayCenter.y, _cutawayCenter.z],
    size: [_cutawaySize.x, _cutawaySize.y, _cutawaySize.z],
  };
}

export interface StudioBg3dWallCutawayControllerProps {
  readonly cutawayConfig: Bg3dWallCutawayConfig;
  readonly target: readonly [number, number, number];
}

/** 실제 장면의 가림 벽 자동 투명화만 담당한다. 단면 채움은 정본 section producer가 계산한다. */
export function StudioBg3dWallCutawayController({
  cutawayConfig,
  target,
}: StudioBg3dWallCutawayControllerProps) {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const runtimeRef = useRef<Bg3dWallCutawayRuntimeController | null>(null);
  const roomBoundsRef = useRef<Bg3dCutawayRoomBounds>(DEFAULT_CUTAWAY_ROOM_BOUNDS);
  const hiddenWallCountRef = useRef<number>(0);
  const viewScratchRef = useRef<{ position: [number, number, number]; target: readonly [number, number, number] }>({
    position: [0, 0, 0],
    target,
  });

  useEffect(() => {
    const runtime = createBg3dWallCutawayRuntime(scene);
    runtimeRef.current = runtime;
    roomBoundsRef.current = resolveCutawayRoomBounds(runtime.targets);
    return () => {
      try {
        runtime.restoreAll();
      } finally {
        runtimeRef.current = null;
        hiddenWallCountRef.current = 0;
      }
    };
  }, [scene, cutawayConfig]);

  useFrame(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    if (!cutawayConfig.enabled && !(cutawayConfig.forcedHiddenWalls?.length)) {
      if (hiddenWallCountRef.current !== 0) {
        runtime.restoreAll();
        hiddenWallCountRef.current = 0;
      }
      return;
    }
    const view = viewScratchRef.current;
    view.position[0] = camera.position.x;
    view.position[1] = camera.position.y;
    view.position[2] = camera.position.z;
    view.target = target;
    const result = runtime.update(
      view,
      roomBoundsRef.current,
      cutawayConfig,
    );
    hiddenWallCountRef.current = result.evaluation.hiddenWalls.length;
  });

  return null;
}
