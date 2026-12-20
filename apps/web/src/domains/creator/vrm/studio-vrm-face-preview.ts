import { faceBufferWords, type StudioVrmFaceRuntimeTarget } from "./studio-vrm-adaptive-face-deformer";
import { applyStudioVrmSemanticFaceMorphs } from "./studio-vrm-semantic-face-morph";

import type { AvatarForgeSemanticFaceMorphState } from "./studio-vrm-avatar-forge";
import type * as THREE from "three";

type Target = Readonly<{
  mesh: THREE.Mesh;
  source: THREE.BufferGeometry;
  position: THREE.BufferAttribute;
}>;

type CreateGeometry = (source: THREE.BufferGeometry, position: THREE.BufferAttribute) => THREE.BufferGeometry;
export type StudioVrmFacePreviewAcquire = (
  targets: readonly Target[], create: CreateGeometry,
) => { geometries: readonly THREE.BufferGeometry[]; release(): void } | undefined;

// WebGLMorphtargets와 WebGPU Morph는 지오메트리 단위로 표정 텍스처를 만든다. 원본과 복제본의 정점 구조 및
// 표정 채널이 그대로일 때만 텍스처를 유지한다. 매번 덮어쓰는 복제본 위치의 버전만 제외한다.
function layoutKey(source: THREE.BufferGeometry, copy: THREE.BufferGeometry): unknown[] {
  const key: unknown[] = [];
  function attributeKey(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, dynamic = false) {
    key.push(attribute, attribute.array, attribute.itemSize, attribute.count, attribute.normalized);
    if ("data" in attribute) key.push(attribute.data, attribute.data.version, attribute.data.stride, attribute.offset);
    else if (!dynamic) key.push(attribute.version);
  }
  for (const geometry of [source, copy]) {
    key.push(geometry.name, geometry.userData, geometry.morphTargetsRelative, geometry.drawRange.start, geometry.drawRange.count);
    for (const group of geometry.groups) key.push(group.start, group.count, group.materialIndex);
    if (geometry.index) attributeKey(geometry.index);
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      key.push(name);
      attributeKey(attribute, name === "position" && geometry === copy);
    }
    for (const [name, channels] of Object.entries(geometry.morphAttributes)) {
      key.push(name, channels, channels?.length);
      for (const attribute of channels ?? []) attributeKey(attribute);
    }
  }
  return key;
}

// setX 등으로 직접 바뀐 속성도 복제본과 대조한다. 위치는 매번 재계산하고 표정 채널은
// Three.js의 렌더링 후 불변 계약에 따라 참조·버전만 검사한다.
function staticBuffers(source: THREE.BufferGeometry, copy: THREE.BufferGeometry) {
  const pairs = Object.entries(source.attributes)
    .filter(([name]) => name !== "position")
    .map(([name, attribute]) => [faceBufferWords(attribute.array), faceBufferWords(copy.attributes[name].array)] as const);
  if (source.index && copy.index) pairs.push([faceBufferWords(source.index.array), faceBufferWords(copy.index.array)]);
  return () => {
    for (const [original, cloned] of pairs) {
      if (original.length !== cloned.length) return false;
      for (let i = 0; i < original.length; i++) if (original[i] !== cloned[i]) return false;
    }
    return true;
  };
}

function previewPart({ mesh, source, position }: Target, geometry: THREE.BufferGeometry) {
  const attributes = { ...geometry.attributes };
  const index = geometry.index;
  const key = layoutKey(source, geometry);
  const unchanged = staticBuffers(source, geometry);
  let disposed = false, invalidated = false;
  const onDispose = () => { disposed = true; };
  const onSourceDispose = () => { invalidated = true; };
  geometry.addEventListener("dispose", onDispose);
  source.addEventListener("dispose", onSourceDispose);
  return {
    geometry, position,
    matches(target: Target) {
      if (invalidated || disposed || mesh !== target.mesh || source !== target.source || mesh.geometry !== source) return false;
      const next = layoutKey(source, geometry);
      return key.length === next.length && key.every((value, i) => value === next[i]) && unchanged();
    },
    dispose() {
      source.removeEventListener("dispose", onSourceDispose);
      geometry.removeEventListener("dispose", onDispose);
      if (disposed) return;
      // 편집 중 외부에서 교체한 속성이 원본을 가리켜도 이 세션이 만든 GPU 버퍼만 해제한다.
      geometry.attributes = attributes;
      geometry.index = index;
      geometry.dispose();
    },
  };
}

