/**
 * 체형 둘레 런타임 — `studio-vrm-body-shape-core` 가 계산한 바인드 공간 델타를 모델 자신의 스킨 메시에 상대 모프
 * 타깃으로 덧붙이고, 그 뒤로는 영향도만 바꾸는 얇은 three.js 경계.
 *
 * - 메시는 체형 리그 런타임을 만들 때 한 번 모은다(몸 · 얼굴 · 모델에 들어 있던 옷). 나중에 붙는 워드로브 · 소품 ·
 *   셰이퍼 파츠는 모으지 않는다 — 워드로브는 측정한 몸 치수(`getVertexPosition` 은 모프를 반영한다)로 다시 맞춰진다.
 * - 타깃은 슬라이더가 처음 0 이 아니게 될 때 메시마다 만든다(O(V)). 원본 `position` 버퍼와 지오메트리 객체는 그대로
 *   둔다 — 표면 잉크는 원본 위치를 해시하고 텍스처 칠 캐시는 `geometry.uuid` 를 키로 쓴다.
 * - 타깃은 `morphAttributes.position` 끝에 붙는다. VRM 표정 바인드는 기존 타깃 번호를 가리키므로 그대로 맞는다.
 *   `updateMorphTargets()` 는 표정 영향도를 지우므로 부르지 않고, 영향도 배열은 제자리에서 0 으로 늘린다.
 * - 영향도는 매번 요청 값에서 절대 대입한다. 중립이면 우리 타깃 영향도가 모두 0 이라 원본 정점이 그대로 나온다.
 * - 얼굴 보정기(`studio-vrm-adaptive-face-deformer`)는 지오메트리 복제본을 잠시 끼운다. 타깃은 처음 모은
 *   지오메트리에 만들고, 지금 끼워진 복제본에 없으면 같은 속성 객체를 덧붙인다.
 * - 타깃 수가 바뀐 지오메트리를 그리는 메시는 재질을 `needsUpdate` 로 표시한다. WebGL 은 그릴 때마다 모프 수를
 *   다시 보지만, WebGPU 렌더러는 재질 버전 · 지오메트리 id · 정점 속성이 그대로면 처음 만든 노드 그래프(모프 수 ·
 *   모프 텍스처를 굳힌)를 계속 쓰므로 새 타깃이 화면에 나오지 않는다.
 */

import * as THREE from "three";

import {
  STUDIO_HUMANOID_BONE_NAMES,
  getStudioHumanoidBoneDescriptor,
  type StudioHumanoidBoneName,
} from "../studio-humanoid-bones";

import { isStudioAuthoredAttachment, isStudioVrmCustomPart } from "./studio-vrm-authored-attachment";
import {
  STUDIO_VRM_BODY_SHAPE_KEYS,
  computeStudioVrmBodyShapeMorphs,
  isStudioVrmBodyShapeRegionBone,
  resolveStudioVrmBodyShapeLayout,
  sanitizeStudioVrmBodyShape,
  studioVrmBodyShapeInfluence,
  studioVrmBodyShapeKeysForBones,
  studioVrmBodyShapeMorphName,
  type StudioVrmBodyShape,
  type StudioVrmBodyShapeJoints,
  type StudioVrmBodyShapeKey,
  type StudioVrmBodyShapeLayout,
  type StudioVrmBodyShapeMorph,
} from "./studio-vrm-body-shape-core";

type StudioVrmRawBoneLookup = (name: StudioHumanoidBoneName) => THREE.Object3D | null;

type StudioVrmBodyShapeRuntime = {
  /** 체형 둘레를 받을 수 있는 스킨 메시 수. 0 이면 이 모델은 둘레를 바꿀 수 없다. */
  readonly meshCount: number;
  /** 요청 값으로 영향도를 절대 대입한다. 실패하면 false(호출자가 직전 값으로 되돌린다). */
  readonly apply: (bodyShape: StudioVrmBodyShape | undefined) => boolean;
};

