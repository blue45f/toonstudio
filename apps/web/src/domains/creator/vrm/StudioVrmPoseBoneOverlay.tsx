import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import { VIEWPORT_POSE_BONES } from "./StudioVrmPoserTypes";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export function VrmPoseBoneMarker({
  vrm,
  boneName,
  selected,
  locked,
  draggable,
  highlighted,
  geometry,
  dragPointerRef,
  onSelect,
  onDrag,
}: {
  readonly vrm: VRM;
  readonly boneName: VRMHumanBoneName;
  readonly selected: boolean;
  readonly locked: boolean;
  readonly draggable: boolean;
  /** 사진 포즈 저신뢰 관절처럼 주의를 끄는 본을 노란색으로 표시한다. */
  readonly highlighted?: boolean;
  /** 모든 본 마커가 공유하는 단일 구체 지오메트리(드ロー/VRAM 중복 할당 제거). */
  readonly geometry: THREE.BufferGeometry;
  /** 지금 표식을 끄는 포인터. 모든 표식이 함께 써서, 함께 닿은 손바닥 · 둘째 손가락이 다른 표식도 잡지 못하게 한다. */
  readonly dragPointerRef: RefObject<number | null>;
  readonly onSelect: (boneName: VRMHumanBoneName) => void;
  readonly onDrag: (
    boneName: VRMHumanBoneName,
    target: readonly [number, number, number],
    phase: "start" | "move" | "end" | "cancel",
  ) => void;
}) {
  const markerRef = useRef<THREE.Mesh>(null);
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const worldPositionRef = useRef(new THREE.Vector3());
  const dragPlaneRef = useRef(new THREE.Plane());
  const dragPointRef = useRef(new THREE.Vector3());
  const dragNormalRef = useRef(new THREE.Vector3());
  const lastDragPointRef = useRef(new THREE.Vector3());
  const draggingRef = useRef(false);
  const pointerCaptureTargetRef = useRef<{
    releasePointerCapture(pointerId: number): void;
  } | null>(null);
  const onDragRef = useRef(onDrag);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const finishDragRef = useRef<(target?: THREE.Vector3, phase?: "end" | "cancel") => void>(
    () => undefined,
  );
  const attachDragListenersRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    onDragRef.current = onDrag;
  }, [onDrag]);

  useEffect(() => {
    const detachListeners = () => {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
    };
    const finishDrag = (
      target = lastDragPointRef.current,
      phase: "end" | "cancel" = "end",
    ) => {
      // R3F 9.6 does not dispatch every object-level cancel/lost-capture path consistently.
      // Every R3F and native exit path converges here; normal pointer-up commits, while ownership
      // loss, blur, cancellation and unmount explicitly roll the preview back.
      if (!draggingRef.current) return;
      draggingRef.current = false;
      detachListeners();
      const pointerId = dragPointerRef.current;
      dragPointerRef.current = null;
      const pointerCaptureTarget = pointerCaptureTargetRef.current;
      pointerCaptureTargetRef.current = null;
      if (pointerId !== null && pointerCaptureTarget) {
        try {
          pointerCaptureTarget.releasePointerCapture(pointerId);
        } catch {
          // The browser may already have released capture before lostpointercapture/blur arrives.
        }
      }
      onDragRef.current(boneName, [target.x, target.y, target.z], phase);
    };
    finishDragRef.current = finishDrag;

    const finishMatchingPointer = (event: PointerEvent) => {
      const activePointerId = dragPointerRef.current;
      if (activePointerId === null || event.pointerId !== activePointerId) return;
      finishDrag(lastDragPointRef.current, "end");
    };
    const cancelMatchingPointer = (event: PointerEvent) => {
      const activePointerId = dragPointerRef.current;
      if (activePointerId === null || event.pointerId !== activePointerId) return;
      finishDrag(lastDragPointRef.current, "cancel");
    };
    const cancelOnWindowBlur = () => finishDrag(lastDragPointRef.current, "cancel");
    const cancelOnVisibilityChange = () => {
      if (document.visibilityState === "hidden") finishDrag(lastDragPointRef.current, "cancel");
    };

    // 활성 드래그 중에만 전역 종료·취소 리스너를 붙여 비드래그 시 마커 수만큼의 리스너 비용을 제거한다.
    attachDragListenersRef.current = () => {
      if (cleanupListenersRef.current) return;
      window.addEventListener("pointerup", finishMatchingPointer);
      window.addEventListener("pointercancel", cancelMatchingPointer);
      window.addEventListener("blur", cancelOnWindowBlur);
      document.addEventListener("visibilitychange", cancelOnVisibilityChange);
      gl.domElement.addEventListener("lostpointercapture", cancelMatchingPointer);
      cleanupListenersRef.current = () => {
        window.removeEventListener("pointerup", finishMatchingPointer);
        window.removeEventListener("pointercancel", cancelMatchingPointer);
        window.removeEventListener("blur", cancelOnWindowBlur);
        document.removeEventListener("visibilitychange", cancelOnVisibilityChange);
        gl.domElement.removeEventListener("lostpointercapture", cancelMatchingPointer);
      };
    };

    return () => {
      detachListeners();
      finishDrag(lastDragPointRef.current, "cancel");
      attachDragListenersRef.current = () => undefined;
      if (finishDragRef.current === finishDrag) {
        finishDragRef.current = () => undefined;
      }
    };
  }, [boneName, dragPointerRef, gl]);

  useFrame(() => {
    const marker = markerRef.current;
    const bone = vrm.humanoid?.getNormalizedBoneNode(boneName);
    if (!marker || !bone) {
      if (marker) marker.visible = false;
      return;
    }
    bone.getWorldPosition(worldPositionRef.current);
    if (!draggingRef.current) lastDragPointRef.current.copy(worldPositionRef.current);
    marker.position.copy(worldPositionRef.current);
    const markerScale = THREE.MathUtils.clamp(
      camera.position.distanceTo(worldPositionRef.current) * 0.011,
      0.024,
      0.065,
    );
    marker.scale.setScalar(markerScale);
    marker.visible = true;
  });

  return (
    <mesh
      ref={markerRef}
      geometry={geometry}
      renderOrder={100}
      onClick={(event) => {
        event.stopPropagation();
        if (dragPointerRef.current === null) onSelect(boneName);
      }}
      onPointerDown={(event) => {
        if (!draggable) return;
        event.stopPropagation();
        if (dragPointerRef.current !== null) return;
        onSelect(boneName);
        camera.getWorldDirection(dragNormalRef.current);
        dragPlaneRef.current.setFromNormalAndCoplanarPoint(
          dragNormalRef.current,
          worldPositionRef.current,
        );
        draggingRef.current = true;
        dragPointerRef.current = event.pointerId;
        lastDragPointRef.current.copy(worldPositionRef.current);
        attachDragListenersRef.current();
        // R3F owns an internal capturedMap in addition to the browser canvas capture. Capturing
        // through the event object keeps move/up delivery bound to this small 3D marker even when
        // the ray leaves it during a fast IK drag.
        const pointerTarget = event.currentTarget as unknown as {
          setPointerCapture(pointerId: number): void;
          releasePointerCapture(pointerId: number): void;
        };
        pointerTarget.setPointerCapture(event.pointerId);
        pointerCaptureTargetRef.current = pointerTarget;
        onDrag(boneName, [
          worldPositionRef.current.x,
          worldPositionRef.current.y,
          worldPositionRef.current.z,
        ], "start");
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current || !draggable || event.pointerId !== dragPointerRef.current) return;
        event.stopPropagation();
        const target = event.ray.intersectPlane(dragPlaneRef.current, dragPointRef.current);
        if (!target || ![target.x, target.y, target.z].every(Number.isFinite)) return;
        lastDragPointRef.current.copy(target);
        onDrag(boneName, [target.x, target.y, target.z], "move");
      }}
      onPointerUp={(event) => {
        if (!draggingRef.current || event.pointerId !== dragPointerRef.current) return;
        event.stopPropagation();
        const target = event.ray.intersectPlane(dragPlaneRef.current, dragPointRef.current)
          ?? lastDragPointRef.current;
        lastDragPointRef.current.copy(target);
        finishDragRef.current(target);
      }}
      onPointerCancel={(event) => {
        if (!draggingRef.current || event.pointerId !== dragPointerRef.current) return;
        event.stopPropagation();
        finishDragRef.current(lastDragPointRef.current, "cancel");
      }}
      onLostPointerCapture={(event) => {
        if (!draggingRef.current || event.pointerId !== dragPointerRef.current) return;
        event.stopPropagation();
        finishDragRef.current(lastDragPointRef.current, "cancel");
      }}
    >
      <meshBasicMaterial
        color={selected ? "#ff5a36" : highlighted ? "#ffc53d" : locked ? "#f2a93b" : draggable ? "#32c48d" : "#39a9ff"}
        transparent
        opacity={selected || highlighted ? 1 : 0.82}
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}

