import * as THREE from "three";
import { isStudioAuthoredAttachment } from "./studio-vrm-authored-attachment";
import {
  buildBodySilhouette,
  type BodySilhouette,
  type BodySilhouetteSample,
} from "./studio-vrm-body-silhouette";
import { collectStudioVrmCostumeMeshes } from "./studio-vrm-costume-runtime";
import { measureKnitUnderlay } from "./studio-vrm-knit-underlay";
import {
  buildLimbSegmentProfile, projectLimbSample, sanitizeLimbProfiles,
  type LimbProfileSample, type LimbProfiles, type LimbSegmentId, type LimbSide,
} from "./studio-vrm-limb-profile";
import { createStudioVrmSurfaceVertexSampler } from "./studio-vrm-surface-vertex-sampler";
import type { SideMetric, Vec3 } from "./studio-vrm-wardrobe";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 몸통 표면으로 인정하는 휴머노이드 본. 이 본이 최대 가중치인 정점만 링 재료가 된다. */
const TORSO_SILHOUETTE_BONES: readonly VRMHumanBoneName[] = ["hips", "spine", "chest", "upperChest"];

/**
 * 메시 하나에서 훑는 정점 수 상한(12k). 20만 정점짜리 모델이 로딩을 붙잡지 않도록 일정 간격으로
 * 솎아낸다. 간격은 정점 수만으로 정해지므로 같은 모델은 언제 재도 같은 정점을 고른다.
 */
const TORSO_MESH_VERTEX_BUDGET = 12_000;

const TORSO_SCENE_VERTEX_BUDGET = 48_000;

/** 실측으로 인정할 최소 표면 정점 수. 이보다 적으면 실루엣 없이 골격 폴백에 맡긴다. */
const TORSO_MIN_SAMPLES = 96;

/** hips↔목 높이차가 이보다 짧으면 t 정규화의 분모로 쓸 수 없다. */
const TORSO_MIN_SPAN_M = 0.02;

/** 몸통 실측 좌표계. 세 축 모두 spine 로컬 공간의 단위 벡터다. */
export interface TorsoMeasureFrame {
  /** 위 = spine → 목. 높이를 재는 축. */
  up: Vec3;
  /** 왼쪽 = 오른팔 → 왼팔에서 up 성분을 제거한 축. 샘플의 x. */
  left: Vec3;
  /** 앞 = 왼쪽 × 위. footForward와 같은 해부학 규약이다. 샘플의 z. */
  forward: Vec3;
  /** t = 0 인 높이(hips 관절의 up 투영값). */
  hipsHeight: number;
  /** t = 1 까지의 높이(목 관절 − hips 관절). */
  span: number;
}

function normalizedVec3(x: number, y: number, z: number): Vec3 | null {
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length < 1e-6) return null;
  return [x / length, y / length, z / length];
}

function dotVec3(axis: Vec3, x: number, y: number, z: number): number {
  return axis[0] * x + axis[1] * y + axis[2] * z;
}

function matrixIsFinite(matrix: THREE.Matrix4): boolean {
  return matrix.elements.every((value) => Number.isFinite(value));
}

/**
 * spine 로컬 관절 위치에서 몸통 실측 프레임을 만든다. 어깨선이 기울어도 높이 축이 오염되지
 * 않도록 좌우 축에서 up 성분을 빼고, 앞 축은 기존 footForward와 같은 왼쪽×위로 잡는다.
 */
export function buildTorsoMeasureFrame(anchors: {
  /** spine → 목 벡터. WardrobeMetrics.up과 같은 축이라 재단 압출 방향과 어긋나지 않는다. */
  up: Vec3;
  hips: Vec3;
  neck: Vec3;
  leftUpperArm: Vec3;
  rightUpperArm: Vec3;
}): TorsoMeasureFrame | null {
  const up = normalizedVec3(anchors.up[0], anchors.up[1], anchors.up[2]);
  if (!up) return null;
  const shoulderX = anchors.leftUpperArm[0] - anchors.rightUpperArm[0];
  const shoulderY = anchors.leftUpperArm[1] - anchors.rightUpperArm[1];
  const shoulderZ = anchors.leftUpperArm[2] - anchors.rightUpperArm[2];
  const alongUp = dotVec3(up, shoulderX, shoulderY, shoulderZ);
  const left = normalizedVec3(
    shoulderX - up[0] * alongUp,
    shoulderY - up[1] * alongUp,
    shoulderZ - up[2] * alongUp,
  );
  if (!left) return null;
  const forward = normalizedVec3(
    left[1] * up[2] - left[2] * up[1],
    left[2] * up[0] - left[0] * up[2],
    left[0] * up[1] - left[1] * up[0],
  );
  if (!forward) return null;
  const hipsHeight = dotVec3(up, anchors.hips[0], anchors.hips[1], anchors.hips[2]);
  const span = dotVec3(up, anchors.neck[0], anchors.neck[1], anchors.neck[2]) - hipsHeight;
  if (!(span > TORSO_MIN_SPAN_M)) return null;
  return { up, left, forward, hipsHeight, span };
}

