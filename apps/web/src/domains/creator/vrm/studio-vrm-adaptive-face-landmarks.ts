/**
 * 적응형 얼굴 조형의 기준점 — **보이는 얼굴 메시**에서 눈·홍채·코·입·귀 위치를 잰다.
 *
 * 왜 따로 있나(2026-12-01). 예전 변형기는 눈 본 위치와 간격을 기준점·단위로 썼다. VRoid 계열
 * 번들 모델(루미·루빈·시온)의 눈 본은 안구 회전 중심이라 얼굴 표면보다 3~6cm 뒤에 있고, 본 간격도
 * 보이는 두 눈 사이 거리의 절반이 안 된다. 그 결과 눈·코·귀 마스크가 보이는 정점을 하나도 덮지 못해
 * 프리셋 카드와 뷰포트가 0mm 움직였다. 그래서 기준을 다음 순서로 잡는다.
 *
 *  1. 눈 중심: 흰자(sclera) 메시 → 홍채 메시 → 그 밖의 눈 메시의 좌우 경계 상자 중심.
 *  2. 1 이 없거나 모양이 눈답지 않으면 눈 본(없으면 머리 본과 키로 추정한 자리)을 쓰되,
 *     깊이는 그 자리 앞쪽 피부 표면으로 당긴다(본이 얼굴 뒤에 있는 모델 대응).
 *  3. 코·입·귀는 눈 중심과 눈 간격을 기준으로 얼굴 피부 정점에서 찾는다(코끝 = 정중선 띠의 가장
 *     앞 정점, 귀 = 눈 높이 띠의 가장 바깥 정점 무리). 입은 입 메시가 있으면 그 상자를 쓴다.
 *
 * 좌표는 **모델 좌표**다. 스킨 메시는 바인드 행렬로, 일반 메시와 본은 장면 기준으로 옮긴다. 그래서
 * 포즈·시선과 무관하고, 같은 자리의 정점은 어느 메시에 있든 같은 좌표가 된다. 얼굴 방향은
 * `resolveStudioVrmFrontSign` 규약을 따른다(VRM0 −z, VRM1 +z, 깊이 d = frontSign·z).
 */
import * as THREE from "three";

import { resolveStudioVrmFrontSign, type StudioVrmHeadMeasureTarget } from "./studio-vrm-head-measure";


export type StudioVrmAdaptiveFaceMeshRole = "skin" | "eye" | "iris" | "ear";

export type StudioVrmAdaptiveFaceLandmarkSource = {
  readonly mesh: THREE.Mesh;
  readonly role: StudioVrmAdaptiveFaceMeshRole;
  /** 메시 로컬 → 모델 좌표. */
  readonly toModel: THREE.Matrix4;
  /** 정규화한 메시·재질 이름(눈 흰자·입 메시 구분용). */
  readonly names: string;
};

export type StudioVrmAdaptiveFaceEye = Readonly<{
  center: THREE.Vector3;
  /** 정중선 기준 바깥 방향 부호(+x 쪽 눈은 1). */
  side: -1 | 1;
  halfWidth: number;
  halfHeight: number;
  /** 측정 상자의 z 범위(모델 좌표). 얼굴 앞면 깊이를 고를 때 쓴다. */
  minZ: number;
  maxZ: number;
}>;

export type StudioVrmAdaptiveFaceLandmarks = Readonly<{
  /** mesh = 눈 메시 실측, bones = 눈 본, estimate = 머리 본·키 추정, bounds = 얼굴 메시 상자 추정. */
  source: "mesh" | "bones" | "estimate" | "bounds";
  frontSign: 1 | -1;
  midX: number;
  /** 보이는 두 눈 중심 사이 거리. 모든 반경·이동량의 단위다. */
  unit: number;
  eyes: readonly [StudioVrmAdaptiveFaceEye, StudioVrmAdaptiveFaceEye];
  irises: readonly StudioVrmAdaptiveFaceEye[];
  nose: THREE.Vector3;
  mouth: THREE.Vector3;
  mouthHalfWidth: number;
  ears: readonly Readonly<{ center: THREE.Vector3; side: -1 | 1; rootX: number }>[];
}>;

