import * as THREE from "three";

import { isStudioAuthoredAttachment } from "./studio-vrm-authored-attachment";
import { percentileOfSorted } from "./studio-vrm-body-silhouette";
import { createStudioVrmSurfaceVertexSampler } from "./studio-vrm-surface-vertex-sampler";

export interface StudioVrmBodyCapsuleMeasurementInput {
  readonly id: string;
  readonly bone: THREE.Object3D;
  readonly head: readonly [number, number, number];
  readonly tail: readonly [number, number, number];
  readonly fallbackRadius: number;
}

export interface StudioVrmBodyCapsuleMeasurement {
  readonly radius: number;
  readonly source: "skinned-surface-envelope" | "skeleton-fallback";
  readonly sampleCount: number;
}

export interface StudioVrmSkirtBodyProfile {
  readonly capsules: Readonly<Record<string, StudioVrmBodyCapsuleMeasurement>>;
  readonly inspectedVertices: number;
}

const SCENE_VERTEX_BUDGET = 48_000;
const MESH_VERTEX_BUDGET = 12_000;
const MIN_SAMPLES = 12;

type SurfaceAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
interface ShapeDependencyCache {
  readonly stamp: readonly unknown[];
  readonly revision: number;
  readonly eligibleCount: number;
  readonly morphIndices: readonly number[];
}

// One geometry can be shared by meshes with different skeleton bone ordering. Keep a small
// bounded set of eligibility maps instead of treating geometry identity as skeleton identity.
const dependencyCache = new WeakMap<THREE.BufferGeometry, Map<string, ShapeDependencyCache>>();
const MAX_SKELETON_MAPS_PER_GEOMETRY = 8;
const MAX_MORPH_COMPONENT_READS = 1_440_000;
let nextDependencyRevision = 1;

interface MeshFastDependencyEntry {
  geometry: THREE.BufferGeometry;
  skeleton: THREE.Skeleton;
  boneRefs: THREE.Object3D[];
  boneIndices: Int32Array;
  boneCount: number;
  cache: ShapeDependencyCache | null;
}

const meshFastDependencyCache = new WeakMap<THREE.SkinnedMesh, MeshFastDependencyEntry>();
const stableObjectIds = new WeakMap<object, number>();
let nextStableObjectId = 1;

function getStableObjectId(obj: object): number {
  let id = stableObjectIds.get(obj);
  if (id === undefined) {
    id = nextStableObjectId++;
    stableObjectIds.set(obj, id);
  }
  return id;
}

function attributeMatchesStamp(
  attribute: SurfaceAttribute | undefined,
  stamp: readonly unknown[],
  offset: number,
): boolean {
  if (!attribute) return stamp[offset] === null;
  const storage = "data" in attribute ? attribute.data : attribute;
  const attrOffset = "offset" in attribute ? attribute.offset : 0;
  const stride = "stride" in storage ? storage.stride : attribute.itemSize;
  return (
    stamp[offset] === attribute
    && stamp[offset + 1] === storage.array
    && stamp[offset + 2] === storage.version
    && stamp[offset + 3] === attribute.count
    && stamp[offset + 4] === attribute.itemSize
    && stamp[offset + 5] === attribute.normalized
    && stamp[offset + 6] === attrOffset
    && stamp[offset + 7] === stride
  );
}

function stampMatchesGeometry(
  cached: ShapeDependencyCache,
  geometry: THREE.BufferGeometry,
  position: SurfaceAttribute,
  indices: SurfaceAttribute,
  weights: SurfaceAttribute,
): boolean {
  const morphs = geometry.morphAttributes.position;
  const morphCount = morphs ? morphs.length : 0;
  const expectedLength = 1 + 8 * (3 + morphCount);
  const stamp = cached.stamp;
  if (stamp.length !== expectedLength) return false;
  if (stamp[0] !== geometry.morphTargetsRelative) return false;
  if (!attributeMatchesStamp(position, stamp, 1)) return false;
  if (!attributeMatchesStamp(indices, stamp, 9)) return false;
  if (!attributeMatchesStamp(weights, stamp, 17)) return false;
  if (morphs) {
    for (let i = 0; i < morphCount; i += 1) {
      if (!attributeMatchesStamp(morphs[i], stamp, 25 + i * 8)) return false;
    }
  }
  return true;
}

