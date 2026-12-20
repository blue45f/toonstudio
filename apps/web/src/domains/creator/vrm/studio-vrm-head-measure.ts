/**
 * 생성 헤어용 두상 실측 — VRM 스킨 메시에서 머리 본이 지배하는 정점을 모은다(A-01).
 *
 * 규칙(실측 fixture 생성기 `scripts/generate-vrm-head-profile-fixtures.mts` 와 같다)
 *  - 스킨 메시만 본다. 헤어 카드·소품처럼 나중에 머리에 붙은 강체 오브젝트가 두상을 부풀리지 않게.
 *  - 정점의 **최대 가중치 본이 정확히 머리 본**일 때만 쓴다. 눈·턱·헤어 스프링 본이 주도하는 정점과
 *    머리 본 아래에 매달린 귀·리본 본의 정점은 빠진다.
 *  - 원본 헤어 메시·헤어 재질 그룹과 생성 오브젝트(포지 헤어·워드로브 의상)는 뺀다.
 *  - 같은 정점 버퍼를 나눠 쓰는 프리미티브(VRoid baked)는 인덱스가 실제로 쓰는 정점만, 한 번씩.
 * 좌표는 현재 포즈의 스킨 위치를 정규화 머리 본 로컬로 옮긴 것이다. 머리 정점은 머리 본과 함께
 * 강체로 움직이므로 포즈가 바뀌어도 값이 거의 같다.
 */
import * as THREE from "three";

import { getStudioVrmHeadSkinVertices } from "./studio-vrm-head-skin-vertices";
import {
  buildStudioVrmHeadProfile,
  resolveStudioVrmHeadFit,
  type StudioVrmHeadFit,
  type StudioVrmHeadProfile,
  type StudioVrmHeadVec3,
} from "./studio-vrm-head-fit";

import type { StudioVrmFaceRuntimeTarget } from "./studio-vrm-adaptive-face-deformer";

/** 두상 실측이 읽는 VRM 의 일부. 셰이퍼 얼굴 카드의 머리 복제본(G11)도 같은 실측을 쓴다. */
export type StudioVrmHeadMeasureTarget = StudioVrmFaceRuntimeTarget & Readonly<{
  lookAt?: Readonly<{ faceFront?: Readonly<{ z: number }> | null }> | null;
  meta?: Readonly<{ metaVersion?: string }> | null;
}>;

export interface StudioVrmHeadMeasurement {
  readonly fit: StudioVrmHeadFit;
  readonly profile: StudioVrmHeadProfile | null;
  readonly sampleCount: number;
}

export interface StudioVrmHeadMeasureOptions {
  /** true 를 돌려주는 오브젝트(와 그 메시)는 두상에서 뺀다. 포지가 만든 헤어 등. */
  readonly skip?: (object: THREE.Object3D) => boolean;
}

/** 한 번에 모으는 머리 정점 상한. 초과분은 고르게 솎는다(측정은 리그 갱신 때만 돈다). */
const HEAD_POINT_BUDGET = 24_000;

function skipped(object: THREE.Object3D, skip: StudioVrmHeadMeasureOptions["skip"]): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (skip?.(current)) return true;
    current = current.parent;
  }
  return false;
}

interface BodySamples {
  readonly bones: ReadonlySet<THREE.Object3D | null>;
  readonly chestBones: ReadonlySet<THREE.Object3D | null>;
  readonly points: number[];
  readonly frontSupport: number[];
}