const SCLERA_NAMES = /(white|sclera|shirome)/u;
const IRIS_CORE_NAMES = /(iris|pupil|hitomi|doukou)/u;
const EYE_OVERLAY_NAMES = /(line|lash|mastuge|matsuge|highlight|extra)/u;
const MOUTH_NAMES = /(mouth|lip|kuchi)/u;

type Points = Float32Array;

/** 메시가 인덱스로 실제 그리는 정점만 모델 좌표로 모은다(VRoid 공유 정점 버퍼 대응). */
function collectPoints(sources: readonly StudioVrmAdaptiveFaceLandmarkSource[]): Points {
  const out: number[] = [];
  const point = new THREE.Vector3();
  for (const source of sources) {
    const geometry = source.mesh.geometry;
    const position = geometry.getAttribute("position");
    if (!position) continue;
    const push = (vertex: number) => {
      point.fromBufferAttribute(position, vertex).applyMatrix4(source.toModel);
      if (Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)) {
        out.push(point.x, point.y, point.z);
      }
    };
    if (geometry.index) {
      const seen = new Uint8Array(position.count);
      for (let item = 0; item < geometry.index.count; item += 1) {
        const vertex = geometry.index.getX(item);
        if (seen[vertex]) continue;
        seen[vertex] = 1;
        push(vertex);
      }
    } else {
      for (let vertex = 0; vertex < position.count; vertex += 1) push(vertex);
    }
  }
  return Float32Array.from(out);
}

/**
 * 한쪽(정중선 기준) 점들 중 세로로 가장 큰 덩어리의 경계 상자. 눈·눈썹·입을 한 메시에 그린
 * 아틀라스형 눈 메시(예: 시드상 "eye")에서도 눈 덩어리만 고른다. 세로 간격이 옆폭의 15% 넘게
 * 벌어지면 다른 덩어리로 본다.
 */
