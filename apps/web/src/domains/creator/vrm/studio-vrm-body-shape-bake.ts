/**
 * 생성 VRM 의 체형 둘레 굽기.
 *
 * 생성기는 `state.proportions` 를 리그 · 메시에 구워 내보내고(studio-vrm-humanoid-mesh), 내보낸 파일은 뷰포트에서
 * 새 중립 조형 상태로 다시 열린다(useStudioVrmPoserInstall 의 `installVrm`). 둘레도 같은 규칙을 따른다 — 생성할 때
 * 런타임과 같은 코어로 정점 · 법선에 굽고, 다시 연 모델에서는 둘레 런타임이 중립이라 두 번 적용되지 않는다.
 * 생성 메시는 rest 월드 좌표로 저작되고 IBM 이 이동만 담으므로 저작 좌표가 곧 바인드 공간이다.
 *
 * 몸(과 얼굴)은 자기 스킨 가중치로 굽는다. 옷 · 신발 · 머리카락은 아래 살갗의 가중치를 빌려(살갗 가중치 전이,
 * studio-vrm-body-shape-transfer) 자기 자리에서 같은 장을 받고, 살갗 바닥 보정으로 아래 살갗 면보다 덜 나가지
 * 않으므로 살갗과의 여유를 지킨다. 치마 · 헤어 조인트도 같은 규칙으로 옮기고 로컬 이동과 IBM 을 다시 세우므로
 * 스프링 충돌이 천이 실제로 있는 자리에서 일어난다.
 * 내보내는 콜라이더 반경은 {@link createStudioVrmBakedColliderFactor} 로 런타임 어댑터와 같은 배율을 받는다.
 */

