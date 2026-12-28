import { studioVrmGarmentPartMatrix } from "./studio-vrm-garment-part-frame";
import * as THREE from "three";
import { inspectGarmentTopology } from "./studio-vrm-garment-topology";
import { buildGarmentDetail } from "./studio-vrm-garment-detail-geometry";
import {
  alignStudioVrmSleeveCapNormals, buildStudioVrmBlazerGeometry, findStudioVrmSleeveElbow,
  nearestStudioVrmSleeveAnchor, shapeStudioVrmBlazerSleeveCap,
} from "./studio-vrm-blazer-geometry";

import type { GarmentPart, GarmentShape, WardrobeBone } from "./studio-vrm-wardrobe";

export const STUDIO_VRM_SKINNED_GARMENT_VERSION = 1 as const;
export const STUDIO_VRM_SKINNED_GARMENT_VERTEX_BUDGET = 60_000;
export const STUDIO_VRM_SKINNED_GARMENT_TRIANGLE_BUDGET = 120_000;

export type StudioVrmGarmentSkinBone =
  | WardrobeBone
  | "chest"
  | "upperChest"
  | "neck"
  | "leftShoulder"
  | "leftHand"
  | "rightShoulder"
  | "rightHand";

export interface StudioVrmGarmentSkinInfluence {
  bone: StudioVrmGarmentSkinBone;
  weight: number;
}

export type StudioVrmSkinnedGarmentTemplateKind =
  | "upper-body-v1"
  | "merged-parts-v1"
  | null;

export type StudioVrmSkinnedGarmentUnavailableReason =
  | "empty"
  | "material-mismatch"
  | "missing-required-bone"
  | "invalid-bone-node"
  | "invalid-root-transform"
  | "invalid-bone-transform"
  | "upper-template-incomplete"
  | "upper-template-disconnected"
  | "non-finite-geometry"
  | "invalid-topology"
  | "invalid-skin-weights"
  | "vertex-budget"
  | "triangle-budget"
  | "bind-validation";

export interface StudioVrmSkinnedGarmentReceipt {
  kind: "studio-vrm-skinned-garment-receipt";
  version: typeof STUDIO_VRM_SKINNED_GARMENT_VERSION;
  mode: "skinned-shell-v1" | "unavailable";
  signature: string;
  vertexCount: number;
  triangleCount: number;
  boneCount: number;
  blendedVertexCount: number;
  indexed: boolean;
  templateKind: StudioVrmSkinnedGarmentTemplateKind;
  connectedComponentCount: number;
  continuousSleeveCount: number;
  usedBones: readonly StudioVrmGarmentSkinBone[];
  missingBones: readonly StudioVrmGarmentSkinBone[];
  unavailableReason: StudioVrmSkinnedGarmentUnavailableReason | null;
}

export interface StudioVrmSkinnedGarmentSurface {
  mesh: THREE.SkinnedMesh;
  receipt: StudioVrmSkinnedGarmentReceipt;
}

export type StudioVrmSkinnedGarmentBuildResult =
  | {
      readonly ok: true;
      readonly status: "ready";
      readonly surface: StudioVrmSkinnedGarmentSurface;
      readonly receipt: StudioVrmSkinnedGarmentReceipt;
    }
  | {
      readonly ok: false;
      readonly status: "unavailable";
      readonly surface: null;
      readonly receipt: StudioVrmSkinnedGarmentReceipt;
    };

interface StudioVrmSkinnedGarmentBuildInput {
  name: string;
  root: THREE.Object3D;
  parts: readonly GarmentPart[];
  materials: readonly THREE.Material[];
  resolveBone: (name: StudioVrmGarmentSkinBone) => THREE.Object3D | null;
  vertexBudget?: number;
  triangleBudget?: number;
}

interface ReceiptStats {
  vertexCount?: number;
  triangleCount?: number;
  boneCount?: number;
  blendedVertexCount?: number;
  indexed?: boolean;
  templateKind?: StudioVrmSkinnedGarmentTemplateKind;
  connectedComponentCount?: number;
  continuousSleeveCount?: number;
  usedBones?: readonly StudioVrmGarmentSkinBone[];
}

interface GeometryAssembly {
  positions: number[];
  normals: number[];
  uvs: number[];
  skinIndices: number[];
  skinWeights: number[];
  indices: number[];
  groups: Array<{ start: number; count: number; materialIndex: number }>;
  blendedVertexCount: number;
}

interface VertexRange {
  start: number;
  count: number;
}

interface UpperBodyTemplateParts {
  torso: number;
  leftUpper: number;
  leftLower: number;
  rightUpper: number;
  rightLower: number;
}

interface SleeveTopologyRange extends VertexRange {
  anchor: number;
}

interface UpperBodyTopologyMetadata {
  version: 1;
  torso: VertexRange;
  leftSleeve: SleeveTopologyRange;
  rightSleeve: SleeveTopologyRange;
}

const MATRIX_EPSILON = 1e-12;
const GEOMETRY_EPSILON = 1e-8;
const UPPER_SLEEVE_AXIAL_STEPS = 8;
const UPPER_SLEEVE_RADIAL_SEGMENTS = 32;

export const STUDIO_VRM_GARMENT_SKIN_BONES: readonly StudioVrmGarmentSkinBone[] = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "neck",
  "leftShoulder",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightShoulder",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
] as const;

const PREVIOUS_BONE: Partial<Record<StudioVrmGarmentSkinBone, StudioVrmGarmentSkinBone>> = {
  spine: "hips",
  chest: "spine",
  upperChest: "chest",
  neck: "upperChest",
  leftUpperArm: "leftShoulder",
  leftLowerArm: "leftUpperArm",
  rightUpperArm: "rightShoulder",
  rightLowerArm: "rightUpperArm",
  leftLowerLeg: "leftUpperLeg",
  rightLowerLeg: "rightUpperLeg",
};

