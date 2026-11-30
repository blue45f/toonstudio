import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Vector3, type SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { readStudioVrmExportGlb } from "./studio-vrm-export-glb-container";
import { convertStudioVrmToVrm0 } from "./studio-vrm-export-vrm0";
import {
  buildStudioVrmGenerateAuthoringSnapshot,
  createStudioVrmGenerateRecipe,
  exportStudioVrmFromGenerateRecipe,
  listStudioVrmGenerateHairSwayChains,
} from "./studio-vrm-generate-recipe";
import {
  STUDIO_VRM_HAIR_ANCHOR_JOINT,
  STUDIO_VRM_HAIR_AUTO_BONES,
  studioVrmHairChainSkin,
  studioVrmHairLayoutParams,
  type StudioVrmHairChain,
} from "./studio-vrm-hair-rig";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { STUDIO_VRM_RIG_BONES } from "./studio-vrm-humanoid-rig";

import type { StudioVrmHairSwayAuthoring } from "./studio-vrm-generate-hair-sway";

// GLTFLoader의 브라우저 전역 조회만 제공하는 Node용 경계다. 렌더러나 물리는 대체하지 않는다.
Object.defineProperty(globalThis, "self", { value: globalThis, configurable: true, writable: true });

type Json = Record<string, any>;

function withSway(state: AvatarForgeState, hairSway: StudioVrmHairSwayAuthoring): AvatarForgeState {
  return withAvatarForgeVrmAuthoring(state, { hairSway });
}

function exportState(state: AvatarForgeState): Uint8Array<ArrayBuffer> {
  return exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state, allowDefaultPreset: false }));
}

function snapshotOf(state: AvatarForgeState) {
  return buildStudioVrmGenerateAuthoringSnapshot(createStudioVrmGenerateRecipe({ state, allowDefaultPreset: false }));
}

/** 내보낼 스프링 목록. 헤어가 있는 프리셋만 쓰므로 비어 있으면 시험이 헛돈다. */
function springsOf(state: AvatarForgeState) {
  const springs = snapshotOf(state).springBone?.springs ?? [];
  expect(springs.length).toBeGreaterThan(0);
  return springs;
}

function nameOf(spring: { readonly name?: string }): string {
  return spring.name ?? "";
}

async function load(bytes: Uint8Array): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes.slice().buffer as ArrayBuffer, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("expected a VRM");
  return vrm;
}

/** 끝 처짐의 깊이 D = Σ(t_i − t_{i−1})·i. 자동 배치(본 3)는 2 다. */
function depthOf(bones: number): number {
  const params = studioVrmHairLayoutParams(bones);
  return params.reduce((sum, t, index) => (index === 0 ? sum : sum + (t - params[index - 1]!) * index), 0);
}

/** 스프링 이름 → 땋은 머리 여부. 땋은 머리는 구슬 하나에 본 하나라 본 수를 받지 않는다. */
function braidSprings(state: AvatarForgeState): Set<string> {
  return new Set(listStudioVrmGenerateHairSwayChains(state).filter((chain) => chain.kind === "braid").map((chain) => `Hair_${chain.id}`));
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return Buffer.from(left.buffer, left.byteOffset, left.byteLength).equals(Buffer.from(right.buffer, right.byteOffset, right.byteLength));
}

describe("생성 VRM 헤어 본 수: 자동이면 그대로", () => {
  it.each(AVATAR_FORGE_PRESETS.map(({ id }) => ({ id })))("$id: 어느 범위든 본 수가 자동이면 출력 바이트가 같다", ({ id }) => {
    const state = createAvatarForgeState(id);
    const base = exportState(state);
    const firstChain = listStudioVrmGenerateHairSwayChains(state)[0];
    const automatic: readonly StudioVrmHairSwayAuthoring[] = [
      { global: { bones: STUDIO_VRM_HAIR_AUTO_BONES } },
      { groups: { bang: { bones: 3 }, side: { bones: 3 }, back: { bones: 3 }, tail: { bones: 3 }, ahoge: { bones: 3 } } },
      ...(firstChain ? [{ chains: { [firstChain.id]: { bones: 3 } } }] : []),
    ];
    for (const hairSway of automatic) {
      expect(sameBytes(exportState(withSway(state, hairSway)), base), JSON.stringify(hairSway)).toBe(true);
    }
    // 배율과 섞여도 자동 본 수는 배율만 준 출력과 같다.
    const multipliers = { global: { stiffness: 1.5, hitRadius: 1.4 }, groups: { bang: { gravity: 0.7 } } };
    expect(sameBytes(
      exportState(withSway(state, { ...multipliers, groups: { bang: { gravity: 0.7, bones: 3 } }, chains: firstChain ? { [firstChain.id]: { bones: 3 } } : {} })),
      exportState(withSway(state, multipliers)),
    )).toBe(true);
  });
});