function attributeStamp(attribute: SurfaceAttribute | undefined): readonly unknown[] {
  if (!attribute) return [null];
  const storage = "data" in attribute ? attribute.data : attribute;
  return [attribute, storage.array, storage.version, attribute.count, attribute.itemSize,
    attribute.normalized, "offset" in attribute ? attribute.offset : 0,
    "stride" in storage ? storage.stride : attribute.itemSize];
}

function shapeDependencies(mesh: THREE.SkinnedMesh, bones: readonly THREE.Object3D[]): ShapeDependencyCache | null {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  const indices = geometry.getAttribute("skinIndex");
  const weights = geometry.getAttribute("skinWeight");
  if (!position || position.itemSize < 3 || !indices || !weights
    || indices.itemSize < 4 || weights.itemSize < 4
    || indices.count < position.count || weights.count < position.count) return null;

  // 무할당 고속 캐시 히트 검사: 스켈레톤·지오메트리·버전·본 매핑이 동일하면 즉시 반환한다.
  const skeleton = mesh.skeleton;
  const skeletonBones = skeleton.bones;
  const fast = meshFastDependencyCache.get(mesh);
  if (
    fast
    && fast.geometry === geometry
    && fast.skeleton === skeleton
    && fast.boneCount === bones.length
  ) {
    let bonesMatch = true;
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i]!;
      if (fast.boneRefs[i] !== bone || skeletonBones.indexOf(bone as THREE.Bone) !== fast.boneIndices[i]) {
        bonesMatch = false;
        break;
      }
    }
    if (bonesMatch) {
      if (fast.cache === null) return null;
      if (stampMatchesGeometry(fast.cache, geometry, position, indices, weights)) {
        return fast.cache;
      }
    }
  }

  const boneIndices = bones.map((bone) => skeletonBones.indexOf(bone as THREE.Bone)).filter((index) => index >= 0);
  const saveFast = (cache: ShapeDependencyCache | null): ShapeDependencyCache | null => {
    const resolved = new Int32Array(bones.length);
    const refs = new Array<THREE.Object3D>(bones.length);
    for (let i = 0; i < bones.length; i += 1) {
      refs[i] = bones[i]!;
      resolved[i] = skeletonBones.indexOf(bones[i] as THREE.Bone);
    }
    meshFastDependencyCache.set(mesh, {
      geometry,
      skeleton,
      boneRefs: refs,
      boneIndices: resolved,
      boneCount: bones.length,
      cache,
    });
    return cache;
  };
  if (boneIndices.length === 0) return saveFast(null);
  const key = [...new Set(boneIndices)].sort((a, b) => a - b).join(",");
  let entries = dependencyCache.get(geometry);
  const cached = entries?.get(key);
  if (cached && stampMatchesGeometry(cached, geometry, position, indices, weights)) {
    return saveFast(cached);
  }
  const morphs = geometry.morphAttributes.position ?? [];
  const stamp = [geometry.morphTargetsRelative, ...attributeStamp(position), ...attributeStamp(indices),
    ...attributeStamp(weights), ...morphs.flatMap(attributeStamp)];

  const wanted = new Set(boneIndices);
  const eligible: number[] = [];
  // Match measurement's deterministic mesh sampling budget. Inspecting morphology is a
  // dependency check only; it never samples a different mesh deformation into the profile.
  const stride = Math.max(1, Math.ceil(position.count / MESH_VERTEX_BUDGET));
  for (let vertex = 0; vertex < position.count; vertex += stride) {
    let dominant = -1;
    let maximumWeight = 0;
    for (let slot = 0; slot < 4; slot += 1) {
      const weight = weights.getComponent(vertex, slot);
      if (weight > maximumWeight) { maximumWeight = weight; dominant = indices.getComponent(vertex, slot); }
    }
    if (maximumWeight >= 0.5 && wanted.has(dominant)) eligible.push(vertex);
  }
  const morphIndices: number[] = [];
  let componentReads = 0;
  if (eligible.length > 0) for (let index = 0; index < morphs.length; index += 1) {
    const morph = morphs[index];
    let relevant = morph.itemSize < 3 || morph.count < position.count;
    for (const vertex of eligible) {
      if (relevant) break;
      if (componentReads + 3 > MAX_MORPH_COMPONENT_READS) { relevant = true; break; }
      componentReads += 3;
      for (let axis = 0; axis < 3; axis += 1) {
        const value = morph.getComponent(vertex, axis);
        const delta = geometry.morphTargetsRelative ? value : value - position.getComponent(vertex, axis);
        if (!Number.isFinite(delta) || delta !== 0) { relevant = true; break; }
      }
    }
    // Budget exhaustion includes the remaining influences conservatively; it never silently
    // treats an unexamined body morph as irrelevant. Cache hits do not rescan vertex arrays.
    if (relevant) morphIndices.push(index);
  }
  const result: ShapeDependencyCache = { stamp, revision: nextDependencyRevision++, eligibleCount: eligible.length, morphIndices };
  if (!entries) { entries = new Map(); dependencyCache.set(geometry, entries); }
  if (!entries.has(key) && entries.size >= MAX_SKELETON_MAPS_PER_GEOMETRY) entries.delete(entries.keys().next().value!);
  entries.set(key, result);
  return saveFast(result);
}