const NEXT_BONE: Partial<Record<StudioVrmGarmentSkinBone, StudioVrmGarmentSkinBone>> = {
  spine: "chest",
  chest: "upperChest",
  upperChest: "neck",
  leftShoulder: "leftUpperArm",
  leftUpperArm: "leftLowerArm",
  leftLowerArm: "leftHand",
  rightShoulder: "rightUpperArm",
  rightUpperArm: "rightLowerArm",
  rightLowerArm: "rightHand",
  leftUpperLeg: "leftLowerLeg",
  leftLowerLeg: "leftFoot",
  rightUpperLeg: "rightLowerLeg",
  rightLowerLeg: "rightFoot",
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function round(value: number, places = 6): number {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function shapeAxialRange(shape: GarmentShape): readonly [number, number] | null {
  switch (shape.kind) {
    case "cylinder":
    case "box":
      return [-shape.h / 2, shape.h / 2];
    case "lathe": {
      let min = Infinity;
      let max = -Infinity;
      for (const point of shape.profile) {
        min = Math.min(min, point.y);
        max = Math.max(max, point.y);
      }
      return Number.isFinite(min) && max - min > GEOMETRY_EPSILON ? [min, max] : null;
    }
    case "sphere":
    case "torus":
      return null;
  }
}

function normalizeInfluences(
  influences: readonly StudioVrmGarmentSkinInfluence[],
  fallback: StudioVrmGarmentSkinBone,
): StudioVrmGarmentSkinInfluence[] {
  const merged = new Map<StudioVrmGarmentSkinBone, number>();
  for (const influence of influences) {
    if (!Number.isFinite(influence.weight) || influence.weight <= 1e-6) continue;
    merged.set(influence.bone, (merged.get(influence.bone) ?? 0) + influence.weight);
  }
  const ordered = [...merged]
    .sort((a, b) => b[1] - a[1] || STUDIO_VRM_GARMENT_SKIN_BONES.indexOf(a[0]) - STUDIO_VRM_GARMENT_SKIN_BONES.indexOf(b[0]))
    .slice(0, 4);
  const total = ordered.reduce((sum, entry) => sum + entry[1], 0);
  if (total <= GEOMETRY_EPSILON) return [{ bone: fallback, weight: 1 }];
  return ordered.map(([bone, weight]) => ({ bone, weight: weight / total }));
}

/** 위팔·허벅지(0)에서 관절(1)을 거쳐 아래팔·종아리 끝(2)으로 갈 때 같은 곡선을 쓴다. */
function jointInfluences(upper: StudioVrmGarmentSkinBone, lower: StudioVrmGarmentSkinBone, along: number) {
  const weight = smoothstep(0.75, 1.25, along);
  return [{ bone: upper, weight: 1 - weight }, { bone: lower, weight }];
}

/**
 * 기존 절차형 파츠의 축 방향 위치를 관절 체인 웨이트로 바꾼다.
 * 파츠 자체는 결정론적으로 유지하면서 팔꿈치·무릎·몸통 경계가 한 본에서 뚝 끊기지 않게 한다.
 */
export function planStudioVrmGarmentSkinInfluences(
  part: GarmentPart,
  vertexLocalY: number,
  availableBones: ReadonlySet<StudioVrmGarmentSkinBone>,
  vertexLocalX = 0,
): StudioVrmGarmentSkinInfluence[] {
  const main = part.bone as StudioVrmGarmentSkinBone;
  const range = part.skinJointRange ?? shapeAxialRange(part.shape);
  // A matching hem trim may be a torus, which has no axial range in the generic joint-chain
  // planner. Treat that trim as the skirt's bottom edge (t=0) so it follows the exact same
  // lower-body drape weights instead of remaining rigidly attached to the hips.
  const along = range ? (vertexLocalY - range[0]) / Math.max(GEOMETRY_EPSILON, range[1] - range[0]) : 0;
  const t = clamp01(along);
  const previous = PREVIOUS_BONE[main];
  const next = NEXT_BONE[main];
  const influences: StudioVrmGarmentSkinInfluence[] = [];

  if (part.skinMode === "shoulder-yoke" && main === "spine") {
    const torsoBone = availableBones.has("chest") ? "chest" : main;
    const arm = part.shoulderBone;
    if (!arm || !availableBones.has(arm)) return [{ bone: torsoBone, weight: 1 }];
    const armWeight = smoothstep(0.08, 0.92, t);
    return normalizeInfluences([
      { bone: torsoBone, weight: 1 - armWeight },
      { bone: arm, weight: armWeight },
    ], torsoBone);
  }

  if (part.skinMode === "lower-body-drape" && main === "hips") {
    const hasLeftLeg = availableBones.has("leftUpperLeg");
    const hasRightLeg = availableBones.has("rightUpperLeg");
    if (!hasLeftLeg && !hasRightLeg) return [{ bone: main, weight: 1 }];

    // 허리는 골반에 고정하고 밑단은 최대 72%까지 허벅지를 따라가게 한다. 좌우 경계는
    // 좁은 중앙 블렌드 구간을 둬 다리를 벌리거나 굽혀도 치마 전체가 한쪽으로 끌리지 않는다.
    const legWeight = 0.72 * (1 - smoothstep(0.42, 0.9, t));
    const leftBias = smoothstep(-0.06, 0.06, vertexLocalX);
    const rawLeft = hasLeftLeg ? leftBias : 0;
    const rawRight = hasRightLeg ? 1 - leftBias : 0;
    const legShareTotal = rawLeft + rawRight;
    influences.push({ bone: main, weight: 1 - legWeight });
    if (rawLeft > 0) {
      influences.push({ bone: "leftUpperLeg", weight: legWeight * rawLeft / legShareTotal });
    }
    if (rawRight > 0) {
      influences.push({ bone: "rightUpperLeg", weight: legWeight * rawRight / legShareTotal });
    }
    return normalizeInfluences(influences, main);
  }

  if (!range) return [{ bone: main, weight: 1 }];

  if (main === "spine") {
    const hipsWeight = previous && availableBones.has(previous)
      ? 1 - smoothstep(0.08, 0.42, t)
      : 0;
    const chestWeight = next && availableBones.has(next)
      ? smoothstep(0.62, 0.94, t)
      : 0;
    influences.push({ bone: main, weight: Math.max(0, 1 - hipsWeight - chestWeight) });
    if (previous) influences.push({ bone: previous, weight: hipsWeight });
    if (next) influences.push({ bone: next, weight: chestWeight });
    return normalizeInfluences(influences, main);
  }

  // 해부학적 축이 있는 옷은 어깨·손목·발목을 넘어 이웃 뼈에 고정하지 않는다.
  if (part.skinJointRange && (main.endsWith("Arm") || main.endsWith("Leg"))) {
    const isUpper = main.includes("Upper");
    const other = isUpper ? next : previous;
    if (!other || !availableBones.has(other)) return [{ bone: main, weight: 1 }];
    return normalizeInfluences(isUpper
      ? jointInfluences(main, other, along)
      : jointInfluences(other, main, 1 + along), main);
  }
  const previousWeight = previous && availableBones.has(previous)
    ? 1 - smoothstep(0.02, 0.28, t)
    : 0;
  const nextWeight = next && availableBones.has(next)
    ? smoothstep(0.68, 0.98, t)
    : 0;
  influences.push({ bone: main, weight: Math.max(0, 1 - previousWeight - nextWeight) });
  if (previous) influences.push({ bone: previous, weight: previousWeight });
  if (next) influences.push({ bone: next, weight: nextWeight });
  return normalizeInfluences(influences, main);
}

function boundedSegments(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(value!)));
}

type GarmentLatheProfile = Extract<GarmentShape, { kind: "lathe" }>["profile"];

/** depth를 선언하지 않은 링은 정원 — 파츠 전체 squash가 그대로 그 높이의 단면을 정한다. */
const LATHE_RING_DEFAULT_DEPTH = 1;

interface EllipticalLatheRing {
  radius: number;
  y: number;
  /** radius × depth. 이 링의 z 반경. */
  zRadius: number;
  depth: number;
  /** 프로파일 접선 — 양 끝은 한쪽 차분, 중간은 중앙 차분. */
  dRadius: number;
  dY: number;
  dZRadius: number;
  centerX: number; centerZ: number; dCenterX: number; dCenterZ: number;
}

function resolveEllipticalLatheRings(profile: GarmentLatheProfile): EllipticalLatheRing[] {
  const last = profile.length - 1;
  // depth는 링에 붙은 값이고 정점은 언제나 링 위에 있으므로, "정점 y에서의 depth 보간"은
  // 그 링의 depth 그 자체다. 생략된 링을 이웃에서 끌어오면 계약(생략 = 정원)이 깨진다.
  const zRadii = profile.map((point) => point.radius * (point.depth ?? LATHE_RING_DEFAULT_DEPTH));
  return profile.map((point, index) => {
    const low = Math.max(0, index - 1);
    const high = Math.min(last, index + 1);
    return {
      radius: point.radius,
      y: point.y,
      zRadius: zRadii[index],
      centerX: point.centerX ?? 0, centerZ: point.centerZ ?? 0,
      dCenterX: (profile[high].centerX ?? 0) - (profile[low].centerX ?? 0),
      dCenterZ: (profile[high].centerZ ?? 0) - (profile[low].centerZ ?? 0),
      depth: point.depth ?? LATHE_RING_DEFAULT_DEPTH,
      dRadius: profile[high].radius - profile[low].radius,
      dY: profile[high].y - profile[low].y,
      dZRadius: zRadii[high] - zRadii[low],
    };
  });
}

/**
 * depth 링이 섞인 프로파일을 타원 단면 표면으로 돌린다.
 *
 * LatheGeometry는 2D 윤곽을 그대로 회전시키므로 단면이 언제나 정원이고, 넓고 얕은 가슴과
 * 좁은 허리를 파츠 하나의 squash로는 같이 표현할 수 없다. 여기서는 링마다 z 반경을
 * radius × depth로 따로 잡는다. 법선은 z를 누른 뒤의 접선에서 다시 구한다 — 정원 법선을
 * 그대로 옮기면 눌린 앞뒤 면이 부풀어 보인다.
 *
 * 정점 순서·UV·인덱스 winding은 LatheGeometry와 같게 두어, depth가 모두 1이면 같은 표면이
 * 나오고 상체 template의 소매 접합(가장 가까운 몸통 정점 탐색)도 그대로 동작한다.
 */