describe("생성 VRM 헤어 본 수: 체인 구조", () => {
  it.each(["pop-twin", "braid-scholar", "hime-noble"].flatMap((id) => [2, 5, 8].map((bones) => ({ id, bones }))))(
    "$id · 본 $bones: 가닥·덩어리만 본 수 + 뿌리 1 개의 직선 사슬이 된다",
    async ({ id, bones }) => {
      const state = createAvatarForgeState(id);
      const braids = braidSprings(state);
      const relaid = snapshotOf(withSway(state, { global: { bones } }));
      const springs = springsOf(withSway(state, { global: { bones } }));
      const baseSprings = springsOf(state);
      expect(springs.map(nameOf)).toEqual(baseSprings.map(nameOf));
      springs.forEach((spring, index) => {
        if (braids.has(nameOf(spring))) {
          // 땋은 머리는 구슬 수 그대로다.
          expect(spring.joints).toEqual(baseSprings[index]!.joints);
          return;
        }
        expect(spring.joints, nameOf(spring)).toHaveLength(bones + 1);
        const chainId = nameOf(spring).slice("Hair_".length);
        spring.joints.forEach((joint, jointIndex) => {
          const node = relaid.nodes[joint.node]!;
          expect(node.name).toBe(`HairJoint_${chainId}_${jointIndex}`);
          const next = spring.joints[jointIndex + 1];
          expect(node.children ?? [], node.name).toEqual(next ? [next.node] : []);
        });
      });

      // HairRoot 의 직계 자식은 고정 앵커와 각 체인의 뿌리다. 스킨 조인트·IBM 은 휴머노이드 본 뒤에 헤어 조인트를 잇는다.
      const pivot = relaid.nodes.find((node) => node.name === "HairRoot");
      const anchor = relaid.nodes.findIndex((node) => node.name === "HairAnchor");
      expect(pivot?.children).toEqual([anchor, ...springs.map((spring) => spring.joints[0]!.node)]);
      const hairJoints = buildStudioVrmHumanoidMesh(withSway(state, { global: { bones } })).hairRig?.joints.length ?? 0;
      const skin = relaid.skins?.[0];
      if (!skin) throw new Error("expected the generated skin");
      expect(skin.joints).toHaveLength(STUDIO_VRM_RIG_BONES.length + hairJoints);
      expect(skin.inverseBindMatrices).toHaveLength(skin.joints.length * 16);

      // three-vrm 은 (본, 자식) 쌍마다 조인트를 만든다 — 다시 놓은 체인은 본 수만큼이다.
      const vrm = await load(exportState(withSway(state, { global: { bones } })));
      const perChain = new Map<string, number>();
      for (const joint of vrm.springBoneManager?.joints ?? []) {
        const match = /^HairJoint_(.+)_\d+$/u.exec(joint.bone.name);
        if (match) perChain.set(match[1]!, (perChain.get(match[1]!) ?? 0) + 1);
      }
      for (const spring of springs) {
        expect(perChain.get(nameOf(spring).slice("Hair_".length)), nameOf(spring)).toBe(spring.joints.length - 1);
      }
    },
    60_000,
  );

  it("묶음 하나의 본 수는 그 묶음의 가닥·덩어리에만 닿는다", () => {
    // 정수리 번(elegant-bun)·땋은 머리(braid-scholar)·반묶음(halfup-idol)은 파츠 역할과 체인이 갈린다.
    for (const presetId of ["elegant-bun", "braid-scholar", "halfup-idol", "pop-twin"]) {
      const state = createAvatarForgeState(presetId);
      const chains = listStudioVrmGenerateHairSwayChains(state);
      const before = springsOf(state);
      for (const group of ["bang", "side", "back", "tail", "ahoge"] as const) {
        const after = springsOf(withSway(state, { groups: { [group]: { bones: 5 } } }));
        after.forEach((spring, index) => {
          const chain = chains.find((entry) => `Hair_${entry.id}` === nameOf(spring));
          const reached = chain?.group === group && chain.kind !== "braid";
          expect(spring.joints.length, `${presetId} ${group} ${nameOf(spring)}`).toBe(reached ? 6 : before[index]!.joints.length);
        });
      }
    }
  });

  it("흔들림 편집의 가닥 목록·번호·종류는 본 수와 무관하다", () => {
    for (const { id } of AVATAR_FORGE_PRESETS) {
      const state = createAvatarForgeState(id);
      const listed = listStudioVrmGenerateHairSwayChains(state);
      expect(listStudioVrmGenerateHairSwayChains(withSway(state, { global: { bones: 8 }, groups: { back: { bones: 2 } } })), id).toEqual(listed);
    }
    expect(listStudioVrmGenerateHairSwayChains(createAvatarForgeState("braid-scholar")).filter((chain) => chain.kind === "braid").map((chain) => chain.id))
      .toEqual(["braid"]);
  });
});

