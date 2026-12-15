import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Euler, Vector3, type Object3D, type SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import {
  resolveBodyMatrixTo21Sliders,
  toStudioVrmProportions,
} from "../character-platform/sculpt-workspace/studio-webtoon-21-body-and-3part-hair";

import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { bakeStudioVrmBodyShape } from "./studio-vrm-body-shape-bake";
import { STUDIO_VRM_BODY_SHAPE_GAINS } from "./studio-vrm-body-shape-core";
import { readStudioVrmExportGlb } from "./studio-vrm-export-glb-container";
import { convertStudioVrmToVrm0 } from "./studio-vrm-export-vrm0";
import { isStudioVrmSkirtRootName, type StudioVrmSkirtAuthoring } from "./studio-vrm-generate-outfit";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";
import {
  STUDIO_VRM_TORSO_SECTION_SHAPES,
  studioVrmBodyUnit,
  studioVrmLegStops,
  studioVrmSmoothstep,
  studioVrmTorsoAnchors,
  studioVrmTorsoSectionHeights,
} from "./studio-vrm-humanoid-body-frame";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { loftRingPoint, meshClamp, meshLerp, verticalRing } from "./studio-vrm-humanoid-mesh-geometry";
import { createStudioVrmProportions, NEUTRAL_STUDIO_VRM_PROPORTIONS } from "./studio-vrm-proportion-core";
import { createStudioVrmProportionRigRuntime } from "./studio-vrm-proportion-rig-runtime";
import {
  createStudioVrmProportionVrmAdapter,
  measureStudioVrmProportionHeadLength,
} from "./studio-vrm-proportion-vrm-adapter";
import { STUDIO_VRM_SKIRT_CHAIN_IDS } from "./studio-vrm-generate-skirt-rig";

import type { StudioVrmExportPrimitive } from "./studio-vrm-export-plan";
import type { StudioVrmRig } from "./studio-vrm-humanoid-rig";

// GLTFLoader의 브라우저 전역 조회만 제공하는 Node용 경계다. 렌더러나 물리는 대체하지 않는다.
Object.defineProperty(globalThis, "self", { value: globalThis, configurable: true, writable: true });

type Bottoms = Omit<StudioVrmSkirtAuthoring, "style">;
type Vec = readonly [number, number, number];
type Pose = Partial<Record<"hips" | "leftUpperLeg" | "rightUpperLeg" | "leftLowerLeg" | "rightLowerLeg", Vec>>;

const DEG = Math.PI / 180;
const OUTER_VERTICES = 12 * 49;

/** 엄격 자세: 일상 동작. 다리·몸통 관통이 거의 없어야 한다. 굴곡은 −X 다. */
const STRICT_POSES: Readonly<Record<string, Pose>> = {
  stand: {},
  walk30: { leftUpperLeg: [-30 * DEG, 0, 0], rightUpperLeg: [20 * DEG, 0, 0], rightLowerLeg: [20 * DEG, 0, 0] },
  stride45: { leftUpperLeg: [-45 * DEG, 0, 0], rightUpperLeg: [25 * DEG, 0, 0], leftLowerLeg: [10 * DEG, 0, 0] },
  spread25: { leftUpperLeg: [0, 0, 25 * DEG], rightUpperLeg: [0, 0, -25 * DEG] },
};

/**
 * 한계 자세: 허벅지를 크게 드는 동작. 엉덩이 링이 hips 에 고정된 스프링본 치마의 구조 한계로 관통이 남는다
 * (기본 하의 셸도 같은 급이다: 중립 체형 벌리기 40° 36.8 · 무릎 60° 33.9 · 앉기 35.9 · 발차기 56.8mm). 늘지 않게
 * 상한만 잠근다. 측정 최댓값(시험 체형 4 × 치마 4): 벌리기 9.5 · 무릎 60° 62.9(중립·길이 1·퍼짐 1) · 앉기 38.3 ·
 * 발차기 56.8mm.
 */
const LIMIT_POSES: Readonly<Record<string, { readonly pose: Pose; readonly cap: number }>> = {
  split40: { pose: { leftUpperLeg: [0, 0, 40 * DEG], rightUpperLeg: [0, 0, -40 * DEG] }, cap: 12 },
  knee60: { pose: { leftUpperLeg: [-60 * DEG, 0, 0], leftLowerLeg: [90 * DEG, 0, 0] }, cap: 65 },
  sit90: {
    pose: { leftUpperLeg: [-90 * DEG, 0, 0], rightUpperLeg: [-90 * DEG, 0, 0], leftLowerLeg: [90 * DEG, 0, 0], rightLowerLeg: [90 * DEG, 0, 0] },
    cap: 40,
  },
  kick100: { pose: { leftUpperLeg: [-100 * DEG, 0, 0] }, cap: 60 },
};