function buildEllipticalLatheGeometry(
  profile: GarmentLatheProfile,
  segments: number,
): THREE.BufferGeometry {
  const rings = resolveEllipticalLatheRings(profile);
  const ringCount = rings.length;
  const lastRing = ringCount - 1;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const normal = new THREE.Vector3();
  // 각도 계산은 LatheGeometry와 같은 식으로 둔다 — depth가 모두 1인 프로파일이 회전체와
  // 비트 단위로 같은 정점을 내야 아이템이 depth를 붙이는 순간 형태가 흔들리지 않는다.
  const inverseSegments = 1 / segments;

  for (let segment = 0; segment <= segments; segment += 1) {
    const u = segment / segments;
    const phi = segment * inverseSegments * (Math.PI * 2);
    const sin = Math.sin(phi);
    const cos = Math.cos(phi);
    for (let index = 0; index < ringCount; index += 1) {
      const ring = rings[index];
      positions.push(ring.centerX + ring.radius * sin, ring.y, ring.centerZ + ring.zRadius * cos);
      uvs.push(u, index / Math.max(1, lastRing));
      // 타원 표면의 법선 = (∂P/∂φ × ∂P/∂ring) / radius. radius로 나눈 형태라 반경 0인 링에서도
      // 살아 있고, depth가 모두 1이면 LatheGeometry의 (dY, -dRadius, 0) 회전 법선과 같아진다.
      normal.set(
        ring.depth * ring.dY * sin,
        -ring.depth * sin * (ring.dRadius * sin + ring.dCenterX) - cos * (ring.dZRadius * cos + ring.dCenterZ),
        ring.dY * cos,
      ).normalize();
      // 접선이 통째로 소멸한 링(중복 정점 등)만 반경 방향으로 되돌린다. 정원의 반경 방향이 아니라
      // **눌린 단면**의 바깥 방향이어야 한다 — (sin, 0, cos)로 되돌리면 이 함수가 없애려던
      // "부푼 원기둥" 음영이 바로 그 링에서 되살아난다.
      if (normal.lengthSq() < 0.5) normal.set(ring.depth * sin, 0, cos).normalize();
      normals.push(normal.x, normal.y, normal.z);
    }
  }

  for (let segment = 0; segment < segments; segment += 1) {
    for (let index = 0; index < lastRing; index += 1) {
      const base = index + segment * ringCount;
      const a = base;
      const b = base + ringCount;
      const c = base + ringCount + 1;
      const d = base + 1;
      indices.push(a, b, d, c, d, b);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

export function buildStudioVrmGarmentGeometry(shape: GarmentShape): THREE.BufferGeometry {
  switch (shape.kind) {
    case "cylinder":
      return new THREE.CylinderGeometry(shape.rTop, shape.rBottom, shape.h, 40, 4, shape.open ?? false);
    case "lathe": {
      const segments = boundedSegments(shape.segments, 40, 40, 256);
      if (shape.detail) return buildGarmentDetail(shape, shape.detail);
      if (shape.tailoring) return buildStudioVrmBlazerGeometry(shape, segments);
      // 어떤 링도 depth를 선언하지 않으면 단면은 정원이라 회전체와 완전히 같다. 이때는 three
      // 구현을 그대로 써야 기존 아이템의 정점·영수증 서명이 한 비트도 움직이지 않는다.
      if (shape.profile.some((point) => point.depth !== undefined || point.centerX || point.centerZ)) {
        return buildEllipticalLatheGeometry(shape.profile, segments);
      }
      return new THREE.LatheGeometry(
        shape.profile.map(({ radius, y }) => new THREE.Vector2(radius, y)),
        segments,
      );
    }
    case "box":
      return new THREE.BoxGeometry(shape.w, shape.h, shape.d, 2, 2, 2);
    case "sphere":
      return new THREE.SphereGeometry(shape.r, 30, 20);
    case "torus":
      return new THREE.TorusGeometry(shape.r, shape.tube, 14, 40, shape.arc ?? Math.PI * 2);
  }
}

function receiptSignature(input: {
  name: string;
  parts: readonly GarmentPart[];
  usedBones: readonly StudioVrmGarmentSkinBone[];
  vertexCount: number;
  triangleCount: number;
  boneCount: number;
  templateKind: StudioVrmSkinnedGarmentTemplateKind;
}): string {
  const parts = input.parts.map((part) => ({
    bone: part.bone,
    skinMode: part.skinMode ?? null,
    shoulderBone: part.shoulderBone ?? null,
    skinJointRange: part.skinJointRange?.map((value) => round(value)) ?? null,
    shape: part.shape,
    offset: part.offset.map((value) => round(value)),
    align: part.align?.map((value) => round(value)) ?? null,
    ...(part.forward ? { forward: part.forward.map((value) => round(value)) } : {}),
    squash: part.squash?.map((value) => round(value)) ?? null,
  }));
  return `vrm-garment-skin1:${fnv1a(JSON.stringify({
    name: input.name,
    parts,
    usedBones: input.usedBones,
    vertexCount: input.vertexCount,
    triangleCount: input.triangleCount,
    boneCount: input.boneCount,
    templateKind: input.templateKind,
  }))}`;
}

function unavailableReceipt(
  input: Pick<StudioVrmSkinnedGarmentBuildInput, "name" | "parts">,
  reason: StudioVrmSkinnedGarmentUnavailableReason,
  missingBones: readonly StudioVrmGarmentSkinBone[] = [],
  stats: ReceiptStats = {},
): StudioVrmSkinnedGarmentReceipt {
  const usedBones = [...(stats.usedBones ?? [])];
  const vertexCount = stats.vertexCount ?? 0;
  const triangleCount = stats.triangleCount ?? 0;
  const boneCount = stats.boneCount ?? 0;
  const templateKind = stats.templateKind ?? null;
  return {
    kind: "studio-vrm-skinned-garment-receipt",
    version: STUDIO_VRM_SKINNED_GARMENT_VERSION,
    mode: "unavailable",
    signature: receiptSignature({
      name: input.name,
      parts: input.parts,
      usedBones,
      vertexCount,
      triangleCount,
      boneCount,
      templateKind,
    }),
    vertexCount,
    triangleCount,
    boneCount,
    blendedVertexCount: stats.blendedVertexCount ?? 0,
    indexed: stats.indexed ?? false,
    templateKind,
    connectedComponentCount: stats.connectedComponentCount ?? 0,
    continuousSleeveCount: stats.continuousSleeveCount ?? 0,
    usedBones,
    missingBones: [...missingBones],
    unavailableReason: reason,
  };
}

function unavailableBuildResult(
  receipt: StudioVrmSkinnedGarmentReceipt,
): StudioVrmSkinnedGarmentBuildResult {
  return { ok: false, status: "unavailable", surface: null, receipt };
}

function isSkeletonBone(node: THREE.Object3D | null): node is THREE.Bone {
  return node instanceof THREE.Bone;
}

function belongsToRoot(node: THREE.Object3D, root: THREE.Object3D): boolean {
  let cursor: THREE.Object3D | null = node;
  while (cursor) {
    if (cursor === root) return true;
    cursor = cursor.parent;
  }
  return false;
}

function matrixIsFiniteAndInvertible(matrix: THREE.Matrix4): boolean {
  return matrix.elements.every(Number.isFinite)
    && Number.isFinite(matrix.determinant())
    && Math.abs(matrix.determinant()) > MATRIX_EPSILON;
}

function valuesAreFinite(values: readonly number[]): boolean {
  return values.every(Number.isFinite);
}

function partValidationReason(part: GarmentPart): "non-finite-geometry" | "invalid-topology" | null {
  if (!valuesAreFinite(part.offset)
    || (part.align && !valuesAreFinite(part.align)) || (part.forward && !valuesAreFinite(part.forward))
    || (part.squash && !valuesAreFinite(part.squash))
    || (part.skinJointRange && !valuesAreFinite(part.skinJointRange))) {
    return "non-finite-geometry";
  }
  if (part.squash?.some((value) => Math.abs(value) <= GEOMETRY_EPSILON)) return "invalid-topology";
  if (part.skinJointRange && part.skinJointRange[1] - part.skinJointRange[0] <= GEOMETRY_EPSILON) return "invalid-topology";

  switch (part.shape.kind) {
    case "cylinder":
      if (![part.shape.rTop, part.shape.rBottom, part.shape.h].every(Number.isFinite)) return "non-finite-geometry";
      if (part.shape.h <= GEOMETRY_EPSILON
        || part.shape.rTop < 0
        || part.shape.rBottom < 0
        || Math.max(part.shape.rTop, part.shape.rBottom) <= GEOMETRY_EPSILON) return "invalid-topology";
      return null;
    case "lathe": {
      if (part.shape.segments !== undefined && !Number.isFinite(part.shape.segments)) return "non-finite-geometry";
      if (part.shape.profile.some((point) => !Number.isFinite(point.radius)
        || !Number.isFinite(point.y)
        || (point.depth !== undefined && !Number.isFinite(point.depth)
          || !Number.isFinite(point.centerX ?? 0) || !Number.isFinite(point.centerZ ?? 0)))) {
        return "non-finite-geometry";
      }
      // 음수 depth는 단면을 뒤집어 winding이 반대인 면을 만든다 — 음수 radius와 같게 막는다.
      if (part.shape.profile.length < 2
        || part.shape.profile.some((point) => point.radius < 0 || (point.depth !== undefined && point.depth < 0))
        || Math.max(...part.shape.profile.map((point) => point.radius)) <= GEOMETRY_EPSILON
        || !shapeAxialRange(part.shape)) return "invalid-topology";
      return null;
    }
    case "box":
      if (![part.shape.w, part.shape.h, part.shape.d].every(Number.isFinite)) return "non-finite-geometry";
      return Math.min(part.shape.w, part.shape.h, part.shape.d) > GEOMETRY_EPSILON ? null : "invalid-topology";
    case "sphere":
      if (!Number.isFinite(part.shape.r)) return "non-finite-geometry";
      return part.shape.r > GEOMETRY_EPSILON ? null : "invalid-topology";
    case "torus":
      if (![part.shape.r, part.shape.tube, part.shape.arc ?? Math.PI * 2].every(Number.isFinite)) {
        return "non-finite-geometry";
      }
      return part.shape.r > GEOMETRY_EPSILON
        && part.shape.tube > GEOMETRY_EPSILON
        && (part.shape.arc ?? Math.PI * 2) > GEOMETRY_EPSILON
        ? null
        : "invalid-topology";
  }
}

function createAssembly(): GeometryAssembly {
  return {
    positions: [],
    normals: [],
    uvs: [],
    skinIndices: [],
    skinWeights: [],
    indices: [],
    groups: [],
    blendedVertexCount: 0,
  };
}

type RingInfluence = StudioVrmGarmentSkinInfluence | { physicalIndex: number; weight: number };

function appendSkinInfluences(
  assembly: GeometryAssembly,
  influences: readonly RingInfluence[],
  fallbackBone: StudioVrmGarmentSkinBone,
  boneIndices: ReadonlyMap<StudioVrmGarmentSkinBone, number>,
): void {
  const fallbackIndex = boneIndices.get(fallbackBone);
  if (fallbackIndex === undefined) throw new Error(`Missing physical bone index for ${fallbackBone}`);
  const merged = new Map<number, number>();
  for (const influence of influences) {
    const physicalIndex = "physicalIndex" in influence ? influence.physicalIndex : boneIndices.get(influence.bone) ?? fallbackIndex;
    if (!Number.isFinite(influence.weight) || influence.weight <= 1e-8) continue;
    merged.set(physicalIndex, (merged.get(physicalIndex) ?? 0) + influence.weight);
  }
  const ordered = [...merged]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 4);
  const total = ordered.reduce((sum, entry) => sum + entry[1], 0);
  const normalized = total > GEOMETRY_EPSILON
    ? ordered.map(([index, weight]) => [index, weight / total] as const)
    : [[fallbackIndex, 1] as const];

  if (normalized.length > 1) assembly.blendedVertexCount += 1;
  for (let slot = 0; slot < 4; slot += 1) {
    assembly.skinIndices.push(normalized[slot]?.[0] ?? 0);
    assembly.skinWeights.push(normalized[slot]?.[1] ?? 0);
  }
}

function partRootTransform(
  part: GarmentPart,
  bone: THREE.Bone,
  rootInverse: THREE.Matrix4,
): THREE.Matrix4 {
  return new THREE.Matrix4()
    .multiplyMatrices(rootInverse, bone.matrixWorld)
    .multiply(studioVrmGarmentPartMatrix(part));
}

function appendGenericPart(
  assembly: GeometryAssembly,
  part: GarmentPart,
  materialIndex: number,
  boneNodes: ReadonlyMap<StudioVrmGarmentSkinBone, THREE.Bone>,
  boneIndices: ReadonlyMap<StudioVrmGarmentSkinBone, number>,
  availableBones: ReadonlySet<StudioVrmGarmentSkinBone>,
  rootInverse: THREE.Matrix4,
): VertexRange | null {
  const mainBone = part.bone as StudioVrmGarmentSkinBone;
  const boneNode = boneNodes.get(mainBone);
  if (!boneNode) return null;
  const sourceGeometry = buildStudioVrmGarmentGeometry(part.shape);
  try {
    // Preserve analytic seam normals; UV duplicates are not separate cloth surfaces.
    if (!sourceGeometry.hasAttribute("normal")) sourceGeometry.computeVertexNormals();
    const sourcePosition = sourceGeometry.getAttribute("position");
    const sourceNormal = sourceGeometry.getAttribute("normal");
    const sourceUv = sourceGeometry.getAttribute("uv");
    if (!sourcePosition || !sourceNormal || sourcePosition.itemSize !== 3 || sourceNormal.itemSize !== 3) return null;

    const transform = partRootTransform(part, boneNode, rootInverse);
    if (!matrixIsFiniteAndInvertible(transform)) return null;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(transform);
    if (!normalMatrix.elements.every(Number.isFinite)) return null;

    const vertexStart = assembly.positions.length / 3;
    const transformedPosition = new THREE.Vector3();
    const transformedNormal = new THREE.Vector3();
    for (let localIndex = 0; localIndex < sourcePosition.count; localIndex += 1) {
      transformedPosition.fromBufferAttribute(sourcePosition, localIndex).applyMatrix4(transform);
      transformedNormal.fromBufferAttribute(sourceNormal, localIndex).applyMatrix3(normalMatrix).normalize();
      assembly.positions.push(transformedPosition.x, transformedPosition.y, transformedPosition.z);
      assembly.normals.push(transformedNormal.x, transformedNormal.y, transformedNormal.z);
      assembly.uvs.push(sourceUv?.getX(localIndex) ?? 0, sourceUv?.getY(localIndex) ?? 0);
      appendSkinInfluences(
        assembly,
        planStudioVrmGarmentSkinInfluences(
          part,
          sourcePosition.getY(localIndex),
          availableBones,
          sourcePosition.getX(localIndex),
        ),
        mainBone,
        boneIndices,
      );
    }

    const indexStart = assembly.indices.length;
    if (sourceGeometry.index) {
      for (let index = 0; index < sourceGeometry.index.count; index += 1) {
        assembly.indices.push(vertexStart + sourceGeometry.index.getX(index));
      }
    } else {
      if (sourcePosition.count % 3 !== 0) return null;
      for (let index = 0; index < sourcePosition.count; index += 1) {
        assembly.indices.push(vertexStart + index);
      }
    }
    assembly.groups.push({
      start: indexStart,
      count: assembly.indices.length - indexStart,
      materialIndex,
    });
    return { start: vertexStart, count: sourcePosition.count };
  } finally {
    sourceGeometry.dispose();
  }
}

function requestedUpperBodyTemplate(name: string): "shirt" | "blazer" | null {
  const tokens = name.split(":");
  if (tokens.length !== 3 || tokens[0] !== "wardrobe") return null;
  const itemId = tokens[2];
  return itemId === "shirt" || itemId === "blazer" ? itemId : null;
}

function findUpperBodyTemplateParts(parts: readonly GarmentPart[]): UpperBodyTemplateParts | null {
  const find = (bone: WardrobeBone, shape?: GarmentShape["kind"]) => parts.findIndex(
    (part) => part.bone === bone && (!shape || part.shape.kind === shape),
  );
  const template = {
    torso: parts.findIndex((part) => part.bone === "spine" && (part.shape.kind === "lathe" || part.shape.kind === "cylinder")),
    leftUpper: find("leftUpperArm", "cylinder"),
    leftLower: find("leftLowerArm", "cylinder"),
    rightUpper: find("rightUpperArm", "cylinder"),
    rightLower: find("rightLowerArm", "cylinder"),
  };
  return Object.values(template).every((index) => index >= 0) ? template : null;
}

function radialScale(part: GarmentPart, transform?: THREE.Matrix4): number {
  if (transform) {
    const { x, z } = new THREE.Vector3().setFromMatrixScale(transform);
    return (x + z) / 2;
  }
  if (!part.squash) return 1;
  return (Math.abs(part.squash[0]) + Math.abs(part.squash[2])) / 2;
}

function initialRingNormal(tangent: THREE.Vector3): THREE.Vector3 {
  const candidates = [
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(1, 0, 0),
  ].sort((a, b) => Math.abs(a.dot(tangent)) - Math.abs(b.dot(tangent)));
  return candidates[0]!
    .addScaledVector(tangent, -candidates[0]!.dot(tangent))
    .normalize();
}

/** 관절에 닿는 개방형 원통만 잇는다. 반팔·반바지나 떨어진 장식은 그대로 둔다. */
function jointEnd(part: GarmentPart, upper: boolean): boolean {
  const range = part.skinJointRange;
  if (!range || part.shape.kind !== "cylinder" || !part.shape.open || part.squash) return false;
  const gap = upper ? part.shape.h / 2 - range[1] : -part.shape.h / 2 - range[0];
  return Math.abs(gap) <= (range[1] - range[0]) * 0.05;
}

function appendContinuousLimb(
  assembly: GeometryAssembly,
  torso: VertexRange | null,
  parts: readonly GarmentPart[],
  upperMaterialIndex: number,
  lowerMaterialIndex: number,
  boneNodes: ReadonlyMap<StudioVrmGarmentSkinBone, THREE.Bone>,
  boneIndices: ReadonlyMap<StudioVrmGarmentSkinBone, number>,
  rootInverse: THREE.Matrix4,
  elbowRoll?: number,
): SleeveTopologyRange | null {
  const upperPart = parts[upperMaterialIndex];
  const lowerPart = parts[lowerMaterialIndex];
  if (upperPart?.shape.kind !== "cylinder" || lowerPart?.shape.kind !== "cylinder") return null;
  const upperBoneName = upperPart.bone;
  const lowerBoneName = lowerPart.bone;
  const upperBone = boneNodes.get(upperBoneName);
  const lowerBone = boneNodes.get(lowerBoneName);
  if (!upperBone || !lowerBone) return null;
  const upperTransform = partRootTransform(upperPart, upperBone, rootInverse);
  const lowerTransform = partRootTransform(lowerPart, lowerBone, rootInverse);
  if (!matrixIsFiniteAndInvertible(upperTransform) || !matrixIsFiniteAndInvertible(lowerTransform)) return null;

  const upperHalf = upperPart.shape.h / 2;
  const lowerHalf = lowerPart.shape.h / 2;
  const shoulder = new THREE.Vector3(0, -upperHalf, 0).applyMatrix4(upperTransform);
  const upperEnd = new THREE.Vector3(0, upperHalf, 0).applyMatrix4(upperTransform);
  const lowerStart = new THREE.Vector3(0, -lowerHalf, 0).applyMatrix4(lowerTransform);
  // 몸판과 연결된 셔츠도 별도 겉옷과 같은 팔 관절에 소매 단면을 맞춘다.
  const fitted = !torso || upperPart.skinMode === "set-in-sleeve";
  const elbow = !fitted ? upperEnd.add(lowerStart).multiplyScalar(0.5)
    : lowerBone.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse);
  const wrist = new THREE.Vector3(0, lowerHalf, 0).applyMatrix4(lowerTransform);
  if (![shoulder, elbow, wrist].every((point) => valuesAreFinite(point.toArray()))) return null;
  if (shoulder.distanceToSquared(elbow) <= GEOMETRY_EPSILON
    || elbow.distanceToSquared(wrist) <= GEOMETRY_EPSILON) return null;

  const upperRadialScale = radialScale(upperPart, fitted ? upperTransform : undefined);
  const lowerRadialScale = radialScale(lowerPart, fitted ? lowerTransform : undefined);
  const radii = [
    upperPart.shape.rBottom * upperRadialScale,
    (upperPart.shape.rTop * upperRadialScale + lowerPart.shape.rBottom * lowerRadialScale) / 2,
    lowerPart.shape.rTop * lowerRadialScale,
  ];
  if (!radii.every((radius) => Number.isFinite(radius) && radius > GEOMETRY_EPSILON)) return null;

  const upperRange = upperPart.skinJointRange;
  const lowerRange = lowerPart.skinJointRange;
  const start = fitted && upperRange ? (-upperHalf - upperRange[0]) / (upperRange[1] - upperRange[0]) : 0;
  const end = fitted && lowerRange ? (lowerHalf - lowerRange[0]) / (lowerRange[1] - lowerRange[0]) : 1;
  const centers: THREE.Vector3[] = [];
  const ringRadii: number[] = [];
  const ringInfluences: RingInfluence[][] = [];
  // 두 옷감이 같은 관절 링과 법선을 공유한다. 별도 소매·바지는 관절 근처에서만 단면을 맞춘다.
  for (let step = 0; step <= UPPER_SLEEVE_AXIAL_STEPS; step += 1) {
    const t = step / UPPER_SLEEVE_AXIAL_STEPS;
    centers.push(shoulder.clone().lerp(elbow, t));
    const cut = THREE.MathUtils.lerp(radii[0]!, upperPart.shape.rTop * upperRadialScale, t);
    ringRadii.push(THREE.MathUtils.lerp(fitted ? cut : radii[0]!, radii[1]!, fitted ? smoothstep(0.6, 1, t) : t));
    ringInfluences.push(jointInfluences(upperBoneName, lowerBoneName, THREE.MathUtils.lerp(start, 1, t)));
  }
  const opposite = upperPart.skinMode === "set-in-sleeve"
    && boneNodes.get(upperBoneName === "leftUpperArm" ? "rightUpperArm" : "leftUpperArm");
  let capRings = 0;
  if (opposite) {
    const joint = upperBone.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse);
    const other = opposite.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse);
    const chest = boneIndices.has("chest") ? "chest" : "spine";
    shapeStudioVrmBlazerSleeveCap(centers, ringRadii, joint, other, elbow).forEach((weight, index) => {
      if (!weight) return;
      capRings = index + 1;
      ringInfluences[index] = [{ bone: upperBoneName, weight: 1 - weight }, { bone: chest, weight }];
    });
  }
  for (let step = 1; step <= UPPER_SLEEVE_AXIAL_STEPS; step += 1) {
    const t = step / UPPER_SLEEVE_AXIAL_STEPS;
    centers.push(elbow.clone().lerp(wrist, t));
    const cut = THREE.MathUtils.lerp(lowerPart.shape.rBottom * lowerRadialScale, radii[2]!, t);
    ringRadii.push(THREE.MathUtils.lerp(radii[1]!, fitted ? cut : radii[2]!, fitted ? smoothstep(0, 0.4, t) : t));
    ringInfluences.push(jointInfluences(upperBoneName, lowerBoneName, 1 + end * t));
  }
  // 팔꿈치 한 단면만 받치면 끝이 뾰족해진다. 실제로 굽는 앞뒤 한 단면까지 이어 준다.
  if (elbowRoll !== undefined) for (const step of [-1, 0, 1]) {
    const ring = ringInfluences[UPPER_SLEEVE_AXIAL_STEPS + step];
    if (!ring) continue;
    const weight = step === 0 ? 0.64 : 0.48;
    for (const influence of ring) influence.weight *= 1 - weight;
    ring.push({ physicalIndex: elbowRoll, weight });
  }

  return appendLimbRings(assembly, boneIndices, {
    centers, ringRadii, ringInfluences, capRings, upperBoneName, upperMaterialIndex, lowerMaterialIndex, torso, shoulder,
  });
}

