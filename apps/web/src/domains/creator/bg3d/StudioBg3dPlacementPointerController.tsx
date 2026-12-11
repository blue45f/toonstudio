/* eslint-disable react-refresh/only-export-components -- the pure raycast contract is tested with its null-rendering R3F transport. */
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";
import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent } from "react";
import * as THREE from "three";

import {
  isStudioBg3dViewportControlTarget,
  readStudioBg3dWorldSurfaceHit,
  isStudioBg3dPointInCameraDepth,
} from "./studio-bg3d-camera-application";
import { STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE } from "./studio-bg3d-placement-session";
import { beginStudioBg3dPlacementNormalDrag, resolveStudioBg3dPlacementNormalDrag, type StudioBg3dPlacementNormalDrag } from "./studio-bg3d-placement-normal-drag";

import type { StudioBg3dPlacementPointerTarget, StudioBg3dPlacementPose } from "./studio-bg3d-placement-session";

/** Set this on preview meshes, handles, grids, and other helpers that must never receive placement. */
export const STUDIO_BG3D_PLACEMENT_RAYCAST_IGNORE_USER_DATA_KEY =
  "studioBg3dPlacementRaycastIgnore";

const STUDIO_BG3D_FLOOR_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const STUDIO_BG3D_MIN_RAY_DIRECTION_LENGTH_SQUARED = 1e-12;
const STUDIO_BG3D_PLACEMENT_KEYBOARD_SCALE_STEP = 1.1;

export type StudioBg3dPlacementRotationDirection = "clockwise" | "counter-clockwise";

export interface StudioBg3dPlacementObjectsRef {
  readonly current: ReadonlyMap<string, THREE.Object3D> | null;
}

export interface StudioBg3dPlacementPointerControllerProps {
  readonly active: boolean;
  /** Only canonical scene model/primitive roots belong in this registry. */
  readonly objectsRef: StudioBg3dPlacementObjectsRef;
  readonly onMove: (target: StudioBg3dPlacementPointerTarget, shiftKey: boolean) => void;
  readonly onCommit: (target: StudioBg3dPlacementPointerTarget, shiftKey: boolean, repeat: boolean) => void;
  readonly onCancel: () => void;
  readonly onRotate: (direction: StudioBg3dPlacementRotationDirection) => void;
  readonly onScale?: (factor: number) => void;
  readonly readPlacement?: () => StudioBg3dPlacementPose | null;
  readonly excludedNodeIds?: ReadonlySet<string>;
}

export interface StudioBg3dPlacementViewportRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioBg3dPlacementPointerRaycastInput {
  readonly camera: THREE.Camera;
  readonly clientX: number;
  readonly clientY: number;
  readonly objects: ReadonlyMap<string, THREE.Object3D>;
  readonly rect: StudioBg3dPlacementViewportRect;
  readonly excludedNodeIds?: ReadonlySet<string>;
}

export interface StudioBg3dPlacementRaycastScratch {
  readonly floorIntersection: THREE.Vector3;
  readonly intersections: THREE.Intersection[];
  readonly normalizedPointer: THREE.Vector2;
  readonly raycaster: THREE.Raycaster;
  readonly roots: THREE.Object3D[];
  readonly rootSet: Set<THREE.Object3D>;
  readonly excludedSet: Set<THREE.Object3D>;
}

export function createStudioBg3dPlacementRaycastScratch(): StudioBg3dPlacementRaycastScratch {
  return {
    floorIntersection: new THREE.Vector3(),
    intersections: [],
    normalizedPointer: new THREE.Vector2(),
    raycaster: new THREE.Raycaster(),
    roots: [],
    rootSet: new Set<THREE.Object3D>(),
    excludedSet: new Set<THREE.Object3D>(),
  };
}

function finiteWithinWorldBudget(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE;
}

function finiteMatrix(matrix: THREE.Matrix4): boolean {
  return matrix.elements.every(Number.isFinite);
}

function isRaycastIgnored(object: THREE.Object3D): boolean {
  return object.userData[STUDIO_BG3D_PLACEMENT_RAYCAST_IGNORE_USER_DATA_KEY] === true;
}

function isVisibleRaycastRoot(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (!current.visible || isRaycastIgnored(current)) return false;
    current = current.parent;
  }
  return true;
}