describe("생성 VRM 헤어 본 수: 배치와 정점 배분", () => {
  it("첫 마디는 가닥 길이의 1/3 을 지키고 나머지 마디가 아래를 고르게 나눈다", () => {
    const close = (actual: readonly number[], expected: readonly number[]) => {
      expect(actual).toHaveLength(expected.length);
      actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 12));
    };
    close(studioVrmHairLayoutParams(2), [0, 0.5, 1]);
    close(studioVrmHairLayoutParams(3), [0, 1 / 3, 2 / 3, 1]);
    close(studioVrmHairLayoutParams(5), [0, 1 / 3, 1 / 3 + 1 / 6, 2 / 3, 2 / 3 + 1 / 6, 1]);
    close(studioVrmHairLayoutParams(8), Array.from({ length: 9 }, (_unused, index) => (index === 0 ? 0 : 1 / 3 + ((index - 1) * 2) / 21)));
    expect(depthOf(3)).toBeCloseTo(2, 12);
  });

  it("정점은 조인트를 심은 축 파라미터 사이의 두 마디에 실리고, 뿌리 쪽은 고정 앵커가 받는다", () => {
    const state = withSway(createAvatarForgeState("pop-twin"), { global: { bones: 8 }, groups: { bang: { bones: 2 } } });
    const rig = buildStudioVrmHumanoidMesh(state).hairRig;
    const relaid = rig?.chains.filter((chain) => chain.layout) ?? [];
    expect(relaid.length).toBe(rig?.chains.length);
    const base = 100;
    for (const chain of relaid) {
      const params = chain.layout!.params;
      const paramOf = (joint: number): number =>
        joint === base + STUDIO_VRM_HAIR_ANCHOR_JOINT ? 0 : params[joint - base - chain.jointOffset]!;
      for (let step = 0; step <= 400; step += 1) {
        const t = step / 400;
        const binding = studioVrmHairChainSkin(chain as StudioVrmHairChain, base, t);
        expect(binding.length).toBeLessThanOrEqual(2);
        expect(binding.reduce((sum, [, weight]) => sum + weight, 0)).toBeCloseTo(1, 12);
        // 체인의 첫 조인트(three-vrm 이 회전시키는 뿌리)에는 아무것도 싣지 않는다.
        expect(binding.some(([joint]) => joint === base + chain.jointOffset), `${chain.id} t=${t}`).toBe(false);
        // 실린 마디 파라미터의 가중 평균이 정점의 축 파라미터와 같다(선형 배분).
        const mean = binding.reduce((sum, [joint, weight]) => sum + paramOf(joint) * weight, 0);
        expect(mean, `${chain.id} t=${t}`).toBeCloseTo(t, 12);
      }
    }
  });

  it("메시 정점 수는 그대로이고, 내보낸 헤어 정점도 뿌리 조인트를 쓰지 않는다", () => {
    const state = createAvatarForgeState("wave-diva");
    const base = buildStudioVrmHumanoidMesh(state);
    const relaid = buildStudioVrmHumanoidMesh(withSway(state, { global: { bones: 8 } }));
    const hairOf = (mesh: typeof base) => mesh.parts.find((part) => part.meshName === "Hair")!;
    const vertexCount = (mesh: typeof base) => hairOf(mesh).primitives.reduce((sum, primitive) => sum + primitive.positions.length / 3, 0);
    expect(vertexCount(relaid)).toBe(vertexCount(base));
    const roots = new Set(relaid.hairRig!.chains.map((chain) => STUDIO_VRM_RIG_BONES.length + chain.jointOffset));
    let weighted = 0;
    for (const primitive of hairOf(relaid).primitives) {
      const joints = primitive.joints!;
      const weights = primitive.weights!;
      for (let vertex = 0; vertex < joints.length / 4; vertex += 1) {
        let sum = 0;
        let used = 0;
        for (let slot = 0; slot < 4; slot += 1) {
          const weight = weights[vertex * 4 + slot]!;
          if (weight <= 0) continue;
          used += 1;
          sum += weight;
          expect(roots.has(joints[vertex * 4 + slot]!)).toBe(false);
        }
        expect(used).toBeLessThanOrEqual(2);
        expect(sum).toBeCloseTo(1, 6);
        weighted += 1;
      }
    }
    expect(weighted).toBe(vertexCount(relaid));
  });
});

