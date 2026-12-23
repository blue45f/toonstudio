import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";

import {
  studioShared3dCharacterWorldTransform,
  type StudioShared3dCharacterSource,
  type StudioShared3dCharacterTransformCommitHandler,
} from "../workspace/shared-3d-scene-bridge";

import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { StudioBg3dAttachedTransformControls } from "./StudioBg3dAttachedTransformControls";
import { useStudioBg3dLiveGizmoPoseSync } from "./useStudioBg3dLiveGizmoPoseSync";

export interface StudioBg3dSharedCharacterGizmoBridgeProps {
  readonly character: StudioShared3dCharacterSource;
  readonly mode: "translate" | "rotate" | "scale";
  readonly space?: "world" | "local";
  readonly translationSnap: number | null;
  readonly rotationSnap: number | null;
  readonly disabled?: boolean;
  readonly localActorId?: number | null;
  readonly onDraggingChanged?: (dragging: boolean) => void;
  readonly onCommitTransform: StudioShared3dCharacterTransformCommitHandler;
}

function clampAxis(value: number, min = -10, max = 10): number {
  if (!Number.isFinite(value)) return 0;
  return Number(Math.min(max, Math.max(min, value)).toFixed(4));
}

function normalizeRadians(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let angle = rad % (Math.PI * 2);
  if (angle > Math.PI) angle -= Math.PI * 2;
  if (angle < -Math.PI) angle += Math.PI * 2;
  return Number(angle.toFixed(4));
}

/**
 * 원고 컷에서 연결된 VRM 캐릭터(`sharedCharacters`)를 3D 뷰포트 안에서 배경·가구와 함께
 * 직접 드래그(이동 X/Y/Z, 회전 Y)하여 재배치할 수 있게 하는 기즈모 프록시 브리지.
 */
export function StudioBg3dSharedCharacterGizmoBridge({
  character,
  mode,
  space = "world",
  translationSnap,
  rotationSnap,
  disabled = false,
  localActorId = null,
  onDraggingChanged,
  onCommitTransform,
}: StudioBg3dSharedCharacterGizmoBridgeProps) {
  const [proxyObject, setProxyObject] = useState<THREE.Group | null>(null);
  const draggingRef = useRef(false);
  const invalidate = useThree((state) => state.invalidate);

  const previewOnly = character.compatibility.previewOmissions.length > 0;
  const syncEnabled = !disabled && !character.locked && !previewOnly;
  const world = studioShared3dCharacterWorldTransform(
    character.scene,
    character.stageTransform,
  );
  // 공유 캐릭터는 위치(X/Y/Z)와 수평 바라보는 방향(rotationY)만 스테이지 오버라이드로 저장한다.
  const effectiveMode: "translate" | "rotate" = mode === "rotate" ? "rotate" : "translate";

  const { publishDragPose, cancelRemotePreview } = useStudioBg3dLiveGizmoPoseSync({
    entityKey: character.elementId,
    placementHash: character.placementHash,
    proxyObject,
    draggingRef,
    invalidate,
    enabled: syncEnabled,
    localActorId,
  });

  const [worldX, worldY, worldZ] = world.position;
  const worldYaw = world.rotation[1];

  useLayoutEffect(() => {
    if (!proxyObject || draggingRef.current) return;
    proxyObject.position.set(worldX, worldY, worldZ);
    proxyObject.rotation.set(0, worldYaw, 0);
    proxyObject.scale.set(1, 1, 1);
    proxyObject.updateMatrixWorld(true);
  }, [
    character.placementHash,
    character.runtimeKey,
    proxyObject,
    worldX,
    worldY,
    worldZ,
    worldYaw,
  ]);

  if (!syncEnabled) return null;

  const commitFromProxy = () => {
    if (!proxyObject) return;
    const nextPosition = [
      clampAxis(proxyObject.position.x),
      clampAxis(proxyObject.position.y),
      clampAxis(proxyObject.position.z),
    ] as const;
    const euler = new THREE.Euler().setFromQuaternion(proxyObject.quaternion, "YXZ");
    const nextRotationY = normalizeRadians(euler.y);

    const result = onCommitTransform({
      elementId: character.elementId,
      expectedRuntimeKey: character.runtimeKey,
      expectedPlacementHash: character.placementHash,
      transform: {
        position: [nextPosition[0], nextPosition[1], nextPosition[2]],
        rotationY: nextRotationY,
      },
    });
    if (!result.ok) {
      // 커밋 거절 시 원래 정본 위치로 되돌린다.
      proxyObject.position.set(world.position[0], world.position[1], world.position[2]);
      proxyObject.rotation.set(0, world.rotation[1], 0);
      proxyObject.updateMatrixWorld(true);
    }
  };

  return (
    <group ref={registerStudioBg3dCaptureExcludedObject}>
      <group
        ref={setProxyObject}
        name={`shared-character-gizmo-proxy:${character.elementId}`}
        userData={{ studioBg3dRendererOverlay: true }}
      />
      {proxyObject ? (
        <StudioBg3dAttachedTransformControls
          object={proxyObject}
          mode={effectiveMode}
          space={effectiveMode === "rotate" ? "local" : space}
          showX={effectiveMode === "translate"}
          showY={true}
          showZ={effectiveMode === "translate"}
          translationSnap={translationSnap}
          rotationSnap={rotationSnap}
          onChange={() => {
            if (draggingRef.current) publishDragPose(proxyObject);
          }}
          onDraggingChanged={(dragging) => {
            draggingRef.current = dragging;
            if (dragging) cancelRemotePreview();
            onDraggingChanged?.(dragging);
          }}
          onMouseDown={() => {
            draggingRef.current = true;
            cancelRemotePreview();
            onDraggingChanged?.(true);
          }}
          onMouseUp={() => {
            draggingRef.current = false;
            onDraggingChanged?.(false);
            commitFromProxy();
          }}
          onDragCancel={() => {
            draggingRef.current = false;
            cancelRemotePreview();
            onDraggingChanged?.(false);
            proxyObject.position.set(world.position[0], world.position[1], world.position[2]);
            proxyObject.rotation.set(0, world.rotation[1], 0);
            proxyObject.updateMatrixWorld(true);
          }}
        />
      ) : null}
    </group>
  );
}