/**
 * 시험 체형. 뒤 셋은 체형 둘레를 구운 몸이다 — 허벅지가 굵어지거나 골반만 좁아지면(허벅지는 그대로) 천과 조인트 ·
 * 다리 콜라이더도 그 몸에 맞춰 구워야 일상 동작에서 다리가 치마를 뚫지 않는다. 마지막은 2D 체형 패드 모서리(1, 1)를
 * 커밋한 비율 그대로다(관절 비율 + 둘레).
 */
const BODIES: readonly (readonly [string, Readonly<Record<string, unknown>>])[] = [
  ["neutral", {}],
  ["sd-chibi-3", { ...createStudioVrmProportions("sd-chibi-3") }],
  ["legLength 1.55", { legLength: 1.55 }],
  ["overallHeight 0.55", { overallHeight: 0.55 }],
  ["thighThickness +1", { bodyShape: { thighThickness: 1 } }],
  ["hipWidth -1", { bodyShape: { hipWidth: -1 } }],
  ["pad (1, 1)", { ...toStudioVrmProportions(resolveBodyMatrixTo21Sliders({ muscularityX: 1, fullnessY: 1 })) }],
];

const SKIRTS: readonly Bottoms[] = [{ length: 0 }, {}, { length: 1 }, { length: 1, flare: 1 }];

/**
 * 한계 자세 상한에 더하는 허벅지 굵기 몫(mm). 한계 자세의 관통은 hips 에 묶인 엉덩이 링을 든 허벅지가 지나가는 구조
 * 한계라, 허벅지 반지름(고관절 아래 앞뒤 0.048 몸 단위)이 둘레로 굵어진 만큼까지만 더 깊어질 수 있다. 측정(굵기 +1,
 * 반지름 +16.9mm): 앉기 38.3 → 49.0 · 발차기 56.8 → 69.8mm. 일상 자세는 그대로 2mm 다(측정 0.0).
 */
function thighGrowthAllowance(state: AvatarForgeState): number {
  const thigh = Math.max(0, state.proportions.bodyShape?.thighThickness ?? 0);
  return 1000 * thigh * STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness * 0.048 * studioVrmBodyUnit(buildStudioVrmHumanoidMesh(state).rig);
}

function shaped(patch: Readonly<Record<string, unknown>>, bottoms: Bottoms): AvatarForgeState {
  const base = createAvatarForgeState("natural-short");
  const state = sanitizeAvatarForgeState({ ...base, proportions: { ...base.proportions, ...patch } });
  return withAvatarForgeVrmAuthoring(state, { outfit: { bottoms: { style: "skirt", ...bottoms } } });
}

function exportOf(state: AvatarForgeState): Uint8Array<ArrayBuffer> {
  return exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state, allowDefaultPreset: false }));
}

async function load(bytes: Uint8Array): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes.slice().buffer as ArrayBuffer, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("expected a VRM");
  return vrm;
}

function skinnedMesh(vrm: VRM, name: string): SkinnedMesh {
  let found: SkinnedMesh | null = null;
  vrm.scene.traverse((object: Object3D) => {
    const mesh = object as SkinnedMesh;
    if (!found && mesh.isSkinnedMesh && (mesh.name === name || mesh.parent?.name === name)) found = mesh;
  });
  if (!found) throw new Error(`expected a skinned ${name} mesh`);
  return found;
}

function skinnedPositions(mesh: SkinnedMesh, count = mesh.geometry.getAttribute("position").count): Float64Array {
  const out = new Float64Array(count * 3);
  const vertex = new Vector3();
  mesh.updateMatrixWorld(true);
  mesh.skeleton.update();
  for (let index = 0; index < count; index += 1) {
    mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
    out[index * 3] = vertex.x;
    out[index * 3 + 1] = vertex.y;
    out[index * 3 + 2] = vertex.z;
  }
  return out;
}