type BuiltTarget = {
  readonly position: THREE.BufferAttribute;
  readonly normal: THREE.BufferAttribute | null;
};

type CapturedMesh = {
  readonly mesh: THREE.SkinnedMesh;
  /** 같은 지오메트리를 함께 그리는 다른 스킨 메시(영향도도 같이 쓴다). */
  readonly sharers: THREE.SkinnedMesh[];
  /** 타깃을 만드는 지오메트리(모을 때 끼워져 있던 원본). */
  readonly geometry: THREE.BufferGeometry;
  readonly jointRegions: readonly (StudioHumanoidBoneName | null)[];
  readonly layout: StudioVrmBodyShapeLayout;
  readonly bindMatrix: readonly number[];
  /** 정점 가중치가 실제로 닿는 슬라이더(처음 필요할 때 한 번 센다). */
  keys: ReadonlySet<StudioVrmBodyShapeKey> | null;
  readonly resolved: Set<StudioVrmBodyShapeKey>;
  readonly built: Map<StudioVrmBodyShapeKey, BuiltTarget>;
};

type StudioVrmHumanoidRegionResolver = (node: THREE.Object3D | null | undefined) => StudioHumanoidBoneName | null;

/**
 * 노드가 어느 사람형 본의 몸 부위에 속하는지. 사람형 본은 자기 자신, 그 밖의 본(치마 · 가슴 보조 본)은 가장 가까운
 * 사람형 조상을 따른다. VRM aim 제약 보조 본은 예외다 — `J_Aim_L_UpperLeg` 는 `hips` 아래에 있지만 무릎을 겨냥하는
 * 허벅지 대리 본이다. 그래서 겨냥 대상(소스)으로 끝나는 구간, 곧 소스의 사람형 부모 부위로 본다.
 */
export function createStudioVrmHumanoidRegionResolver(
  lookup: StudioVrmRawBoneLookup,
  aimSources: ReadonlyMap<THREE.Object3D, THREE.Object3D> = new Map(),
): StudioVrmHumanoidRegionResolver {
  const names = new Map<THREE.Object3D, StudioHumanoidBoneName>();
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const node = lookup(name);
    if (node && !names.has(node)) names.set(node, name);
  }
  const resolve = (node: THREE.Object3D | null | undefined, hops: number): StudioHumanoidBoneName | null => {
    let cursor = node ?? null;
    for (let depth = 0; cursor && depth < 256; depth += 1) {
      const name = names.get(cursor);
      if (name) return name;
      const source = hops < 4 ? aimSources.get(cursor) : undefined;
      const aimed = source ? resolve(source, hops + 1) : null;
      if (aimed) return getStudioHumanoidBoneDescriptor(aimed).parent ?? aimed;
      cursor = cursor.parent;
    }
    return null;
  };
  return (node) => resolve(node, 0);
}

function finiteVector(vector: THREE.Vector3): readonly [number, number, number] | null {
  return Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z)
    ? [vector.x, vector.y, vector.z]
    : null;
}

/**
 * 이 메시 바인드 공간의 사람형 관절 위치. 스켈레톤에 있는 본은 역바인드 행렬에서, 없는 본(가중치가 하나도 없어
 * `combineSkeletons` 가 뺀 본)은 지금(rest) 월드 위치를 바인드 공간으로 옮겨 쓴다.
 */
function bindJoints(mesh: THREE.SkinnedMesh, lookup: StudioVrmRawBoneLookup): StudioVrmBodyShapeJoints {
  const joints: Partial<Record<StudioHumanoidBoneName, readonly [number, number, number]>> = {};
  const worldToBind = mesh.bindMatrix.clone().multiply(mesh.matrixWorld.clone().invert());
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const node = lookup(name);
    if (!node) continue;
    const index = mesh.skeleton.bones.indexOf(node as THREE.Bone);
    const inverse = index >= 0 ? mesh.skeleton.boneInverses[index] : undefined;
    const point = inverse && Math.abs(inverse.determinant()) > 1e-12
      ? new THREE.Vector3().setFromMatrixPosition(inverse.clone().invert())
      : node.getWorldPosition(new THREE.Vector3()).applyMatrix4(worldToBind);
    const finite = finiteVector(point);
    if (finite) joints[name] = finite;
  }
  return joints;
}