/** 반팔은 위팔 기장만큼만 재단한다. 소매산의 중심선과 가슴에 붙는 비율은 긴 소매와 같다. */
function appendShortSleeve(
  assembly: GeometryAssembly, part: GarmentPart, upperMaterialIndex: number,
  bones: ReadonlyMap<StudioVrmGarmentSkinBone, THREE.Bone>,
  boneIndices: ReadonlyMap<StudioVrmGarmentSkinBone, number>, rootInverse: THREE.Matrix4,
): SleeveTopologyRange | null {
  const upperBoneName = part.bone;
  const range = part.skinJointRange;
  const arm = bones.get(upperBoneName);
  const other = bones.get(upperBoneName === "leftUpperArm" ? "rightUpperArm" : "leftUpperArm");
  if (!arm || !other || !range || part.shape.kind !== "cylinder") return null;
  const transform = partRootTransform(part, arm, rootInverse);
  if (!matrixIsFiniteAndInvertible(transform)) return null;
  const joint = arm.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse);
  const opposite = other.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse);
  const elbow = new THREE.Vector3(0, range[1], 0).applyMatrix4(transform);
  const scale = radialScale(part, transform);
  const reach = (part.shape.h / 2 - range[0]) / (range[1] - range[0]);
  if (!(reach > 0 && reach < 1)) return null;
  // 긴팔과 어깨 단면을 정확히 공유하고 마지막 링만 반팔 기장에 놓는다.
  const { rBottom, rTop } = part.shape;
  const distances: number[] = [];
  for (let i = 0; i / UPPER_SLEEVE_AXIAL_STEPS < reach - 1e-5; i++) distances.push(i / UPPER_SLEEVE_AXIAL_STEPS);
  distances.push(reach);
  const centers = distances.map(() => new THREE.Vector3());
  const ringRadii = distances.map(t => scale * THREE.MathUtils.lerp(rBottom, rTop, t / reach));
  const chest = bones.has("chest") ? "chest" : "spine";
  const weights = shapeStudioVrmBlazerSleeveCap(centers, ringRadii, joint, opposite, elbow, distances);
  const ringInfluences = weights.map((weight): StudioVrmGarmentSkinInfluence[] =>
    weight > 0 ? [{ bone: upperBoneName, weight: 1 - weight }, { bone: chest, weight }]
      : [{ bone: upperBoneName, weight: 1 }]);
  return appendLimbRings(assembly, boneIndices, {
    centers, ringRadii, ringInfluences, capRings: weights.filter(w => w > 0).length,
    upperBoneName, upperMaterialIndex, torso: null, shoulder: joint,
  });
}