describe("생성 VRM 헤어 본 수: 조율과 콜라이더", () => {
  const bigHead = (() => {
    const pop = createAvatarForgeState("pop-twin");
    return sanitizeAvatarForgeState({ ...pop, proportions: { ...pop.proportions, headBodyRatio: 3.4 } });
  })();
  const cases = [
    ...["pop-twin", "hime-noble", "wave-diva", "braid-scholar", "action-pony"].map((id) => ({ id, state: createAvatarForgeState(id) })),
    { id: "pop-twin 두신비 3.4", state: bigHead },
  ];

  it.each(cases.flatMap((entry) => [2, 5, 8].map((bones) => ({ ...entry, bones }))))(
    "$id · 본 $bones: stiffness 만 D/2 배이고 중력·감쇠·콜라이더는 자동 배치와 같다",
    ({ state, bones }) => {
      const braids = braidSprings(state);
      const relaidState = withSway(state, { global: { bones } });
      const base = snapshotOf(state).springBone;
      const relaid = snapshotOf(relaidState).springBone;
      // 콜라이더는 자동 배치 리그에 맞춘다 — 본 수를 바꿔도 캡슐·그룹·스프링별 그룹이 같다.
      expect(relaid?.colliders).toEqual(base?.colliders);
      expect(relaid?.colliderGroups).toEqual(base?.colliderGroups);
      const baseSprings = springsOf(state);
      const relaidSprings = springsOf(relaidState);
      expect(relaidSprings.map((spring) => spring.colliderGroups)).toEqual(baseSprings.map((spring) => spring.colliderGroups));
      relaidSprings.forEach((spring, index) => {
        const auto = baseSprings[index]!.joints[0]!;
        if (braids.has(nameOf(spring))) {
          expect(spring.joints).toEqual(baseSprings[index]!.joints);
          return;
        }
        for (const joint of spring.joints) {
          expect(joint.stiffness / auto.stiffness, nameOf(spring)).toBeCloseTo(depthOf(bones) / 2, 12);
          expect(joint.gravityPower, nameOf(spring)).toBe(auto.gravityPower);
          expect(joint.dragForce, nameOf(spring)).toBe(auto.dragForce);
        }
      });
    },
  );

  it("작가 배율은 다시 놓은 체인의 자동 조율 위에 그대로 곱해진다", () => {
    const state = createAvatarForgeState("hime-noble");
    const multipliers = { global: { stiffness: 1.5, gravity: 0.8 } };
    const scaled = springsOf(withSway(state, multipliers));
    const relaid = springsOf(withSway(state, { global: { ...multipliers.global, bones: 5 } }));
    relaid.forEach((spring, index) => {
      expect(spring.joints[0]!.stiffness / scaled[index]!.joints[0]!.stiffness, nameOf(spring)).toBeCloseTo(depthOf(5) / 2, 12);
      expect(spring.joints[0]!.gravityPower).toBe(scaled[index]!.joints[0]!.gravityPower);
    });
  });
});

