import type * as THREE from "three";
import { applyStudioBg3dOutputObjectScope } from "./studio-bg3d-output-object-scope";

// Identity-only registry: GLTF extras are copied into Object3D.userData, so a public string flag
// would let uploaded assets accidentally or deliberately remove themselves from Studio exports.
const captureExcludedObjects = new WeakSet<THREE.Object3D>();
const depthExcludedObjects = new WeakSet<THREE.Object3D>();
const previewCharacterGroups = new WeakSet<THREE.Object3D>();
const eyeHighlights = new WeakMap<THREE.Object3D, THREE.ShaderMaterial>();

/** 눈빛은 이미 존재하는 눈 표면의 색이다. 모델의 extras나 교체 재질에는 이 예외를 넘기지 않는다. */
export function registerStudioBg3dEyeHighlight(mesh: THREE.Mesh, material: THREE.ShaderMaterial): void {
  eyeHighlights.set(mesh, material);
  depthExcludedObjects.add(mesh);
  const release = () => {
    material.removeEventListener("dispose", release);
    if (eyeHighlights.get(mesh) !== material) return;
    eyeHighlights.delete(mesh);
    depthExcludedObjects.delete(mesh);
  };
  material.addEventListener("dispose", release);
}

export function isStudioBg3dEyeHighlight(object: THREE.Object3D, material: THREE.Material): boolean {
  return eyeHighlights.get(object) === material;
}

/** Read-only membership for live navigation maps; uploaded extras cannot impersonate helpers. */
export function isStudioBg3dCaptureExcludedObject(object: THREE.Object3D): boolean {
  return captureExcludedObjects.has(object) || previewCharacterGroups.has(object);
}
/** 렌더러가 등록한 편집 표시·배경만 판별한다. 업로드된 userData는 읽지 않는다. */
export function isStudioBg3dRendererHelper(object: THREE.Object3D): boolean {
  return isStudioBg3dCaptureExcludedObject(object) || depthExcludedObjects.has(object);
}

/** 원고 인물의 출력 여부만 바뀌면 React가 이 ref를 해제한다. 영구 제외한 편집 표시에는 영향을 주지 않는다. */
export function registerStudioBg3dPreviewCharacterGroup(group: THREE.Group | null): (() => void) | undefined {
  if (!group) return;
  previewCharacterGroups.add(group);
  return () => { previewCharacterGroups.delete(group); };
}

/** Registers a renderer-owned viewport helper that never belongs in a color/depth export. */
export function registerStudioBg3dCaptureExcludedObject(object: THREE.Object3D | null): void {
  if (object) captureExcludedObjects.add(object);
}

/** Registers beauty-only renderer geometry that must never become authored LT depth. */
export function registerStudioBg3dDepthExcludedObject(object: THREE.Object3D | null): void {
  if (object) depthExcludedObjects.add(object);
}

/** Temporarily hides registered viewport helpers while a renderer submits its capture passes. */
export function hideStudioBg3dCaptureExcludedObjects(scene: THREE.Scene): () => void {
  const restoreScope = applyStudioBg3dOutputObjectScope(scene);
  const restoreHelpers = hideStudioBg3dCaptureHelpers(scene);
  return () => {
    restoreHelpers();
    restoreScope();
  };
}

/** 라이브 마스크에는 비동기 출력 범위를 적용하지 않는다. 선택 확대에서는 원고 연결 인물도 그대로 보인다. */
export function hideStudioBg3dCaptureHelpers(scene: THREE.Scene, mode: "capture" | "editor-only" = "capture"): () => void {
  const previousVisibility: Array<{ object: THREE.Object3D; visible: boolean }> = [];
  const hide = (object: THREE.Object3D) => {
    const excluded = mode === "editor-only" ? captureExcludedObjects.has(object) : isStudioBg3dCaptureExcludedObject(object);
    if (!excluded) return;
    previousVisibility.push({ object, visible: object.visible });
    object.visible = false;
  };
  if (mode === "editor-only") scene.traverseVisible(hide);
  else scene.traverse(hide);
  return () => {
    for (const { object, visible } of previousVisibility) object.visible = visible;
  };
}

/** Temporarily hides beauty-only renderer geometry while the canonical LT depth pass submits. */
export function hideStudioBg3dDepthExcludedObjects(scene: THREE.Scene): () => void {
  const previousVisibility: Array<{ object: THREE.Object3D; visible: boolean }> = [];
  scene.traverse((object) => {
    if (!depthExcludedObjects.has(object)) return;
    previousVisibility.push({ object, visible: object.visible });
    object.visible = false;
  });
  return () => {
    for (const { object, visible } of previousVisibility) object.visible = visible;
  };
}