function appendLimbRings(
  assembly: GeometryAssembly, boneIndices: ReadonlyMap<StudioVrmGarmentSkinBone, number>,
  { centers, ringRadii, ringInfluences, capRings, upperBoneName, upperMaterialIndex, lowerMaterialIndex, torso, shoulder }: {
    centers: THREE.Vector3[]; ringRadii: number[]; ringInfluences: RingInfluence[][];
    upperBoneName: StudioVrmGarmentSkinBone; upperMaterialIndex: number; lowerMaterialIndex?: number;
    capRings: number; torso: VertexRange | null; shoulder: THREE.Vector3;
  },
): SleeveTopologyRange | null {
  const tangents = centers.map((center, index) => {
    const previous = centers[Math.max(0, index - 1)]!;
    const next = centers[Math.min(centers.length - 1, index + 1)]!;
    const tangent = next.clone().sub(previous);
    if (tangent.lengthSq() <= GEOMETRY_EPSILON) {
      return index > 0 ? center.clone().sub(previous).normalize() : next.clone().sub(center).normalize();
    }
    return tangent.normalize();
  });
  if (tangents.some((tangent) => !valuesAreFinite(tangent.toArray()) || tangent.lengthSq() <= GEOMETRY_EPSILON)) {
    return null;
  }

  const cumulativeDistances = [0];
  for (let index = 1; index < centers.length; index += 1) {
    cumulativeDistances.push(cumulativeDistances[index - 1]! + centers[index]!.distanceTo(centers[index - 1]!));
  }
  const totalDistance = cumulativeDistances.at(-1)!;
  if (!Number.isFinite(totalDistance) || totalDistance <= GEOMETRY_EPSILON) return null;

  const vertexStart = assembly.positions.length / 3;
  let frameNormal = initialRingNormal(tangents[0]!);
  let previousTangent = tangents[0]!.clone();
  const transported = new THREE.Quaternion();
  for (let ring = 0; ring < centers.length; ring += 1) {
    const tangent = tangents[ring]!;
    if (ring > 0) {
      transported.setFromUnitVectors(previousTangent, tangent);
      frameNormal.applyQuaternion(transported);
      frameNormal.addScaledVector(tangent, -frameNormal.dot(tangent));
      if (frameNormal.lengthSq() <= GEOMETRY_EPSILON) frameNormal = initialRingNormal(tangent);
      else frameNormal.normalize();
      previousTangent = tangent.clone();
    }
    const binormal = new THREE.Vector3().crossVectors(tangent, frameNormal).normalize();
    for (let radial = 0; radial <= UPPER_SLEEVE_RADIAL_SEGMENTS; radial += 1) {
      const u = radial / UPPER_SLEEVE_RADIAL_SEGMENTS;
      const angle = u * Math.PI * 2;
      const normal = frameNormal.clone().multiplyScalar(Math.cos(angle))
        .addScaledVector(binormal, Math.sin(angle))
        .normalize();
      // 어깨 높이는 그대로 두고 가슴과 팔이 섞이는 단면의 앞뒤 여유만 늘린다.
      const depth = capRings > 1 && ring === 1 ? 1 + 0.16 * normal.z ** 2 : 1;
      const position = centers[ring]!.clone().addScaledVector(normal, ringRadii[ring]! * depth);
      assembly.positions.push(position.x, position.y, position.z);
      assembly.normals.push(normal.x, normal.y, normal.z);
      assembly.uvs.push(u, cumulativeDistances[ring]! / totalDistance);
      appendSkinInfluences(assembly, ringInfluences[ring]!, upperBoneName, boneIndices);
    }
  }

  const ringStride = UPPER_SLEEVE_RADIAL_SEGMENTS + 1;
  if (capRings) alignStudioVrmSleeveCapNormals(assembly, vertexStart, ringStride, capRings);
  const anchor = torso ? nearestStudioVrmSleeveAnchor(assembly.positions, torso, shoulder) : vertexStart;
  let groupStart = assembly.indices.length;
  if (torso) {
    for (let radial = 0; radial < UPPER_SLEEVE_RADIAL_SEGMENTS; radial += 1) {
      assembly.indices.push(anchor, vertexStart + radial + 1, vertexStart + radial);
    }
  }
  // 관절의 정점 인덱스는 양쪽 재질이 함께 쓴다. 색과 무늬를 바꿔도 틈이 생기지 않는다.
  for (const materialIndex of [upperMaterialIndex, lowerMaterialIndex]) {
    if (materialIndex === undefined) continue;
    const from = materialIndex === upperMaterialIndex ? 0 : UPPER_SLEEVE_AXIAL_STEPS;
    for (let ring = from; ring < Math.min(centers.length - 1, from + UPPER_SLEEVE_AXIAL_STEPS); ring += 1) {
      const current = vertexStart + ring * ringStride;
      const next = current + ringStride;
      for (let radial = 0; radial < UPPER_SLEEVE_RADIAL_SEGMENTS; radial += 1) {
        assembly.indices.push(
          current + radial, next + radial + 1, next + radial,
          current + radial, current + radial + 1, next + radial + 1,
        );
      }
    }
    assembly.groups.push({ start: groupStart, count: assembly.indices.length - groupStart, materialIndex });
    groupStart = assembly.indices.length;
  }

  return { start: vertexStart, count: centers.length * ringStride, anchor };
}