/** 머리 정점을 고를 때 어깨와 가슴에 닿는 모발을 위해 몸통 표본을 함께 모은다. */
function clothingDepth(body: BodySamples, fit: StudioVrmHeadFit) {
  const front: number[] = [], support: number[] = [], back: number[] = [], collar: number[] = [], collarDrops: number[] = [];
  const blades: number[] = [], lower: number[] = [];
  let hem = 0, hemSamples = 0;
  // 보조 본이 당기는 앞판을 별도로 재서 목깃과 등판의 표본 분포는 그대로 둔다.
  for (const samples of [body.points, body.frontSupport]) {
    const primary = samples === body.points;
    for (let i = 0; i < samples.length; i += 3) {
      const x = Math.abs(samples[i] - fit.center[0]) / fit.radiusX;
      const h = (fit.center[1] - samples[i + 1]) / fit.radiusY;
      const depth = (samples[i + 2] - fit.center[2]) * fit.frontSign / fit.radiusZ;
      if (x > 1.1 || h < 0.72 || h > 4.0 || Math.abs(depth) >= 2.5) continue;
      if (primary && depth < 0 && h > 1.62) (h <= 2.74 ? blades : lower).push(-depth);
      if (h > 3.66) continue;
      if (primary && h >= 3.2 && x <= 0.78 && depth > 0) {
        hem = Math.max(hem, depth);
        hemSamples++;
      }
      if (depth > 0 && x >= 0.38 && h >= 1.12 && h <= 3.45) (primary ? front : support).push(depth);
      if (!primary || depth >= 0) continue;
      (h <= 1.62 ? collar : back).push(-depth);
      if (depth < -0.8 && h <= 1.62) collarDrops.push(h);
    }
  }
  // 장식 한 점이 전체 머리카락을 밀지 않도록 가장 먼 1%는 제외한다.
  const extent = (samples: number[]) => samples.length < 8 ? 0
    : samples.sort((a, b) => a - b)[Math.floor((samples.length - 1) * 0.99)];
  const chest = extent(front);
  const chestSupport = extent(support);
  const shoulder = extent(collar);
  // 옆머리가 안으로 말리는 끝은 가슴 옆선보다 중앙의 앞판에 걸릴 수 있다.
  const outer = Math.max(chest, chestSupport);
  const chestHem = hemSamples >= 2 && outer ? Math.min(hem, 1) : 0;
  const upperBack = extent(blades), lowerBack = extent(lower);
  // 목 표본이 드물어도 두꺼운 옷깃이 없고 등 위·아래가 모두 측정됐다면 등 윗선과 잇는다.
  const neckline = shoulder || (collar.length >= 4 && !collarDrops.length ? upperBack : 0);
  const collarClearance = THREE.MathUtils.clamp(shoulder - 0.8, 0, 0.94);
  // 단추·장식 하나가 목덜미 전체를 밀어내지 않도록 윗선의 높은 표본 2%는 제외한다.
  const collarTop = collarDrops.sort((a, b) => a - b)[Math.floor(collarDrops.length * 0.02)];
  const clearance = THREE.MathUtils.clamp(extent(back) - 0.96, collarClearance, 1.46);
  return {
    ...(chest ? { chestDepth: THREE.MathUtils.clamp(chest, 0.5, 1.65) } : {}),
    ...(chestSupport > chest ? { chestSupport: Math.min(1.65, chestSupport) } : {}),
    ...(chestHem > outer ? { chestHem } : {}),
    ...(clearance ? { backClearance: clearance } : {}),
    ...(neckline && upperBack && lowerBack
      ? { backProfile: { shoulder: neckline, blades: upperBack, lower: lowerBack } }
      : {}),
    ...(collarClearance ? { collarClearance, collarTop } : {}),
  };
}

/** 이미 고개를 돌린 원고도 체형은 흉곽의 정면을 기준으로 잰다. 머리 위치와 배율은 그대로 둔다. */
function torsoFrame(vrm: StudioVrmFaceRuntimeTarget, head: THREE.Object3D, toHead: THREE.Matrix4) {
  const chest = vrm.humanoid?.getNormalizedBoneNode("upperChest")
    ?? vrm.humanoid?.getNormalizedBoneNode("chest")
    ?? vrm.humanoid?.getNormalizedBoneNode("spine");
  if (!chest) return toHead;
  const origin = head.getWorldPosition(new THREE.Vector3());
  const scale = head.getWorldScale(new THREE.Vector3());
  const orientation = chest.getWorldQuaternion(new THREE.Quaternion());
  return new THREE.Matrix4().compose(origin, orientation, scale).invert();
}