/**
 * spine 로컬 점 하나를 실루엣 샘플로 바꾼다. hips(0)~목(1) 밖은 몸통 단면이 아니므로 버린다 —
 * 머리·다리에 걸친 정점이 링을 부풀리지 않게 하는 1차 필터다.
 */
export function projectTorsoSample(
  frame: TorsoMeasureFrame,
  x: number,
  y: number,
  z: number,
): BodySilhouetteSample | null {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  const t = (dotVec3(frame.up, x, y, z) - frame.hipsHeight) / frame.span;
  if (!(t >= 0 && t <= 1)) return null;
  return { t, x: dotVec3(frame.left, x, y, z), z: dotVec3(frame.forward, x, y, z) };
}

/**
 * 정점 하나의 스킨 영향 4개 중 가장 큰 것. 가중치가 같으면 앞선 슬롯을 택해 같은 모델이
 * 언제나 같은 본을 고르게 한다(결정론). 유효한 양의 가중치가 없으면 null.
 */
export function pickDominantSkinInfluence(
  boneIndices: ArrayLike<number>,
  weights: ArrayLike<number>,
): { boneIndex: number; weight: number } | null {
  let boneIndex = -1;
  let weight = 0;
  const slots = Math.min(4, boneIndices.length, weights.length);
  for (let slot = 0; slot < slots; slot += 1) {
    const candidate = weights[slot];
    if (!Number.isFinite(candidate) || candidate <= weight) continue;
    const candidateIndex = boneIndices[slot];
    if (!Number.isFinite(candidateIndex) || candidateIndex < 0) continue;
    boneIndex = Math.trunc(candidateIndex);
    weight = candidate;
  }
  return boneIndex < 0 ? null : { boneIndex, weight };
}

/** 정점 수와 예산으로 정하는 고정 샘플 간격. 입력이 같으면 결과도 같다. */
export function torsoVertexStride(vertexCount: number, budget: number): number {
  if (!Number.isFinite(vertexCount) || vertexCount <= 0) return 1;
  const cap = Number.isFinite(budget) && budget >= 1 ? Math.trunc(budget) : 1;
  return Math.max(1, Math.ceil(vertexCount / cap));
}

/**
 * 스킨 메시에서 몸통 표면 정점을 모아 실루엣을 만든다. 골격이 아니라 실제 표면을 재므로
 * 가슴은 넓고 얕게, 허리는 좁게 나온다. 재료가 모자라면 null을 돌려 골격 폴백에 맡긴다 —
 * 없는 측정을 지어내는 것보다 예전 재단이 그대로 도는 편이 정직하다.
 *
 * 좌표계는 나머지 치수와 같은 spine 로컬 rest 공간이다. 지배 본은 몸통 분류에만 사용한다.
 * 위치는 렌더러와 동일한 전체 스킨 가중치와 활성 모프를 적용해 화면에 보이는 표면을 잰다.
 * Avatar Forge가 리그를 바꾼 뒤에도 몸과 옷이 같은 공간과 형상을 기준으로 재단된다.
 */
