import * as THREE from "three";

import { shortHairSampler } from "./studio-vrm-short-hair-fit";
import type { ShortHairLock } from "./studio-vrm-short-hair";
import { createStudioVrmScalpLockSampler } from "./studio-vrm-hair-surface-fit";

import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import type { StudioVrmAuthoredHairSpine } from "./studio-vrm-authored-hair-geometry";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";

/** 굵은 앞다발과 목덜미의 가는 끝까지 두상 표면을 따라가는 경로를 만든다. */
export function fitShortHairSpine(part: AvatarForgeHairPart, path: ShortHairLock, fit: StudioVrmHeadFit): StudioVrmAuthoredHairSpine {
  const sample = shortHairSampler(part, path, fit);
  const points: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const position = sample.point(i / 24);
    points.push(new THREE.Vector3(...position));
    normals.push(new THREE.Vector3(...sample.normal(position)).normalize());
  }
  return { points, normals, halfWidth: sample.halfWidth, thickness: sample.thickness };
}

/**
 * 옆·뒷머리는 둥근 두피에서 자라다가 귀 아래에서 수직으로 떨어진다.
 * 행렬 하나로 곧게 세우면 옆과 뒤에서 넓은 직사각형 뿌리와 캡 사이의 틈이 드러난다.
 * 원본 파츠의 끝 위치와 길이를 살리고, 두상 로컬 타원체를 따라 뿌리에서 끝까지 단면을 돌린다.
 */
export function fitStudioVrmHairLockSpine(
  part: AvatarForgeHairPart,
  fit: StudioVrmHeadFit,
  placement: { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 },
): StudioVrmAuthoredHairSpine {
  const { position, quaternion, scale } = placement;
  const tip = new THREE.Vector3(0, -Math.abs(scale.y), 0).applyQuaternion(quaternion).add(position);
  const sample = createStudioVrmScalpLockSampler(part, fit, [position.x, position.y, position.z], tip.y);
  const points: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  // 쇄골로 더 깊이 감기는 반묶음은 끝이 겹치므로 가닥 두께를 더 남긴다.
  const margin = part.id.startsWith("halfup-side-") ? 0.055 : 0.075;
  const relief = part.role === "side" && part.position[2] > 0 && fit.chestSupport
    ? THREE.MathUtils.clamp(fit.chestSupport - (fit.chestDepth ?? 1.11) - margin, 0, 0.32)
    : 0;
  const hem = part.id.startsWith("wavy-side-") && fit.chestHem
    ? THREE.MathUtils.clamp(fit.chestHem - Math.max(fit.chestDepth ?? 1.11, fit.chestSupport ?? 0), 0, 0.1)
    : 0;
  // 볼을 감싼 잔머리만 옷깃 높이에 맞춰 쇄골 앞쪽으로 보내고, 귀 뒤로 넘긴 가닥은 고정한다.
  const collar = part.id.startsWith("cheek-wisp-") && part.position[2] > 0 && fit.chestDepth
    ? 0.012 + 0.1 * (1 - THREE.MathUtils.smoothstep(fit.collarTop ?? 1.3, 1.1, 1.3))
    : 0;
  const ear = part.id.startsWith("side-layer-") ? fit.earClearance : 0;
  for (let index = 0; index <= 20; index += 1) {
    const { point, normal } = sample(index / 20);
    const center = new THREE.Vector3(...point);
    const drop = (fit.center[1] - center.y) / fit.radiusY;
    if (ear) {
      const arc = THREE.MathUtils.smoothstep(drop, -0.08, 0.24) * (1 - THREE.MathUtils.smoothstep(drop, 0.27, 0.65));
      center.x += Math.sign(center.x - fit.center[0]) * fit.radiusX * ear * arc;
    }
    if (collar) center.z += fit.frontSign * fit.radiusZ * collar * THREE.MathUtils.smoothstep(drop, 0.76, 1.12);
    if (hem) center.z += fit.frontSign * fit.radiusZ * hem * THREE.MathUtils.smoothstep(drop, 2.35, 3.31);
    if (relief) {
      const lift = THREE.MathUtils.smoothstep(drop, 0.94, 2.05);
      const settle = 1 - 0.52 * THREE.MathUtils.smoothstep(drop, 2.32, 3.38);
      center.z += fit.frontSign * fit.radiusZ * relief * lift * settle;
    }
    points.push(center);
    normals.push(new THREE.Vector3(...normal).normalize());
  }
  return { points, normals, halfWidth: Math.abs(scale.x), thickness: Math.abs(scale.z) };
}

type HairAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** 최초 생성과 병합 후 재채색에서 동일한 두피 격자를 보간한다. */
export function createStudioVrmHairRootBlend(
  target: HairAttribute, cap: HairAttribute, columns: number, rows: number, capOffset = 0, normalize = false,
) {
  const value = new THREE.Vector3(), surface = new THREE.Vector3(), sample = new THREE.Vector3();
  return (i: number, col: number, row: number, blend: number) => {
    const x = Math.min(columns - 1, Math.floor(col)), y = Math.min(rows - 1, Math.floor(row));
    surface.set(0, 0, 0);
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        const j = capOffset + (y + dy) * (columns + 1) + x + dx;
        const w = (dx ? col - x : 1 - col + x) * (dy ? row - y : 1 - row + y);
        surface.addScaledVector(sample.fromBufferAttribute(cap, j), w);
      }
    }
    if (normalize) surface.normalize();
    value.fromBufferAttribute(target, i).lerp(surface, blend);
    if (normalize) value.normalize();
    target.setXYZ(i, value.x, value.y, value.z);
  };
}

/**
 * 캡과 만나는 가닥의 조명 법선과 바탕색을 같은 두피 표면에서 가져온다.
 * 불투명 셀 재질에서도 뿌리마다 하얀 테두리·어두운 반달이 생기지 않는다.
 */
export function blendStudioVrmHairRoots(
  locks: THREE.BufferGeometry,
  cap: THREE.BufferGeometry,
  capMatrix: THREE.Matrix4,
  columns: number,
  rows: number,
  thetaAt: (facing: number) => number,
  colorWeight: number,
  samples?: number[],
  normalCount = Infinity,
): void {
  const inverse = capMatrix.clone().invert();
  const position = locks.getAttribute("position");
  const normal = createStudioVrmHairRootBlend(locks.getAttribute("normal"), cap.getAttribute("normal"), columns, rows, 0, true);
  const color = colorWeight ? createStudioVrmHairRootBlend(locks.getAttribute("color"), cap.getAttribute("color"), columns, rows) : null;
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(inverse);
    const r = p.length();
    if (r < 0.78 || r > 1.19) continue;
    const phi = THREE.MathUtils.euclideanModulo(Math.atan2(p.z, -p.x) - Math.PI / 2, 2 * Math.PI);
    const theta = Math.acos(THREE.MathUtils.clamp(p.y / r, -1, 1));
    const edge = thetaAt(Math.cos(phi));
    const nearSurface = 1 - THREE.MathUtils.smoothstep(Math.abs(r - 1), 0.07, 0.19);
    const blend = nearSurface * (1 - THREE.MathUtils.smoothstep(theta - edge, -0.04, 0.26));
    if (blend <= 0) continue;
    const col = columns * phi / (2 * Math.PI);
    const row = Math.min(rows, rows * theta / edge);
    if (i < normalCount) normal(i, col, row, blend);
    color?.(i, col, row, blend * colorWeight);
    // 다른 색으로 갈라진 가닥도 염색을 지우면 두피색에 다시 녹아야 한다.
    samples?.push(i, col, row, blend);
  }
}

/** 양갈래는 귀 뒤에 묶고 목 높이부터 어깨 뒤로 흘린다. 몸을 통과해 끝만 다시 보이는 것을 막는다. */
export function fitStudioVrmTwinTailSpine(part: AvatarForgeHairPart, fit: StudioVrmHeadFit): StudioVrmAuthoredHairSpine {
  const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
  const side = Math.sign(part.position[0]) * frontSign;
  const height = (part.position[1] - 0.18) / 0.46;
  const halfLength = Math.abs(part.scale[1]) / 0.46;
  const root = THREE.MathUtils.clamp(height + halfLength, -0.54, 0.76);
  const tip = height - halfLength;
  const rootRadius = Math.sqrt(1 - root * root);
  const points: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const y = THREE.MathUtils.lerp(root, tip, t);
    const lift = Math.sin(t * Math.PI);
    const clearShoulder = THREE.MathUtils.smoothstep(root - y, 0, Math.max(0.45, root + 1.22));
    const x = THREE.MathUtils.lerp(rootRadius * 0.89, 1.08, t) + lift * (0.26 + 0.16 * Math.abs(part.curl));
    const depth = THREE.MathUtils.lerp(rootRadius * 0.38, 1.46, clearShoulder) + lift * 0.08;
    points.push(new THREE.Vector3(cx + side * radiusX * x, cy + radiusY * y, cz - frontSign * radiusZ * depth));
    normals.push(new THREE.Vector3(side * 0.66, 0, -frontSign).normalize());
  }
  return { points, normals, halfWidth: Math.abs(part.scale[0]) * radiusX / 0.56, thickness: Math.abs(part.scale[2]) * radiusZ / 0.54 };
}