function pose(vrm: VRM, angles: Pose): void {
  for (const bone of ["hips", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg"] as const) {
    const [x, y, z] = angles[bone] ?? [0, 0, 0];
    vrm.humanoid.getNormalizedBoneNode(bone)?.quaternion.setFromEuler(new Euler(x, y, z, "XYZ"));
  }
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
}

function settle(vrm: VRM, angles: Pose, frames = 60): void {
  pose(vrm, angles);
  vrm.springBoneManager?.reset();
  for (let frame = 0; frame < frames; frame += 1) vrm.update(1 / 60);
}

/* -------------------------------------------------------------------------- */
/* 관통 지표: 치마 바깥면 정점이 스킨된 다리·몸통 링 튜브 안으로 들어간 최대 깊이(m)                    */
/* -------------------------------------------------------------------------- */

type Tube = { readonly c0: Vector3; readonly c1: Vector3; readonly r0: readonly Vector3[]; readonly r1: readonly Vector3[] };

function ringIndices(body: StudioVrmExportPrimitive, rig: StudioVrmRig, shoulderWidth: number) {
  const count = body.positions.length / 3;
  const find = (target: readonly number[]): number => {
    let best = -1;
    let distance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < count; index += 1) {
      const d = Math.hypot(body.positions[index * 3]! - target[0]!, body.positions[index * 3 + 1]! - target[1]!, body.positions[index * 3 + 2]! - target[2]!);
      if (d < distance) {
        distance = d;
        best = index;
      }
    }
    if (distance > 1e-6) throw new Error(`ring vertex not found (${distance})`);
    return best;
  };
  const unit = studioVrmBodyUnit(rig);
  const legs = ([1, -1] as const).map((side) => {
    const x = rig.worldRest[side > 0 ? "leftUpperLeg" : "rightUpperLeg"][0];
    return studioVrmLegStops(rig, side).map(([y, rx, rz]) => {
      const ring = verticalRing([x, y, 0], rx * unit, rz * unit, [], 0, 2.1);
      return Array.from({ length: 16 }, (_unused, column) => find(loftRingPoint(ring, (column / 16) * Math.PI * 2)));
    });
  });
  const heights = studioVrmTorsoSectionHeights(rig);
  const { waistY, shoulderY } = studioVrmTorsoAnchors(rig);
  const torso = STUDIO_VRM_TORSO_SECTION_SHAPES.slice(0, 5).map(([rx, rz, exponent], index) => {
    const lateral = meshLerp(1, meshClamp(shoulderWidth, 0.7, 1.4), studioVrmSmoothstep(waistY, shoulderY, heights[index]!));
    const ring = verticalRing([0, heights[index]!, 0], rx * unit * lateral, rz * unit, [], 0, exponent);
    return Array.from({ length: 24 }, (_unused, column) => find(loftRingPoint(ring, (column / 24) * Math.PI * 2)));
  });
  return { legs, torso };
}

function tubes(rings: readonly (readonly number[])[], positions: Float64Array): readonly Tube[] {
  const points = rings.map((ring) => ring.map((index) => new Vector3(positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2])));
  const centers = points.map((ring) => ring.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / ring.length));
  return points.slice(0, -1).map((ring, index) => ({ c0: centers[index]!, c1: centers[index + 1]!, r0: ring, r1: points[index + 1]! }));
}

/** 다각형 링의 중심에서 방향 d 로 잰 반경(축 수직 평면). */
function polygonRadius(points: readonly Vector3[], center: Vector3, axis: Vector3, direction: Vector3): number {
  const side = new Vector3().crossVectors(axis, direction).normalize();
  let best = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]!.clone().sub(center);
    const b = points[(index + 1) % points.length]!.clone().sub(center);
    const [ax, ay, bx, by] = [a.dot(direction), a.dot(side), b.dot(direction), b.dot(side)];
    if ((ay > 0) === (by > 0) && ay !== 0 && by !== 0) continue;
    if (ay === by) continue;
    const t = ay / (ay - by);
    if (t < 0 || t > 1) continue;
    best = Math.max(best, ax + (bx - ax) * t);
  }
  return best;
}

function depthInside(point: Vector3, tubeList: readonly Tube[]): number {
  let worst = Number.NEGATIVE_INFINITY;
  for (const tube of tubeList) {
    const axis = tube.c1.clone().sub(tube.c0);
    const lengthSq = axis.lengthSq();
    if (lengthSq < 1e-12) continue;
    const t = point.clone().sub(tube.c0).dot(axis) / lengthSq;
    if (t < 0 || t > 1) continue;
    const unitAxis = axis.clone().normalize();
    const radial = point.clone().sub(tube.c0.clone().addScaledVector(axis, t));
    radial.addScaledVector(unitAxis, -radial.dot(unitAxis));
    const distance = radial.length();
    if (distance < 1e-9) return 1;
    const direction = radial.multiplyScalar(1 / distance);
    const r0 = polygonRadius(tube.r0, tube.c0, unitAxis, direction);
    const r1 = polygonRadius(tube.r1, tube.c1, unitAxis, direction);
    worst = Math.max(worst, r0 + (r1 - r0) * t - distance);
  }
  return worst;
}

type Scene = {
  readonly vrm: VRM;
  readonly body: SkinnedMesh;
  readonly skirt: SkinnedMesh;
  readonly rings: ReturnType<typeof ringIndices>;
};

async function sceneOf(state: AvatarForgeState): Promise<Scene> {
  const humanoid = buildStudioVrmHumanoidMesh(state);
  const body = humanoid.parts.find((part) => part.nodeName === "Body")!.primitives[0]!;
  const vrm = await load(exportOf(state));
  return {
    vrm,
    body: skinnedMesh(vrm, "Body"),
    skirt: skinnedMesh(vrm, "Bottoms"),
    rings: ringIndices(body, humanoid.rig, state.proportions.shoulderWidth),
  };
}

