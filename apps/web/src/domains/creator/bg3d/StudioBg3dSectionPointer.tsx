/* eslint-disable react-refresh/only-export-components -- 실제 포인터 전송과 동일한 순수 raycast 경계를 검사한다. */
import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent } from "react";
import * as THREE from "three";
import type { StudioBg3dSectionPlane, StudioBg3dSectionVector } from "../contracts/studio-bg3d-section-planes";
import { readStudioBg3dInferenceNdc } from "./studio-bg3d-inference-pointer";
import { isStudioBg3dPointInCameraDepth, isStudioBg3dViewportControlTarget, readStudioBg3dWorldSurfaceHit } from "./studio-bg3d-camera-application";
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";
import { isStudioBg3dSectionSource } from "./studio-bg3d-section-geometry";
import { studioBg3dSectionThreePlane } from "./studio-bg3d-section-mesh";
import type { StudioBg3dPlacementObjectsRef } from "./StudioBg3dPlacementPointerController";

const _sectionNdc = new THREE.Vector2();
const _sectionRaycaster = new THREE.Raycaster();
const _sectionFloorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _sectionFloorHit = new THREE.Vector3();

function allFiniteElements(elements: readonly number[]): boolean {
  for (let i = 0; i < elements.length; i += 1) {
    if (!Number.isFinite(elements[i])) return false;
  }
  return true;
}

export function pickStudioBg3dSectionPoint(input: {
  readonly camera: THREE.Camera; readonly objects: ReadonlyMap<string, THREE.Object3D>; readonly planes: readonly StudioBg3dSectionPlane[];
  readonly rect: Pick<DOMRect, "left" | "top" | "width" | "height">; readonly x: number; readonly y: number; readonly floor: boolean;
}): { readonly point: StudioBg3dSectionVector; readonly normal: StudioBg3dSectionVector | null } | null {
  const ndc = readStudioBg3dInferenceNdc(input.rect, input.x, input.y, _sectionNdc); if (!ndc) return null;
  input.camera.updateWorldMatrix(true, false);
  if (!allFiniteElements(input.camera.matrixWorld.elements) || !allFiniteElements(input.camera.projectionMatrix.elements)) return null;
  const roots = [...new Set(input.objects.values())].filter(isStudioBg3dSectionSource);
  _sectionRaycaster.layers.mask = input.camera.layers.mask;
  roots.forEach((root) => root.updateWorldMatrix(true, true));
  const active = input.planes.filter((plane) => plane.enabled).map(studioBg3dSectionThreePlane);
  const valid = (point: THREE.Vector3) =>
    Number.isFinite(point.x) && Math.abs(point.x) <= 10000
    && Number.isFinite(point.y) && Math.abs(point.y) <= 10000
    && Number.isFinite(point.z) && Math.abs(point.z) <= 10000
    && isStudioBg3dPointInCameraDepth(input.camera, point) && active.every((plane) => plane.distanceToPoint(point) >= -1e-6);
  try {
    _sectionRaycaster.setFromCamera(ndc, input.camera);
    for (const hit of _sectionRaycaster.intersectObjects(roots, true)) {
      if (!(hit.object instanceof THREE.Mesh) || !isStudioBg3dSectionSource(hit.object) || !valid(hit.point)) continue;
      const materials = Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material], material = materials[hit.face?.materialIndex ?? 0];
      if (!material?.visible || !material.colorWrite || (material.transparent && material.opacity === 0)) continue;
      const world = readStudioBg3dWorldSurfaceHit({ ...hit, normal: hit.face?.normal ?? hit.normal });
      if (world) return world;
      return null;
    }
    if (input.floor) {
      const point = _sectionRaycaster.ray.intersectPlane(_sectionFloorPlane, _sectionFloorHit);
      if (point && valid(point)) return { point: [point.x, point.y, point.z], normal: null };
    }
  } catch { return null; }
  return null;
}
export function StudioBg3dSectionPointer({ active, floor, objectsRef, viewportRef, planes, onPoint, onCancel }: {
  readonly active: boolean; readonly floor: boolean; readonly objectsRef: StudioBg3dPlacementObjectsRef;
  readonly viewportRef?: { readonly current: HTMLElement | null }; readonly planes: readonly StudioBg3dSectionPlane[];
  readonly onPoint: (point: StudioBg3dSectionVector, normal: StudioBg3dSectionVector | null) => void; readonly onCancel: () => void;
}) {
  const camera = useThree((state) => state.camera), canvas = useThree((state) => state.gl.domElement);
  const connected = useThree((state) => state.events.connected);
  const pick = useEffectEvent(onPoint), cancel = useEffectEvent(onCancel);
  const read = useEffectEvent((event: PointerEvent) => {
    const objects = objectsRef.current; if (!objects) return null;
    return pickStudioBg3dSectionPoint({ camera, objects, planes, rect: (viewportRef?.current ?? canvas).getBoundingClientRect(), x: event.clientX, y: event.clientY, floor });
  });
  useEffect(() => {
    if (!active) return undefined;
    const target = connected instanceof HTMLElement ? connected : canvas, ownerWindow = canvas.ownerDocument.defaultView;
    if (!ownerWindow) return undefined;
    let down: { x: number; y: number; id: number } | null = null;
    const stop = (event: Event) => { if (event.cancelable) event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); };
    const pointerDown = (event: PointerEvent) => {
      if (isStudioBg3dViewportControlTarget(event.target) || event.button !== 0 || event.isPrimary === false) return;
      const rect = (viewportRef?.current ?? canvas).getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
      stop(event); down = { x: event.clientX, y: event.clientY, id: event.pointerId };
    };
    const pointerUp = (event: PointerEvent) => {
      const start = down; down = null;
      if (!start || event.pointerId !== start.id) return;
      stop(event);
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
      const hit = read(event); if (hit) pick(hit.point, hit.normal);
    };
    const pointerCancel = () => { down = null; };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.repeat && !isStudioBg3dReservedKeyEvent(event)) { stop(event); cancel(); }
    };
    target.addEventListener("pointerdown", pointerDown, { capture: true, passive: false });
    ownerWindow.addEventListener("pointerup", pointerUp, { capture: true, passive: false });
    ownerWindow.addEventListener("pointercancel", pointerCancel, true); ownerWindow.addEventListener("keydown", key, true);
    return () => { target.removeEventListener("pointerdown", pointerDown, true); ownerWindow.removeEventListener("pointerup", pointerUp, true); ownerWindow.removeEventListener("pointercancel", pointerCancel, true); ownerWindow.removeEventListener("keydown", key, true); };
  }, [active, canvas, connected, viewportRef]);
  return null;
}