function isSupportedSurfaceObject(object: THREE.Object3D): boolean {
  return (object as THREE.Mesh).isMesh === true;
}

/**
 * Returns a mapped root only when every node between the hit and that root is visible and selectable.
 * This excludes transform handles and preview descendants without relying on names or render order.
 */
function findEligibleMappedRoot(
  object: THREE.Object3D,
  roots: ReadonlySet<THREE.Object3D>,
  excluded: ReadonlySet<THREE.Object3D>,
): THREE.Object3D | null {
  for (let ancestor: THREE.Object3D | null = object; ancestor; ancestor = ancestor.parent) if (excluded.has(ancestor)) return null;
  let current: THREE.Object3D | null = object;
  while (current) {
    if (!current.visible || isRaycastIgnored(current)) return null;
    if (roots.has(current)) return current;
    current = current.parent;
  }
  return null;
}

function prepareRaycastRoots(
  objects: ReadonlyMap<string, THREE.Object3D>,
  scratch: StudioBg3dPlacementRaycastScratch,
  excludedNodeIds?: ReadonlySet<string>,
): void {
  scratch.roots.length = 0;
  scratch.rootSet.clear();
  scratch.excludedSet.clear();
  for (const [id, object] of objects) {
    if (excludedNodeIds?.has(id)) { scratch.excludedSet.add(object); continue; }
    if (!object?.isObject3D || scratch.rootSet.has(object) || !isVisibleRaycastRoot(object)) continue;
    scratch.rootSet.add(object);
    scratch.roots.push(object);
  }
}

function hasFiniteRay(ray: THREE.Ray): boolean {
  return ray.origin.toArray().every(Number.isFinite) &&
    ray.direction.toArray().every(Number.isFinite) &&
    ray.direction.lengthSq() >= STUDIO_BG3D_MIN_RAY_DIRECTION_LENGTH_SQUARED;
}

function readNormalizedPointer(
  input: Pick<StudioBg3dPlacementPointerRaycastInput, "clientX" | "clientY" | "rect">,
  target: THREE.Vector2,
): THREE.Vector2 | null {
  const { clientX, clientY, rect } = input;
  const { left, top, width, height } = rect;
  const right = left + width;
  const bottom = top + height;
  if (
    ![clientX, clientY, left, top, width, height, right, bottom].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    clientX < left ||
    clientX > right ||
    clientY < top ||
    clientY > bottom
  ) return null;

  const x = ((clientX - left) / width) * 2 - 1;
  const y = -((clientY - top) / height) * 2 + 1;
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1 || Math.abs(y) > 1) {
    return null;
  }
  return target.set(x, y);
}

/**
 * Resolves one native canvas pointer sample. The closest eligible mapped mesh is authoritative:
 * malformed hit data fails closed rather than silently placing on a different surface or the floor.
 */
export function resolveStudioBg3dPlacementPointerTarget(
  input: StudioBg3dPlacementPointerRaycastInput,
  scratch = createStudioBg3dPlacementRaycastScratch(),
): StudioBg3dPlacementPointerTarget | null {
  const camera = input.camera;
  if (!resolveStudioBg3dPlacementPointerRay(input, scratch)) return null;
  prepareRaycastRoots(input.objects, scratch, input.excludedNodeIds);
  scratch.intersections.length = 0;
  try {
    scratch.raycaster.intersectObjects(scratch.roots, true, scratch.intersections);
    for (const intersection of scratch.intersections) {
      if (!findEligibleMappedRoot(intersection.object, scratch.rootSet, scratch.excludedSet)) continue;
      if (!isSupportedSurfaceObject(intersection.object)) continue;
      if (!isStudioBg3dPointInCameraDepth(camera, intersection.point)) continue;

      const hit = readStudioBg3dWorldSurfaceHit(intersection);
      if (!hit) return null;
      return Object.freeze({
        surfaceHit: Object.freeze({
          point: hit.point,
          normal: hit.normal,
        }),
      });
    }
  } catch {
    return null;
  } finally {
    scratch.intersections.length = 0;
  }

  const floor = scratch.raycaster.ray.intersectPlane(
    STUDIO_BG3D_FLOOR_PLANE,
    scratch.floorIntersection,
  );
  if (!floor || !isStudioBg3dPointInCameraDepth(camera, floor) || !finiteWithinWorldBudget(floor.x) || !finiteWithinWorldBudget(floor.z)) return null;
  return Object.freeze({
    floorPoint: Object.freeze([
      Object.is(floor.x, -0) ? 0 : floor.x,
      Object.is(floor.z, -0) ? 0 : floor.z,
    ] as const),
  });
}