export function VrmPoseBoneOverlay({
  vrm,
  selectedBone,
  lockedBones,
  handIkEnabled,
  highlightedBones,
  onSelect,
  onDrag,
}: {
  readonly vrm: VRM;
  readonly selectedBone: VRMHumanBoneName | null;
  readonly lockedBones: readonly VRMHumanBoneName[];
  readonly handIkEnabled: boolean;
  /** 저신뢰 관절처럼 노란색으로 강조할 본. 비어 있으면 기존 표시와 동일하다. */
  readonly highlightedBones?: readonly VRMHumanBoneName[];
  readonly onSelect: (boneName: VRMHumanBoneName) => void;
  readonly onDrag: (
    boneName: VRMHumanBoneName,
    target: readonly [number, number, number],
    phase: "start" | "move" | "end" | "cancel",
  ) => void;
}) {
  const dragPointerRef = useRef<number | null>(null);
  const sharedGeometry = useMemo(() => new THREE.SphereGeometry(1, 16, 12), []);
  useEffect(() => () => sharedGeometry.dispose(), [sharedGeometry]);
  return (
    <group name="studio-vrm-pose-bone-overlay">
      {VIEWPORT_POSE_BONES.map((boneName) => (
        <VrmPoseBoneMarker
          key={boneName}
          vrm={vrm}
          boneName={boneName}
          selected={selectedBone === boneName}
          locked={lockedBones.includes(boneName)}
          highlighted={highlightedBones?.includes(boneName) ?? false}
          geometry={sharedGeometry}
          draggable={
            handIkEnabled &&
            (boneName === "leftHand" || boneName === "rightHand") &&
            !lockedBones.some((lockedBone) => (
              boneName === "leftHand"
                ? ["leftUpperArm", "leftLowerArm", "leftHand"].includes(lockedBone)
                : ["rightUpperArm", "rightLowerArm", "rightHand"].includes(lockedBone)
            ))
          }
          dragPointerRef={dragPointerRef}
          onSelect={onSelect}
          onDrag={onDrag}
        />
      ))}
    </group>
  );
}
