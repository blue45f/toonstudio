import { describe, expect, it } from "vitest";

import { STUDIO_HUMANOID_BONE_NAMES, type StudioHumanoidBoneName } from "../studio-humanoid-bones";

import {
  STUDIO_VRM_BODY_SHAPE_GAINS,
  STUDIO_VRM_BODY_SHAPE_KEYS,
  computeStudioVrmBodyShapeMorphs,
  resolveStudioVrmBodyShapeColliderFactor,
  resolveStudioVrmBodyShapeLayout,
  resolveStudioVrmBodyShapeRegionWeights,
  isStudioVrmBodyShapeEnvelope,
  sanitizeStudioVrmBodyShape,
  studioVrmBodyShapeInfluence,
  type StudioVrmBodyShape,
  type StudioVrmBodyShapeJoints,
  type StudioVrmBodyShapeKey,
} from "./studio-vrm-body-shape-core";
import {
  NEUTRAL_STUDIO_VRM_PROPORTIONS,
  STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
  resolveVrmProportionSkeleton,
} from "./studio-vrm-proportion-core";

type V = readonly [number, number, number];

/** 기준 골격(1.6 m, VRM 1.0 방향: +Z 정면, 캐릭터 왼쪽 +X)의 관절 위치. */
const REFERENCE_JOINTS: StudioVrmBodyShapeJoints = Object.fromEntries(
  [...resolveVrmProportionSkeleton(NEUTRAL_STUDIO_VRM_PROPORTIONS)].map(([name, node]) => [name, node.worldPosition]),
);

type Vertex = {
  readonly position: V;
  readonly normal?: V;
  readonly bones: readonly (readonly [StudioHumanoidBoneName, number])[];
};

/** 정점 목록 → 코어 입력. 스켈레톤 관절 번호는 사람형 본 순서를 그대로 쓴다. */
function meshInput(vertices: readonly Vertex[], joints: StudioVrmBodyShapeJoints = REFERENCE_JOINTS, bindMatrix?: readonly number[]) {
  const layout = resolveStudioVrmBodyShapeLayout(joints);
  if (!layout) throw new Error("layout");
  const index = (name: StudioHumanoidBoneName) => STUDIO_HUMANOID_BONE_NAMES.indexOf(name);
  return {
    positions: vertices.flatMap((vertex) => [...vertex.position]),
    normals: vertices.every((vertex) => vertex.normal) ? vertices.flatMap((vertex) => [...vertex.normal!]) : null,
    skinIndices: vertices.flatMap((vertex) => [0, 1, 2, 3].map((slot) => (vertex.bones[slot] ? index(vertex.bones[slot]![0]) : 0))),
    skinWeights: vertices.flatMap((vertex) => [0, 1, 2, 3].map((slot) => vertex.bones[slot]?.[1] ?? 0)),
    jointRegions: STUDIO_HUMANOID_BONE_NAMES,
    layout,
    ...(bindMatrix ? { bindMatrix } : {}),
  };
}

/** 슬라이더 값을 모프에 영향도로 곱해 더한 최종 변위(런타임 · 셰이더가 하는 일). */
function displace(input: ReturnType<typeof meshInput>, bodyShape: StudioVrmBodyShape | undefined) {
  const count = input.positions.length / 3;
  const positions = new Float64Array(count * 3);
  const normals = new Float64Array(count * 3);
  for (const morph of computeStudioVrmBodyShapeMorphs(input)) {
    const influence = studioVrmBodyShapeInfluence(bodyShape, morph.key);
    morph.positions.forEach((value, index) => { positions[index] += influence * value; });
    morph.normals?.forEach((value, index) => { normals[index] += influence * value; });
  }
  const at = (array: Float64Array, vertex: number): V => [array[vertex * 3]!, array[vertex * 3 + 1]!, array[vertex * 3 + 2]!];
  return { position: (vertex: number) => at(positions, vertex), normal: (vertex: number) => at(normals, vertex) };
}

const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: V) => Math.hypot(...a);
const joint = (name: StudioHumanoidBoneName) => REFERENCE_JOINTS[name]!;

/** 모프 타깃은 Float32Array 라 기본 허용 오차는 float32 저장 정밀도(5e-9)다. */
function expectVec(actual: V, expected: V, digits = 8) {
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, digits));
}