export function measureTorsoSilhouette(vrm: VRM, anchors: {
  spine: THREE.Object3D | null;
  /** spine 로컬 위 방향. 나머지는 월드 좌표. */
  up: THREE.Vector3 | null;
  hips: THREE.Vector3 | null;
  neck: THREE.Vector3 | null;
  leftUpperArm: THREE.Vector3 | null;
  rightUpperArm: THREE.Vector3 | null;
}): { silhouette: BodySilhouette | null; knitUnderlay?: BodySilhouette; forward: Vec3 } | null {
  const humanoid = vrm.humanoid;
  const spine = anchors.spine;
  if (!humanoid || !spine || !anchors.up) return null;
  if (!matrixIsFinite(spine.matrixWorld) || Math.abs(spine.matrixWorld.determinant()) < 1e-12) return null;

  const spineLocal = (worldPoint: THREE.Vector3 | null): Vec3 | null => {
    if (!worldPoint) return null;
    const local = spine.worldToLocal(worldPoint.clone());
    return Number.isFinite(local.x) && Number.isFinite(local.y) && Number.isFinite(local.z)
      ? [local.x, local.y, local.z]
      : null;
  };
  const hips = spineLocal(anchors.hips);
  const neck = spineLocal(anchors.neck);
  const leftUpperArm = spineLocal(anchors.leftUpperArm);
  const rightUpperArm = spineLocal(anchors.rightUpperArm);
  if (!hips || !neck || !leftUpperArm || !rightUpperArm) return null;
  const frame = buildTorsoMeasureFrame({
    up: [anchors.up.x, anchors.up.y, anchors.up.z],
    hips,
    neck,
    leftUpperArm,
    rightUpperArm,
  });
  if (!frame) return null;

  const torsoBoundary = new Set(["neck", "head", "leftShoulder", "rightShoulder", "leftUpperArm", "rightUpperArm", "leftUpperLeg", "rightUpperLeg"]
    .map((name) => humanoid.getRawBoneNode(name as VRMHumanBoneName)).filter(Boolean));
  const torsoNodes = new Set<THREE.Object3D>();
  for (const boneName of TORSO_SILHOUETTE_BONES) {
    const boneNode = humanoid.getRawBoneNode(boneName);
    if (boneNode) torsoNodes.add(boneNode);
  }
  if (torsoNodes.size === 0) return { silhouette: null, forward: frame.forward };

  const worldToSpine = new THREE.Matrix4().copy(spine.matrixWorld).invert();
  const vertex = new THREE.Vector3();
  const influenceIndices = [0, 0, 0, 0];
  const influenceWeights = [0, 0, 0, 0];
  const samples: BodySilhouetteSample[] = [];
  const tops = new Set(collectStudioVrmCostumeMeshes(vrm).filter(({ slot }) => slot === "tops").map(({ mesh }) => mesh));
  const exposed: BodySilhouetteSample[] = [];
  let inspected = 0;

  vrm.scene.traverse((object) => {
    if (inspected >= TORSO_SCENE_VERTEX_BUDGET) return;
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    // 이 스튜디오가 입힌 절차형 의상은 vrm.scene 안으로 포털되고 몸통 본에 스킨된다. 걸러 내지
    // 않으면 "몸"이 아니라 이미 입은 옷을 재게 되고, 다음 옷은 그 위에 또 여유분을 얹는다.
    if (isStudioAuthoredAttachment(mesh)) return;
    const skeleton = mesh.skeleton;
    if (!skeleton || skeleton.bones.length === 0) return;
    const geometry = mesh.geometry;
    if (
      !geometry.hasAttribute("position")
      || !geometry.hasAttribute("skinIndex")
      || !geometry.hasAttribute("skinWeight")
    ) return;
    if (
      !matrixIsFinite(mesh.bindMatrix)
      || !matrixIsFinite(mesh.bindMatrixInverse)
      || !matrixIsFinite(mesh.matrixWorld)
    ) return;
    const position = geometry.getAttribute("position");
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    if (skinIndex.itemSize < 4 || skinWeight.itemSize < 4) return;
    if (skinIndex.count < position.count || skinWeight.count < position.count) return;

    // Dominant bones select the torso region only. Actual shape uses every skin weight and morph.
    const torsoBoneIndices = new Set<number>();
    skeleton.bones.forEach((bone, index) => {
      // 가슴·안쪽 셔츠의 보조 스킨 본은 원래 소속인 몸통 본까지 추적한다.
      let owner: THREE.Object3D | null = bone;
      while (owner && !torsoNodes.has(owner) && !torsoBoundary.has(owner)) owner = owner.parent;
      if (owner && torsoNodes.has(owner)) torsoBoneIndices.add(index);
    });
    if (torsoBoneIndices.size === 0) return;
    const sampleVertex = createStudioVrmSurfaceVertexSampler(mesh, worldToSpine);
    if (!sampleVertex) return;

    const visibleUnderTop = tops.size > 0 && !tops.has(mesh);
    const stride = torsoVertexStride(position.count, TORSO_MESH_VERTEX_BUDGET);
    for (let index = 0; index < position.count; index += stride) {
      if (inspected >= TORSO_SCENE_VERTEX_BUDGET) break;
      inspected += 1;
      // 정규화 속성(ubyte/ushort 가중치)까지 풀어주는 접근자로 읽는다.
      influenceIndices[0] = skinIndex.getX(index);
      influenceIndices[1] = skinIndex.getY(index);
      influenceIndices[2] = skinIndex.getZ(index);
      influenceIndices[3] = skinIndex.getW(index);
      influenceWeights[0] = skinWeight.getX(index);
      influenceWeights[1] = skinWeight.getY(index);
      influenceWeights[2] = skinWeight.getZ(index);
      influenceWeights[3] = skinWeight.getW(index);
      const dominant = pickDominantSkinInfluence(influenceIndices, influenceWeights);
      if (!dominant) continue;
      if (!torsoBoneIndices.has(dominant.boneIndex)) continue;
      if (!sampleVertex(index, vertex)) continue;
      const sample = projectTorsoSample(frame, vertex.x, vertex.y, vertex.z);
      if (sample) {
        samples.push(sample);
        if (visibleUnderTop) exposed.push(sample);
      }
    }
  });

  const silhouette = samples.length < TORSO_MIN_SAMPLES ? null : buildBodySilhouette(samples);
  const span = Math.hypot(...leftUpperArm.map((value, i) => value - rightUpperArm[i]));
  const knitUnderlay = silhouette && exposed.length < samples.length && exposed.length >= TORSO_MIN_SAMPLES
    ? measureKnitUnderlay(silhouette, exposed, span) : undefined;
  return { silhouette, ...(knitUnderlay ? { knitUnderlay } : {}), forward: frame.forward };
}