/** `useFrame` 핫루프에서 힙 할당 0건으로 하체 메시 상태 해시를 계산하는 재사용 스크래치. */
export interface StudioVrmSkirtBodyProfileHashScratch {
  readonly stack: THREE.Object3D[];
  readonly f64: Float64Array;
  readonly u32: Uint32Array;
  hashLo: number;
  hashHi: number;
  meshCount: number;
}

export function createStudioVrmSkirtBodyProfileHashScratch(): StudioVrmSkirtBodyProfileHashScratch {
  const f64 = new Float64Array(1);
  return {
    stack: [],
    f64,
    u32: new Uint32Array(f64.buffer),
    hashLo: 0,
    hashHi: 0,
    meshCount: 0,
  };
}

/**
 * `readStudioVrmSkirtBodyProfileSignature`와 동일한 의존성 규칙을 따르면서
 * `JSON.stringify`·배열·클로저 할당 없이 64비트(2×u32) 해시를 `scratch`에 기록한다.
 */
export function readStudioVrmSkirtBodyProfileHash(
  scene: THREE.Object3D,
  measurementBones: readonly THREE.Object3D[],
  scratch: StudioVrmSkirtBodyProfileHashScratch,
): void {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let meshCount = 0;
  const f64 = scratch.f64;
  const u32 = scratch.u32;
  const stack = scratch.stack;
  stack.length = 0;

  const mix = (word: number): void => {
    const w = word | 0;
    h1 = Math.imul(h1 ^ w, 0x01000193);
    h2 = Math.imul((h2 ^ Math.imul(w, 0x85ebca6b)) + 0x7f4a7c15, 0xc2b2ae35);
  };

  try {
    if (scene.visible) {
      stack.push(scene);
      while (stack.length > 0) {
        const object = stack.pop()!;
        const children = object.children;
        for (let i = children.length - 1; i >= 0; i -= 1) {
          const child = children[i]!;
          if (child.visible) stack.push(child);
        }
        const mesh = object as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh || !mesh.skeleton || isStudioAuthoredAttachment(mesh)) continue;
        const dependencies = shapeDependencies(mesh, measurementBones);
        if (!dependencies || dependencies.eligibleCount === 0) continue;

        meshCount += 1;
        mix(getStableObjectId(mesh));
        mix(getStableObjectId(mesh.geometry));
        mix(dependencies.revision);

        const skeletonBones = mesh.skeleton.bones;
        for (let i = 0; i < measurementBones.length; i += 1) {
          const bone = measurementBones[i]!;
          mix(getStableObjectId(bone));
          mix(skeletonBones.indexOf(bone as THREE.Bone));
        }

        const influences = mesh.morphTargetInfluences;
        const morphIndices = dependencies.morphIndices;
        mix(morphIndices.length);
        for (let i = 0; i < morphIndices.length; i += 1) {
          const idx = morphIndices[i]!;
          const raw = influences ? (influences[idx] ?? 0) : 0;
          mix(idx);
          if (Number.isFinite(raw)) {
            f64[0] = raw === 0 ? 0 : raw;
            mix(u32[0]!);
            mix(u32[1]!);
          } else {
            mix(0x7ff0_0000);
            mix(Number.isNaN(raw) ? 1 : raw > 0 ? 2 : 3);
          }
        }

        const positionMorphs = mesh.geometry.morphAttributes.position;
        if (positionMorphs && influences) {
          for (let index = 0; index < positionMorphs.length; index += 1) {
            const influence = influences[index] ?? 0;
            if (!Number.isFinite(influence)) {
              mix(0x55aa_0000 ^ index);
              mix(Number.isNaN(influence) ? 1 : influence > 0 ? 2 : 3);
            }
          }
        }
      }
    }
  } finally {
    stack.length = 0;
  }

  mix(meshCount);
  scratch.hashLo = h1 >>> 0;
  scratch.hashHi = h2 >>> 0;
  scratch.meshCount = meshCount;
}