/** 정규화 머리 본 로컬의 머리 스킨 점(xyz 연속). 머리 본이 없거나 정점이 없으면 빈 배열. */
export function collectStudioVrmHeadSkinPoints(
  vrm: StudioVrmFaceRuntimeTarget,
  normalizedHead: THREE.Object3D,
  options: StudioVrmHeadMeasureOptions = {},
  torso?: BodySamples,
): Float32Array {
  const rawHead = vrm.humanoid?.getRawBoneNode("head") ?? null;
  if (!rawHead || !vrm.scene) return new Float32Array(0);
  vrm.scene.updateMatrixWorld(true);
  normalizedHead.updateWorldMatrix(true, false);
  const toHead = new THREE.Matrix4().copy(normalizedHead.matrixWorld).invert();
  const toBody = torso ? torsoFrame(vrm, normalizedHead, toHead) : toHead;
  const out: number[] = [];
  const visited = new Map<THREE.BufferAttribute | THREE.InterleavedBufferAttribute, Uint8Array>();
  const point = new THREE.Vector3();
  const toHeadFromMesh = new THREE.Matrix4();

  vrm.scene.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible || !mesh.skeleton) return;
    if (mesh.userData?.studioVrmSkinnedGarmentReceipt) return;
    if (skipped(mesh, options.skip)) return;
    const headIndex = mesh.skeleton.bones.indexOf(rawHead as THREE.Bone);
    const chest = torso && mesh.skeleton.bones.map(bone => torso.bones.has(bone));
    if (headIndex < 0 && !chest?.some(Boolean)) return;
    const auxiliary = torso && mesh.skeleton.bones.map(bone => !!bone.parent && torso.chestBones.has(bone.parent));
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    if (!position || !skinIndex || !skinWeight) return;
    const surface = getStudioVrmHeadSkinVertices(mesh);
    if (surface.count === 0) return;
    let seen = visited.get(position);
    if (!seen) {
      seen = new Uint8Array(position.count);
      visited.set(position, seen);
    }
    toHeadFromMesh.multiplyMatrices(toHead, mesh.matrixWorld);
    const consider = (vertex: number) => {
      if (seen[vertex] === 1) return;
      seen[vertex] = 1;
      let bestBone = -1;
      let bestWeight = 0;
      for (let component = 0; component < 4; component += 1) {
        const weight = skinWeight.getComponent(vertex, component);
        if (weight > bestWeight) {
          bestWeight = weight;
          bestBone = skinIndex.getComponent(vertex, component);
        }
      }
      if (headIndex < 0 || bestBone !== headIndex) {
        if (!torso || !chest || vertex % 2 !== 0) return;
        // 앞판은 보조 본이 가장 많이 움직여도 가슴 본의 영향을 함께 받는다.
        // 듬성듬성한 옷의 돌출부가 빠지지 않게 이 점들만 2개 중 한 점씩, 256점까지 보충한다.
        const primary = chest[bestBone];
        if (primary) {
          if (vertex % 8 !== 0 || torso.points.length >= 2048 * 3) return;
        } else {
          if (!auxiliary?.[bestBone] || torso.frontSupport.length >= 256 * 3) return;
          let weight = 0;
          for (let i = 0; i < 4; i++) {
            if (chest[skinIndex.getComponent(vertex, i)]) weight += skinWeight.getComponent(vertex, i);
          }
          if (weight < 0.08) return;
        }
        mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(toBody);
        if (Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)) {
          (primary ? torso.points : torso.frontSupport).push(point.x, point.y, point.z);
        }
        return;
      }
      mesh.getVertexPosition(vertex, point).applyMatrix4(toHeadFromMesh);
      if (Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)) {
        out.push(point.x, point.y, point.z);
      }
    };
    for (let item = 0; item < surface.count; item += 1) consider(surface.indices?.[item] ?? item);
  });

  if (out.length / 3 <= HEAD_POINT_BUDGET) return Float32Array.from(out);
  const stride = Math.ceil(out.length / 3 / HEAD_POINT_BUDGET);
  const thinned: number[] = [];
  for (let vertex = 0; vertex < out.length / 3; vertex += stride) {
    thinned.push(out[vertex * 3], out[vertex * 3 + 1], out[vertex * 3 + 2]);
  }
  return Float32Array.from(thinned);
}

/**
 * VRM 규약상 VRM0 은 −z, VRM1 은 +z 를 본다(정규화 머리 본 로컬). 시선 설정이 있으면 그것이 우선이고,
 * 메타 버전도 없으면 눈 위치로 추정한다.
 */
