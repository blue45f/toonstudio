import { VRMLoaderPlugin, type VRM } from "@pixiv/three-vrm";
import { SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import {
  resolveBodyMatrixTo21Sliders,
  toStudioVrmProportions,
} from "../character-platform/sculpt-workspace/studio-webtoon-21-body-and-3part-hair";

import {
  applyAvatarForgeHairStyleRecipe,
  createAvatarForgeState,
  sanitizeAvatarForgeState,
  type AvatarForgeHairStyle,
} from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { bakeStudioVrmBodyShape } from "./studio-vrm-body-shape-bake";
import { STUDIO_VRM_BODY_SHAPE_MORPH_PREFIX, type StudioVrmBodyShape } from "./studio-vrm-body-shape-core";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { computeWeldedSmoothNormals } from "./studio-vrm-humanoid-mesh-geometry";
import { NEUTRAL_STUDIO_VRM_PROPORTIONS } from "./studio-vrm-proportion-core";
import { createStudioVrmProportionRigRuntime } from "./studio-vrm-proportion-rig-runtime";
import { createStudioVrmProportionVrmAdapter } from "./studio-vrm-proportion-vrm-adapter";

import type { StudioVrmExportPrimitive } from "./studio-vrm-export-plan";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

const SHAPE: StudioVrmBodyShape = {
  neckThickness: 0.6,
  shoulderSlope: 0.5,
  chestWidth: 0.7,
  chestDepth: 0.8,
  waistWidth: -0.6,
  waistHeight: 0.5,
  hipWidth: 0.9,
  hipDepth: 0.7,
  thighThickness: 1,
  calfThickness: -0.8,
  upperArmThickness: 0.6,
  forearmThickness: -0.4,
};

function stateWith(
  bodyShape: StudioVrmBodyShape | undefined,
  options: { readonly hair?: AvatarForgeHairStyle; readonly skirt?: boolean } = {},
) {
  let state = createAvatarForgeState("natural-short");
  if (options.hair) state = applyAvatarForgeHairStyleRecipe(state, options.hair);
  if (options.skirt) state = withAvatarForgeVrmAuthoring(state, { outfit: { bottoms: { style: "skirt", length: 1 } } });
  return sanitizeAvatarForgeState({ ...state, proportions: { ...state.proportions, ...(bodyShape ? { bodyShape } : {}) } });
}

type V = readonly [number, number, number];

/**
 * 몸 삼각형 위 가장 가까운 점이 **면 안쪽**일 때만 부호 있는 거리(바깥 +, 보간 법선 기준)를 준다. 모서리 · 꼭짓점이
 * 가장 가까우면 부호가 모호해 null 이다. 격자 칸은 3cm 이고 주변 27칸만 보므로 살갗 가까운 점만 잰다.
 */
function createFaceClearance(body: StudioVrmExportPrimitive) {
  const position = (index: number): V => [body.positions[index * 3]!, body.positions[index * 3 + 1]!, body.positions[index * 3 + 2]!];
  const normal = (index: number): V => [body.normals![index * 3]!, body.normals![index * 3 + 1]!, body.normals![index * 3 + 2]!];
  const cell = 0.03;
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const cells = new Map<string, number[]>();
  const indices = body.indices!;
  for (let triangle = 0; triangle < indices.length / 3; triangle += 1) {
    const corners = [0, 1, 2].map((corner) => position(indices[triangle * 3 + corner]!));
    const low = [0, 1, 2].map((axis) => Math.floor(Math.min(...corners.map((corner) => corner[axis]!)) / cell));
    const high = [0, 1, 2].map((axis) => Math.floor(Math.max(...corners.map((corner) => corner[axis]!)) / cell));
    for (let x = low[0]!; x <= high[0]!; x += 1) for (let y = low[1]!; y <= high[1]!; y += 1) for (let z = low[2]!; z <= high[2]!; z += 1) {
      cells.set(key(x, y, z), [...(cells.get(key(x, y, z)) ?? []), triangle]);
    }
  }
  return (point: V): number | null => {
    let best = Number.POSITIVE_INFINITY;
    let signed: number | null = null;
    const [cx, cy, cz] = point.map((value) => Math.floor(value / cell)) as [number, number, number];
    for (let x = cx - 1; x <= cx + 1; x += 1) for (let y = cy - 1; y <= cy + 1; y += 1) for (let z = cz - 1; z <= cz + 1; z += 1) {
      for (const triangle of cells.get(key(x, y, z)) ?? []) {
        const ids = [0, 1, 2].map((corner) => indices[triangle * 3 + corner]!);
        const [a, b, c] = ids.map(position) as [V, V, V];
        // 평면에 내린 발의 무게중심 좌표(안쪽이면 셋 다 양수).
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const ap = [point[0] - a[0], point[1] - a[1], point[2] - a[2]];
        const dot = (u: readonly number[], w: readonly number[]) => u[0]! * w[0]! + u[1]! * w[1]! + u[2]! * w[2]!;
        const [d00, d01, d11, d20, d21] = [dot(ab, ab), dot(ab, ac), dot(ac, ac), dot(ap, ab), dot(ap, ac)];
        const denominator = d00 * d11 - d01 * d01;
        if (Math.abs(denominator) < 1e-18) continue;
        const v = (d11 * d20 - d01 * d21) / denominator;
        const w = (d00 * d21 - d01 * d20) / denominator;
        const u = 1 - v - w;
        const foot: V = [u * a[0] + v * b[0] + w * c[0], u * a[1] + v * b[1] + w * c[1], u * a[2] + v * b[2] + w * c[2]];
        const distance = Math.hypot(point[0] - foot[0], point[1] - foot[1], point[2] - foot[2]);
        if (distance >= best) continue;
        best = distance;
        if (u < 1e-4 || v < 1e-4 || w < 1e-4) {
          signed = null;
          continue;
        }
        const n = [0, 1, 2].map((axis) => u * normal(ids[0]!)[axis]! + v * normal(ids[1]!)[axis]! + w * normal(ids[2]!)[axis]!);
        signed = Math.sign(dot([point[0] - foot[0], point[1] - foot[1], point[2] - foot[2]], n)) * distance;
      }
    }
    return signed;
  };
}

async function loadVrmBytes(bytes: Uint8Array<ArrayBuffer>): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await new Promise<{ userData: { vrm: VRM } }>((resolve, reject) => {
    loader.parse(bytes.slice().buffer as ArrayBuffer, "", resolve as never, reject);
  });
  return gltf.userData.vrm;
}