type Settled = { readonly names: string[]; readonly positions: Vector3[]; readonly rest: Vector3[]; readonly skull: Vector3; readonly lastStep: number };

async function settle(bytes: Uint8Array, colliders: boolean, steps = 200): Promise<Settled> {
  const vrm = await load(bytes);
  const joints = [...(vrm.springBoneManager?.joints ?? [])];
  if (!colliders) for (const joint of joints) joint.colliderGroups = [];
  vrm.scene.updateMatrixWorld(true);
  const skull = vrm.humanoid!.getNormalizedBoneNode("head")!.getWorldPosition(new Vector3());
  const rest = joints.map((joint) => joint.bone.getWorldPosition(new Vector3()));
  const lengths = joints.map((joint) => joint.child!.getWorldPosition(new Vector3()).distanceTo(joint.bone.getWorldPosition(new Vector3())));
  let previous = rest;
  for (let step = 0; step < steps; step += 1) {
    if (step === steps - 1) previous = joints.map((joint) => joint.bone.getWorldPosition(new Vector3()));
    vrm.update(1 / 60);
  }
  vrm.scene.updateMatrixWorld(true);
  const positions = joints.map((joint, index) => {
    const point = joint.bone.getWorldPosition(new Vector3());
    expect([...point.toArray(), ...joint.bone.quaternion.toArray()].every(Number.isFinite)).toBe(true);
    expect(joint.bone.quaternion.length()).toBeCloseTo(1, 6);
    expect(point.distanceTo(joint.child!.getWorldPosition(new Vector3()))).toBeCloseTo(lengths[index]!, 6);
    return point;
  });
  return {
    names: joints.map((joint) => joint.bone.name),
    positions,
    rest,
    skull,
    lastStep: Math.max(0, ...positions.map((point, index) => point.distanceTo(previous[index]!))),
  };
}

/** 가닥 끝(체인 마지막 마디) 위치. 60프레임과 600프레임 정착을 비교한다. */
async function tipsAfter(bytes: Uint8Array, steps: number): Promise<Vector3[]> {
  const vrm = await load(bytes);
  vrm.springBoneManager?.reset();
  for (let step = 0; step < steps; step += 1) vrm.update(1 / 60);
  vrm.scene.updateMatrixWorld(true);
  return [...(vrm.springBoneManager?.joints ?? [])].map((joint) => joint.child!.getWorldPosition(new Vector3()));
}

function widestGap(left: readonly Vector3[], right: readonly Vector3[]): number {
  expect(right).toHaveLength(left.length);
  return Math.max(0, ...left.map((point, index) => point.distanceTo(right[index]!)));
}

describe("생성 VRM 헤어 본 수: 정지 평형", () => {
  it.each(AVATAR_FORGE_PRESETS.flatMap(({ id }) => [2, 8].map((bones) => ({ id, bones }))))(
    "$id · 본 $bones: 콜라이더가 정지 헤어를 12mm 넘게 밀지 않고 60프레임 안에 가라앉는다",
    async ({ id, bones }) => {
      const bytes = exportState(withSway(createAvatarForgeState(id), { global: { bones } }));
      const active = await settle(bytes, true);
      const control = await settle(bytes, false);
      expect(active.names).toEqual(control.names);
      let push = 0;
      active.positions.forEach((point, index) => {
        const outward = active.rest[index]!.clone().sub(active.skull).normalize();
        push = Math.max(push, point.clone().sub(control.positions[index]!).dot(outward));
      });
      // 같은 중력 평형을 빼야 콜라이더만 비교된다(hair-rest 시험과 같은 식, 자동 배치 최대 8.2mm).
      expect(push, id).toBeLessThan(0.012);
      expect(active.lastStep, id).toBeLessThan(0.0001);
      expect(control.lastStep, id).toBeLessThan(0.0001);
      // 포저는 60프레임 정착으로 정지 컷을 찍는다. 스타일 프리셋은 그 안에 평형에 닿는다.
      expect(widestGap(await tipsAfter(bytes, 60), await tipsAfter(bytes, 600)), id).toBeLessThan(0.001);
    },
    60_000,
  );

  it("큰 머리에 긴 머리카락도 수렴하고, 본이 많을수록 자동 배치보다 빨리 가라앉는다", async () => {
    const pop = createAvatarForgeState("action-pony");
    const state = sanitizeAvatarForgeState({ ...pop, hair: { ...pop.hair, length: 1.7 }, proportions: { ...pop.proportions, headBodyRatio: 3.4 } });
    const gapOf = async (hairSway: StudioVrmHairSwayAuthoring | undefined) => {
      const bytes = exportState(hairSway ? withSway(state, hairSway) : state);
      const late = await tipsAfter(bytes, 600);
      const later = await tipsAfter(bytes, 601);
      // 진동·발산하지 않고 평형에 닿는다.
      expect(widestGap(late, later)).toBeLessThan(0.000001);
      return widestGap(await tipsAfter(bytes, 60), late);
    };
    const automatic = await gapOf(undefined);
    // stiffness 를 D/2 배 하므로 본 8 은 더 단단하고 본 2 는 덜 단단하다(실측 자동 80mm · 본 8 26mm · 본 2 97mm).
    expect(await gapOf({ global: { bones: 8 } })).toBeLessThan(automatic);
    expect(await gapOf({ global: { bones: 2 } })).toBeLessThan(automatic * 1.5);
  }, 60_000);
});