export function resolveStudioVrmFrontSign(vrm: StudioVrmHeadMeasureTarget, eyeCenter: StudioVrmHeadVec3 | null): 1 | -1 {
  const explicit = vrm.lookAt?.faceFront?.z;
  if (typeof explicit === "number" && Math.abs(explicit) > 0.5) return explicit < 0 ? -1 : 1;
  const version = vrm.meta?.metaVersion;
  if (version === "0") return -1;
  if (version === "1") return 1;
  if (eyeCenter && Math.abs(eyeCenter[2]) > 0.002) return eyeCenter[2] < 0 ? -1 : 1;
  return 1;
}

function localBonePosition(head: THREE.Object3D, bone: THREE.Object3D | null): THREE.Vector3 | null {
  if (!bone) return null;
  return head.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
}

/** 두상 실측 + 맞춤. 실측이 부족하면 눈 간격·키 대체로 떨어진다(`fit.source`). */
export function measureStudioVrmHeadFit(
  vrm: StudioVrmHeadMeasureTarget,
  normalizedHead: THREE.Object3D,
  options: StudioVrmHeadMeasureOptions = {},
): StudioVrmHeadMeasurement {
  const body: BodySamples = {
    bones: new Set((["neck", "chest", "upperChest", "spine", "hips"] as const).map(name => vrm.humanoid?.getRawBoneNode(name) ?? null)),
    chestBones: new Set((["chest", "upperChest"] as const).map(name => vrm.humanoid?.getRawBoneNode(name) ?? null)),
    points: [],
    frontSupport: [],
  };
  const points = collectStudioVrmHeadSkinPoints(vrm, normalizedHead, options, body);
  const leftEye = localBonePosition(normalizedHead, vrm.humanoid?.getNormalizedBoneNode("leftEye") ?? null);
  const rightEye = localBonePosition(normalizedHead, vrm.humanoid?.getNormalizedBoneNode("rightEye") ?? null);
  const eyeDistance = leftEye && rightEye ? leftEye.distanceTo(rightEye) : 0;
  const eyeCenter: StudioVrmHeadVec3 | null = leftEye && rightEye && eyeDistance > 1e-4
    ? [(leftEye.x + rightEye.x) / 2, (leftEye.y + rightEye.y) / 2, (leftEye.z + rightEye.z) / 2]
    : null;
  const frontSign = resolveStudioVrmFrontSign(vrm, eyeCenter);
  const profile = buildStudioVrmHeadProfile(points, frontSign);
  const sceneSize = new THREE.Box3().setFromObject(vrm.scene).getSize(new THREE.Vector3());
  const worldScale = normalizedHead.getWorldScale(new THREE.Vector3());
  const modelHeight = sceneSize.y / Math.max(0.001, Math.abs(worldScale.y));
  const fit = resolveStudioVrmHeadFit({ profile, eyeCenter, eyeDistance, frontSign, modelHeight });
  // 이미 잰 두상 띠에서 귀 높이의 폭을 읽는다. 한쪽만 튀어나온 장식은 제외한다.
  let earClearance = 0;
  for (const slab of profile?.slabs ?? []) {
    const drop = (fit.center[1] - (slab.y0 + slab.y1) / 2) / fit.radiusY;
    if (fit.source !== "mesh" || slab.count < 3 || drop < 0.12 || drop > 0.4) continue;
    const width = Math.min(fit.center[0] - slab.minX, slab.maxX - fit.center[0]);
    // 귀 뒤 겹가닥이 원래 덮는 폭은 보존하고 두피에서 과도하게 벌어지지 않게 한다.
    earClearance = Math.max(earClearance, Math.min(0.06, width / fit.radiusX - 1.035));
  }
  // 서 있거나 웅크려도 같은 길이를 얻도록 높이 차 대신 머리부터 골반까지 뼈 길이를 더한다.
  const hips = vrm.humanoid?.getNormalizedBoneNode("hips");
  let span = fit.center[1];
  let node: THREE.Object3D | null = normalizedHead;
  while (hips && node && node !== hips) {
    span += node.position.length();
    node = node.parent;
  }
  const torso = hips && node === hips && Number.isFinite(span) && span > fit.radiusY
    ? THREE.MathUtils.clamp((span / fit.radiusY - 1) / 2.8, 0.4, 1)
    : 1;
  return {
    fit: {
      ...fit,
      ...(earClearance ? { earClearance } : {}),
      ...(torso < 1 ? { torsoRatio: torso } : {}),
      ...clothingDepth(body, fit),
    },
    profile,
    sampleCount: points.length / 3,
  };
}