/**
 * Radii depend on the measured lower-body surface, not blink/face/hair animation. Bone identity
 * is resolved per mesh skeleton; shared position buffers alone cannot establish eligibility.
 * Visibility and versioned geometry edits remain dependencies. Pose changes are owned by the
 * rig signature and do not force the bounded surface measurement to run again.
 */
export function readStudioVrmSkirtBodyProfileSignature(
  scene: THREE.Object3D,
  measurementBones: readonly THREE.Object3D[],
): string {
  const signature: unknown[] = [];
  scene.traverseVisible((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton || isStudioAuthoredAttachment(mesh)) return;
    const dependencies = shapeDependencies(mesh, measurementBones);
    if (!dependencies || dependencies.eligibleCount === 0) return;
    signature.push([
      mesh.uuid, mesh.geometry.uuid, dependencies.revision,
      measurementBones.map((bone) => [bone.uuid, mesh.skeleton.bones.indexOf(bone as THREE.Bone)]),
      dependencies.morphIndices.map((index) => [index, mesh.morphTargetInfluences?.[index] ?? 0]),
      // Even a zero delta multiplied by NaN/Infinity invalidates the rendered mixed mesh.
      (mesh.geometry.morphAttributes.position ?? []).flatMap((_, index) => {
        const influence = mesh.morphTargetInfluences?.[index] ?? 0;
        return Number.isFinite(influence) ? [] : [[index, String(influence)]];
      }),
    ]);
  });
  return JSON.stringify(signature);
}

/**
 * Bounded model-local envelope, sampled when the imported visible shape changes. Clothing can
 * share skin weights with the body, so this is a visible surface envelope, not anatomical truth.
 * The capsule remains a conservative proxy; its radius must never depend on the garment's fit.
 */