function validateAssembly(
  assembly: GeometryAssembly,
  boneCount: number,
): "non-finite-geometry" | "invalid-topology" | "invalid-skin-weights" | null {
  const vertexCount = assembly.positions.length / 3;
  if (!Number.isInteger(vertexCount)
    || vertexCount <= 0
    || assembly.normals.length !== vertexCount * 3
    || assembly.uvs.length !== vertexCount * 2
    || assembly.skinIndices.length !== vertexCount * 4
    || assembly.skinWeights.length !== vertexCount * 4) return "invalid-topology";
  if (assembly.indices.length === 0 || assembly.indices.length % 3 !== 0) return "invalid-topology";
  if (!valuesAreFinite(assembly.positions)
    || !valuesAreFinite(assembly.normals)
    || !valuesAreFinite(assembly.uvs)) return "non-finite-geometry";
  if (assembly.indices.some((index) => !Number.isInteger(index) || index < 0 || index >= vertexCount)) {
    return "invalid-topology";
  }
  if (assembly.groups.some((group) => !Number.isInteger(group.start)
    || !Number.isInteger(group.count)
    || group.start < 0
    || group.count <= 0
    || group.count % 3 !== 0
    || group.start + group.count > assembly.indices.length)) return "invalid-topology";

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    let total = 0;
    for (let slot = 0; slot < 4; slot += 1) {
      const offset = vertex * 4 + slot;
      const index = assembly.skinIndices[offset]!;
      const weight = assembly.skinWeights[offset]!;
      if (!Number.isInteger(index) || index < 0 || index >= boneCount
        || !Number.isFinite(weight) || weight < 0 || weight > 1 + 1e-6) return "invalid-skin-weights";
      total += weight;
    }
    if (Math.abs(total - 1) > 1e-6) return "invalid-skin-weights";
  }
  return null;
}

