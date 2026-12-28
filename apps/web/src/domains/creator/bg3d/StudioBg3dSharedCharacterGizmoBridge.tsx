import { useThree } from "@react-three/fiber";
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";

import {
  studioShared3dCharacterWorldTransform,
  type StudioShared3dCharacterSource,
  type StudioShared3dCharacterStageTransform,
  type StudioShared3dCharacterTransformCommitHandler,
} from "../workspace/shared-3d-scene-bridge";

import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { StudioBg3dAttachedTransformControls } from "./StudioBg3dAttachedTransformControls";
import { useStudioBg3dLiveGizmoPoseSync } from "./useStudioBg3dLiveGizmoPoseSync";

export interface StudioBg3dSharedCharacterGizmoBridgeProps {
  readonly character: StudioShared3dCharacterSource;
  readonly selectedGroupRef?: RefObject<THREE.Group | null>;
  readonly mode: "translate" | "rotate" | "scale";
  readonly space?: "world" | "local";
  readonly translationSnap: number | null;
  readonly rotationSnap: number | null;
  readonly disabled?: boolean;
  readonly localActorId?: number | null;
  readonly onDraggingChanged?: (dragging: boolean) => void;
  readonly onCommitTransform: StudioShared3dCharacterTransformCommitHandler;
}

function movedAxis(value: number, original: number): number {
  if (!Number.isFinite(value) || value === original) return original;
  return Number(Math.min(10, Math.max(-10, value)).toFixed(4));
}

function normalizeRadians(rad: number): number {
  let angle = rad % (Math.PI * 2);
  if (angle > Math.PI) angle -= Math.PI * 2;
  if (angle < -Math.PI) angle += Math.PI * 2;
  // ±π를 소수 넷째 자리로 반올림한 ±3.1416은 배치 계약의 허용 범위를 벗어난다.
  return Math.max(-Math.PI, Math.min(Math.PI, Number(angle.toFixed(4))));
}

interface CharacterDrag {
  readonly key: string;
  readonly group: THREE.Group | null;
  readonly notify: StudioBg3dSharedCharacterGizmoBridgeProps["onDraggingChanged"];
}

function readTransform(
  object: THREE.Group,
  original: StudioShared3dCharacterStageTransform,
  mode: "translate" | "rotate",
): StudioShared3dCharacterStageTransform {
  if (mode === "rotate") {
    const yaw = object.rotation.y;
    if (!Number.isFinite(yaw) || yaw === original.rotationY) return original;
    return { position: original.position, rotationY: normalizeRadians(yaw) };
  }
  const { x, y, z } = object.position;
  const [ox, oy, oz] = original.position;
  return { position: [movedAxis(x, ox), movedAxis(y, oy), movedAxis(z, oz)], rotationY: original.rotationY };
}

/** 이미 장면 좌표에 놓인 인물·선택 표시·그림자를 인물의 발밑 기준으로 함께 움직인다. */
function previewTransform(
  group: THREE.Group,
  original: StudioShared3dCharacterStageTransform,
  next: StudioShared3dCharacterStageTransform,
) {
  const [x, y, z] = next.position;
  group.rotation.set(0, next.rotationY - original.rotationY, 0);
  group.position.set(...original.position).applyQuaternion(group.quaternion);
  group.position.set(x - group.position.x, y - group.position.y, z - group.position.z);
  group.updateMatrix();
}

/**
 * 원고 컷에서 연결된 VRM 캐릭터(`sharedCharacters`)를 3D 뷰포트 안에서 배경·가구와 함께
 * 직접 드래그(이동 X/Y/Z, 회전 Y)하여 재배치할 수 있게 하는 기즈모 프록시 브리지.
 */