function sideBox(points: Points, midX: number, side: -1 | 1): THREE.Box3 | null {
  const items: number[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  for (let item = 0; item < points.length; item += 3) {
    if ((points[item] - midX) * side <= 0) continue;
    items.push(item);
    minX = Math.min(minX, points[item]);
    maxX = Math.max(maxX, points[item]);
  }
  if (items.length < 3) return null;
  items.sort((a, b) => points[a + 1] - points[b + 1]);
  const gap = Math.max(1e-5, (maxX - minX) * 0.15);
  let bestStart = 0;
  let bestEnd = 0;
  let start = 0;
  for (let index = 1; index <= items.length; index += 1) {
    const split = index === items.length || points[items[index] + 1] - points[items[index - 1] + 1] > gap;
    if (!split) continue;
    if (index - start > bestEnd - bestStart) {
      bestStart = start;
      bestEnd = index;
    }
    start = index;
  }
  if (bestEnd - bestStart < 3) return null;
  const box = new THREE.Box3();
  for (let index = bestStart; index < bestEnd; index += 1) {
    const item = items[index];
    box.expandByPoint(new THREE.Vector3(points[item], points[item + 1], points[item + 2]));
  }
  return box;
}

function midlineX(points: Points): number {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  for (let item = 0; item < points.length; item += 3) {
    minX = Math.min(minX, points[item]);
    maxX = Math.max(maxX, points[item]);
  }
  return Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
}

/** 좌우 경계 상자로 두 눈(또는 두 홍채)을 잰다. 눈답지 않은 모양이면 null. */
function measurePair(points: Points, midX: number): readonly [StudioVrmAdaptiveFaceEye, StudioVrmAdaptiveFaceEye] | null {
  const pair: StudioVrmAdaptiveFaceEye[] = [];
  for (const side of [-1, 1] as const) {
    const box = sideBox(points, midX, side);
    if (!box) return null;
    const size = box.getSize(new THREE.Vector3());
    pair.push(Object.freeze({
      center: box.getCenter(new THREE.Vector3()),
      side,
      halfWidth: size.x / 2,
      halfHeight: size.y / 2,
      minZ: box.min.z,
      maxZ: box.max.z,
    }));
  }
  const [left, right] = pair;
  const unit = left.center.distanceTo(right.center);
  if (!(unit > 0.004)) return null;
  for (const eye of pair) {
    // 한 메시에 눈·눈썹·입이 같이 들어 있는 아틀라스형(예: 시드상 "eye")은 눈 하나로 볼 수 없다.
    if (!(eye.halfWidth > unit * 0.02) || eye.halfWidth > unit * 0.6 || eye.halfHeight > unit * 0.5) return null;
  }
  return [left, right];
}

function maxDepthNear(
  skin: Points,
  frontSign: 1 | -1,
  test: (x: number, y: number) => boolean,
): THREE.Vector3 | null {
  let best: THREE.Vector3 | null = null;
  let bestDepth = Number.NEGATIVE_INFINITY;
  for (let item = 0; item < skin.length; item += 3) {
    const x = skin[item];
    const y = skin[item + 1];
    if (!test(x, y)) continue;
    const depth = skin[item + 2] * frontSign;
    if (depth > bestDepth) {
      bestDepth = depth;
      best = new THREE.Vector3(x, y, skin[item + 2]);
    }
  }
  return best;
}

function boneModelPosition(vrm: StudioVrmHeadMeasureTarget, name: "head" | "leftEye" | "rightEye"): THREE.Vector3 | null {
  const node = vrm.humanoid?.getNormalizedBoneNode?.(name) ?? vrm.humanoid?.getRawBoneNode?.(name) ?? null;
  if (!node) return null;
  vrm.scene.updateMatrixWorld(true);
  const toScene = new THREE.Matrix4().copy(vrm.scene.matrixWorld).invert();
  return node.getWorldPosition(new THREE.Vector3()).applyMatrix4(toScene);
}

/** 눈 메시가 없을 때: 눈 본, 그것도 없으면 머리 본과 키로 눈 자리를 추정한다. */
type FallbackEyes = Readonly<{
  source: "bones" | "estimate" | "bounds";
  centers: readonly [THREE.Vector3, THREE.Vector3];
}>;

/** 휴머노이드가 없는 메시뿐인 모델: 얼굴 피부 상자 앞면 위쪽에 눈 자리를 둔다(+z 정면 가정). */
function boundsEyes(skin: Points): FallbackEyes | null {
  if (skin.length < 9) return null;
  const box = new THREE.Box3();
  for (let item = 0; item < skin.length; item += 3) {
    box.expandByPoint(new THREE.Vector3(skin[item], skin[item + 1], skin[item + 2]));
  }
  const size = box.getSize(new THREE.Vector3());
  const unit = Math.max(1e-4, size.x * 0.36);
  const mid = box.getCenter(new THREE.Vector3()).setZ(box.max.z - unit * 0.1);
  mid.y += size.y * 0.12;
  return {
    source: "bounds",
    centers: [mid.clone().setX(mid.x - unit / 2), mid.clone().setX(mid.x + unit / 2)],
  };
}

function fallbackEyes(vrm: StudioVrmHeadMeasureTarget): Readonly<{
  source: "bones" | "estimate";
  centers: readonly [THREE.Vector3, THREE.Vector3];
}> | null {
  const leftBone = boneModelPosition(vrm, "leftEye");
  const rightBone = boneModelPosition(vrm, "rightEye");
  if (leftBone && rightBone && leftBone.distanceTo(rightBone) > 1e-4) {
    return { source: "bones", centers: [leftBone, rightBone] };
  }
  const head = boneModelPosition(vrm, "head");
  if (!head) return null;
  const toScene = new THREE.Matrix4().copy(vrm.scene.matrixWorld).invert();
  const sceneBox = new THREE.Box3().setFromObject(vrm.scene).applyMatrix4(toScene);
  const unit = Math.max(0.5, sceneBox.getSize(new THREE.Vector3()).y) * 0.034;
  const mid = head.clone().add(new THREE.Vector3(0, unit * 1.08, 0));
  return {
    source: "estimate",
    centers: [mid.clone().add(new THREE.Vector3(-unit * 0.55, 0, 0)), mid.clone().add(new THREE.Vector3(unit * 0.55, 0, 0))],
  };
}

function resolveFrontSign(vrm: StudioVrmHeadMeasureTarget, eyeMid: THREE.Vector3): 1 | -1 {
  const head = boneModelPosition(vrm, "head");
  const relative = head ? eyeMid.clone().sub(head) : eyeMid;
  return resolveStudioVrmFrontSign(vrm, [relative.x, relative.y, relative.z]);
}

function measureEars(
  skin: Points,
  eyes: readonly [StudioVrmAdaptiveFaceEye, StudioVrmAdaptiveFaceEye],
  midX: number,
  unit: number,
  frontSign: 1 | -1,
): StudioVrmAdaptiveFaceLandmarks["ears"] {
  const eyeY = (eyes[0].center.y + eyes[1].center.y) / 2;
  const eyeDepth = ((eyes[0].center.z + eyes[1].center.z) / 2) * frontSign;
  const inBand = (item: number) => {
    const y = skin[item + 1];
    const depth = skin[item + 2] * frontSign;
    return y >= eyeY - unit * 0.6 && y <= eyeY + unit * 0.25
      && depth <= eyeDepth - unit * 0.2 && depth >= eyeDepth - unit * 1.8;
  };
  const ears: { center: THREE.Vector3; side: -1 | 1; rootX: number }[] = [];
  for (const side of [-1, 1] as const) {
    const eye = eyes.find((entry) => entry.side === side) ?? eyes[0];
    const eyeOuter = Math.abs(eye.center.x - midX) + eye.halfWidth;
    let outer = 0;
    for (let item = 0; item < skin.length; item += 3) {
      if (!inBand(item)) continue;
      outer = Math.max(outer, (skin[item] - midX) * side);
    }
    if (outer <= eyeOuter) continue;
    const root = outer - unit * 0.22;
    const sum = new THREE.Vector3();
    let count = 0;
    for (let item = 0; item < skin.length; item += 3) {
      if (!inBand(item) || (skin[item] - midX) * side < root) continue;
      sum.x += skin[item];
      sum.y += skin[item + 1];
      sum.z += skin[item + 2];
      count += 1;
    }
    if (count < 3) continue;
    ears.push({ center: sum.divideScalar(count), side, rootX: midX + side * root });
  }
  return ears.map((ear) => Object.freeze(ear));
}

/** 얼굴 기준점을 잰다. 머리 본도 눈 메시도 없으면 null(조형 불가). */
export function measureStudioVrmAdaptiveFaceLandmarks(
  vrm: StudioVrmHeadMeasureTarget,
  sources: readonly StudioVrmAdaptiveFaceLandmarkSource[],
): StudioVrmAdaptiveFaceLandmarks | null {
  const eyeSources = sources.filter((source) => source.role === "eye" || source.role === "iris");
  const candidates = [
    eyeSources.filter((source) => source.role === "eye" && SCLERA_NAMES.test(source.names)),
    eyeSources.filter((source) => source.role === "iris" && IRIS_CORE_NAMES.test(source.names)),
    eyeSources.filter((source) => !EYE_OVERLAY_NAMES.test(source.names)),
  ];
  let source: StudioVrmAdaptiveFaceLandmarks["source"] = "mesh";
  let eyes: readonly [StudioVrmAdaptiveFaceEye, StudioVrmAdaptiveFaceEye] | null = null;
  let midX = 0;
  for (const candidate of candidates) {
    if (candidate.length === 0) continue;
    const points = collectPoints(candidate);
    midX = midlineX(points);
    eyes = measurePair(points, midX);
    if (eyes) break;
  }

  const skin = collectPoints(sources.filter((entry) => entry.role === "skin" || entry.role === "ear"));
  if (!eyes) {
    const fallback = fallbackEyes(vrm) ?? boundsEyes(skin);
    if (!fallback) return null;
    source = fallback.source;
    const [a, b] = fallback.centers;
    midX = (a.x + b.x) / 2;
    const unit = Math.max(1e-4, a.distanceTo(b));
    const toEye = (center: THREE.Vector3): StudioVrmAdaptiveFaceEye => Object.freeze({
      center: center.clone(),
      side: center.x >= midX ? 1 : -1,
      halfWidth: unit * 0.3,
      halfHeight: unit * 0.2,
      minZ: center.z,
      maxZ: center.z,
    });
    eyes = [toEye(a), toEye(b)];
  }

  const eyeMid = eyes[0].center.clone().add(eyes[1].center).multiplyScalar(0.5);
  const frontSign = resolveFrontSign(vrm, eyeMid);
  const unit = Math.max(1e-4, eyes[0].center.distanceTo(eyes[1].center));

  if (source === "mesh") {
    // 상자 중심 깊이는 옆으로 휘어 들어간 흰자 뒤쪽까지 평균낸 값이라 표면보다 깊다. 앞면 기준으로 둔다.
    for (const eye of eyes) {
      eye.center.z = (frontSign > 0 ? eye.maxZ : eye.minZ) - frontSign * unit * 0.1;
    }
  } else {
    // 눈 본은 안구 회전 중심이라 표면보다 뒤에 있다. 바로 앞 피부 표면까지 당긴다.
    for (const eye of eyes) {
      const surface = maxDepthNear(skin, frontSign, (x, y) =>
        Math.abs(x - eye.center.x) < unit * 0.2 && Math.abs(y - eye.center.y) < unit * 0.2);
      if (surface && surface.z * frontSign > eye.center.z * frontSign) {
        eye.center.z = surface.z - frontSign * unit * 0.05;
      }
    }
  }
  eyeMid.copy(eyes[0].center).add(eyes[1].center).multiplyScalar(0.5);

  const eyeY = eyeMid.y;
  const irisPoints = collectPoints(sources.filter((entry) => entry.role === "iris" && IRIS_CORE_NAMES.test(entry.names)));
  const irises = irisPoints.length > 0 ? measurePair(irisPoints, midX) ?? [] : [];

  const mouthSources = sources.filter((entry) => entry.role === "skin" && MOUTH_NAMES.test(entry.names));
  const mouthBox = mouthSources.length > 0 ? new THREE.Box3() : null;
  if (mouthBox) {
    const points = collectPoints(mouthSources);
    for (let item = 0; item < points.length; item += 3) {
      mouthBox.expandByPoint(new THREE.Vector3(points[item], points[item + 1], points[item + 2]));
    }
  }
  const mouthUsable = mouthBox && !mouthBox.isEmpty()
    && mouthBox.max.y < eyeY && mouthBox.getSize(new THREE.Vector3()).x < unit * 1.2;
  const mouthY = mouthUsable && mouthBox ? mouthBox.getCenter(new THREE.Vector3()).y : eyeY - unit * 0.68;
  const mouthHalfWidth = mouthUsable && mouthBox ? mouthBox.getSize(new THREE.Vector3()).x / 2 : unit * 0.28;
  const faceDepth = eyeMid.z * frontSign;
  const mouthSurface = maxDepthNear(skin, frontSign, (x, y) =>
    Math.abs(x - midX) < unit * 0.15 && Math.abs(y - mouthY) < unit * 0.08);
  const mouth = new THREE.Vector3(
    midX,
    mouthY,
    mouthSurface ? mouthSurface.z : frontSign * (faceDepth + unit * 0.06),
  );

  // 코끝: 눈 아래~입 위 정중선 띠에서 가장 앞으로 나온 피부 정점.
  const noseTop = eyeY - unit * 0.15;
  const noseBottom = Math.min(noseTop, mouthY + unit * 0.12);
  const noseTip = maxDepthNear(skin, frontSign, (x, y) =>
    Math.abs(x - midX) < unit * 0.12 && y <= noseTop && y >= noseBottom);
  const nose = noseTip ?? new THREE.Vector3(midX, eyeY - unit * 0.45, frontSign * (faceDepth + unit * 0.1));

  return Object.freeze({
    source,
    frontSign,
    midX,
    unit,
    eyes,
    irises,
    nose,
    mouth,
    mouthHalfWidth,
    ears: measureEars(skin, eyes, midX, unit, frontSign),
  });
}