/** 축 `axis` 둘레 `angle` 회전 행렬(행 우선)을 벡터에 적용. */
function rotator(axis: V, angle: number) {
  const [x, y, z] = axis.map((value) => value / length(axis)) as unknown as V;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  const m = [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
  return {
    m,
    apply: (v: V): V => [m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2], m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2], m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]],
  };
}

const THIGH_POINT: Vertex = {
  position: add(joint("leftUpperLeg"), [0.06, -0.15, 0.03]),
  normal: [0.894427191, 0, 0.447213595],
  bones: [["leftUpperLeg", 1]],
};

describe("studio-vrm-body-shape-core", () => {
  it("sanitizes to [-1, 1], drops non-numeric and neutral keys, and omits an all-neutral shape", () => {
    expect(sanitizeStudioVrmBodyShape(undefined)).toBeUndefined();
    expect(sanitizeStudioVrmBodyShape([])).toBeUndefined();
    expect(sanitizeStudioVrmBodyShape({ thighThickness: 0, neckThickness: -0 })).toBeUndefined();
    const shape = sanitizeStudioVrmBodyShape({
      thighThickness: 3,
      chestDepth: "-0.25",
      hipWidth: Number.NaN,
      waistWidth: true,
      calfThickness: "",
      unknown: 1,
    });
    expect(shape).toEqual({ chestDepth: -0.25, thighThickness: 1 });
    expect(Object.isFrozen(shape)).toBe(true);
    // 둘레 키 순서가 고정이라 같은 값이면 직렬화도 같다.
    expect(JSON.stringify(sanitizeStudioVrmBodyShape({ thighThickness: 1, chestDepth: -0.25 })))
      .toBe(JSON.stringify(shape));
    expect(sanitizeStudioVrmBodyShape(sanitizeStudioVrmBodyShape(shape))).toEqual(shape);
  });

  it("rounds to 1e-4 so floating-point residue from the pad is stored as neutral", () => {
    // 0.05 를 세 번 더하고 세 번 빼면 1.39e-17 이 남는다(2D 패드 화살표 키). 저장값은 중립이어야 한다.
    let x = 0;
    for (let step = 0; step < 3; step += 1) x += 0.05;
    for (let step = 0; step < 3; step += 1) x -= 0.05;
    expect(x).not.toBe(0);
    expect(sanitizeStudioVrmBodyShape({ neckThickness: x * 0.45, chestWidth: x * 0.5, thighThickness: 1e-6 }))
      .toBeUndefined();
    expect(sanitizeStudioVrmBodyShape({ thighThickness: 0.1 + 0.2, hipWidth: -0.123456 }))
      .toEqual({ hipWidth: -0.1235, thighThickness: 0.3 });
    expect(sanitizeStudioVrmBodyShape({ chestDepth: -0.00004, calfThickness: 0.5 })).toEqual({ calfThickness: 0.5 });
  });

  it("accepts only known, finite girth keys as a serialized envelope", () => {
    expect(isStudioVrmBodyShapeEnvelope(undefined)).toBe(true);
    expect(isStudioVrmBodyShapeEnvelope(null)).toBe(true);
    expect(isStudioVrmBodyShapeEnvelope({})).toBe(true);
    expect(isStudioVrmBodyShapeEnvelope({ thighThickness: 0.4, chestDepth: -1 })).toBe(true);
    expect(isStudioVrmBodyShapeEnvelope({ thighThickness: 0.4, futureGirth: 0.1 })).toBe(false);
    expect(isStudioVrmBodyShapeEnvelope({ thighThickness: "0.4" })).toBe(false);
    expect(isStudioVrmBodyShapeEnvelope({ thighThickness: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isStudioVrmBodyShapeEnvelope([0.4])).toBe(false);
    expect(isStudioVrmBodyShapeEnvelope(0.4)).toBe(false);
  });

  it("keeps the reference chain heights it uses for missing joints in step with the reference skeleton", () => {
    // 빠진 몸통 관절은 기준 골격의 높이 비율로 세운다. 그 상수가 기준 골격과 어긋나면 가상 관절이 엉뚱한 높이에 선다.
    const heights = Object.fromEntries(
      (["hips", "spine", "chest", "upperChest", "neck", "head"] as const).map((name) => [name, Math.round(joint(name)[1] * 1e6) / 1e6]),
    );
    expect(heights).toEqual({ hips: 0.95, spine: 1.06, chest: 1.16, upperChest: 1.26, neck: 1.32, head: 1.4 });
    expect(STUDIO_VRM_REFERENCE_BONE_SNAPSHOT.headLength).toBe(0.2);
  });

  it("gives zero displacement at neutral and is exactly linear in the slider", () => {
    const input = meshInput([THIGH_POINT]);
    expectVec(displace(input, undefined).position(0), [0, 0, 0], 15);
    expectVec(displace(input, {}).position(0), [0, 0, 0], 15);
    const full = displace(input, { thighThickness: 1 }).position(0);
    const half = displace(input, { thighThickness: 0.5 }).position(0);
    const negative = displace(input, { thighThickness: -1 }).position(0);
    expect(length(full)).toBeGreaterThan(0.005);
    expectVec(half, full.map((value) => value / 2) as unknown as V, 12);
    expectVec(negative, full.map((value) => -value) as unknown as V, 12);
  });

  it("scales a limb's radius about its segment and keeps the axial coordinate", () => {
    const input = meshInput([THIGH_POINT]);
    const start = joint("leftUpperLeg");
    const axis = sub(joint("leftLowerLeg"), start);
    const unit = axis.map((value) => value / length(axis)) as unknown as V;
    const radial = (point: V) => {
      const offset = sub(point, start);
      return sub(offset, unit.map((value) => value * dot(offset, unit)) as unknown as V);
    };
    for (const value of [1, -1, 0.35]) {
      const moved = add(THIGH_POINT.position, displace(input, { thighThickness: value }).position(0));
      expect(dot(sub(moved, start), unit)).toBeCloseTo(dot(sub(THIGH_POINT.position, start), unit), 9);
      expect(length(radial(moved)) / length(radial(THIGH_POINT.position)))
        .toBeCloseTo(1 + STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness * value, 7);
    }
    // 원기둥 옆면(축에 수직인 법선)은 반지름만 커져도 법선이 바뀌지 않는다.
    const side = meshInput([{ ...THIGH_POINT, normal: [1, 0, 0] }]);
    expectVec(displace(side, { thighThickness: 1 }).normal(0), [0, 0, 0]);
  });

  it("pushes only the front of the chest and only the back of the hips", () => {
    const chest = joint("chest");
    const hips = joint("hips");
    const input = meshInput([
      { position: add(chest, [0.03, 0.02, 0.1]), bones: [["chest", 1]] },
      { position: add(chest, [0.03, 0.02, -0.08]), bones: [["chest", 1]] },
      { position: add(hips, [0.05, -0.04, -0.12]), bones: [["hips", 1]] },
      { position: add(hips, [0.05, -0.04, 0.09]), bones: [["hips", 1]] },
    ]);
    const shaped = displace(input, { chestDepth: 1, hipDepth: 1 });
    expectVec(shaped.position(0), [0, 0, 0.1 * STUDIO_VRM_BODY_SHAPE_GAINS.chestDepth]);
    expectVec(shaped.position(1), [0, 0, 0], 15);
    expectVec(shaped.position(2), [0, 0, -0.12 * STUDIO_VRM_BODY_SHAPE_GAINS.hipDepth]);
    expectVec(shaped.position(3), [0, 0, 0], 15);
  });

  it("follows the hip volume down the thigh only to mid-thigh", () => {
    const top = joint("leftUpperLeg");
    const thigh = length(sub(joint("leftLowerLeg"), top));
    const input = meshInput([
      { position: add(top, [0, -0.25 * thigh, -0.06]), bones: [["leftUpperLeg", 1]] },
      { position: add(top, [0, -0.6 * thigh, -0.06]), bones: [["leftUpperLeg", 1]] },
    ]);
    const shaped = displace(input, { hipDepth: 1 });
    const depth = joint("leftUpperLeg")[2] - 0.06 - joint("hips")[2];
    expectVec(shaped.position(0), [0, 0, 0.5 * depth * STUDIO_VRM_BODY_SHAPE_GAINS.hipDepth]);
    expectVec(shaped.position(1), [0, 0, 0], 15);
  });

  it("widens chest, waist and hips laterally about the body's midline", () => {
    const input = meshInput([
      { position: add(joint("upperChest"), [0.12, 0, 0.02]), bones: [["upperChest", 1]] },
      { position: add(joint("spine"), [-0.11, 0, 0.06]), bones: [["spine", 1]] },
      { position: add(joint("hips"), [0.15, 0, 0]), bones: [["hips", 1]] },
    ]);
    const shaped = displace(input, { chestWidth: 1, waistWidth: -1, hipWidth: 0.5 });
    const g = STUDIO_VRM_BODY_SHAPE_GAINS;
    expectVec(shaped.position(0), [0.12 * g.chestWidth, 0, 0]);
    // 허리 폭은 좌우 전체에 앞뒤 절반을 더한다.
    expectVec(shaped.position(1), [0.11 * g.waistWidth, 0, -0.5 * 0.06 * g.waistWidth]);
    expectVec(shaped.position(2), [0.5 * 0.15 * g.hipWidth, 0, 0]);
  });

  it("moves spine-weighted vertices along the body's up axis for the waistline height", () => {
    const input = meshInput([
      { position: add(joint("spine"), [0.1, 0, 0.05]), bones: [["spine", 0.6], ["hips", 0.4]] },
    ]);
    const torso = joint("neck")[1] - joint("hips")[1];
    expectVec(displace(input, { waistHeight: 1 }).position(0), [0, 0.6 * torso * STUDIO_VRM_BODY_SHAPE_GAINS.waistHeight, 0]);
    expect(STUDIO_VRM_BODY_SHAPE_GAINS.waistHeight * torso).toBeCloseTo(0.0296, 4);
  });

  it("lowers the top of the shoulder more the further it sits from the neck, never the armpit", () => {
    const shoulder = joint("leftUpperArm");
    const input = meshInput([
      { position: add(shoulder, [-0.01, 0.045, 0]), bones: [["leftShoulder", 1]] },
      { position: add(shoulder, [-0.06, 0.045, 0]), bones: [["leftShoulder", 1]] },
      { position: add(shoulder, [-0.01, -0.07, 0]), bones: [["leftShoulder", 1]] },
      { position: add(joint("neck"), [0.03, 0.02, 0]), bones: [["neck", 1]] },
    ]);
    const shaped = displace(input, { shoulderSlope: 1 });
    expect(shaped.position(0)[1]).toBeLessThan(-0.015);
    expect(shaped.position(0)[1]).toBeGreaterThan(-0.025);
    expect(shaped.position(1)[1]).toBeLessThan(0);
    expect(shaped.position(1)[1]).toBeGreaterThan(shaped.position(0)[1]);
    expectVec(shaped.position(2), [0, 0, 0], 15);
    expectVec(shaped.position(3), [0, 0, 0], 15);
    expect(displace(input, { shoulderSlope: -1 }).position(0)[1]).toBeGreaterThan(0.015);
  });

  it("blends the fields of every bone a vertex is weighted to", () => {
    const knee = joint("leftLowerLeg");
    const point: V = add(knee, [0.05, 0.01, 0.02]);
    const blended = displace(meshInput([{ position: point, bones: [["leftUpperLeg", 0.5], ["leftLowerLeg", 0.5]] }]), { thighThickness: 1, calfThickness: 1 });
    const upper = displace(meshInput([{ position: point, bones: [["leftUpperLeg", 1]] }]), { thighThickness: 1 });
    const lower = displace(meshInput([{ position: point, bones: [["leftLowerLeg", 1]] }]), { calfThickness: 1 });
    expectVec(blended.position(0), upper.position(0).map((value, index) => 0.5 * value + 0.5 * lower.position(0)[index]!) as unknown as V);
  });

  it("gives the rotated result for a rig whose whole bind space is rotated and moved", () => {
    // VRM 0.x 는 바인드 공간에서 −Z 를 보고, VRM 1.0 표본 여럿은 큰 rest 회전을 가진다. 몸 좌표계는 관절에서 세우므로
    // 바인드 공간 전체를 돌리면 결과도 그대로 돌아야 한다.
    const vertices: Vertex[] = [
      THIGH_POINT,
      { position: add(joint("chest"), [0.04, 0.03, 0.09]), normal: [0.3, 0.2, 0.932737905], bones: [["chest", 0.7], ["spine", 0.3]] },
      { position: add(joint("hips"), [-0.06, -0.05, -0.1]), normal: [0, -0.6, -0.8], bones: [["hips", 0.8], ["rightUpperLeg", 0.2]] },
      { position: add(joint("leftUpperArm"), [-0.02, 0.04, 0.01]), normal: [0, 1, 0], bones: [["leftShoulder", 0.6], ["leftUpperArm", 0.4]] },
    ];
    const shape: StudioVrmBodyShape = Object.fromEntries(STUDIO_VRM_BODY_SHAPE_KEYS.map((key, index) => [key, ((index % 5) - 2) / 2.5]));
    const reference = displace(meshInput(vertices), shape);
    const rotation = rotator([0.3, -0.8, 0.5], 2.3);
    const offset: V = [0.4, -1.2, 2.5];
    const moved = (point: V) => add(rotation.apply(point), offset);
    const rotatedJoints = Object.fromEntries(Object.entries(REFERENCE_JOINTS).map(([name, point]) => [name, moved(point as V)]));
    const rotated = displace(meshInput(
      vertices.map((vertex) => ({ ...vertex, position: moved(vertex.position), normal: rotation.apply(vertex.normal ?? [0, 0, 1]) })),
      rotatedJoints,
    ), shape);
    vertices.forEach((_vertex, index) => {
      expectVec(rotated.position(index), rotation.apply(reference.position(index)));
      expectVec(rotated.normal(index), rotation.apply(reference.normal(index)));
    });
  });

  it("finds the front from the face when the anatomical labels are mirrored", () => {
    // 왼쪽 · 오른쪽 이름이 뒤바뀐 리그는 `left × up` 이 뒤를 가리킨다. 눈이 있으면 그쪽을 앞으로 삼는다.
    const mirrored = Object.fromEntries(Object.entries(REFERENCE_JOINTS).map(([name, point]) => {
      const twin = name.startsWith("left") ? name.replace(/^left/u, "right") : name.startsWith("right") ? name.replace(/^right/u, "left") : name;
      return [twin, point];
    }));
    const chest = joint("chest");
    const input = meshInput([{ position: add(chest, [0, 0.02, 0.1]), bones: [["chest", 1]] }], mirrored);
    expect(displace(input, { chestDepth: 1 }).position(0)[2]).toBeGreaterThan(0.015);
  });

  it("converts bind-space deltas back through a non-identity bind matrix", () => {
    const rotation = rotator([0.2, 1, -0.4], 0.9);
    const scaleFactor = 1.7;
    const translation: V = [0.3, -0.2, 0.5];
    // 열 우선 4×4: 로컬 → 바인드 = T · (s R)
    const bind = [
      rotation.m[0]! * scaleFactor, rotation.m[3]! * scaleFactor, rotation.m[6]! * scaleFactor, 0,
      rotation.m[1]! * scaleFactor, rotation.m[4]! * scaleFactor, rotation.m[7]! * scaleFactor, 0,
      rotation.m[2]! * scaleFactor, rotation.m[5]! * scaleFactor, rotation.m[8]! * scaleFactor, 0,
      translation[0], translation[1], translation[2], 1,
    ];
    const inverse = rotator([0.2, 1, -0.4], -0.9);
    const toLocal = (point: V): V => inverse.apply(sub(point, translation)).map((value) => value / scaleFactor) as unknown as V;
    const vertices: Vertex[] = [THIGH_POINT, { position: add(joint("chest"), [0.05, 0, 0.1]), normal: [0.6, 0, 0.8], bones: [["chest", 1]] }];
    const shape: StudioVrmBodyShape = { thighThickness: 0.8, chestDepth: 1, chestWidth: -0.6 };
    const bound = displace(meshInput(vertices), shape);
    const local = displace(meshInput(vertices.map((vertex) => ({
      ...vertex,
      position: toLocal(vertex.position),
      normal: inverse.apply(vertex.normal!),
    })), REFERENCE_JOINTS, bind), shape);
    vertices.forEach((_vertex, index) => {
      expectVec(local.position(index), inverse.apply(bound.position(index)).map((value) => value / scaleFactor) as unknown as V);
      expectVec(local.normal(index), inverse.apply(bound.normal(index)));
    });
  });

  it("matches the exact transformed normal to first order", () => {
    const vertex: Vertex = { position: add(joint("upperChest"), [0.1, 0.01, 0.06]), normal: [0.8, 0.36, 0.48], bones: [["upperChest", 1]] };
    const delta = displace(meshInput([vertex]), { chestWidth: 0.01 }).normal(0);
    // 폭은 D(p) = s·g·(l·(p−c))l 로 선형이다: 정확한 새 법선은 (I + s·g·llᵀ)^(−T) n 을 정규화한 것이다.
    const k = 0.01 * STUDIO_VRM_BODY_SHAPE_GAINS.chestWidth;
    const exact: V = [vertex.normal![0] / (1 + k), vertex.normal![1], vertex.normal![2]];
    const normalized = exact.map((value) => value / length(exact)) as unknown as V;
    const first = add(vertex.normal!, delta);
    const firstNormalized = first.map((value) => value / length(first)) as unknown as V;
    expectVec(firstNormalized, normalized, 6);
  });

  it("splits a missing chest and neck out of the spine by height on a rig that lacks them", () => {
    // 생성 VRM 리그에는 chest · upperChest · neck · 어깨 본이 없다. 그 부위의 정점은 spine 에 묶여 있어도 높이로 나눠 받는다.
    const generated = Object.fromEntries(Object.entries(REFERENCE_JOINTS)
      .filter(([name]) => !["chest", "upperChest", "neck", "leftShoulder", "rightShoulder"].includes(name)));
    const layout = resolveStudioVrmBodyShapeLayout(generated)!;
    const neckHeight = generated.leftUpperArm![1];
    expect(layout.chain.neck?.[1]).toBeCloseTo(neckHeight, 9);
    const spine = joint("spine");
    const shares = (y: number) => Object.fromEntries(resolveStudioVrmBodyShapeRegionWeights(layout, "spine", [0, y, 0]));
    expect(shares(spine[1])).toEqual({ spine: 1 });
    expect(shares(neckHeight + 0.03)).toEqual({ neck: 1 });
    expect(Object.keys(shares(1.2)).sort()).toEqual(["chest", "upperChest"]);

    const input = meshInput([
      { position: [0.12, 1.21, 0.03], bones: [["spine", 1]] },
      { position: [0.12, spine[1], 0.03], bones: [["spine", 1]] },
      { position: [0.04, neckHeight + 0.04, 0], bones: [["spine", 0.5], ["head", 0.5]] },
      { position: [0.15, neckHeight + 0.02, 0], bones: [["spine", 1]] },
    ], generated);
    const chest = displace(input, { chestWidth: 1 });
    expectVec(chest.position(0), [0.12 * STUDIO_VRM_BODY_SHAPE_GAINS.chestWidth, 0, 0]);
    expectVec(chest.position(1), [0, 0, 0], 15);
    const neck = displace(input, { neckThickness: 1 });
    expect(neck.position(2)[0]).toBeGreaterThan(0.002);
    // 목 굵기는 목 둘레 근처만 — 어깨 윗면은 부풀리지 않는다.
    expectVec(neck.position(3), [0, 0, 0], 15);
    expect(displace(input, { shoulderSlope: 1 }).position(3)[1]).toBeLessThan(-0.005);
  });

  it("scales collider radii by the girth around them", () => {
    const layout = resolveStudioVrmBodyShapeLayout(REFERENCE_JOINTS)!;
    const thigh = resolveStudioVrmBodyShapeRegionWeights(layout, "leftUpperLeg", joint("leftUpperLeg"));
    const spine = resolveStudioVrmBodyShapeRegionWeights(layout, "spine", joint("spine"));
    const chest = resolveStudioVrmBodyShapeRegionWeights(layout, "chest", joint("chest"));
    const head = resolveStudioVrmBodyShapeRegionWeights(layout, "head", joint("head"));
    const factor = (shape: StudioVrmBodyShape | undefined, regions: typeof thigh) => resolveStudioVrmBodyShapeColliderFactor(shape, regions);
    const g = STUDIO_VRM_BODY_SHAPE_GAINS;
    expect(factor(undefined, thigh)).toBe(1);
    expect(factor({ thighThickness: 1 }, thigh)).toBeCloseTo(1 + g.thighThickness, 12);
    expect(factor({ thighThickness: -1 }, thigh)).toBeCloseTo(1 - g.thighThickness, 12);
    expect(factor({ waistWidth: 1 }, spine)).toBeCloseTo((1 + g.waistWidth + 1 + 0.5 * g.waistWidth) / 2, 12);
    // 한쪽만 미는 볼륨은 반경을 1 아래로 줄이지 않는다.
    expect(factor({ chestDepth: -1 }, chest)).toBe(1);
    expect(factor({ chestDepth: 1 }, chest)).toBeCloseTo((1 + 1 + g.chestDepth) / 2, 12);
    expect(factor({ thighThickness: 1, neckThickness: 1 }, head)).toBe(1);
  });

  it("bounds every field to the body near its bone: far accessories weighted to body bones stay put", () => {
    const layout = resolveStudioVrmBodyShapeLayout(REFERENCE_JOINTS)!;
    expect(layout.bodyRadius).toBeCloseTo(0.18, 9);
    const knee = joint("leftLowerLeg");
    const far: Vertex[] = [
      // 골반 뒤로 1.3 m 뻗은 꼬리 끝(꼬리 본 → hips).
      { position: add(joint("hips"), [0, -0.02, -1.3]), normal: [0, 0, -1], bones: [["hips", 1]] },
      // 가슴에 묶인 날개 끝과 윗가슴에 묶인 위 날개.
      { position: add(joint("chest"), [-0.7, -0.5, -0.2]), normal: [-1, 0, 0], bones: [["chest", 1]] },
      { position: add(joint("upperChest"), [0.8, 0.25, -0.15]), normal: [0, 1, 0], bones: [["upperChest", 1]] },
      // 등에 멘 장비(회전 제약 팔)가 가슴 부위로 읽힌 끝.
      { position: add(joint("chest"), [0.6, 0.3, -0.45]), normal: [0, 0, -1], bones: [["chest", 0.6], ["spine", 0.4]] },
      // 허벅지에 100% 묶인 망토 자락: 허벅지 축에서 0.47 m, 무릎 아래.
      { position: add(knee, [0.15, -0.22, -0.44]), normal: [0, 0, -1], bones: [["leftUpperLeg", 1]] },
      // 허벅지 축 위지만 무릎에서 0.5 m 아래로 늘어진 옷자락.
      { position: add(knee, [0.02, -0.5, 0.02]), normal: [1, 0, 0], bones: [["leftUpperLeg", 1]] },
    ];
    const everything: StudioVrmBodyShape = Object.fromEntries(STUDIO_VRM_BODY_SHAPE_KEYS.map((key) => [key, 1]));
    for (const shape of [everything, Object.fromEntries(STUDIO_VRM_BODY_SHAPE_KEYS.map((key) => [key, -1]))]) {
      const shaped = displace(meshInput(far), shape);
      far.forEach((_vertex, index) => {
        expectVec(shaped.position(index), [0, 0, 0], 15);
        expectVec(shaped.normal(index), [0, 0, 0], 15);
      });
    }
    // 같은 본에 묶인 몸 표면은 그대로 움직인다.
    const body = displace(meshInput([
      { position: add(joint("hips"), [0.05, -0.04, -0.12]), bones: [["hips", 1]] },
      { position: add(joint("chest"), [0.14, 0.02, 0.03]), bones: [["chest", 1]] },
      THIGH_POINT,
    ]), { hipDepth: 1, chestWidth: 1, thighThickness: 1 });
    expect(length(body.position(0))).toBeCloseTo(0.12 * STUDIO_VRM_BODY_SHAPE_GAINS.hipDepth, 8);
    expect(length(body.position(1))).toBeCloseTo(0.14 * STUDIO_VRM_BODY_SHAPE_GAINS.chestWidth, 8);
    expect(length(body.position(2))).toBeGreaterThan(0.01);
  });

  it("caps how far any single slider can move a vertex weighted to a body bone, wherever it is", () => {
    // 부위마다 몸 근처부터 2 m 밖까지 격자를 훑어도 한 슬라이더(±1)의 이동은 몸 표면 크기에 머문다.
    const regions: readonly (readonly [StudioHumanoidBoneName, V])[] = [
      ["hips", joint("hips")], ["spine", joint("spine")], ["chest", joint("chest")], ["upperChest", joint("upperChest")],
      ["neck", joint("neck")], ["leftShoulder", joint("leftShoulder")], ["leftUpperLeg", joint("leftUpperLeg")],
      ["leftLowerLeg", joint("leftLowerLeg")], ["leftUpperArm", joint("leftUpperArm")], ["leftLowerArm", joint("leftLowerArm")],
    ];
    const steps = [-2, -1.2, -0.7, -0.45, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.45, 0.7, 1.2, 2];
    let worst = 0;
    for (const [bone, center] of regions) {
      const vertices: Vertex[] = [];
      for (const x of steps) for (const y of steps) for (const z of steps) {
        vertices.push({ position: add(center, [x, y, z]), bones: [[bone, 1]] });
      }
      const input = meshInput(vertices);
      for (const key of STUDIO_VRM_BODY_SHAPE_KEYS) {
        const shaped = displace(input, { [key]: 1 });
        vertices.forEach((_vertex, index) => { worst = Math.max(worst, length(shaped.position(index))); });
      }
    }
    expect(worst).toBeGreaterThan(0.03);
    expect(worst).toBeLessThan(0.055);
  });

  it("keeps the normal correction consistent with the faded field (numeric Jacobian)", () => {
    const h = 1e-4;
    const unit = (v: V): V => v.map((value) => value / length(v)) as unknown as V;
    const thighLength = length(sub(joint("leftLowerLeg"), joint("leftUpperLeg")));
    const cases: readonly (readonly [StudioVrmBodyShapeKey, V, V, Vertex["bones"]])[] = [
      // 팔다리 반지름 감쇠와 무릎 밖 축 감쇠가 함께 걸린 자리.
      ["thighThickness", add(joint("leftUpperLeg"), [0.2, -(thighLength + 0.25), 0.05]), unit([0.6, -0.3, 0.7]), [["leftUpperLeg", 1]]],
      ["upperArmThickness", add(joint("leftUpperArm"), [0.1, 0.12, -0.15]), unit([0.2, 0.7, -0.6]), [["leftUpperArm", 1]]],
      // 몸통 수평 거리 감쇠 안쪽(몸통 반경의 1.25..2.5배).
      ["chestWidth", add(joint("chest"), [0.3, 0.02, 0.05]), unit([0.8, 0.1, 0.5]), [["chest", 1]]],
      ["waistWidth", add(joint("spine"), [-0.25, 0.01, 0.15]), unit([-0.5, 0.2, 0.8]), [["spine", 1]]],
      ["chestDepth", add(joint("chest"), [0.12, 0.03, 0.27]), unit([0.3, 0.2, 0.9]), [["chest", 1]]],
      ["hipDepth", add(joint("hips"), [0.05, -0.05, -0.3]), unit([0.1, -0.4, -0.9]), [["hips", 1]]],
      ["hipDepth", add(joint("leftUpperLeg"), [0.12, -0.08, -0.22]), unit([0.4, 0, -0.9]), [["leftUpperLeg", 1]]],
      ["waistHeight", add(joint("spine"), [0.1, 0, -0.3]), unit([0.2, 0.5, -0.8]), [["spine", 1]]],
      // 어깨 기울기: 어깨 관절 근처의 부드러운 상한 + 몸통 감쇠 + 윗면 띠.
      ["shoulderSlope", add(joint("leftUpperArm"), [0, 0.03, -0.2]), unit([0.3, 0.9, -0.3]), [["leftShoulder", 1]]],
      ["neckThickness", add(joint("neck"), [0.09, 0.03, 0.01]), unit([0.9, 0.3, 0.1]), [["neck", 1]]],
    ];
    for (const [key, position, normal, bones] of cases) {
      const offsets: V[] = [[0, 0, 0], [h, 0, 0], [-h, 0, 0], [0, h, 0], [0, -h, 0], [0, 0, h], [0, 0, -h]];
      const shaped = displace(meshInput(offsets.map((offset) => ({ position: add(position, offset), normal, bones }))), { [key]: 1 });
      expect(length(shaped.position(0)), `${key}: 감쇠 안쪽이라 0 이 아니어야 한다`).toBeGreaterThan(1e-3);
      // J[i][j] = ∂Dᵢ/∂pⱼ (중앙 차분), g = Jᵀn, δn = −(g − (n·g)n)
      const column = (j: number) => sub(shaped.position(1 + 2 * j), shaped.position(2 + 2 * j)).map((value) => value / (2 * h));
      const jacobian = [0, 1, 2].map(column);
      const g: V = [0, 1, 2].map((j) => dot(jacobian[j]! as unknown as V, normal)) as unknown as V;
      const along = dot(normal, g);
      const expected: V = [0, 1, 2].map((k) => along * normal[k]! - g[k]!) as unknown as V;
      expect(length(sub(shaped.normal(0), expected)), `${key}: 법선 보정이 감쇠의 기울기를 빠뜨렸다`).toBeLessThan(5e-5);
    }
  });

  it("returns only the sliders that move this mesh and no morph for neutral-only regions", () => {
    const input = meshInput([
      { position: add(joint("head"), [0.05, 0.1, 0.05]), bones: [["head", 1]] },
      { position: add(joint("leftHand"), [0.02, 0, 0]), bones: [["leftHand", 1]] },
    ]);
    expect(computeStudioVrmBodyShapeMorphs(input)).toEqual([]);
    // 허벅지 앞쪽 정점이라 힙 볼륨(뒤쪽만)은 0 이고 타깃도 없다.
    const keys = computeStudioVrmBodyShapeMorphs(meshInput([THIGH_POINT])).map((morph) => morph.key);
    expect(keys).toEqual(["thighThickness"] satisfies StudioVrmBodyShapeKey[]);
  });
});