/** 지금 자세의 다리·몸통 관통(mm). */
function penetration(scene: Scene): { readonly leg: number; readonly torso: number } {
  scene.vrm.scene.updateMatrixWorld(true);
  const bodyPositions = skinnedPositions(scene.body);
  const skirtPositions = skinnedPositions(scene.skirt, OUTER_VERTICES);
  const legTubes = scene.rings.legs.map((rings) => tubes(rings, bodyPositions));
  const torsoTubes = tubes(scene.rings.torso, bodyPositions);
  let leg = 0;
  let torso = 0;
  const point = new Vector3();
  for (let index = 0; index < OUTER_VERTICES; index += 1) {
    point.set(skirtPositions[index * 3]!, skirtPositions[index * 3 + 1]!, skirtPositions[index * 3 + 2]!);
    leg = Math.max(leg, depthInside(point, legTubes[0]!), depthInside(point, legTubes[1]!));
    torso = Math.max(torso, depthInside(point, torsoTubes));
  }
  return { leg: leg * 1000, torso: torso * 1000 };
}

/** 다리를 3초 동안 앞뒤로 흔들고, 30프레임 뒤부터 3프레임마다 `sample` 을 부른다. */
function swingLegs(vrm: VRM, amplitude: number, hertz: number, knee: number, sample: () => void): void {
  settle(vrm, {}, 0);
  for (let frame = 0; frame < 180; frame += 1) {
    const phase = Math.sin(2 * Math.PI * hertz * ((frame + 1) / 60));
    pose(vrm, {
      leftUpperLeg: [-amplitude * phase * DEG, 0, 0],
      rightUpperLeg: [amplitude * phase * DEG, 0, 0],
      leftLowerLeg: [Math.max(0, phase) * knee * DEG, 0, 0],
      rightLowerLeg: [Math.max(0, -phase) * knee * DEG, 0, 0],
    });
    vrm.update(1 / 60);
    if (frame < 30 || frame % 3 !== 0) continue;
    sample();
  }
}

/** 걷기(±30°@1Hz)·달리기(±45°@1.4Hz) 3초 동안 30프레임 뒤부터의 최대 관통(mm). */
function cycle(scene: Scene, amplitude: number, hertz: number, knee: number): { readonly leg: number; readonly torso: number } {
  let worst = { leg: 0, torso: 0 };
  swingLegs(scene.vrm, amplitude, hertz, knee, () => {
    const now = penetration(scene);
    worst = { leg: Math.max(worst.leg, now.leg), torso: Math.max(worst.torso, now.torso) };
  });
  return worst;
}

function skirtJointWorld(vrm: VRM): Float64Array {
  const joints: Object3D[] = [];
  vrm.scene.traverse((object) => {
    if (object.name.startsWith("SkirtJoint_")) joints.push(object);
  });
  joints.sort((left, right) => left.name.localeCompare(right.name, "en"));
  const out = new Float64Array(joints.length * 3);
  const world = new Vector3();
  joints.forEach((joint, index) => {
    joint.getWorldPosition(world);
    out[index * 3] = world.x;
    out[index * 3 + 1] = world.y;
    out[index * 3 + 2] = world.z;
  });
  return out;
}

function maxDifference(left: Float64Array, right: Float64Array): number {
  expect(left.length).toBe(right.length);
  let worst = 0;
  for (let index = 0; index < left.length; index += 3) {
    worst = Math.max(worst, Math.hypot(left[index]! - right[index]!, left[index + 1]! - right[index + 1]!, left[index + 2]! - right[index + 2]!));
  }
  return worst;
}

describe("generated skirt: rest", () => {
  it("rests exactly where it was authored and does not jump on the first frames", async () => {
    for (const [label, patch] of BODIES) {
      for (const bottoms of [{ length: 0 }, { length: 1, flare: 1 }]) {
        const state = shaped(patch, bottoms);
        // 둘레는 내보낼 때 굽는다(studio-vrm-body-shape-bake). 정지 상태는 구운 천과 같아야 한다.
        const authored = bakeStudioVrmBodyShape(buildStudioVrmHumanoidMesh(state), state.proportions.bodyShape)
          .parts.find((part) => part.nodeName === "Bottoms")!.primitives[0]!;
        const scene = await sceneOf(state);
        pose(scene.vrm, {});
        scene.vrm.springBoneManager?.reset();
        const rest = skinnedPositions(scene.skirt);
        const authoredPositions = Float64Array.from(authored.positions);
        expect(maxDifference(rest, authoredPositions), `${label} rest`).toBeLessThan(1e-6);
        const before = skirtJointWorld(scene.vrm);
        for (let frame = 0; frame < 5; frame += 1) scene.vrm.update(1 / 60);
        expect(maxDifference(skirtJointWorld(scene.vrm), before), `${label} first frames`).toBeLessThan(1e-6);
      }
    }
  }, 120_000);

  it("settles within a second: 60 and 600 frames in a pose agree to under a millimetre", async () => {
    for (const [label, patch] of BODIES) {
      const scene = await sceneOf(shaped(patch, { length: 1 }));
      for (const [name, angles] of Object.entries({ stride45: STRICT_POSES.stride45!, sit90: LIMIT_POSES.sit90!.pose })) {
        settle(scene.vrm, angles, 60);
        const short = skirtJointWorld(scene.vrm);
        settle(scene.vrm, angles, 600);
        expect(maxDifference(short, skirtJointWorld(scene.vrm)) * 1000, `${label} ${name}`).toBeLessThan(1);
      }
    }
  }, 120_000);
});