type PreviewPart = ReturnType<typeof previewPart>;

function createParts(targets: readonly Target[], create: CreateGeometry): PreviewPart[] {
  const parts: PreviewPart[] = [];
  try {
    for (const target of targets) {
      const geometry = create(target.source, target.position);
      try {
        parts.push(previewPart(target, geometry));
      } catch (error) {
        geometry.dispose();
        throw error;
      }
    }
    return parts;
  } catch (error) {
    for (const part of parts) part.dispose();
    throw error;
  }
}

/** 한 위치 버퍼를 쓰는 여러 프리미티브에서 일부만 해제하면 남은 VAO의 버퍼도 삭제된다. 묶음 전체를 검사한 뒤 한 번만 쓴다. */
function updateParts(parts: readonly PreviewPart[], targets: readonly Target[]): boolean {
  if (parts.length !== targets.length) return false;
  const writes = new Map<THREE.BufferAttribute, THREE.BufferAttribute>();
  const destinations = new Set<THREE.BufferAttribute>();
  for (const [i, target] of targets.entries()) {
    const part = parts[i];
    if (!part.matches(target) || part.position.count !== target.position.count) return false;
    const destination = writes.get(target.position);
    if (destination) {
      if (destination !== part.position) return false;
    } else {
      if (destinations.has(part.position)) return false;
      writes.set(target.position, part.position);
      destinations.add(part.position);
    }
  }
  for (const [source, destination] of writes) {
    destination.array.set(source.array);
    destination.clearUpdateRanges();
    destination.needsUpdate = true;
  }
  for (const { geometry } of parts) {
    geometry.boundingBox = null;
    geometry.boundingSphere = null;
  }
  return true;
}

// 같은 장면으로 편집 제어권이 넘어올 때 앞선 조형을 다음 조형의 원본으로 읽지 않는다.
const sceneOwners = new WeakMap<THREE.Object3D, () => void>();

/**
 * 편집 뷰포트 한 곳의 연속 조절에만 쓴다. 직전 값을 먼저 원복하고 같은 update 호출 안에서만
 * 지오메트리를 넘긴다. 조절 해제·검증·리그 교체·언마운트 후에는 대기 중인 버퍼가 남지 않는다.
 */
export function createStudioVrmFacePreview(vrm: StudioVrmFaceRuntimeTarget) {
  let active: (() => void) | undefined;
  let scene: THREE.Object3D | undefined;
  let previous: PreviewPart[] | undefined;
  let updating = false;

  function discard() {
    const parts = previous;
    previous = undefined;
    parts?.forEach(part => part.dispose());
  }
  const acquire: StudioVrmFacePreviewAcquire = (targets, create) => {
    if (targets.some(target => target.source.type !== "BufferGeometry")) return;
    if (previous && !updateParts(previous, targets)) discard();
    const parts = previous ?? createParts(targets, create);
    previous = undefined;
    return {
      geometries: parts.map(part => part.geometry),
      release() {
        if (updating) previous = parts;
        else parts.forEach(part => part.dispose());
      },
    };
  };

  function dispose() {
    if (scene && sceneOwners.get(scene) === dispose) sceneOwners.delete(scene);
    scene = undefined;
    const release = active;
    active = undefined;
    release?.();
  }
  return {
    update(state: AvatarForgeSemanticFaceMorphState | undefined | null) {
      try {
        if (scene && scene !== vrm.scene) dispose();
        updating = true;
        sceneOwners.get(vrm.scene)?.();
        updating = false;
        if (!state) return;
        active = applyStudioVrmSemanticFaceMorphs(vrm, state, undefined, acquire);
        scene = vrm.scene;
        sceneOwners.set(scene, dispose);
      } finally {
        updating = false;
        discard();
      }
    },
    dispose,
  };
}