/** 삐침머리의 굵은 쪽은 정수리 안에서 시작하고 가는 끝이 바깥으로 고개를 숙인다. */
export function fitStudioVrmCrownCurl(part: AvatarForgeHairPart, fit: StudioVrmHeadFit): StudioVrmAuthoredHairSpine {
  const { center: [x, y, z], radiusX, radiusY, radiusZ, frontSign } = fit;
  const length = THREE.MathUtils.clamp(Math.abs(part.scale[1]) / 0.46, 0.2, 0.8);
  const at = (dx: number, dy: number, dz: number) => new THREE.Vector3(
    x + frontSign * radiusX * dx, y + radiusY * dy, z + frontSign * radiusZ * dz,
  );
  const points = new THREE.CubicBezierCurve3(
    at(-0.12, 0.95, -0.08),
    at(-0.1, 1.14 + 0.66 * length, -0.06),
    at(0.78 * length, 1.12 + 0.45 * length, 0.03),
    at(0.93 * length, 1.04 + 0.13 * length, 0.1),
  ).getPoints(16);
  return {
    points, normals: points.map(() => new THREE.Vector3(0, 0, frontSign)),
    halfWidth: Math.abs(part.scale[0]) * radiusX / 0.75, thickness: Math.abs(part.scale[2]) * radiusZ / 0.68,
  };
}