describe("generated skirt: frame rate", () => {
  it("walks the same at 30, 60, and 120 frames per second", async () => {
    for (const [label, patch] of [BODIES[0]!, BODIES[2]!]) {
      const tails: Float64Array[] = [];
      for (const fps of [120, 60, 30]) {
        const scene = await sceneOf(shaped(patch, { length: 1 }));
        settle(scene.vrm, {}, 0);
        for (let frame = 0; frame < fps; frame += 1) {
          const phase = Math.sin(2 * Math.PI * ((frame + 1) / fps));
          pose(scene.vrm, { leftUpperLeg: [-30 * phase * DEG, 0, 0], rightUpperLeg: [30 * phase * DEG, 0, 0] });
          scene.vrm.update(1 / fps);
        }
        tails.push(skirtJointWorld(scene.vrm));
      }
      expect(maxDifference(tails[0]!, tails[1]!) * 1000, `${label} 60 vs 120`).toBeLessThanOrEqual(2);
      expect(maxDifference(tails[0]!, tails[2]!) * 1000, `${label} 30 vs 120`).toBeLessThanOrEqual(10);
    }
  }, 120_000);
});

describe("generated skirt: penetration", () => {
  it.each(BODIES.map(([label, patch]) => ({ label, patch })))(
    "$label keeps the legs and belly inside the skirt in everyday poses and caps the high-leg poses",
    async ({ label, patch }) => {
      const report: string[] = [];
      for (const bottoms of SKIRTS) {
        const state = shaped(patch, bottoms);
        const scene = await sceneOf(state);
        const allowance = thighGrowthAllowance(state);
        // 다리가 긴 체형에 가장 긴 치마는 보폭 45° 에 허벅지가 밑단을 조금 민다(퍼짐 0 에서 6.6mm, 설계서 7절).
        const strictLeg = label === "legLength 1.55" && bottoms.length === 1 ? 8 : 2;
        for (const [name, angles] of Object.entries(STRICT_POSES)) {
          settle(scene.vrm, angles);
          const depth = penetration(scene);
          report.push(`${JSON.stringify(bottoms)} ${name} ${depth.leg.toFixed(1)}/${depth.torso.toFixed(1)}`);
          expect(depth.leg, `${label} ${JSON.stringify(bottoms)} ${name} leg`).toBeLessThanOrEqual(strictLeg);
          expect(depth.torso, `${label} ${JSON.stringify(bottoms)} ${name} torso`).toBeLessThanOrEqual(2);
        }
        for (const [name, { pose: angles, cap }] of Object.entries(LIMIT_POSES)) {
          settle(scene.vrm, angles);
          const depth = penetration(scene);
          report.push(`${JSON.stringify(bottoms)} ${name} ${depth.leg.toFixed(1)}/${depth.torso.toFixed(1)}`);
          expect(depth.leg, `${label} ${JSON.stringify(bottoms)} ${name} leg`).toBeLessThanOrEqual(cap + allowance);
          expect(depth.torso, `${label} ${JSON.stringify(bottoms)} ${name} torso`).toBeLessThanOrEqual(2);
        }
        for (const [name, amplitude, hertz, knee] of [["walk", 30, 1, 20], ["run", 45, 1.4, 40]] as const) {
          const depth = cycle(scene, amplitude, hertz, knee);
          report.push(`${JSON.stringify(bottoms)} ${name} ${depth.leg.toFixed(1)}/${depth.torso.toFixed(1)}`);
          expect(depth.leg, `${label} ${JSON.stringify(bottoms)} ${name} leg`).toBeLessThanOrEqual(strictLeg);
          expect(depth.torso, `${label} ${JSON.stringify(bottoms)} ${name} torso`).toBeLessThanOrEqual(2);
        }
      }
      expect(report.length).toBe(SKIRTS.length * (Object.keys(STRICT_POSES).length + Object.keys(LIMIT_POSES).length + 2));
    },
    240_000,
  );
});