function captureMesh(
  mesh: THREE.SkinnedMesh,
  lookup: StudioVrmRawBoneLookup,
  regionOf: StudioVrmHumanoidRegionResolver,
): CapturedMesh | null {
  const geometry = mesh.geometry;
  const position = geometry?.getAttribute("position");
  const skinIndex = geometry?.getAttribute("skinIndex");
  const skinWeight = geometry?.getAttribute("skinWeight");
  if (!position || position.itemSize < 3 || !skinIndex || !skinWeight || !mesh.skeleton
    || skinIndex.itemSize < 4 || skinWeight.itemSize < 4
    || skinIndex.count < position.count || skinWeight.count < position.count) return null;
  const jointRegions = mesh.skeleton.bones.map((bone) => regionOf(bone));
  if (!jointRegions.some(isStudioVrmBodyShapeRegionBone)) return null;
  const layout = resolveStudioVrmBodyShapeLayout(bindJoints(mesh, lookup));
  if (!layout || !mesh.bindMatrix.elements.every(Number.isFinite)) return null;
  return {
    mesh,
    sharers: [],
    geometry,
    jointRegions,
    layout,
    bindMatrix: [...mesh.bindMatrix.elements],
    keys: null,
    resolved: new Set(),
    built: new Map(),
  };
}

function readComponents(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, width: number): Float64Array {
  const values = new Float64Array(attribute.count * width);
  for (let index = 0; index < attribute.count; index += 1) {
    for (let component = 0; component < width; component += 1) {
      values[index * width + component] = attribute.getComponent(index, component);
    }
  }
  return values;
}

/** 정점 가중치가 실제로 닿는 사람형 본으로 이 메시가 받을 슬라이더를 정한다. */
function relevantKeys(capture: CapturedMesh): ReadonlySet<StudioVrmBodyShapeKey> {
  if (capture.keys) return capture.keys;
  const skinIndex = capture.geometry.getAttribute("skinIndex");
  const skinWeight = capture.geometry.getAttribute("skinWeight");
  const used = new Set<StudioHumanoidBoneName>();
  for (let vertex = 0; vertex < skinWeight.count; vertex += 1) {
    for (let slot = 0; slot < 4; slot += 1) {
      if (!(skinWeight.getComponent(vertex, slot) > 0)) continue;
      const bone = capture.jointRegions[skinIndex.getComponent(vertex, slot)];
      if (bone) used.add(bone);
    }
  }
  capture.keys = studioVrmBodyShapeKeysForBones(capture.layout, used);
  return capture.keys;
}

/** 다른 모프 속성 목록(색 등)의 길이를 맞추는 채움 타깃. 상대 모프면 0, 절대 모프면 원본 값. */
function paddingAttribute(geometry: THREE.BufferGeometry, name: string, itemSize: number): THREE.BufferAttribute {
  const base = geometry.getAttribute(name);
  const count = geometry.getAttribute("position").count;
  const values = new Float32Array(count * itemSize);
  if (!geometry.morphTargetsRelative && base && base.itemSize === itemSize) values.set(readComponents(base, itemSize));
  return new THREE.BufferAttribute(values, itemSize);
}