function bodyMesh(vrm: VRM): SkinnedMesh {
  let body: SkinnedMesh | null = null;
  vrm.scene.traverse((object) => {
    if ((object as SkinnedMesh).isSkinnedMesh && object.name.startsWith("Body")) body ??= object as SkinnedMesh;
  });
  if (!body) throw new Error("expected a Body mesh");
  return body;
}

function restPositions(vrm: VRM, mesh: SkinnedMesh): Vector3[] {
  vrm.scene.updateMatrixWorld(true);
  mesh.skeleton.update();
  return Array.from({ length: mesh.geometry.getAttribute("position").count }, (_unused, index) =>
    mesh.getVertexPosition(index, new Vector3()));
}

describe("generated VRM body-shape bake", () => {
  it("returns the mesh untouched when the shape is neutral", () => {
    const humanoid = buildStudioVrmHumanoidMesh(stateWith(undefined));
    expect(bakeStudioVrmBodyShape(humanoid, undefined)).toBe(humanoid);
    expect(bakeStudioVrmBodyShape(humanoid, {})).toBe(humanoid);
  });

  it.each([1, 2] as const)("bakes the girth into v%i body and garments and preserves the face's expression morphs", (version) => {
    const state = stateWith(SHAPE);
    const neutral = buildStudioVrmHumanoidMesh(state, version);
    const baked = bakeStudioVrmBodyShape(neutral, SHAPE);
    const body = baked.parts.find((part) => part.nodeName === "Body")!.primitives[0]!;
    const before = neutral.parts.find((part) => part.nodeName === "Body")!.primitives[0]!;
    // 머리 메시 분할 수는 버전에 따라 다르다. 둘레가 바뀌어야 하는 몸 정점만 분모에 넣고 머리 정점은 고정을 검증한다.
    const headJoint = neutral.rig.jointIndex.head;
    let bodyCoordinates = 0;
    let moved = 0;
    for (let vertex = 0; vertex < body.positions.length / 3; vertex += 1) {
      const onHead = before.joints![vertex * 4] === headJoint && before.weights![vertex * 4] === 1;
      for (let axis = 0; axis < 3; axis += 1) {
        const index = vertex * 3 + axis;
        const difference = Math.abs(body.positions[index]! - before.positions[index]!);
        if (onHead) expect(difference).toBeLessThan(1e-6);
        else {
          bodyCoordinates += 1;
          if (difference > 1e-6) moved += 1;
        }
      }
    }
    const sampledCoordinates = version === 1 ? body.positions.length : bodyCoordinates;
    expect(moved).toBeGreaterThan(sampledCoordinates / 6);
    for (const name of ["Tops", "Bottoms"]) {
      const after = baked.parts.find((part) => part.nodeName === name)!.primitives[0]!;
      const original = neutral.parts.find((part) => part.nodeName === name)!.primitives[0]!;
      expect(after.positions, `${name}: 몸에 맞춘 옷도 같은 둘레를 받아야 한다`).not.toEqual(original.positions);
    }
    const face = baked.parts[baked.facePartIndex]!;
    const originalFace = neutral.parts[neutral.facePartIndex]!;
    face.primitives.forEach((primitive, index) => expect(primitive.targets).toBe(originalFace.primitives[index]!.targets));
    // 법선은 단위 길이로 다시 맞춘다.
    for (let index = 0; index + 2 < (body.normals?.length ?? 0); index += 3) {
      expect(Math.hypot(body.normals![index]!, body.normals![index + 1]!, body.normals![index + 2]!)).toBeCloseTo(1, 5);
    }
  });

  it("keeps hair and garments that rest on the skin outside the baked skin (neck, shoulder, arm, thigh, calf)", () => {
    // 살갗에 얹힌(정지 여유 0..2mm, 가장 가까운 곳이 면 안쪽) 머리카락 · 상의 · 신발 정점만 믿을 수 있게 잰다.
    const pad = toStudioVrmProportions(resolveBodyMatrixTo21Sliders({ muscularityX: 1, fullnessY: 1 })).bodyShape!;
    const shapes: readonly StudioVrmBodyShape[] = [
      { neckThickness: 1 }, { upperArmThickness: 1 }, { shoulderSlope: -1 }, { thighThickness: 1 }, { calfThickness: 1 }, pad,
    ];
    let resting = 0;
    for (const hair of ["ponytail", "twintail", "hime", "long"] as const) {
      const neutral = buildStudioVrmHumanoidMesh(stateWith(undefined, { hair }));
      const neutralBody = createFaceClearance(neutral.parts.find((part) => part.nodeName === "Body")!.primitives[0]!);
      for (const shape of shapes) {
        const baked = bakeStudioVrmBodyShape(neutral, shape);
        const bakedBody = createFaceClearance(baked.parts.find((part) => part.nodeName === "Body")!.primitives[0]!);
        for (const name of ["Hair", "Tops", "Shoes"]) {
          const before = neutral.parts.find((part) => part.nodeName === name)!.primitives;
          const after = baked.parts.find((part) => part.nodeName === name)!.primitives;
          before.forEach((primitive, index) => {
            for (let vertex = 0; vertex < primitive.positions.length / 3; vertex += 1) {
              const at = (array: ArrayLike<number>): V => [array[vertex * 3]!, array[vertex * 3 + 1]!, array[vertex * 3 + 2]!];
              const clearance = neutralBody(at(primitive.positions));
              if (clearance === null || clearance < 0 || clearance > 0.002) continue;
              resting += 1;
              const now = bakedBody(at(after[index]!.positions));
              if (now === null) continue;
              expect(now, `${hair} ${name} ${JSON.stringify(shape)} #${vertex}: 살갗이 옷 · 머리카락을 뚫었다`).toBeGreaterThan(-0.001);
            }
          });
        }
      }
    }
    expect(resting).toBeGreaterThan(200);
  }, 60_000);

  it("ships skirt, hair and garment normals that match the generator's own rule on the baked positions", () => {
    // 생성기의 법선은 같은 좌표를 용접한 면적 가중 매끈 법선이다. 구운 옷 · 머리카락도 최종 위치에서 같은 규칙이어야
    // 치마 뿌리 링 · 목덜미에서 음영과 외곽선이 꺾이지 않는다.
    const pad = toStudioVrmProportions(resolveBodyMatrixTo21Sliders({ muscularityX: 1, fullnessY: 1 })).bodyShape!;
    const angle = (a: ArrayLike<number>, b: ArrayLike<number>, vertex: number) => {
      const dot = a[vertex * 3]! * b[vertex * 3]! + a[vertex * 3 + 1]! * b[vertex * 3 + 1]! + a[vertex * 3 + 2]! * b[vertex * 3 + 2]!;
      return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
    };
    let compared = 0;
    for (const [hair, shape] of [
      ["hime", { thighThickness: 1 }], ["hime", { neckThickness: 1 }], ["twintail", { upperArmThickness: 1 }], ["ponytail", pad],
    ] as const) {
      const neutral = buildStudioVrmHumanoidMesh(stateWith(undefined, { hair, skirt: true }));
      const baked = bakeStudioVrmBodyShape(neutral, shape);
      for (const name of ["Bottoms", "Hair", "Tops", "Shoes"]) {
        baked.parts.find((part) => part.nodeName === name)!.primitives.forEach((primitive) => {
          const expected = computeWeldedSmoothNormals(Array.from(primitive.positions), Array.from(primitive.indices!));
          let worst = 0;
          for (let vertex = 0; vertex < primitive.positions.length / 3; vertex += 1) worst = Math.max(worst, angle(primitive.normals!, expected, vertex));
          // float32 로 담은 위치 · 법선의 반올림만 남는다(작은 삼각형에서 0.02° 안팎). 고치기 전에는 10~27° 였다.
          expect(worst, `${hair} ${name} ${JSON.stringify(shape)}: 법선이 구운 위치를 따르지 않는다`).toBeLessThan(0.1);
          compared += 1;
        });
      }
    }
    expect(compared).toBeGreaterThan(8);
  });

  it("moves skirt and hair joints with their cloth and keeps every joint's local translation consistent", () => {
    const shape: StudioVrmBodyShape = { hipWidth: -1, hipDepth: 1, thighThickness: 1, neckThickness: 1, upperArmThickness: 1 };
    const neutral = buildStudioVrmHumanoidMesh(stateWith(undefined, { hair: "twintail", skirt: true }));
    const baked = bakeStudioVrmBodyShape(neutral, shape);
    const residual = (joints: readonly { readonly worldRest: V; readonly localTranslation: V }[], parentOf: (index: number) => V | null) =>
      joints.map((joint, index) => {
        const parent = parentOf(index);
        return parent ? joint.worldRest.map((value, axis) => value - parent[axis]! - joint.localTranslation[axis]!) : [0, 0, 0];
      });
    // 부모(앞 조인트)와의 관계는 구운 뒤에도 같아야 한다: worldRest − 부모 worldRest − localTranslation 이 그대로다.
    for (const humanoid of [neutral, baked]) expect(humanoid.skirtRig).not.toBeNull();
    const skirtParent = (rig: NonNullable<typeof neutral.skirtRig>) => (index: number): V | null => {
      const chain = rig.chains.find((entry) => index >= entry.jointOffset && index < entry.jointOffset + entry.joints.length)!;
      return index === chain.jointOffset ? neutral.rig.worldRest.hips : rig.joints[index - 1]!.worldRest;
    };
    const skirtBefore = residual(neutral.skirtRig!.joints, skirtParent(neutral.skirtRig!));
    const skirtAfter = residual(baked.skirtRig!.joints, skirtParent(baked.skirtRig!));
    skirtAfter.forEach((value, index) => value.forEach((component, axis) => expect(component).toBeCloseTo(skirtBefore[index]![axis]!, 9)));
    const hairParent = (rig: NonNullable<typeof neutral.hairRig>) => (index: number): V | null =>
      index === 0 || rig.chains.some((chain) => chain.jointOffset === index) ? null : rig.joints[index - 1]!.worldRest;
    const hairBefore = residual(neutral.hairRig!.joints, hairParent(neutral.hairRig!));
    const hairAfter = residual(baked.hairRig!.joints, hairParent(baked.hairRig!));
    hairAfter.forEach((value, index) => value.forEach((component, axis) => expect(component).toBeCloseTo(hairBefore[index]![axis]!, 9)));
    // 체인 뿌리(피벗 자식)는 로컬 이동이 월드 이동만큼 바뀐다.
    for (const chain of baked.hairRig!.chains) {
      const before = neutral.hairRig!.joints[chain.jointOffset]!;
      const after = baked.hairRig!.joints[chain.jointOffset]!;
      after.worldRest.forEach((value, axis) =>
        expect(value - before.worldRest[axis]!).toBeCloseTo(after.localTranslation[axis]! - before.localTranslation[axis]!, 9));
    }
    // 치마 조인트는 구운 천의 가운데 면에 남는다 — 가장 가까운 천 정점까지가 중립과 같은 급이다(정점 간격).
    const nearestCloth = (humanoid: typeof neutral) => {
      const cloth = humanoid.parts.find((part) => part.nodeName === "Bottoms")!.primitives[0]!.positions;
      return Math.max(...humanoid.skirtRig!.joints.map(({ worldRest }) => {
        let best = Number.POSITIVE_INFINITY;
        for (let index = 0; index < cloth.length; index += 3) {
          best = Math.min(best, Math.hypot(cloth[index]! - worldRest[0], cloth[index + 1]! - worldRest[1], cloth[index + 2]! - worldRest[2]));
        }
        return best;
      }));
    };
    expect(nearestCloth(baked)).toBeLessThan(nearestCloth(neutral) + 0.003);
    expect(baked.skirtRig!.joints.some((joint, index) => joint.worldRest !== neutral.skirtRig!.joints[index]!.worldRest)).toBe(true);
  });

  it.each(["long", "twintail", "ponytail"] as const)("exports %s spring colliders with the radii the runtime gives the neutral export for the same girth", async (hair) => {
    const shape: StudioVrmBodyShape = { thighThickness: 1, neckThickness: -1, upperArmThickness: -1, forearmThickness: 1, chestWidth: 1 };
    const radii = (vrm: VRM) => (vrm.springBoneManager?.colliders ?? []).map((collider) =>
      (collider.shape as unknown as { radius: number }).radius);
    const baked = await loadVrmBytes(exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({
      state: stateWith(shape, { hair, skirt: true }), allowDefaultPreset: false,
    })));
    const plain = await loadVrmBytes(exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({
      state: stateWith(undefined, { hair, skirt: true }), allowDefaultPreset: false,
    })));
    const neutralRadii = radii(plain);
    const created = createStudioVrmProportionRigRuntime(
      createStudioVrmProportionVrmAdapter({ vrm: plain, getCurrentModelGeneration: () => 1, reapplyAuthoredPose: () => true }),
      { headLength: 0.2 },
    );
    if (!created.ok) throw new Error(created.message);
    expect(created.runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, bodyShape: shape }).ok).toBe(true);
    const runtimeRadii = radii(plain);
    const bakedRadii = radii(baked);
    expect(bakedRadii.length).toBeGreaterThan(8);
    expect(bakedRadii).toHaveLength(runtimeRadii.length);
    bakedRadii.forEach((radius, index) => expect(radius).toBeCloseTo(runtimeRadii[index]!, 6));
    // 실제로 바뀐 반경이 있어야 의미가 있다(목 · 위팔은 가늘게, 허벅지 캡슐은 굵게).
    expect(bakedRadii.filter((radius, index) => Math.abs(radius - neutralRadii[index]!) > 1e-4).length).toBeGreaterThan(3);
  }, 60_000);

  it.each(["pop-twin", "ink-twin"])("%s의 위팔을 굵게 하고 다시 열어도 팔이 첫 프레임에 머리 메시를 밀지 않는다", async (presetId) => {
    const recipe = createStudioVrmGenerateRecipe({ presetId });
    const bodyShape = { upperArmThickness: 1 };
    const bytes = exportStudioVrmFromGenerateRecipe({ ...recipe, state: {
      ...recipe.state, proportions: { ...recipe.state.proportions, bodyShape },
    } });
    const live = await loadVrmBytes(exportStudioVrmFromGenerateRecipe(recipe));
    const runtime = createStudioVrmProportionRigRuntime(createStudioVrmProportionVrmAdapter({
      vrm: live, getCurrentModelGeneration: () => 1, reapplyAuthoredPose: () => true,
    }), { headLength: 0.2 });
    if (!runtime.ok) throw new Error(runtime.message);
    expect(runtime.runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, bodyShape }).ok).toBe(true);
    const baked = await loadVrmBytes(bytes);
    const radii = (vrm: VRM) => [...(vrm.springBoneManager?.joints ?? [])]
      .filter((joint) => /^HairJoint_twin-(left|right)_1$/.test(joint.bone.name))
      .map((joint) => joint.settings.hitRadius);
    const bakedRadii = radii(baked);
    const liveRadii = radii(live);
    expect(bakedRadii).toHaveLength(2);
    bakedRadii.forEach((radius, i) => expect(radius).toBeCloseTo(liveRadii[i]!, 6));

    const control = await loadVrmBytes(bytes);
    for (const joint of control.springBoneManager?.joints ?? []) {
      joint.colliderGroups = joint.colliderGroups.filter((group) => !["LeftUpperArm", "RightUpperArm"].includes(group.name ?? ""));
    }
    const firstFrameHair = (vrm: VRM) => {
      vrm.update(1 / 60);
      const hair = vrm.scene.getObjectByName("Hair");
      if (!(hair instanceof SkinnedMesh)) throw new Error("양갈래 머리 메시를 찾지 못했습니다.");
      return restPositions(vrm, hair);
    };
    const actual = firstFrameHair(baked);
    const withoutArms = firstFrameHair(control);
    expect(actual.length).toBeGreaterThan(1000);
    expect(Math.max(...actual.map((point, i) => point.distanceTo(withoutArms[i]!)))).toBeLessThan(1e-6);
  });

  it("exports the same body the runtime shows on the neutral export, without a second application on reload", async () => {
    // 뷰포트 규칙: 생성 파일은 새 중립 조형 상태로 다시 열린다. 둘레를 구운 파일 = 중립 파일 + 런타임 둘레여야 하고,
    // 구운 파일에는 둘레 모프가 없어 다시 열어도 한 번만 적용된다.
    const baked = await loadVrmBytes(exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state: stateWith(SHAPE) })));
    const plain = await loadVrmBytes(exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state: stateWith(undefined) })));
    const bakedBody = bodyMesh(baked);
    const plainBody = bodyMesh(plain);
    expect((bakedBody.geometry.morphAttributes.position ?? []).some((target) => target.name.startsWith(STUDIO_VRM_BODY_SHAPE_MORPH_PREFIX)))
      .toBe(false);
    const neutralPlain = restPositions(plain, plainBody);

    const created = createStudioVrmProportionRigRuntime(
      createStudioVrmProportionVrmAdapter({ vrm: plain, getCurrentModelGeneration: () => 1, reapplyAuthoredPose: () => true }),
      { headLength: 0.2 },
    );
    if (!created.ok) throw new Error(created.message);
    const applied = created.runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, bodyShape: SHAPE });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.stages).toContain("apply-body-shape");

    const runtimeBody = restPositions(plain, plainBody);
    const bakedPositions = restPositions(baked, bakedBody);
    expect(bakedPositions).toHaveLength(runtimeBody.length);
    let largest = 0;
    let changed = 0;
    bakedPositions.forEach((point, index) => {
      largest = Math.max(largest, point.distanceTo(runtimeBody[index]!));
      if (runtimeBody[index]!.distanceTo(neutralPlain[index]!) > 1e-4) changed += 1;
    });
    expect(changed).toBeGreaterThan(runtimeBody.length / 6);
    expect(largest).toBeLessThan(1e-5);

    // 구운 파일을 다시 열면 조형 상태는 중립이다 — 중립 적용은 아무것도 바꾸지 않는다.
    const reopened = createStudioVrmProportionRigRuntime(
      createStudioVrmProportionVrmAdapter({ vrm: baked, getCurrentModelGeneration: () => 1, reapplyAuthoredPose: () => true }),
      { headLength: 0.2 },
    );
    if (!reopened.ok) throw new Error(reopened.message);
    expect(reopened.runtime.apply(NEUTRAL_STUDIO_VRM_PROPORTIONS).ok).toBe(true);
    restPositions(baked, bakedBody).forEach((point, index) => expect(point.distanceTo(bakedPositions[index]!)).toBe(0));
  }, 60_000);
});