describe("생성 VRM 헤어 본 수: VRM 0.0 변환", () => {
  function hairMeshes(vrm: VRM): SkinnedMesh[] {
    const meshes: SkinnedMesh[] = [];
    vrm.scene.traverse((object) => {
      if ((object as SkinnedMesh).isSkinnedMesh && object.name === "Hair") meshes.push(object as SkinnedMesh);
    });
    return meshes;
  }

  it.each(["pop-twin", "hime-noble", "wave-diva", "braid-scholar"].flatMap((id) => [2, 8].map((bones) => ({ id, bones }))))(
    "$id · 본 $bones: 묶음마다 뿌리 하나로 옮겨지고 1.0 과 같은 자리에 가라앉는다",
    async ({ id, bones }) => {
      const vrm1 = exportState(withSway(createAvatarForgeState(id), { global: { bones } }));
      const vrm0 = convertStudioVrmToVrm0(vrm1);
      const springs = (readStudioVrmExportGlb(vrm1).json as Json).extensions.VRMC_springBone.springs as Json[];
      const groups = (readStudioVrmExportGlb(vrm0).json as Json).extensions.VRM.secondaryAnimation.boneGroups as Json[];
      expect(groups.map((group) => group.comment)).toEqual(springs.map((spring) => spring.name));
      groups.forEach((group, index) => expect(group.bones).toEqual([springs[index]!.joints[0].node]));

      const a = await load(vrm1);
      const b = await load(vrm0);
      VRMUtils.rotateVRM0(b);
      for (const vrm of [a, b]) {
        vrm.scene.updateMatrixWorld(true);
        vrm.springBoneManager?.reset();
      }
      for (let step = 0; step < 200; step += 1) {
        a.update(1 / 60);
        b.update(1 / 60);
      }
      a.scene.updateMatrixWorld(true);
      b.scene.updateMatrixWorld(true);
      const [left, right] = [hairMeshes(a), hairMeshes(b)];
      expect(right).toHaveLength(left.length);
      let widest = 0;
      left.forEach((mesh, meshIndex) => {
        const other = right[meshIndex]!;
        for (let vertex = 0; vertex < mesh.geometry.getAttribute("position").count; vertex += 1) {
          const p = mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld);
          const q = other.getVertexPosition(vertex, new Vector3()).applyMatrix4(other.matrixWorld);
          widest = Math.max(widest, p.distanceTo(q));
        }
      });
      // VRM 0.0 은 가닥마다 반경 하나뿐이라 마디별로 가늘어지는 반경을 못 담는다. 콜라이더를 빼면 차이가 0 이고,
      // 마디가 늘면 그 평균 반경이 닿는 마디의 반경과 더 갈린다(스타일 프리셋 21종: 자동 5.3mm, 본 2~8 최대 15.6mm).
      expect(widest, `${id} 본 ${bones}`).toBeLessThan(0.02);
    },
    60_000,
  );
});