describe("generated skirt: VRM 0.0", () => {
  it("converts to one bone group per chain and sways like the VRM 1.0 file", async () => {
    const state = shaped({}, { length: 0.6 });
    const bytes = exportOf(state);
    const vrm0Bytes = convertStudioVrmToVrm0(bytes);
    const vrm0 = readStudioVrmExportGlb(vrm0Bytes).json as Record<string, any>;
    const vrm1 = readStudioVrmExportGlb(bytes).json as Record<string, any>;
    const hairSprings = (vrm1.extensions.VRMC_springBone.springs as { name: string }[]).filter((spring) => spring.name.startsWith("Hair_")).length;
    const groups = vrm0.extensions.VRM.secondaryAnimation.boneGroups as { comment: string; bones: number[]; center: number; colliderGroups: number[] }[];
    expect(groups).toHaveLength(hairSprings + STUDIO_VRM_SKIRT_CHAIN_IDS.length);
    const skirtGroups = groups.slice(hairSprings);
    expect(skirtGroups.map((group) => group.comment)).toEqual(STUDIO_VRM_SKIRT_CHAIN_IDS.map((id) => `Skirt_${id}`));
    for (const group of skirtGroups) {
      expect(group.bones).toHaveLength(1);
      expect(vrm0.nodes[group.bones[0]!].name).toMatch(/^SkirtJoint_.+_0$/u);
      expect(group.center).toBe(-1);
      expect(group.colliderGroups.length).toBeGreaterThan(0);
    }

    const [one, zero] = await Promise.all([load(bytes), load(vrm0Bytes)]);
    // VRM 0.0 은 −Z 를 본다. 앱이 하듯 돌려 놓고 비교한다.
    VRMUtils.rotateVRM0(zero);
    for (const vrm of [one, zero]) settle(vrm, {}, 120);
    const [skirtOne, skirtZero] = [skinnedMesh(one, "Bottoms"), skinnedMesh(zero, "Bottoms")];
    expect(maxDifference(skinnedPositions(skirtOne), skinnedPositions(skirtZero)) * 1000, "rest").toBeLessThan(0.01);

    // 돌려 놓은 VRM 0.0 의 정규화 본은 앞뒤가 거울이라(three-vrm-animation 도 0.0 이면 X·Z 회전을 뒤집는다) 같은
    // 걸음을 주려면 X·Z 성분을 뒤집는다. 걷는 내내 매 프레임 두 치마를 비교한다 — 끝 프레임만 보면 두 치마가 이미
    // 가라앉아 흔들림이 빠져도 같아 보인다.
    for (const vrm of [one, zero]) settle(vrm, {}, 0);
    const knee = (vrm: VRM) => vrm.humanoid.getRawBoneNode("leftLowerLeg")!.getWorldPosition(new Vector3());
    let worst = 0;
    let kneeGap = 0;
    let swing = 0;
    const rest = skinnedPositions(skirtOne);
    for (let frame = 0; frame < 120; frame += 1) {
      const phase = Math.sin(2 * Math.PI * ((frame + 1) / 60));
      const [hipLeft, hipRight] = [-30 * phase * DEG, 30 * phase * DEG];
      pose(one, { leftUpperLeg: [hipLeft, 0, 0], rightUpperLeg: [hipRight, 0, 0] });
      pose(zero, { leftUpperLeg: [-hipLeft, 0, 0], rightUpperLeg: [-hipRight, 0, 0] });
      one.update(1 / 60);
      zero.update(1 / 60);
      kneeGap = Math.max(kneeGap, knee(one).distanceTo(knee(zero)));
      const now = skinnedPositions(skirtOne);
      swing = Math.max(swing, maxDifference(now, rest));
      worst = Math.max(worst, maxDifference(now, skinnedPositions(skirtZero)));
    }
    expect(kneeGap * 1000, "both files walk in step").toBeLessThan(0.01);
    expect(swing * 1000, "the skirt actually moves while walking").toBeGreaterThan(10);
    expect(worst * 1000, "walk").toBeLessThan(1);
  }, 120_000);
});