/* ── 팔다리 둘레 실측 ─────────────────────────────────────────────── */

/** 둘레를 재는 세그먼트와 그 지배 본. 지배 본은 구간 분류에만 쓰고 형상은 전체 스킨+모프로 잰다. */
const LIMB_MEASURE_SEGMENTS: readonly {
  segment: LimbSegmentId;
  side: LimbSide;
  bone: VRMHumanBoneName;
}[] = [
  { segment: "upperArm", side: "left", bone: "leftUpperArm" },
  { segment: "upperArm", side: "right", bone: "rightUpperArm" },
  { segment: "lowerArm", side: "left", bone: "leftLowerArm" },
  { segment: "lowerArm", side: "right", bone: "rightLowerArm" },
  { segment: "upperLeg", side: "left", bone: "leftUpperLeg" },
  { segment: "upperLeg", side: "right", bone: "rightUpperLeg" },
  { segment: "lowerLeg", side: "left", bone: "leftLowerLeg" },
  { segment: "lowerLeg", side: "right", bone: "rightLowerLeg" },
];

const LIMB_MESH_VERTEX_BUDGET = 12_000;
const LIMB_SCENE_VERTEX_BUDGET = 48_000;

/** 세그먼트 하나로 인정할 최소 표면 정점 수. 몸통 실측과 같은 하한을 쓴다. */
const LIMB_MIN_SAMPLES = 96;

/**
 * 스킨 메시에서 팔다리 세그먼트별 표면 반경을 잰다. 몸통 실측과 같은 표면 샘플러를 쓰므로
 * 활성 모프(체형 모프 포함)가 반영된 "화면에 보이는" 둘레가 잡히고, 리그 재생성(비율·모프 커밋)
 * 시점에 다시 재면 의상 클리어런스가 새 체형을 따라간다. 재료가 모자란 세그먼트는 null로 남아
 * 뼈 길이 재단으로 떨어진다 — 부분 실측을 전체 실패로 만들지 않는다.
 */