import {
  STUDIO_VRM_BODY_SHAPE_KEYS,
  computeStudioVrmBodyShapeMorphs,
  resolveStudioVrmBodyShapeColliderFactor,
  resolveStudioVrmBodyShapeLayout,
  resolveStudioVrmBodyShapeRegionWeights,
  studioVrmBodyShapeInfluence,
  type StudioVrmBodyShape,
  type StudioVrmBodyShapeLayout,
} from "./studio-vrm-body-shape-core";
import {
  STUDIO_VRM_SKIN_TRANSFER_INFLUENCES,
  createStudioVrmSkinFloor,
  createStudioVrmSkinWeightTransfer,
  type StudioVrmSkinTransferReach,
} from "./studio-vrm-body-shape-transfer";
import { studioVrmBodyUnit } from "./studio-vrm-humanoid-body-frame";
import { computeWeldedSmoothNormals } from "./studio-vrm-humanoid-mesh-geometry";
import { STUDIO_VRM_RIG_BONES, type StudioVrmRig } from "./studio-vrm-humanoid-rig";

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type { StudioVrmExportPrimitive } from "./studio-vrm-export-plan";
import type { StudioVrmSkirtRig } from "./studio-vrm-generate-skirt-rig";
import type { StudioVrmHairRig } from "./studio-vrm-hair-rig";
import type { StudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";

type Vec3 = readonly [number, number, number];

/** 살갗 가중치를 거리와 무관하게 빌리는 파츠 — 몸에 맞춰 지은 옷이라 여유가 어디서나 그대로여야 한다. */
const GARMENT_PARTS = new Set(["Tops", "Bottoms", "Shoes"]);
/** 머리카락은 살갗 가까이(몸 단위 0.02)만 전부 따르고 0.05 에서 놓는다. 몸에서 떨어져 늘어진 가닥은 그대로다. */
const HAIR_REACH = { full: 0.02, zero: 0.05 } as const;
/** 전이가 가장 가까운 살갗 정점 너머로 섞는 폭(몸 단위). 몸 메시 정점 간격(약 0.017)보다 넓다. */
const TRANSFER_BAND = 0.025;
/** 살갗 바닥 보정이 보는 거리(몸 단위). 둘레가 살갗을 미는 거리(±1 에서 최대 약 0.015)보다 넉넉하다. */
const FLOOR_RADIUS = 0.02;

function rigLayout(rig: StudioVrmRig): StudioVrmBodyShapeLayout | null {
  const joints: Partial<Record<StudioHumanoidBoneName, Vec3>> = {};
  for (const bone of STUDIO_VRM_RIG_BONES) joints[bone] = rig.worldRest[bone];
  return resolveStudioVrmBodyShapeLayout(joints);
}

/**
 * 구운 둘레에 맞춘 콜라이더 반경 배율 — 런타임 어댑터가 둘레를 적용할 때 콜라이더에 곱하는 것과 같은 규칙(그
 * 점이 속한 부위의 둘레 배율). 중립이거나 레이아웃을 세울 수 없으면 늘 1 이다.
 */
export function createStudioVrmBakedColliderFactor(
  rig: StudioVrmRig,
  bodyShape: StudioVrmBodyShape | undefined,
): (bone: StudioHumanoidBoneName, point: Vec3) => number {
  const active = STUDIO_VRM_BODY_SHAPE_KEYS.some((key) => studioVrmBodyShapeInfluence(bodyShape, key) !== 0);
  const layout = active ? rigLayout(rig) : null;
  if (!layout) return () => 1;
  return (bone, point) => resolveStudioVrmBodyShapeColliderFactor(bodyShape, resolveStudioVrmBodyShapeRegionWeights(layout, bone, point));
}

const add = (a: Vec3, b: Vec3): [number, number, number] => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const ZERO: Vec3 = [0, 0, 0];

/** 치마 조인트를 옮기고(`deltas` 는 펼친 조인트 순서) 로컬 이동을 다시 맞춘다. 체인 뿌리의 부모 `hips` 는 그대로다. */
function moveSkirtJoints(skirt: StudioVrmSkirtRig, deltas: readonly Vec3[]): StudioVrmSkirtRig {
  const chains = skirt.chains.map((chain) => {
    let parent = ZERO;
    const joints = chain.joints.map((joint, step) => {
      const delta = deltas[chain.jointOffset + step] ?? ZERO;
      const moved = { ...joint, worldRest: add(joint.worldRest, delta), localTranslation: add(joint.localTranslation, sub(delta, parent)) };
      parent = delta;
      return moved;
    });
    return { ...chain, joints };
  });
  return { ...skirt, chains, joints: chains.flatMap((chain) => chain.joints) };
}

/**
 * 헤어 조인트를 옮기고 로컬 이동을 다시 맞춘다. 0번 고정 앵커는 머리에 남긴다. 앵커와 체인 첫 조인트의 부모는
 * 역스케일 피벗(월드 선형부가 항등)이라 로컬 이동이 월드 차이만큼 바뀐다.
 */
function moveHairJoints(hair: StudioVrmHairRig, moves: readonly Vec3[]): StudioVrmHairRig {
  const deltas = hair.joints.map((_joint, index) => (index === 0 ? ZERO : moves[index] ?? ZERO));
  if (deltas.every((delta) => delta.every((value) => value === 0))) return hair;
  const roots = new Set(hair.chains.map((chain) => chain.jointOffset));
  const joints = hair.joints.map((joint, index) => {
    const parent = index === 0 || roots.has(index) ? ZERO : deltas[index - 1]!;
    return { ...joint, worldRest: add(joint.worldRest, deltas[index]!), localTranslation: add(joint.localTranslation, sub(deltas[index]!, parent)) };
  });
  const chains = hair.chains.map((chain) => ({ ...chain, joints: joints.slice(chain.jointOffset, chain.jointOffset + chain.joints.length) }));
  return { ...hair, joints, chains };
}

/** 둘레 값을 생성 메시의 정점 · 법선(과 치마 · 헤어 조인트)에 굽는다. 중립이면 입력을 그대로 돌려준다. */
export function bakeStudioVrmBodyShape(
  humanoid: StudioVrmHumanoidMesh,
  bodyShape: StudioVrmBodyShape | undefined,
): StudioVrmHumanoidMesh {
  const keys = STUDIO_VRM_BODY_SHAPE_KEYS.filter((key) => studioVrmBodyShapeInfluence(bodyShape, key) !== 0);
  if (keys.length === 0) return humanoid;
  const layout = rigLayout(humanoid.rig);
  if (!layout) return humanoid;
  // 스킨 관절 순서(studio-vrm-generate-recipe): 리그 본 → 헤어 조인트(`head` 아래 피벗) → 치마 조인트(`hips` 아래).
  // 런타임처럼 사람형이 아닌 조인트는 가장 가까운 사람형 조상을 따른다.
  const jointRegions: readonly StudioHumanoidBoneName[] = [
    ...STUDIO_VRM_RIG_BONES,
    ...Array.from({ length: humanoid.hairRig?.joints.length ?? 0 }, () => "head" as const),
    ...Array.from({ length: humanoid.skirtRig?.joints.length ?? 0 }, () => "hips" as const),
  ];

  /** 둘레 모프를 구한다. `skin` 을 주면 그 가중치(전이한 살갗 가중치)로, 아니면 정점 자신의 스킨으로. */
  const morphsOf = (
    positions: ArrayLike<number>,
    normals: ArrayLike<number> | null,
    skin: { readonly joints: ArrayLike<number>; readonly weights: ArrayLike<number>; readonly influences: number },
  ) => computeStudioVrmBodyShapeMorphs({
    positions,
    normals,
    skinIndices: skin.joints,
    skinWeights: skin.weights,
    influences: skin.influences,
    jointRegions,
    layout,
  }, keys);
  const bake = (primitive: StudioVrmExportPrimitive, skin = primitive.joints && primitive.weights
    ? { joints: primitive.joints, weights: primitive.weights, influences: 4 }
    : null): StudioVrmExportPrimitive => {
    if (!skin) return primitive;
    const morphs = morphsOf(primitive.positions, primitive.normals ?? null, skin);
    if (morphs.length === 0) return primitive;
    const positions = Float32Array.from(primitive.positions);
    const normals = primitive.normals ? Float32Array.from(primitive.normals) : null;
    for (const morph of morphs) {
      const influence = studioVrmBodyShapeInfluence(bodyShape, morph.key);
      for (let index = 0; index < positions.length; index += 1) positions[index] += influence * morph.positions[index]!;
      if (!normals || !morph.normals) continue;
      for (let index = 0; index < normals.length; index += 1) normals[index] += influence * morph.normals[index]!;
    }
    // 런타임은 법선 모프를 더한 뒤 셰이더가 정규화한다. 구울 때는 여기서 같은 정규화를 한다.
    for (let index = 0; normals && index + 2 < normals.length; index += 3) {
      const length = Math.hypot(normals[index]!, normals[index + 1]!, normals[index + 2]!);
      if (length > 1e-12) for (let axis = 0; axis < 3; axis += 1) normals[index + axis] /= length;
    }
    return { ...primitive, positions, ...(normals ? { normals } : {}) };
  };

  // 몸 파트의 정점과 스킨이 전이의 원천이다. 몸이 없으면(이론상) 모든 파트가 자기 스킨을 쓴다.
  const body = humanoid.parts.find((part) => part.nodeName === "Body");
  const sourcePositions: number[] = [];
  const sourceJoints: number[] = [];
  const sourceWeights: number[] = [];
  for (const primitive of body?.primitives ?? []) {
    if (!primitive.joints || !primitive.weights) continue;
    for (let index = 0; index < primitive.positions.length; index += 1) sourcePositions.push(primitive.positions[index]!);
    for (let index = 0; index < primitive.joints.length; index += 1) sourceJoints.push(primitive.joints[index]!);
    for (let index = 0; index < primitive.weights.length; index += 1) sourceWeights.push(primitive.weights[index]!);
  }
  const unit = studioVrmBodyUnit(humanoid.rig);
  const weightTransfer = sourcePositions.length > 0
    ? createStudioVrmSkinWeightTransfer(sourcePositions, sourceJoints, sourceWeights, TRANSFER_BAND * unit)
    : null;
  const hairReach: StudioVrmSkinTransferReach = { full: HAIR_REACH.full * unit, zero: HAIR_REACH.zero * unit };
  const reachOf = (name: string): StudioVrmSkinTransferReach | undefined | false => {
    if (!weightTransfer) return false;
    if (name === "Hair") return hairReach;
    return GARMENT_PARTS.has(name) ? undefined : false;
  };
  const borrowed = (points: ArrayLike<number>, reach: StudioVrmSkinTransferReach | undefined) => ({
    ...weightTransfer!.transfer(points, reach),
    influences: STUDIO_VRM_SKIN_TRANSFER_INFLUENCES,
  });
  /**
   * 치마 뿌리 링 아래(흔들리는 천)는 골반 · 가까운 허벅지 장 가운데 **바깥으로** 가장 많이 미는 만큼만 몸 중심축에서
   * 바깥으로 옮긴다. 안으로는 옮기지 않는다 — 골반 너비 −1 은 골반만 좁히고 허벅지는 그대로라 천을 골반에 맞춰
   * 좁히면 보폭에서 허벅지가 천을 뚫는다. 허벅지 굵기는 천이 덮는 자리에서 허벅지 장을 받아 보폭 여유가 같은 비율로
   * 남는다. 뿌리 위(허리 · 엉덩이 링)는 다른 옷처럼 아래 살갗을 따른다.
   */
  const center = humanoid.rig.worldRest.hips;
  const legs = (["leftUpperLeg", "rightUpperLeg"] as const).map((bone) => ({
    bone,
    from: humanoid.rig.worldRest[bone],
    to: humanoid.rig.worldRest[bone === "leftUpperLeg" ? "leftLowerLeg" : "rightLowerLeg"],
  }));
  const axisDistance = (point: Vec3, leg: (typeof legs)[number]): number => {
    const axis = sub(leg.to, leg.from);
    const offset = sub(point, leg.from);
    const t = Math.min(1, Math.max(0, (offset[0] * axis[0] + offset[1] * axis[1] + offset[2] * axis[2]) / Math.max(1e-12, axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2)));
    return Math.hypot(offset[0] - axis[0] * t, offset[1] - axis[1] * t, offset[2] - axis[2] * t);
  };
  const regionDeltas = (flat: ArrayLike<number>, bone: StudioHumanoidBoneName): Float64Array => {
    const count = Math.floor(flat.length / 3);
    const joints = new Uint16Array(count * 4).map((_value, index) => (index % 4 === 0 ? STUDIO_VRM_RIG_BONES.indexOf(bone as never) : 0));
    const weights = new Float32Array(count * 4).map((_value, index) => (index % 4 === 0 ? 1 : 0));
    const delta = new Float64Array(count * 3);
    for (const morph of morphsOf(flat, null, { joints, weights, influences: 4 })) {
      const influence = studioVrmBodyShapeInfluence(bodyShape, morph.key);
      for (let index = 0; index < delta.length; index += 1) delta[index] += influence * morph.positions[index]!;
    }
    return delta;
  };
  /** 뿌리 링 아래 점들의 바깥쪽 변위(xyz 펼침). */
  const skirtOutward = (flat: ArrayLike<number>): Float64Array => {
    const hips = regionDeltas(flat, "hips");
    const thighs = legs.map((leg) => regionDeltas(flat, leg.bone));
    const out = new Float64Array(flat.length);
    for (let index = 0; index + 2 < flat.length; index += 3) {
      const point: Vec3 = [flat[index]!, flat[index + 1]!, flat[index + 2]!];
      const radial = Math.hypot(point[0] - center[0], point[2] - center[2]);
      if (radial < 1e-9) continue;
      const nx = (point[0] - center[0]) / radial;
      const nz = (point[2] - center[2]) / radial;
      const near = axisDistance(point, legs[0]!) <= axisDistance(point, legs[1]!) ? thighs[0]! : thighs[1]!;
      const push = Math.max(0, hips[index]! * nx + hips[index + 2]! * nz, near[index]! * nx + near[index + 2]! * nz);
      out[index] = push * nx;
      out[index + 2] = push * nz;
    }
    return out;
  };
  const rootY = humanoid.skirtRig?.plan.rootY ?? Number.NEGATIVE_INFINITY;
  const bakeSkirt = (primitive: StudioVrmExportPrimitive): StudioVrmExportPrimitive => {
    const upper = bake(primitive, borrowed(primitive.positions, undefined));
    const outward = skirtOutward(primitive.positions);
    const positions = Float32Array.from(upper.positions);
    for (let index = 0; index + 2 < positions.length; index += 3) {
      if (primitive.positions[index + 1]! > rootY) continue;
      for (let axis = 0; axis < 3; axis += 1) positions[index + axis] = primitive.positions[index + axis]! + outward[index + axis]!;
    }
    return { ...upper, positions };
  };
  // 살갗 바닥: 구운 몸 삼각형 면의 변위 · 법선(studio-vrm-body-shape-transfer).
  const bakedBody = body?.primitives.map((primitive) => bake(primitive)) ?? [];
  const floorPositions: number[] = [];
  const floorNormals: number[] = [];
  const floorIndices: number[] = [];
  const floorMoves: number[] = [];
  body?.primitives.forEach((primitive, index) => {
    const offset = floorPositions.length / 3;
    const count = primitive.positions.length / 3;
    if (!primitive.normals || !primitive.indices) return;
    for (let component = 0; component < count * 3; component += 1) {
      floorPositions.push(primitive.positions[component]!);
      floorNormals.push(primitive.normals[component]!);
      floorMoves.push(bakedBody[index]!.positions[component]! - primitive.positions[component]!);
    }
    for (let corner = 0; corner < primitive.indices.length; corner += 1) floorIndices.push(primitive.indices[corner]! + offset);
  });
  const floor = floorIndices.length > 0
    ? createStudioVrmSkinFloor(floorPositions, floorNormals, floorIndices, floorMoves, FLOOR_RADIUS * unit)
    : null;
  const withFloor = (original: StudioVrmExportPrimitive, moved: StudioVrmExportPrimitive): StudioVrmExportPrimitive => {
    if (!floor) return moved;
    const positions = Float32Array.from(moved.positions);
    const count = Math.floor(positions.length / 3);
    const moves = new Float64Array(count * 3);
    for (let index = 0; index < count * 3; index += 1) {
      moves[index] = positions[index]! - original.positions[index]!;
    }
    const extras = floor.extraBatch(original.positions, moves);
    for (let index = 0; index + 2 < count * 3; index += 3) {
      const ex = extras[index]!;
      const ey = extras[index + 1]!;
      const ez = extras[index + 2]!;
      if (ex === 0 && ey === 0 && ez === 0) {
        positions[index] = original.positions[index]! + moves[index]!;
        positions[index + 1] = original.positions[index + 1]! + moves[index + 1]!;
        positions[index + 2] = original.positions[index + 2]! + moves[index + 2]!;
      } else {
        positions[index] = original.positions[index]! + (moves[index]! + ex);
        positions[index + 1] = original.positions[index + 1]! + (moves[index + 1]! + ey);
        positions[index + 2] = original.positions[index + 2]! + (moves[index + 2]! + ez);
      }
    }
    return { ...moved, positions };
  };
  /**
   * 옷 · 머리카락은 치마 규칙 · 살갗 바닥 · 거리 감쇠가 빌린 장과 다른 변위를 주므로, 최종 위치에서 생성기와 같은
   * 규칙(같은 좌표를 용접한 면적 가중 매끈 법선)으로 법선을 다시 만든다. 위치가 그대로면 원래 법선을 둔다.
   */
  const renormal = (original: StudioVrmExportPrimitive, moved: StudioVrmExportPrimitive): StudioVrmExportPrimitive => {
    if (!moved.indices || !moved.normals) return moved;
    const positions = moved.positions;
    let changed = false;
    // float32 로 옮겨 담은 반올림(1e-7 m 아래)은 움직임이 아니다.
    for (let index = 0; !changed && index < positions.length; index += 1) changed = Math.abs(positions[index]! - original.positions[index]!) > 1e-7;
    if (!changed) return { ...moved, normals: original.normals };
    return { ...moved, normals: Float32Array.from(computeWeldedSmoothNormals(Array.from(positions), Array.from(moved.indices))) };
  };
  const parts = humanoid.parts.map((part) => {
    if (part === body) return { ...part, primitives: bakedBody };
    const reach = reachOf(part.nodeName);
    if (reach !== false && part.nodeName === "Bottoms" && humanoid.skirtRig) {
      return { ...part, primitives: part.primitives.map((primitive) => renormal(primitive, withFloor(primitive, bakeSkirt(primitive)))) };
    }
    return {
      ...part,
      primitives: part.primitives.map((primitive) => (reach === false
        ? bake(primitive)
        : renormal(primitive, withFloor(primitive, bake(primitive, borrowed(primitive.positions, reach)))))),
    };
  });

  const flooredBatch = (points: readonly Vec3[], flat: ArrayLike<number>, moves: Float64Array): Vec3[] => {
    const extras = floor && points.length > 0 ? floor.extraBatch(flat, moves) : null;
    return points.map((_point, index) => {
      const base = index * 3;
      const mx = moves[base]!;
      const my = moves[base + 1]!;
      const mz = moves[base + 2]!;
      if (!extras) return [mx, my, mz];
      const ex = extras[base]!;
      const ey = extras[base + 1]!;
      const ez = extras[base + 2]!;
      return ex === 0 && ey === 0 && ez === 0 ? [mx, my, mz] : [mx + ex, my + ey, mz + ez];
    });
  };
  /** 조인트 rest 위치마다 받을 변위(옷과 같은 규칙: 빌린 살갗 가중치로 자기 자리의 장). */
  const jointDeltas = (points: readonly Vec3[], reach: StudioVrmSkinTransferReach | undefined): Vec3[] => {
    const flat = points.flatMap((point) => [...point]);
    const delta = new Float64Array(flat.length);
    if (weightTransfer && flat.length > 0) {
      for (const morph of morphsOf(flat, null, borrowed(flat, reach))) {
        const influence = studioVrmBodyShapeInfluence(bodyShape, morph.key);
        for (let index = 0; index < delta.length; index += 1) delta[index] += influence * morph.positions[index]!;
      }
    }
    return flooredBatch(points, flat, delta);
  };
  /** 치마 조인트는 뿌리 링부터 아래라 천과 같은 바깥쪽 규칙(과 살갗 바닥)을 받는다. */
  const skirtJointDeltas = (points: readonly Vec3[]): Vec3[] => {
    const flat = points.flatMap((point) => [...point]);
    const outward = skirtOutward(flat);
    return flooredBatch(points, flat, outward);
  };
  const hairRig = humanoid.hairRig;
  const skirtRig = humanoid.skirtRig;
  return {
    ...humanoid,
    parts,
    hairRig: hairRig ? moveHairJoints(hairRig, jointDeltas(hairRig.joints.map((joint) => joint.worldRest), hairReach)) : null,
    skirtRig: skirtRig ? moveSkirtJoints(skirtRig, skirtJointDeltas(skirtRig.joints.map((joint) => joint.worldRest))) : null,
  };
}