export function measureStudioVrmSkirtBodyProfile(
  scene: THREE.Object3D,
  inputs: readonly StudioVrmBodyCapsuleMeasurementInput[],
): StudioVrmSkirtBodyProfile {
  scene.updateMatrixWorld(true);
  const usableFrame = scene.matrixWorld.elements.every(Number.isFinite)
    && Math.abs(scene.matrixWorld.determinant()) > 1e-12;
  const toModel = usableFrame ? scene.matrixWorld.clone().invert() : new THREE.Matrix4();
  const measurements = inputs.map((input) => ({
    input,
    samples: [] as number[],
    head: new THREE.Vector3(...input.head),
    axis: new THREE.Vector3(...input.tail).sub(new THREE.Vector3(...input.head)),
  }));
  const point = new THREE.Vector3();
  const relative = new THREE.Vector3();
  const measurementBones = inputs.map((input) => input.bone);
  let inspectedVertices = 0;
  if (usableFrame) scene.traverseVisible((object) => {
    if (inspectedVertices >= SCENE_VERTEX_BUDGET || isStudioAuthoredAttachment(object)) return;
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton) return;
    // Shared skeletons often list leg bones on face/hair meshes that have no leg weights.
    // Those meshes must not exhaust the scene's sample budget before reaching the body.
    const dependencies = shapeDependencies(mesh, measurementBones);
    if (!dependencies || dependencies.eligibleCount === 0) return;
    const sampler = createStudioVrmSurfaceVertexSampler(mesh, toModel);
    if (!sampler) return;
    const position = mesh.geometry.getAttribute("position");
    const indices = mesh.geometry.getAttribute("skinIndex");
    const weights = mesh.geometry.getAttribute("skinWeight");
    const byBone = new Map<number, typeof measurements[number]>();
    for (const measurement of measurements) {
      const index = mesh.skeleton.bones.indexOf(measurement.input.bone as THREE.Bone);
      if (index >= 0) byBone.set(index, measurement);
    }
    if (byBone.size === 0) return;
    const stride = Math.max(1, Math.ceil(position.count / MESH_VERTEX_BUDGET));
    for (let vertex = 0; vertex < position.count && inspectedVertices < SCENE_VERTEX_BUDGET; vertex += stride) {
      inspectedVertices += 1;
      let dominant = -1;
      let maximumWeight = 0;
      for (let slot = 0; slot < 4; slot += 1) {
        const weight = weights.getComponent(vertex, slot);
        if (weight > maximumWeight) {
          dominant = indices.getComponent(vertex, slot);
          maximumWeight = weight;
        }
      }
      const measurement = byBone.get(dominant);
      if (!measurement || maximumWeight < 0.5 || !sampler(vertex, point)) continue;
      const lengthSquared = measurement.axis.lengthSq();
      if (!Number.isFinite(lengthSquared) || lengthSquared < 1e-10) continue;
      relative.copy(point).sub(measurement.head);
      const t = relative.dot(measurement.axis) / lengthSquared;
      // Exclude joints and adjacent regions; their different skin envelopes inflate a whole limb.
      if (t < 0.05 || t > 0.95) continue;
      const distance = relative.addScaledVector(measurement.axis, -t).length();
      if (Number.isFinite(distance) && distance >= 0.004 && distance <= 0.5) {
        measurement.samples.push(distance);
      }
    }
  });
  const capsules: Record<string, StudioVrmBodyCapsuleMeasurement> = {};
  for (const { input, samples } of measurements) {
    const fallback = Math.min(0.5, Math.max(0.004, Number.isFinite(input.fallbackRadius) ? input.fallbackRadius : 0.004));
    const measured = samples.length >= MIN_SAMPLES;
    capsules[input.id] = Object.freeze({
      radius: measured
        ? Math.min(0.5, Math.max(fallback, percentileOfSorted(samples.sort((a, b) => a - b), 0.98) + 0.003))
        : fallback,
      source: measured ? "skinned-surface-envelope" : "skeleton-fallback",
      sampleCount: samples.length,
    });
  }
  return Object.freeze({ capsules: Object.freeze(capsules), inspectedVertices });
}