/** 두상에서 옷까지 완만하게 굽힌다. 겹가닥은 같은 곡면에 붙이되 원래의 두께와 순서를 유지한다. */
function drapeOnMeasuredBack(
  geometry: THREE.BufferGeometry, fit: StudioVrmHeadFit, profile: NonNullable<StudioVrmHeadFit["backProfile"]>,
) {
  const { center, radiusX, radiusY, radiusZ, frontSign } = fit;
  const clamp = THREE.MathUtils.clamp;
  const ramp = (t: number) => t * t * (3 - 2 * t);
  const slope = (t: number) => 6 * t * (1 - t);
  const shoulder = clamp(profile.shoulder, 0.68, 1.78);
  const incline = clamp((profile.lower - shoulder) / 2.25, -0.1, 0.4);
  const curve = clamp(profile.blades - shoulder - incline, 0, 0.2);
  const cape = THREE.MathUtils.smoothstep(shoulder, 0.88, 1.5);
  const petite = 1 - THREE.MathUtils.smoothstep(fit.torsoRatio ?? 1, 0.5, 0.95);
  const wrap = 0.035 + 0.27 * cape + 0.19 * petite;
  const shoulderRound = 0.23 - 0.1 * cape - 0.13 * petite;
  const margin = 0.14 - 0.065 * Math.max(cape, petite);
  const taper = 0.1 + 0.18 * cape;
  const reach = clamp(fit.collarTop ?? 1.52, 0.95, 1.52);
  const span = THREE.MathUtils.lerp(1.92 - 0.22 * petite, reach, cape) - 0.26;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const h = (center[1] - position.getY(i)) / radiusY;
    const d = (center[2] - position.getZ(i)) * frontSign / radiusZ;
    if (h <= 0.26 || d <= 0.08) continue;
    const x = (position.getX(i) - center[0]) / radiusX;
    const side = 1 + 0.5 * x * x;
    // 어깨 곡선과 등판 기울기를 이어 망토 끝까지 같은 간격으로 내려간다.
    const shoulderT = clamp((h - 1.25) / 0.5, 0, 1);
    const run = (h - 1.25) * shoulderT - 0.25 * shoulderT * shoulderT;
    const backT = clamp(h - 1.3, 0, 1);
    const hem = clamp((h - 2.2) / 1.35, 0, 1);
    const settle = ramp(hem);
    const compress = 0.4 + 0.1 * cape + taper * settle;
    const round = wrap + shoulderRound * (1 - ramp(backT));
    const depth = shoulder + incline * run + curve * ramp(backT) - round * x * x / side;
    const offset = clamp(depth + margin - 0.92 - 0.05 * cape * settle, -0.41, 1.76);
    const follow = offset > -0.41 && offset < 1.76 ? 1 : 0;
    // 앞쪽은 고정하고 뒤쪽은 원래 깊이 차를 일부 남겨서 곡면 안팎이 뒤집히지 않게 한다.
    const t = Math.min(1, (d - 0.08) / 0.84);
    const weight = clamp((h - 0.26) / span, 0, 1);
    const blend = ramp(weight);
    const delta = offset * ramp(t) - compress * (d - 0.92) * t * t;
    position.setZ(i, position.getZ(i) - frontSign * radiusZ * blend * delta);
    const dx = frontSign * radiusZ / radiusX * follow * blend * ramp(t) * round * 2 * x / (side * side);
    const settleSlope = slope(hem) / 1.35;
    const depthSlope = incline * shoulderT + (curve + shoulderRound * x * x / side) * slope(backT) - 0.05 * cape * settleSlope;
    const dy = frontSign * radiusZ / radiusY * (slope(weight) * delta / span
      + blend * (follow * ramp(t) * depthSlope - taper * settleSlope * (d - 0.92) * t * t));
    const dz = 1 + blend * (offset * slope(t) / 0.84 - compress * (t * t + 2 * t * (t - 1)));
    n.fromBufferAttribute(normal, i);
    n.set(dz * n.x - dx * n.z, dz * n.y - dy * n.z, n.z).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

/** 두꺼운 망토 위로 겉가닥과 속머리를 같이 굽힌다. 뿌리와 앞머리는 움직이지 않는다. */
export function clearStudioVrmHairCollar(geometry: THREE.BufferGeometry, fit: StudioVrmHeadFit): void {
  const { center, frontSign, radiusY, radiusZ, backClearance: clearance } = fit;
  const position = geometry.getAttribute("position");
  if (fit.backProfile) {
    for (let i = 0; i < position.count; i++) {
      if ((center[1] - position.getY(i)) / radiusY > 1.78 && (center[2] - position.getZ(i)) * frontSign > 0.25 * radiusZ) {
        return drapeOnMeasuredBack(geometry, fit, fit.backProfile);
      }
    }
  }
  if (!clearance || clearance <= 0) return;
  const collar = Math.min(clearance, fit.collarClearance ?? 0);
  const coat = clearance - collar;
  const top = fit.collarTop ?? 0.92;
  let contact = 1, lift = 0;
  if (collar && fit.collarTop !== undefined) {
    // 앞머리나 광대 옆 가닥이 길어도 짧은 뒷머리까지 망토 뒤로 당기지 않는다.
    let reach = 0;
    for (let i = 0; i < position.count && reach < top + 0.2; i++) {
      if ((center[2] - position.getZ(i)) * frontSign > 0.25 * radiusZ) {
        reach = Math.max(reach, (center[1] - position.getY(i)) / radiusY);
      }
    }
    if (reach <= top - 0.05) return;
    // 끝만 걸치는 단발은 옷깃 위에 얹고, 어깨 아래로 내려갈 때부터 등 뒤로 흘린다.
    contact = THREE.MathUtils.smoothstep(reach, top + 0.05, top + 0.2);
    lift = (reach - top + 0.05) * (1 - contact);
  }
  const neckEnd = Math.max(0.6, top);
  const backStart = neckEnd - 0.02;
  const backSpan = 3.5 - backStart;
  const normal = geometry.getAttribute("normal");
  const n = new THREE.Vector3();
  const ramp = (value: number) => value * value * (3 - 2 * value);
  const slope = (value: number) => 6 * value * (1 - value);
  for (let i = 0; i < position.count; i++) {
    const h = (center[1] - position.getY(i)) / radiusY;
    const depth = (center[2] - position.getZ(i)) * frontSign / radiusZ;
    if (h <= 0 || depth <= 0.05) continue;
    const neck = Math.min(1, h / neckEnd);
    const back = THREE.MathUtils.clamp((h - backStart) / backSpan, 0, 1);
    const weight = Math.min(1, (depth - 0.05) / 0.55);
    const shift = contact * (collar * ramp(neck) + coat * ramp(back));
    position.setZ(i, position.getZ(i) - frontSign * radiusZ * shift * ramp(weight));
    if (lift) position.setY(i, position.getY(i) + radiusY * lift * ramp(neck) * ramp(weight));
    // 법선을 다시 평균하면 가르마와 헤어라인이 드러나므로 같은 곡면의 기울기로 돌린다.
    const dy = frontSign * radiusZ / radiusY * ramp(weight)
      * contact * (collar * slope(neck) / neckEnd + coat * slope(back) / backSpan);
    const dz = 1 + shift * slope(weight) / 0.55;
    n.fromBufferAttribute(normal, i);
    // 변형의 역전치를 법선에 적용한다. 위로 올라온 끝의 하이라이트도 굽힌 방향을 따른다.
    const yy = 1 - lift * slope(neck) * ramp(weight) / neckEnd;
    const yz = -frontSign * radiusY / radiusZ * lift * ramp(neck) * slope(weight) / 0.55;
    const determinant = yy * dz - yz * dy;
    n.set(n.x * determinant, dz * n.y - dy * n.z, yy * n.z - yz * n.y);
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}