function normalizedBudget(value: number | undefined, hardLimit: number): number {
  if (!Number.isFinite(value) || value === undefined) return hardLimit;
  return Math.min(hardLimit, Math.max(1, Math.trunc(value)));
}

function validateBindPose(mesh: THREE.SkinnedMesh): boolean {
  const position = mesh.geometry.getAttribute("position");
  const source = new THREE.Vector3();
  const deformed = new THREE.Vector3();
  mesh.skeleton.update();
  for (let index = 0; index < position.count; index += 1) {
    source.fromBufferAttribute(position, index);
    deformed.copy(source);
    mesh.applyBoneTransform(index, deformed);
    if (!valuesAreFinite(deformed.toArray())) return false;
    const tolerance = 2e-4 * (1 + source.length());
    if (deformed.distanceTo(source) > tolerance) return false;
  }
  return true;
}

/**
 * 절차형 파츠를 VRM raw skeleton의 단일 indexed SkinnedMesh로 변환한다.
 * 셔츠와 블레이저는 몸통 표면에 양 소매를 인덱스로 직접 연결하고, 나머지 아이템은
 * 각 파츠의 indexed surface를 한 draw object로 병합한다. 현재 포즈의 raw Bone world
 * matrix로 inverse bind를 만들기 때문에 장착 순간에는 정점이 정확히 제자리에 남는다.
 */