export function measureLimbProfiles(
  vrm: VRM,
  limbs: {
    upperArm: SideMetric;
    lowerArm: SideMetric;
    upperLeg: SideMetric;
    lowerLeg: SideMetric;
  },
): LimbProfiles | null {
  const humanoid = vrm.humanoid;
  if (!humanoid) return null;

  const entries = LIMB_MEASURE_SEGMENTS.flatMap((config) => {
    const node = humanoid.getRawBoneNode(config.bone);
    const metric = limbs[config.segment][config.side];
    if (!node || !(metric.len > 0)) return [];
    if (!matrixIsFinite(node.matrixWorld) || Math.abs(node.matrixWorld.determinant()) < 1e-12) {
      return [];
    }
    return [{ ...config, node, metric, key: `${config.side}:${config.segment}` }];
  });
  if (entries.length === 0) return null;
  const entryByNode = new Map<THREE.Object3D, (typeof entries)[number]>(
    entries.map((entry) => [entry.node, entry]),
  );
  const samples = new Map<string, LimbProfileSample[]>(entries.map((entry) => [entry.key, []]));
  const vertex = new THREE.Vector3();
  const influenceIndices = [0, 0, 0, 0];
  const influenceWeights = [0, 0, 0, 0];
  let inspected = 0;

  vrm.scene.traverse((object) => {
    if (inspected >= LIMB_SCENE_VERTEX_BUDGET) return;
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    if (isStudioAuthoredAttachment(mesh)) return;
    const skeleton = mesh.skeleton;
    if (!skeleton || skeleton.bones.length === 0) return;
    const geometry = mesh.geometry;
    if (
      !geometry.hasAttribute("position")
      || !geometry.hasAttribute("skinIndex")
      || !geometry.hasAttribute("skinWeight")
    ) return;
    if (
      !matrixIsFinite(mesh.bindMatrix)
      || !matrixIsFinite(mesh.bindMatrixInverse)
      || !matrixIsFinite(mesh.matrixWorld)
    ) return;
    const position = geometry.getAttribute("position");
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    if (skinIndex.itemSize < 4 || skinWeight.itemSize < 4) return;
    if (skinIndex.count < position.count || skinWeight.count < position.count) return;

    const entryByBoneIndex = new Map<number, (typeof entries)[number]>();
    skeleton.bones.forEach((bone, index) => {
      const entry = entryByNode.get(bone);
      if (entry) entryByBoneIndex.set(index, entry);
    });
    if (entryByBoneIndex.size === 0) return;

    // 샘플러는 세그먼트 본 로컬 공간으로 변환한다 — LimbMetric.axis가 사는 공간과 같아야
    // 투영(s)과 반경이 재단 공식과 어긋나지 않는다.
    const samplers = new Map<(typeof entries)[number], ReturnType<typeof createStudioVrmSurfaceVertexSampler>>();
    for (const entry of new Set(entryByBoneIndex.values())) {
      samplers.set(
        entry,
        createStudioVrmSurfaceVertexSampler(
          mesh,
          new THREE.Matrix4().copy(entry.node.matrixWorld).invert(),
        ),
      );
    }

    const stride = torsoVertexStride(position.count, LIMB_MESH_VERTEX_BUDGET);
    for (let index = 0; index < position.count; index += stride) {
      if (inspected >= LIMB_SCENE_VERTEX_BUDGET) break;
      inspected += 1;
      influenceIndices[0] = skinIndex.getX(index);
      influenceIndices[1] = skinIndex.getY(index);
      influenceIndices[2] = skinIndex.getZ(index);
      influenceIndices[3] = skinIndex.getW(index);
      influenceWeights[0] = skinWeight.getX(index);
      influenceWeights[1] = skinWeight.getY(index);
      influenceWeights[2] = skinWeight.getZ(index);
      influenceWeights[3] = skinWeight.getW(index);
      const dominant = pickDominantSkinInfluence(influenceIndices, influenceWeights);
      if (!dominant) continue;
      const entry = entryByBoneIndex.get(dominant.boneIndex);
      if (!entry) continue;
      const sampleVertex = samplers.get(entry);
      if (!sampleVertex || !sampleVertex(index, vertex)) continue;
      const sample = projectLimbSample(
        entry.metric.axis,
        entry.metric.len,
        vertex.x,
        vertex.y,
        vertex.z,
      );
      if (sample) samples.get(entry.key)?.push(sample);
    }
  });

  const assembled = {} as Record<LimbSide, Record<LimbSegmentId, ReturnType<typeof buildLimbSegmentProfile>>>;
  for (const side of ["left", "right"] as const) {
    const bySegment = {} as Record<LimbSegmentId, ReturnType<typeof buildLimbSegmentProfile>>;
    for (const segment of ["upperArm", "lowerArm", "upperLeg", "lowerLeg"] as const) {
      const collected = samples.get(`${side}:${segment}`) ?? [];
      bySegment[segment] = collected.length >= LIMB_MIN_SAMPLES
        ? buildLimbSegmentProfile(collected)
        : null;
    }
    assembled[side] = bySegment;
  }
  return sanitizeLimbProfiles(assembled);
}