describe("generated skirt: running body resize", () => {
  async function resizable(state: AvatarForgeState, outer?: number, convert?: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array) {
    const humanoid = buildStudioVrmHumanoidMesh(state);
    const body = humanoid.parts.find((part) => part.nodeName === "Body")!.primitives[0]!;
    const bytes = exportOf(state);
    const vrm = await load(convert ? convert(bytes) : bytes);
    if (convert) VRMUtils.rotateVRM0(vrm);
    const scene: Scene = {
      vrm,
      body: skinnedMesh(vrm, "Body"),
      skirt: skinnedMesh(vrm, "Bottoms"),
      rings: ringIndices(body, humanoid.rig, state.proportions.shoulderWidth),
    };
    const adapter = createStudioVrmProportionVrmAdapter({ vrm, getCurrentModelGeneration: () => 1, reapplyAuthoredPose: () => true });
    const created = createStudioVrmProportionRigRuntime(adapter, { headLength: measureStudioVrmProportionHeadLength(vrm)?.value ?? 0.2 });
    if (!created.ok) throw new Error(created.message);
    return { scene, runtime: created.runtime, outer: outer ?? scene.skirt.geometry.getAttribute("position").count };
  }

  /** 첫 흔들림 마디(s = 1/3) 행의 첫 정점: 허리·엉덩이 링 2행 + 뿌리 링에서 첫 마디 앞까지 3행. */
  const SWINGING_FROM = 5 * 49;

  /** 지금 자세에서 하의 바깥면 정점 `outer` 개의 다리 관통(mm): 전체, 그리고 첫 흔들림 마디부터 아래. */
  function legDepths(scene: Scene, outer: number): { readonly whole: number; readonly swinging: number } {
    scene.vrm.scene.updateMatrixWorld(true);
    const bodyPositions = skinnedPositions(scene.body);
    const positions = skinnedPositions(scene.skirt, outer);
    const legTubes = scene.rings.legs.map((rings) => tubes(rings, bodyPositions));
    let whole = 0;
    let swinging = 0;
    const point = new Vector3();
    for (let index = 0; index < outer; index += 1) {
      point.set(positions[index * 3]!, positions[index * 3 + 1]!, positions[index * 3 + 2]!);
      const depth = Math.max(depthInside(point, legTubes[0]!), depthInside(point, legTubes[1]!));
      whole = Math.max(whole, depth);
      if (index >= SWINGING_FROM) swinging = Math.max(swinging, depth);
    }
    return { whole: whole * 1000, swinging: swinging * 1000 };
  }

  /** 체인 뿌리마다 같은 쪽(hips 로컬 x 부호) 고관절과, 뿌리에서 그 고관절까지의 hips 로컬 오프셋. */
  function chainRoots(vrm: VRM) {
    const hips = vrm.humanoid.getRawBoneNode("hips")!;
    const hipJoints = (["leftUpperLeg", "rightUpperLeg"] as const).map((bone) => vrm.humanoid.getRawBoneNode(bone)!);
    expect(hipJoints.every((joint) => joint.parent === hips)).toBe(true);
    const roots = hips.children.filter((child) => isStudioVrmSkirtRootName(child.name));
    expect(roots).toHaveLength(STUDIO_VRM_SKIRT_CHAIN_IDS.length);
    return roots.map((root) => {
      const joint = hipJoints.find((candidate) => Math.sign(candidate.position.x) === Math.sign(root.position.x))!;
      return { root, offset: () => root.position.clone().sub(joint.position) };
    });
  }

  it("carries each chain root with its hip joint and restores every skirt spring value when the resize is undone", async () => {
    const { scene, runtime } = await resizable(shaped({}, { length: 1 }), OUTER_VERTICES);
    const { vrm } = scene;
    const manager = vrm.springBoneManager!;
    const legGroups = [...manager.colliderGroups].filter((group) => group.name === "LeftLeg" || group.name === "RightLeg");
    expect(legGroups.map((group) => group.name)).toEqual(["LeftLeg", "RightLeg"]);
    const capsules = legGroups.map((group) => group.colliders[0]!);
    const skirtJoints = [...manager.joints].filter((joint) => joint.bone.name.startsWith("SkirtJoint_"));
    expect(skirtJoints).toHaveLength(30);
    const roots = chainRoots(vrm);
    const capture = () => ({
      shapes: capsules.map((collider) => {
        const shape = collider.shape as unknown as { offset: Vector3; tail: Vector3; radius: number };
        return { offset: shape.offset.toArray(), tail: shape.tail.toArray(), radius: shape.radius };
      }),
      joints: skirtJoints.map((joint) => ({ hitRadius: joint.settings.hitRadius, groups: joint.colliderGroups.map((group) => group.name) })),
      roots: roots.map(({ root }) => root.position.toArray()),
    });
    const authored = capture();
    const restOffsets = roots.map(({ offset }) => offset());

    expect(runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, overallHeight: 1.6 }).ok).toBe(true);
    vrm.scene.updateMatrixWorld(true);
    // 다리 캡슐 꼬리는 커진 몸에서도 무릎에 닿는다.
    (["leftLowerLeg", "rightLowerLeg"] as const).forEach((knee, index) => {
      const collider = capsules[index]!;
      const shape = collider.shape as unknown as { tail: Vector3 };
      const tailWorld = collider.localToWorld(shape.tail.clone());
      const kneeWorld = vrm.humanoid.getRawBoneNode(knee)!.getWorldPosition(new Vector3());
      expect(tailWorld.distanceTo(kneeWorld) * 1000, knee).toBeLessThan(1);
    });
    // 체인 뿌리는 넓어진 골반 간격만큼 옮겨져 같은 쪽 고관절과의 rest 오프셋을 지킨다. 다리 그룹도 하나도 빠지지 않는다.
    roots.forEach(({ root, offset }, index) => {
      expect(Math.abs(root.position.x - authored.roots[index]![0]!) * 1000, root.name).toBeGreaterThan(10);
      expect(offset().distanceTo(restOffsets[index]!), root.name).toBeLessThan(1e-9);
    });
    expect(capture().joints).toEqual(authored.joints);
    // 옮긴 자리를 three-vrm 이 rest 로 기억하므로 서 있는 동안 치마가 튀지 않는다.
    pose(vrm, {});
    manager.reset();
    const before = skirtJointWorld(vrm);
    for (let frame = 0; frame < 5; frame += 1) vrm.update(1 / 60);
    expect(maxDifference(skirtJointWorld(vrm), before), "first frames after the resize").toBeLessThan(1e-6);

    settle(vrm, {}, 0);
    expect(runtime.apply(NEUTRAL_STUDIO_VRM_PROPORTIONS).ok).toBe(true);
    expect(capture()).toEqual(authored);
  }, 120_000);

  it("keeps the swinging rows off the legs at every running height and never shows more leg than the fitted bottoms", async () => {
    // 포저 체형 슬라이더의 키는 골반 폭(고관절 간격)도 넓히고 좁힌다. 체인 뿌리가 같은 쪽 고관절을 따라가므로 첫
    // 흔들림 마디 아래 행은 일상 자세·걷기·달리기에서 다리가 비치지 않는다(따라가지 않으면 키 1.6 · 보폭 45° 44.1mm,
    // 키 0.55 · 달리기 23.9mm). hips·몸통이 받는 허리·엉덩이·뿌리 링은 기본 하의 셸과 같은 이유로 남지만(키 1.6 ·
    // 벌리기 25° 27.1mm, 셸 40.5mm), 치마 전체로도 같은 동작의 기본 하의보다 더 비치지 않는다.
    const shell = await resizable(createAvatarForgeState("natural-short"));
    const skirts = await Promise.all(SKIRTS.map((bottoms) => resizable(shaped({}, bottoms), OUTER_VERTICES)));
    const motions: readonly (readonly [string, (vrm: VRM, sample: () => void) => void])[] = [
      ...Object.entries(STRICT_POSES).map(([name, angles]) => [name, (vrm: VRM, sample: () => void) => {
        settle(vrm, angles);
        sample();
      }] as const),
      ["walk", (vrm, sample) => swingLegs(vrm, 30, 1, 20, sample)],
      ["run", (vrm, sample) => swingLegs(vrm, 45, 1.4, 40, sample)],
    ];
    for (const height of [0.55, 0.8, 1.2, 1.6]) {
      for (const subject of [shell, ...skirts]) {
        expect(subject.runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, overallHeight: height }).ok).toBe(true);
      }
      for (const [name, motion] of motions) {
        let fitted = 0;
        motion(shell.scene.vrm, () => {
          fitted = Math.max(fitted, legDepths(shell.scene, shell.outer).whole);
        });
        skirts.forEach((subject, index) => {
          let whole = 0;
          let swinging = 0;
          motion(subject.scene.vrm, () => {
            const depth = legDepths(subject.scene, subject.outer);
            whole = Math.max(whole, depth.whole);
            swinging = Math.max(swinging, depth.swinging);
          });
          const where = `${JSON.stringify(SKIRTS[index])} · overallHeight ${height} · ${name}`;
          expect(swinging, where).toBeLessThanOrEqual(2);
          expect(whole, where).toBeLessThanOrEqual(fitted + 0.5);
        });
      }
    }
  }, 240_000);

  it("pairs the roots by side in the mirrored VRM 0.0 file too", async () => {
    const { scene, runtime } = await resizable(shaped({}, { length: 1 }), OUTER_VERTICES, convertStudioVrmToVrm0);
    const roots = chainRoots(scene.vrm);
    const authored = roots.map(({ root }) => root.position.toArray());
    const restOffsets = roots.map(({ offset }) => offset());
    expect(runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, overallHeight: 1.6 }).ok).toBe(true);
    roots.forEach(({ root, offset }, index) => {
      expect(Math.abs(root.position.x - authored[index]![0]!) * 1000, root.name).toBeGreaterThan(10);
      expect(offset().distanceTo(restOffsets[index]!), root.name).toBeLessThan(1e-9);
    });
    // 돌려 놓은 VRM 0.0 의 정규화 본은 앞뒤가 거울이라 같은 걸음을 주려면 X·Z 회전을 뒤집는다(VRM 0.0 시험과 같다).
    const stride = Object.fromEntries(Object.entries(STRICT_POSES.stride45!).map(([bone, [x, y, z]]) => [bone, [-x, y, -z]])) as Pose;
    settle(scene.vrm, stride);
    expect(legDepths(scene, OUTER_VERTICES).swinging, "stride45 at overallHeight 1.6").toBeLessThanOrEqual(2);
    expect(runtime.apply(NEUTRAL_STUDIO_VRM_PROPORTIONS).ok).toBe(true);
    expect(roots.map(({ root }) => root.position.toArray())).toEqual(authored);
  }, 120_000);
});