export function resolveStudioBg3dPlacementPointerRay(
  input: Pick<StudioBg3dPlacementPointerRaycastInput, "camera" | "clientX" | "clientY" | "rect">,
  scratch = createStudioBg3dPlacementRaycastScratch(),
): THREE.Ray | null {
  const pointer = readNormalizedPointer(input, scratch.normalizedPointer), camera = input.camera;
  if (!pointer || !camera?.isCamera || !finiteMatrix(camera.matrixWorld) || !finiteMatrix(camera.projectionMatrix)) return null;
  try { scratch.raycaster.setFromCamera(pointer, camera); }
  catch { return null; }
  return hasFiniteRay(scratch.raycaster.ray) ? scratch.raycaster.ray : null;
}

function blockPlacementPointerDown(event: PointerEvent): void {
  if (event.cancelable) event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
}

/**
 * Native capture-phase placement transport. Rendering stays in the owning R3F tree, while this
 * controller prevents a placement click from also becoming an R3F selection or OrbitControls drag.
 */
export function StudioBg3dPlacementPointerController({
  active,
  objectsRef,
  onMove,
  onCommit,
  onCancel,
  onRotate,
  onScale,
  readPlacement,
  excludedNodeIds,
}: StudioBg3dPlacementPointerControllerProps) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const connectedEventTarget = useThree(
    (state) => state.events.connected as HTMLElement | undefined,
  );
  const emitMove = useEffectEvent(onMove);
  const emitCommit = useEffectEvent(onCommit);
  const emitCancel = useEffectEvent(onCancel);
  const emitRotate = useEffectEvent(onRotate);
  const emitScale = useEffectEvent((factor: number) => onScale?.(factor));
  const readPose = useEffectEvent(() => readPlacement?.() ?? null);
  const canScale = onScale !== undefined, hasPoseReader = readPlacement !== undefined;

  useEffect(() => {
    if (!active || !canvas?.addEventListener) return undefined;
    const pointerEventTarget = connectedEventTarget ?? canvas;
    const ownerWindow = canvas.ownerDocument?.defaultView;
    if (!ownerWindow) return undefined;

    let disposed = false;
    let normalDrag: StudioBg3dPlacementNormalDrag | null = null, rotationWheel = 0;
    // 트랙패드 핀치도 ctrlKey를 보낸다. 배치 중 직접 누른 왼쪽·오른쪽 Control만 인정한다.
    const pressedControls = new Set<string>();
    const clearModifiers = () => {
      pressedControls.clear();
      normalDrag = null;
      rotationWheel = 0;
    };
    const scratch = createStudioBg3dPlacementRaycastScratch();
    const readTarget = (event: Pick<PointerEvent, "clientX" | "clientY" | "shiftKey">): StudioBg3dPlacementPointerTarget | null => {
      const objects = objectsRef.current;
      if (disposed || !objects) return null;
      const rect = canvas.getBoundingClientRect();
      if (event.shiftKey && hasPoseReader) {
        const ray = resolveStudioBg3dPlacementPointerRay({ camera, clientX: event.clientX, clientY: event.clientY, rect }, scratch), placement = readPose();
        if (!ray || !placement) return null;
        normalDrag ??= beginStudioBg3dPlacementNormalDrag({ placement, ray, camera, clientY: event.clientY, viewportHeight: rect.height });
        return normalDrag ? resolveStudioBg3dPlacementNormalDrag(normalDrag, ray, event.clientY) : null;
      }
      normalDrag = null;
      return resolveStudioBg3dPlacementPointerTarget({
        camera,
        clientX: event.clientX,
        clientY: event.clientY,
        objects,
        rect, excludedNodeIds,
      }, scratch);
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (
        disposed ||
        event.isPrimary === false ||
        isStudioBg3dViewportControlTarget(event.target)
      ) return;
      const target = readTarget(event);
      if (target) emitMove(target, event.shiftKey);
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (disposed || isStudioBg3dViewportControlTarget(event.target)) return;
      blockPlacementPointerDown(event);
      if (event.isPrimary === false || event.button !== 0) return;
      const target = readTarget(event);
      if (!target) return;
      if (event.pointerType === "touch") emitMove(target, event.shiftKey);
      else emitCommit(target, event.shiftKey, event.ctrlKey && !event.metaKey && !event.altKey);
    };
    const handleWheel = (event: WheelEvent) => {
      if (disposed || event.defaultPrevented || event.metaKey || event.shiftKey || event.altKey === event.ctrlKey
        || isStudioBg3dViewportControlTarget(event.target)
        || (event.ctrlKey && (!canScale || pressedControls.size === 0))) return;
      const focused = canvas.ownerDocument.activeElement;
      if (focused?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[data-studio-shortcut-boundary="true"]')) return;
      const rect = canvas.getBoundingClientRect();
      if (!resolveStudioBg3dPlacementPointerRay({ camera, clientX: event.clientX, clientY: event.clientY, rect }, scratch)) return;
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      if (!Number.isFinite(pixels) || pixels === 0) return;
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
      if (event.ctrlKey) {
        rotationWheel = 0;
        emitScale(Math.exp(-Math.max(-400, Math.min(400, pixels)) * 0.0015));
        return;
      }
      rotationWheel += Math.max(-400, Math.min(400, pixels));
      const steps = Math.trunc(rotationWheel / 100); rotationWheel -= steps * 100;
      for (let i = 0; i < Math.abs(steps); i++) emitRotate(steps > 0 ? "clockwise" : "counter-clockwise");
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (disposed || isStudioBg3dReservedKeyEvent(event)) return;
      if (event.key === "Control") {
        if (!event.repeat) pressedControls.add(event.code || "Control");
        return;
      }
      if (event.key === "Shift" && !event.repeat) normalDrag = null;
      if (event.key === "Escape") {
        if (event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        emitCancel();
        return;
      }
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) return;

      if (canScale) {
        const factor = event.code === "Equal" || event.code === "NumpadAdd"
          ? STUDIO_BG3D_PLACEMENT_KEYBOARD_SCALE_STEP
          : event.code === "Minus" || event.code === "NumpadSubtract"
            ? 1 / STUDIO_BG3D_PLACEMENT_KEYBOARD_SCALE_STEP
            : null;
        if (factor !== null) {
          event.preventDefault();
          event.stopPropagation();
          emitScale(factor);
          return;
        }
      }

      const direction = event.code === "BracketLeft"
        ? "counter-clockwise"
        : event.code === "BracketRight"
          ? "clockwise"
          : null;
      if (!direction) return;
      event.preventDefault();
      event.stopPropagation();
      emitRotate(direction);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      // 누른 뒤 입력란으로 초점이 옮겨갔거나 다른 도구가 이벤트를 처리했어도 해제한다.
      if (event.key === "Control") pressedControls.delete(event.code || "Control");
      if (event.key === "Shift") normalDrag = null;
    };

    pointerEventTarget.addEventListener("pointermove", handlePointerMove, { capture: true, passive: true });
    pointerEventTarget.addEventListener("pointerdown", handlePointerDown, { capture: true, passive: false });
    pointerEventTarget.addEventListener("wheel", handleWheel, { capture: true, passive: false });
    ownerWindow.addEventListener("keydown", handleKeyDown, true);
    ownerWindow.addEventListener("keyup", handleKeyUp, true);
    ownerWindow.addEventListener("blur", clearModifiers);
    return () => {
      disposed = true;
      clearModifiers();
      pointerEventTarget.removeEventListener("pointermove", handlePointerMove, true);
      pointerEventTarget.removeEventListener("pointerdown", handlePointerDown, true);
      pointerEventTarget.removeEventListener("wheel", handleWheel, true);
      ownerWindow.removeEventListener("keydown", handleKeyDown, true);
      ownerWindow.removeEventListener("keyup", handleKeyUp, true);
      ownerWindow.removeEventListener("blur", clearModifiers);
      scratch.intersections.length = 0;
      scratch.roots.length = 0;
      scratch.rootSet.clear();
      scratch.excludedSet.clear();
    };
  }, [active, camera, canvas, connectedEventTarget, objectsRef, excludedNodeIds, hasPoseReader, canScale]);

  return null;
}