function createTarget(geometry: THREE.BufferGeometry, morph: StudioVrmBodyShapeMorph): BuiltTarget {
  // 상대 모프는 델타 그대로, 절대 모프(glTF 가 아닌 원본)는 원본 + 델타를 담는다.
  const relative = (geometry.morphAttributes.position?.length ?? 0) === 0 || geometry.morphTargetsRelative;
  const absolute = (delta: Float32Array, attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    const values = new Float32Array(delta.length);
    const base = readComponents(attribute, 3);
    for (let index = 0; index < delta.length; index += 1) values[index] = base[index]! + delta[index]!;
    return values;
  };
  const name = studioVrmBodyShapeMorphName(morph.key);
  const normalAttribute = geometry.getAttribute("normal");
  const position = new THREE.BufferAttribute(
    relative ? morph.positions : absolute(morph.positions, geometry.getAttribute("position")),
    3,
  );
  position.name = name;
  const normal = morph.normals && normalAttribute
    ? new THREE.BufferAttribute(relative ? morph.normals : absolute(morph.normals, normalAttribute), 3)
    : null;
  if (normal) normal.name = name;
  return { position, normal };
}

/**
 * 타깃 하나를 지오메트리 끝에 붙인다. three.js 는 모프 속성 목록(위치 · 법선 · 색)의 길이가 같다고 가정하므로,
 * 법선 모프가 없던 지오메트리에 법선 델타를 붙일 때는 기존 타깃 몫을 0(절대 모프면 원본)으로 채운다.
 */
function appendTarget(geometry: THREE.BufferGeometry, target: BuiltTarget): boolean {
  // 바뀌는 건 목록 길이뿐이라 렌더러가 놓치지 않게 호출자가 재질을 다시 표시한다(`invalidateMaterials`).
  const morphs = geometry.morphAttributes;
  const positions = morphs.position ?? [];
  const count = positions.length;
  if (Object.entries(morphs).some(([key, list]) => key !== "position" && list.length !== count)) return false;
  if (count === 0) geometry.morphTargetsRelative = true;
  if (target.normal && !morphs.normal && count > 0) {
    const padding = paddingAttribute(geometry, "normal", 3);
    morphs.normal = Array.from({ length: count }, () => padding);
  }
  for (const [key, list] of Object.entries(morphs)) {
    if (key === "position") continue;
    list.push(key === "normal" && target.normal ? target.normal : paddingAttribute(geometry, key, list[0]?.itemSize ?? 3));
  }
  if (target.normal && !morphs.normal) morphs.normal = [target.normal];
  positions.push(target.position);
  morphs.position = positions;
  return true;
}

function hasTarget(geometry: THREE.BufferGeometry, name: string): boolean {
  return (geometry.morphAttributes.position ?? []).some((attribute) => attribute.name === name);
}

/** 이 메시가 받을 타깃을 만든다. 지오메트리에 타깃을 하나라도 붙였으면 true. */
function buildTargets(capture: CapturedMesh, wanted: readonly StudioVrmBodyShapeKey[]): boolean {
  const keys = relevantKeys(capture);
  const needed = wanted.filter((key) => keys.has(key) && !hasTarget(capture.geometry, studioVrmBodyShapeMorphName(key)));
  for (const key of wanted) capture.resolved.add(key);
  if (needed.length === 0) return false;
  const geometry = capture.geometry;
  const normal = geometry.getAttribute("normal");
  const morphs = computeStudioVrmBodyShapeMorphs({
    positions: readComponents(geometry.getAttribute("position"), 3),
    normals: normal && normal.itemSize >= 3 ? readComponents(normal, 3) : null,
    skinIndices: readComponents(geometry.getAttribute("skinIndex"), 4),
    skinWeights: readComponents(geometry.getAttribute("skinWeight"), 4),
    jointRegions: capture.jointRegions,
    layout: capture.layout,
    bindMatrix: capture.bindMatrix,
  }, needed);
  let appended = false;
  for (const morph of morphs) {
    const target = createTarget(geometry, morph);
    if (appendTarget(geometry, target)) {
      capture.built.set(morph.key, target);
      appended = true;
    }
  }
  return appended;
}