export function StudioBg3dSharedCharacterGizmoBridge({
  character,
  selectedGroupRef,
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
  const activeDrag = useRef<CharacterDrag | null>(null);
  const invalidate = useThree((state) => state.invalidate);

  const previewOnly = character.compatibility.previewOmissions.length > 0;
  const syncEnabled = !disabled && !character.locked && !previewOnly;
  const world = studioShared3dCharacterWorldTransform(
    character.scene,
    character.stageTransform,
  );
  // 공유 캐릭터는 위치(X/Y/Z)와 수평 바라보는 방향(rotationY)만 스테이지 오버라이드로 저장한다.
  const effectiveMode: "translate" | "rotate" = mode === "rotate" ? "rotate" : "translate";

  const [worldX, worldY, worldZ] = world.position;
  const worldYaw = world.rotation[1];
  const controlKey = `${character.runtimeKey}:${character.placementHash}:${effectiveMode}`;

  const releaseDrag = useCallback(() => {
    const drag = activeDrag.current;
    if (!drag) return;
    activeDrag.current = null;
    draggingRef.current = false;
    if (drag.group) {
      drag.group.position.set(0, 0, 0);
      drag.group.quaternion.identity();
      // 다음 렌더 전에 접지점을 다시 읽더라도 드래그 중의 월드 행렬이 남지 않게 한다.
      drag.group.updateMatrixWorld(true);
    }
    drag.notify?.(false);
    invalidate();
  }, [invalidate]);

  const resetProxy = useCallback(() => {
    if (!proxyObject) return;
    proxyObject.position.set(worldX, worldY, worldZ);
    // TransformControls가 quaternion을 갱신할 때도 y축이 ±180° 전 범위를 나타내야 한다.
    proxyObject.rotation.set(0, worldYaw, 0, "YXZ");
    proxyObject.scale.set(1, 1, 1);
    proxyObject.updateMatrixWorld(true);
  }, [proxyObject, worldX, worldY, worldZ, worldYaw]);

  const { publishDragPose, cancelRemotePreview } = useStudioBg3dLiveGizmoPoseSync({
    entityKey: character.elementId,
    placementHash: character.placementHash,
    proxyObject,
    draggingRef,
    invalidate,
    enabled: syncEnabled,
    localActorId,
    onRemotePreviewEnd: resetProxy,
  });

  // TransformControls는 mouseDown을 알리기 전에 프록시 좌표를 복사한다.
  // 그보다 앞선 캡처 단계에서 공동 편집자의 미확정 좌표를 걷어 낸다.
  const input = useThree(state => state.events.connected || state.gl.domElement);
  useLayoutEffect(() => {
    if (!syncEnabled || !input) return;
    input.addEventListener("pointerdown", cancelRemotePreview, true);
    return () => input.removeEventListener("pointerdown", cancelRemotePreview, true);
  }, [cancelRemotePreview, input, syncEnabled]);

  useLayoutEffect(() => {
    if (!syncEnabled) return;
    resetProxy();
    // 선택·배치·조작 모드 변경이나 촬영 진입 시 드래그를 시작한 그룹만 원상 복구한다.
    return releaseDrag;
  }, [controlKey, releaseDrag, resetProxy, syncEnabled]);

  if (!syncEnabled) return null;

  const beginDrag = () => {
    if (activeDrag.current) return;
    cancelRemotePreview();
    activeDrag.current = { key: controlKey, group: selectedGroupRef?.current ?? null, notify: onDraggingChanged };
    draggingRef.current = true;
    onDraggingChanged?.(true);
  };

  const commitFromProxy = () => {
    if (!proxyObject || activeDrag.current?.key !== controlKey) return;
    const transform = readTransform(proxyObject, character.stageTransform, effectiveMode);
    releaseDrag();
    const before = character.stageTransform;
    if (transform.rotationY === before.rotationY && transform.position.every((v, i) => v === before.position[i])) {
      resetProxy();
      return;
    }
    const result = onCommitTransform({
      elementId: character.elementId,
      expectedRuntimeKey: character.runtimeKey,
      expectedPlacementHash: character.placementHash,
      transform,
    });
    if (!result.ok || !result.changed) resetProxy();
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
          key={controlKey}
          object={proxyObject}
          mode={effectiveMode}
          space={effectiveMode === "rotate" ? "local" : space}
          showX={effectiveMode === "translate"}
          showY={true}
          showZ={effectiveMode === "translate"}
          translationSnap={translationSnap}
          rotationSnap={rotationSnap}
          cancelOnEscape
          onChange={() => {
            const drag = activeDrag.current;
            if (!draggingRef.current || drag?.key !== controlKey) return;
            if (drag.group) {
              const transform = readTransform(proxyObject, character.stageTransform, effectiveMode);
              previewTransform(drag.group, character.stageTransform, transform);
              invalidate();
            }
            publishDragPose(proxyObject);
          }}
          onDraggingChanged={(dragging) => {
            if (dragging) beginDrag();
          }}
          onMouseDown={beginDrag}
          onMouseUp={commitFromProxy}
          onBeforeDragCancel={() => {
            if (activeDrag.current?.key === controlKey) draggingRef.current = false;
          }}
          onDragCancel={() => {
            if (activeDrag.current?.key !== controlKey) return;
            cancelRemotePreview();
            releaseDrag();
            resetProxy();
          }}
        />
      ) : null}
    </group>
  );
}