export function buildStudioVrmSkinnedGarment(
  input: StudioVrmSkinnedGarmentBuildInput,
): StudioVrmSkinnedGarmentBuildResult {
  if (input.parts.length === 0) {
    const receipt = unavailableReceipt(input, "empty");
    return unavailableBuildResult(receipt);
  }
  if (input.materials.length !== input.parts.length) {
    const receipt = unavailableReceipt(input, "material-mismatch");
    return unavailableBuildResult(receipt);
  }
  for (const part of input.parts) {
    const reason = partValidationReason(part);
    if (reason) {
      const receipt = unavailableReceipt(input, reason);
      return unavailableBuildResult(receipt);
    }
  }

  const upperBodyItem = requestedUpperBodyTemplate(input.name);
  const upperTemplateParts = upperBodyItem ? findUpperBodyTemplateParts(input.parts) : null;
  if (upperBodyItem && !upperTemplateParts) {
    const receipt = unavailableReceipt(input, "upper-template-incomplete");
    return unavailableBuildResult(receipt);
  }

  input.root.updateMatrixWorld(true);
  if (!matrixIsFiniteAndInvertible(input.root.matrixWorld)) {
    const receipt = unavailableReceipt(input, "invalid-root-transform");
    return unavailableBuildResult(receipt);
  }

  const requiredBones = [...new Set(input.parts.flatMap((part) => (
    part.shoulderBone ? [part.bone, part.shoulderBone] : [part.bone]
  )))] as StudioVrmGarmentSkinBone[];
  const requiredNodes = new Map(requiredBones.map((bone) => [bone, input.resolveBone(bone)]));
  const missingBones = requiredBones.filter((bone) => !requiredNodes.get(bone));
  if (missingBones.length > 0) {
    const receipt = unavailableReceipt(input, "missing-required-bone", missingBones);
    return unavailableBuildResult(receipt);
  }
  const invalidBones = requiredBones.filter((bone) => {
    const node = requiredNodes.get(bone) ?? null;
    return !isSkeletonBone(node) || !belongsToRoot(node, input.root);
  });
  if (invalidBones.length > 0) {
    const receipt = unavailableReceipt(input, "invalid-bone-node", invalidBones);
    return unavailableBuildResult(receipt);
  }

  const candidateBones = new Set<StudioVrmGarmentSkinBone>(requiredBones);
  if (input.parts.some((part) => part.skinMode === "lower-body-drape")) {
    candidateBones.add("leftUpperLeg");
    candidateBones.add("rightUpperLeg");
  }
  for (const bone of requiredBones) {
    const previous = PREVIOUS_BONE[bone];
    const next = NEXT_BONE[bone];
    if (previous) candidateBones.add(previous);
    if (next) candidateBones.add(next);
  }
  const boneNodes = new Map<StudioVrmGarmentSkinBone, THREE.Bone>();
  for (const bone of STUDIO_VRM_GARMENT_SKIN_BONES) {
    if (!candidateBones.has(bone)) continue;
    const node = requiredNodes.get(bone) ?? input.resolveBone(bone);
    if (isSkeletonBone(node) && belongsToRoot(node, input.root)) boneNodes.set(bone, node);
  }
  const usedBones = [...boneNodes.keys()];
  const uniqueBones: THREE.Bone[] = [];
  const physicalBoneIndices = new Map<THREE.Bone, number>();
  const boneIndices = new Map<StudioVrmGarmentSkinBone, number>();
  const indexOfBone = (bone: THREE.Bone) => {
    const existing = physicalBoneIndices.get(bone);
    if (existing !== undefined) return existing;
    const index = uniqueBones.push(bone) - 1;
    physicalBoneIndices.set(bone, index);
    return index;
  };
  for (const [name, bone] of boneNodes) boneIndices.set(name, indexOfBone(bone));
  const availableBones = new Set(usedBones);
  for (const bone of uniqueBones) bone.updateWorldMatrix(true, false);
  if (uniqueBones.some((bone) => !matrixIsFiniteAndInvertible(bone.matrixWorld))) {
    const receipt = unavailableReceipt(input, "invalid-bone-transform", [], {
      boneCount: uniqueBones.length,
      usedBones,
    });
    return unavailableBuildResult(receipt);
  }

  const rootInverse = input.root.matrixWorld.clone().invert();
  const assembly = createAssembly();
  let upperTopology: UpperBodyTopologyMetadata | null = null;
  let continuousSleeveCount = 0;
  try {
    const limb = (upper: number, lower: number, torso: VertexRange | null) => {
      const sleeve = input.parts[upper], forearm = input.parts[lower];
      const roll = sleeve?.skinMode === "set-in-sleeve" && forearm
        ? findStudioVrmSleeveElbow(input.root, boneNodes.get(sleeve.bone), boneNodes.get(forearm.bone)) : undefined;
      roll?.updateWorldMatrix(true, false);
      const elbow = roll && matrixIsFiniteAndInvertible(roll.matrixWorld) ? indexOfBone(roll) : undefined;
      return appendContinuousLimb(assembly, torso, input.parts, upper, lower, boneNodes, boneIndices, rootInverse, elbow);
    };
    const generic = (index: number) => appendGenericPart(
      assembly, input.parts[index]!, index, boneNodes, boneIndices, availableBones, rootInverse,
    );
    if (upperTemplateParts) {
      const { leftUpper, leftLower, rightUpper, rightLower } = upperTemplateParts;
      const consumed = new Set([leftUpper, leftLower, rightUpper, rightLower]);
      let torso: VertexRange | null = null;
      for (let index = 0; index < input.parts.length; index += 1) {
        if (consumed.has(index)) continue;
        const range = generic(index);
        if (!range) throw new Error("invalid-topology");
        if (index === upperTemplateParts.torso) torso = range;
      }
      if (!torso) throw new Error("invalid-topology");
      const leftSleeve = limb(leftUpper, leftLower, torso);
      const rightSleeve = limb(rightUpper, rightLower, torso);
      if (!leftSleeve || !rightSleeve) throw new Error("invalid-topology");
      upperTopology = { version: 1, torso, leftSleeve, rightSleeve };
      continuousSleeveCount = 2;
    } else {
      // 좌우·팔·다리별로 팔꿈치나 무릎까지 오는 한 쌍만 연결한다. 재단 목록 순서와 무관하다.
      const consumed = new Set<number>();
      const pairs = new Map<number, number>();
      input.parts.forEach((part, index) => {
        const next = NEXT_BONE[part.bone];
        if (!next?.includes("Lower") || !jointEnd(part, true)) return;
        const lower = input.parts.findIndex((other, i) =>
          !consumed.has(i) && other.bone === next && jointEnd(other, false));
        if (lower < 0) return;
        pairs.set(index, lower);
        if (next.endsWith("Arm")) continuousSleeveCount += 1;
        consumed.add(lower);
      });
      for (let index = 0; index < input.parts.length; index += 1) {
        if (consumed.has(index)) continue;
        const lower = pairs.get(index);
        const part = input.parts[index]!;
        const short = part.skinMode === "set-in-sleeve" && !jointEnd(part, true) && boneNodes.has("spine")
          && boneNodes.has("leftUpperArm") && boneNodes.has("rightUpperArm");
        const range = lower !== undefined ? limb(index, lower, null)
          : short ? appendShortSleeve(assembly, part, index, boneNodes, boneIndices, rootInverse) : generic(index);
        if (!range) throw new Error("invalid-topology");
      }
    }
  } catch {
    const receipt = unavailableReceipt(input, "invalid-topology", [], {
      boneCount: uniqueBones.length,
      usedBones,
    });
    return unavailableBuildResult(receipt);
  }

  const vertexCount = assembly.positions.length / 3;
  const triangleCount = assembly.indices.length / 3;
  const templateKind: Exclude<StudioVrmSkinnedGarmentTemplateKind, null> = upperTopology
    ? "upper-body-v1"
    : "merged-parts-v1";
  const receiptStats: ReceiptStats = {
    vertexCount,
    triangleCount,
    boneCount: uniqueBones.length,
    blendedVertexCount: assembly.blendedVertexCount,
    indexed: true,
    templateKind,
    continuousSleeveCount,
    usedBones,
  };

  const vertexBudget = normalizedBudget(input.vertexBudget, STUDIO_VRM_SKINNED_GARMENT_VERTEX_BUDGET);
  if (vertexCount > vertexBudget) {
    const receipt = unavailableReceipt(input, "vertex-budget", [], receiptStats);
    return unavailableBuildResult(receipt);
  }
  const triangleBudget = normalizedBudget(input.triangleBudget, STUDIO_VRM_SKINNED_GARMENT_TRIANGLE_BUDGET);
  if (triangleCount > triangleBudget) {
    const receipt = unavailableReceipt(input, "triangle-budget", [], receiptStats);
    return unavailableBuildResult(receipt);
  }

  const assemblyFailure = validateAssembly(assembly, uniqueBones.length);
  if (assemblyFailure) {
    const receipt = unavailableReceipt(input, assemblyFailure, [], receiptStats);
    return unavailableBuildResult(receipt);
  }
  const { componentCount, connected } = inspectGarmentTopology(vertexCount, assembly.indices, upperTopology);
  receiptStats.connectedComponentCount = componentCount;
  if (!connected) {
    const receipt = unavailableReceipt(input, "upper-template-disconnected", [], receiptStats);
    return unavailableBuildResult(receipt);
  }

  const positions = new Float32Array(assembly.positions);
  const normals = new Float32Array(assembly.normals);
  const uvs = new Float32Array(assembly.uvs);
  const skinIndices = new Uint16Array(assembly.skinIndices);
  const skinWeights = new Float32Array(assembly.skinWeights);
  if (![positions, normals, uvs, skinWeights].every((array) => Array.from(array).every(Number.isFinite))) {
    const receipt = unavailableReceipt(input, "non-finite-geometry", [], receiptStats);
    return unavailableBuildResult(receipt);
  }
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const total = skinWeights[vertex * 4]!
      + skinWeights[vertex * 4 + 1]!
      + skinWeights[vertex * 4 + 2]!
      + skinWeights[vertex * 4 + 3]!;
    if (Math.abs(total - 1) > 2e-6) {
      const receipt = unavailableReceipt(input, "invalid-skin-weights", [], receiptStats);
      return unavailableBuildResult(receipt);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));
  geometry.setIndex(assembly.indices);
  for (const group of assembly.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  if (upperTopology) geometry.userData.studioVrmUpperBodyTopology = upperTopology;

  const boneInverses = uniqueBones.map((bone) => bone.matrixWorld.clone().invert());
  if (boneInverses.some((inverse) => !matrixIsFiniteAndInvertible(inverse))) {
    geometry.dispose();
    const receipt = unavailableReceipt(input, "invalid-bone-transform", [], receiptStats);
    return unavailableBuildResult(receipt);
  }
  const skeleton = new THREE.Skeleton(uniqueBones, boneInverses);
  const mesh = new THREE.SkinnedMesh(geometry, [...input.materials]);
  mesh.name = input.name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bindMode = THREE.AttachedBindMode;
  mesh.bind(skeleton, input.root.matrixWorld.clone());

  if (!validateBindPose(mesh)) {
    geometry.dispose();
    skeleton.dispose();
    const receipt = unavailableReceipt(input, "bind-validation", [], receiptStats);
    return unavailableBuildResult(receipt);
  }

  const receipt: StudioVrmSkinnedGarmentReceipt = {
    kind: "studio-vrm-skinned-garment-receipt",
    version: STUDIO_VRM_SKINNED_GARMENT_VERSION,
    mode: "skinned-shell-v1",
    signature: receiptSignature({
      name: input.name,
      parts: input.parts,
      usedBones,
      vertexCount,
      triangleCount,
      boneCount: uniqueBones.length,
      templateKind,
    }),
    vertexCount,
    triangleCount,
    boneCount: uniqueBones.length,
    blendedVertexCount: assembly.blendedVertexCount,
    indexed: true,
    templateKind,
    connectedComponentCount: componentCount,
    continuousSleeveCount,
    usedBones: [...usedBones],
    missingBones: [],
    unavailableReason: null,
  };
  mesh.userData.studioVrmSkinnedGarmentReceipt = receipt;
  mesh.userData.studioVrmGarmentMountRootUuid = input.root.uuid;
  return { ok: true, status: "ready", surface: { mesh, receipt }, receipt };
}

export function disposeStudioVrmSkinnedGarment(surface: StudioVrmSkinnedGarmentSurface): void {
  surface.mesh.geometry.dispose();
  surface.mesh.skeleton.dispose();
}