/** 얼굴 보정기가 끼운 복제본에 우리 타깃이 없으면 같은 속성 객체를 덧붙인다(정점 수가 같을 때만). 붙였으면 true. */
function adoptTargets(capture: CapturedMesh, geometry: THREE.BufferGeometry): boolean {
  if (geometry === capture.geometry) return false;
  if (geometry.getAttribute("position")?.count !== capture.geometry.getAttribute("position").count) return false;
  let appended = false;
  for (const target of capture.built.values()) {
    if (!hasTarget(geometry, target.position.name) && appendTarget(geometry, target)) appended = true;
  }
  return appended;
}

/**
 * 타깃 수가 바뀐 지오메트리를 그리는 `root` 아래 모든 메시의 재질을 다시 준비하게 한다. WebGPU 는 재질 버전이
 * 바뀌어야 렌더 객체를 다시 보고, 그때 모프 속성 id 가 든 지오메트리 캐시 키가 달라 노드 그래프를 새로 만든다.
 * WebGL 에서는 프로그램 확인 한 번이다.
 */
function invalidateMaterials(root: THREE.Object3D, changed: ReadonlySet<THREE.BufferGeometry>): void {
  if (changed.size === 0) return;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh !== true || !changed.has(mesh.geometry)) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (material) material.needsUpdate = true;
    }
  });
}

function writeInfluences(mesh: THREE.SkinnedMesh, bodyShape: StudioVrmBodyShape | undefined): void {
  const targets = mesh.geometry.morphAttributes.position ?? [];
  if (targets.length === 0) return;
  const influences = mesh.morphTargetInfluences ?? (mesh.morphTargetInfluences = []);
  const dictionary = mesh.morphTargetDictionary ?? (mesh.morphTargetDictionary = {});
  while (influences.length < targets.length) influences.push(0);
  for (const key of STUDIO_VRM_BODY_SHAPE_KEYS) {
    const name = studioVrmBodyShapeMorphName(key);
    const index = targets.findIndex((attribute) => attribute.name === name);
    if (index < 0) continue;
    dictionary[name] = index;
    influences[index] = studioVrmBodyShapeInfluence(bodyShape, key);
  }
}

/**
 * `root` 아래 모델 소유 스킨 메시를 지금 모으고, 체형 둘레를 절대 값으로 적용하는 런타임을 만든다.
 * `aimSources` 는 VRM aim 제약의 대상 → 소스(three-vrm `nodeConstraintManager`).
 */
export function createStudioVrmBodyShapeRuntime(
  root: THREE.Object3D,
  lookup: StudioVrmRawBoneLookup,
  aimSources?: ReadonlyMap<THREE.Object3D, THREE.Object3D>,
): StudioVrmBodyShapeRuntime {
  const regionOf = createStudioVrmHumanoidRegionResolver(lookup, aimSources);
  root.updateMatrixWorld(true);
  const captures: CapturedMesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh !== true || isStudioVrmCustomPart(mesh) || isStudioAuthoredAttachment(mesh)) return;
    const owner = captures.find((capture) => capture.geometry === mesh.geometry);
    if (owner) {
      owner.sharers.push(mesh);
      return;
    }
    const capture = captureMesh(mesh, lookup, regionOf);
    if (capture) captures.push(capture);
  });
  return Object.freeze({
    meshCount: captures.length,
    apply: (raw: StudioVrmBodyShape | undefined) => {
      const bodyShape = sanitizeStudioVrmBodyShape(raw);
      const active = STUDIO_VRM_BODY_SHAPE_KEYS.filter((key) => (bodyShape?.[key] ?? 0) !== 0);
      try {
        const changed = new Set<THREE.BufferGeometry>();
        for (const capture of captures) {
          const pending = active.filter((key) => !capture.resolved.has(key));
          if (pending.length > 0 && buildTargets(capture, pending)) changed.add(capture.geometry);
          for (const mesh of [capture.mesh, ...capture.sharers]) {
            if (adoptTargets(capture, mesh.geometry)) changed.add(mesh.geometry);
            writeInfluences(mesh, bodyShape);
          }
        }
        invalidateMaterials(root, changed);
        return true;
      } catch {
        return false;
      }
    },
  });
}
