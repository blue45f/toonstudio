import { VRMLoaderPlugin, VRMLookAtExpressionApplier, type VRM } from "@pixiv/three-vrm";
import { Box3, Vector3, type Material, type SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import {
  AVATAR_FORGE_BANG_STYLE_OPTIONS,
  AVATAR_FORGE_HAIR_LIMITS,
  AVATAR_FORGE_HAIR_STYLE_OPTIONS,
  createAvatarForgeState,
  sanitizeAvatarForgeState,
  type AvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { readAvatarForgeVrmAuthoring, withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { STUDIO_VRM_EXPORT_LICENSE_URL } from "./studio-vrm-export-vrm-extension";
import {
  createStudioVrmGenerateExportMetaDraft,
  validateStudioVrmGenerateExportMeta,
} from "./studio-vrm-generate-export-meta";
import {
  addStudioVrmCustomExpression,
  renameStudioVrmCustomExpression,
  STUDIO_VRM_CUSTOM_EXPRESSION_NAME_MAX_LENGTH,
  STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES,
  STUDIO_VRM_DEFAULT_FACE_MORPHS,
  STUDIO_VRM_EDITABLE_EXPRESSION_PRESETS,
  STUDIO_VRM_EXPRESSION_PARAM_KEYS,
  STUDIO_VRM_EXPRESSION_PARAMS,
  STUDIO_VRM_MAX_CUSTOM_EXPRESSIONS,
  type StudioVrmExpressionAuthoring,
} from "./studio-vrm-generate-expressions";
import {
  applyStudioVrmHairSwayPreset,
  STUDIO_VRM_HAIR_SWAY_GROUP_IDS,
  STUDIO_VRM_HAIR_SWAY_MAX_CHAINS,
} from "./studio-vrm-generate-hair-sway";
import {
  createStudioVrmGenerateRecipe,
  exportStudioVrmFromGenerateRecipe,
  listStudioVrmGenerateHairSwayChains,
  listStudioVrmGenerateHairSwayGroups,
  STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID,
} from "./studio-vrm-generate-recipe";
import {
  createDefaultStudioVrmSceneDocument,
  parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
} from "./studio-vrm-scene-document";
import { buildStudioVrmHumanoidMesh, STUDIO_VRM_HUMANOID_MORPH_TARGET_NAMES } from "./studio-vrm-humanoid-mesh";
import { STUDIO_VRM_PROPORTION_PRESETS } from "./studio-vrm-proportion-core";
import { extractEmbeddedVrmThumbnailBytes } from "./vrm-library";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

async function loadVrmBytes(bytes: Uint8Array<ArrayBuffer>): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await new Promise<{ userData: { vrm: VRM } }>((resolve, reject) => {
    loader.parse(bytes.slice().buffer as ArrayBuffer, "", resolve as never, reject);
  });
  return gltf.userData.vrm;
}

type GltfJson = {
  readonly images?: readonly { readonly mimeType?: string; readonly name?: string }[];
  readonly extensions: {
    readonly VRMC_vrm: {
      readonly meta: Record<string, unknown>;
      readonly expressions: {
        readonly preset: Record<string, { readonly overrideBlink?: string }>;
        readonly custom?: Record<string, { readonly overrideBlink?: string; readonly overrideMouth?: string }>;
      };
    };
    readonly VRMC_springBone?: {
      readonly colliders?: readonly unknown[];
      readonly colliderGroups?: readonly unknown[];
      readonly springs: readonly {
        readonly name: string;
        readonly joints: readonly {
          readonly stiffness: number;
          readonly gravityPower: number;
          readonly dragForce: number;
          readonly hitRadius?: number;
        }[];
      }[];
    };
  };
};

function gltfJson(bytes: Uint8Array<ArrayBuffer>): GltfJson {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as GltfJson;
}

function exportState(state: AvatarForgeState, extra: Parameters<typeof createStudioVrmGenerateRecipe>[0] = {}) {
  return exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state, ...extra }));
}

function withExpressions(state: AvatarForgeState, expressions: StudioVrmExpressionAuthoring | undefined) {
  return withAvatarForgeVrmAuthoring(state, { expressions });
}

/** 얼굴 프리미티브(재질 이름)의 모프 하나가 움직이는 정점 델타의 절대값 합. `side` 로 X 부호를 거른다. */
function morphMagnitude(
  state: AvatarForgeState,
  materialName: string,
  target: string,
  side?: "left" | "right",
): number {
  const mesh = buildStudioVrmHumanoidMesh(state);
  const material = mesh.materials.findIndex((entry) => entry.name === materialName);
  const primitive = mesh.parts[mesh.facePartIndex].primitives.find((entry) => entry.material === material);
  const positions = Array.from(primitive?.positions ?? []);
  const deltas = Array.from(primitive?.targets?.find((entry) => entry.name === target)?.positions ?? []);
  let total = 0;
  for (let vertex = 0; vertex * 3 < deltas.length; vertex += 1) {
    const x = positions[vertex * 3];
    if (side === "left" && x <= 0) continue;
    if (side === "right" && x >= 0) continue;
    total += Math.abs(deltas[vertex * 3]) + Math.abs(deltas[vertex * 3 + 1]) + Math.abs(deltas[vertex * 3 + 2]);
  }
  return total;
}

describe("generate authoring: expressions", () => {
  const base = createAvatarForgeState("pop-twin");

  it("leaves bytes unchanged when the authoring settings are empty", () => {
    const empty = sanitizeAvatarForgeState({
      ...base,
      authoring: {
        expressions: { custom: [{ name: "mine", delta: {} }], presets: { happy: { mouthCurve: 0 } } },
        hairSway: { global: { stiffness: 1, gravity: 1, drag: 1, hitRadius: 1 } },
      },
    });
    // 빈 커스텀 표정 하나는 상태에 남지만 모프로는 나가지 않는다.
    expect(readAvatarForgeVrmAuthoring(empty)?.expressions?.custom).toHaveLength(1);
    expect(Buffer.from(exportState(empty)).equals(Buffer.from(exportState(base)))).toBe(true);
  });

  it("bakes a preset edit into only that morph target", () => {
    const edited = withExpressions(base, { presets: { happy: { mouthCurve: 1, browRaise: 0.5 } } });
    expect(morphMagnitude(edited, "Face_Mouth", "happy")).not.toBeCloseTo(morphMagnitude(base, "Face_Mouth", "happy"), 6);
    expect(morphMagnitude(edited, "Face_Brow", "happy")).toBeGreaterThan(morphMagnitude(base, "Face_Brow", "happy"));
    expect(morphMagnitude(edited, "Face_Mouth", "angry")).toBeCloseTo(morphMagnitude(base, "Face_Mouth", "angry"), 9);
    expect(buildStudioVrmHumanoidMesh(edited).morphTargetNames).toEqual([...STUDIO_VRM_HUMANOID_MORPH_TARGET_NAMES]);
  });

  it("winks one eye while the mouth still smiles", () => {
    const { authoring } = addStudioVrmCustomExpression(undefined, "wink");
    const winking = withExpressions(base, authoring);
    expect(buildStudioVrmHumanoidMesh(winking).morphTargetNames.at(-1)).toBe("wink");
    expect(morphMagnitude(winking, "Face_EyeWhite", "wink", "left")).toBeGreaterThan(0);
    expect(morphMagnitude(winking, "Face_EyeWhite", "wink", "right")).toBe(0);
    expect(morphMagnitude(winking, "Face_Mouth", "wink")).toBeGreaterThan(0);
  });

  it("exports custom expressions that three-vrm loads next to the presets", async () => {
    let authoring = addStudioVrmCustomExpression(undefined, "shock").authoring;
    authoring = addStudioVrmCustomExpression(authoring, "pout").authoring;
    authoring = addStudioVrmCustomExpression(authoring, "mine").authoring;
    const bytes = exportState(withExpressions(base, authoring));

    const json = gltfJson(bytes);
    const custom = json.extensions.VRMC_vrm.expressions.custom ?? {};
    // 아직 조정하지 않은 "내 표정"은 내보내지 않는다.
    expect(Object.keys(custom).sort()).toEqual(["pout", "shock"]);
    expect(custom.shock).toMatchObject({ overrideBlink: "block", overrideMouth: "blend" });
    expect(custom.pout).toMatchObject({ overrideMouth: "blend" });
    expect(Object.keys(json.extensions.VRMC_vrm.expressions.preset)).toHaveLength(STUDIO_VRM_DEFAULT_FACE_MORPHS.length);

    const vrm = await loadVrmBytes(bytes);
    expect(vrm.expressionManager?.getExpression("shock")).not.toBeNull();
    expect(vrm.expressionManager?.getExpression("pout")).not.toBeNull();
    expect(vrm.expressionManager?.getExpression("happy")).not.toBeNull();
    expect(vrm.expressionManager?.getExpression("mine")).toBeNull();
    // three-vrm 은 노드의 **모든** 프리미티브가 그 모프 번호를 가질 때만 바인드를 붙이고, 아니면 경고만 남긴다(표정은 등록되지만
    // 움직이지 않는다). 바인드는 기다리지 않는 비동기 콜백으로 붙으므로 한 틱 뒤에 확인한다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const name of ["shock", "pout", "happy"]) {
      const binds = (vrm.expressionManager?.getExpression(name)?.binds ?? []) as readonly { primitives?: readonly unknown[] }[];
      expect(binds.length, name).toBeGreaterThan(0);
      expect(binds.every((bind) => bind.primitives?.length === 4), name).toBe(true);
    }
  }, 60_000);

  it("exports a renamed custom expression under the name the author chose", async () => {
    // VRoid Studio 처럼 다른 앱의 표정 목록에 보일 이름을 정한다. 한글 키도 three-vrm 이 그대로 읽는다.
    const renamed = renameStudioVrmCustomExpression(addStudioVrmCustomExpression(undefined, "shock").authoring, "shock", "깜짝 놀람");
    if (!renamed.ok) throw new Error("expected the rename to succeed");
    const bytes = exportState(withExpressions(base, renamed.authoring));

    const json = gltfJson(bytes);
    const custom = json.extensions.VRMC_vrm.expressions.custom ?? {};
    expect(Object.keys(custom)).toEqual(["깜짝 놀람"]);
    expect(custom["깜짝 놀람"]).toMatchObject({ overrideBlink: "block", overrideMouth: "blend" });

    const vrm = await loadVrmBytes(bytes);
    expect(vrm.expressionManager?.getExpression("shock")).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const binds = (vrm.expressionManager?.getExpression("깜짝 놀람")?.binds ?? []) as readonly { primitives?: readonly unknown[] }[];
    expect(binds.length).toBeGreaterThan(0);
    expect(binds.every((bind) => bind.primitives?.length === 4)).toBe(true);
  }, 60_000);

  it("upgrades a preset's blink override when the edit closes the eyes", () => {
    const sleepyAngry = withExpressions(base, { presets: { angry: { eyeClose: 0.8 } } });
    const preset = gltfJson(exportState(sleepyAngry)).extensions.VRMC_vrm.expressions.preset;
    expect(preset.angry?.overrideBlink).toBe("block");
    expect(preset.sad?.overrideBlink).toBe("blend");
  });
});

describe("generate authoring: hair sway", () => {
  const base = createAvatarForgeState("hime-noble");

  it.each([["romance-long", "back"], ["wave-diva", "wavy-back"], ["soft-bob", "back"]])(
    "%s 뒤머리가 실제 스프링을 안정시킨 뒤에도 등을 따라 맞춘 위치를 유지한다", async (presetId, part) => {
      const vrm = await loadVrmBytes(exportState(createAvatarForgeState(presetId)));
      const tip = vrm.scene.getObjectByName(`HairJoint_${part}_3`);
      if (!tip) throw new Error("뒤머리 끝 관절이 없습니다");
      vrm.scene.updateMatrixWorld(true);
      const rest = tip.getWorldPosition(new Vector3());
      for (let frame = 0; frame < 200; frame++) vrm.update(1 / 60);
      expect(tip.getWorldPosition(new Vector3()).distanceTo(rest)).toBeLessThan(0.006);
    },
  );

  it("multiplies every hair spring joint by the chosen preset", () => {
    const still = withAvatarForgeVrmAuthoring(base, { hairSway: applyStudioVrmHairSwayPreset(undefined, "still") });
    const before = gltfJson(exportState(base)).extensions.VRMC_springBone?.springs ?? [];
    const after = gltfJson(exportState(still)).extensions.VRMC_springBone?.springs ?? [];
    expect(after.map((spring) => spring.name)).toEqual(before.map((spring) => spring.name));
    expect(before.length).toBeGreaterThan(0);
    after.forEach((spring, springIndex) => {
      spring.joints.forEach((joint, jointIndex) => {
        const original = before[springIndex].joints[jointIndex];
        expect(joint.stiffness).toBeCloseTo(original.stiffness * 3, 9);
        expect(joint.gravityPower).toBeCloseTo(original.gravityPower * 0.4, 9);
        expect(joint.dragForce).toBeCloseTo(Math.min(1, original.dragForce * 1.6), 9);
      });
    });
  });

  it("scales the strands' collision radius without moving a collider", async () => {
    // 콜라이더는 배율 전 반경으로 정지 헤어에 맞췄으므로 그대로다. 마디 반경만 바뀌고, three-vrm 이
    // 쓰지 않는 마지막 마디 반경은 그대로 둔다. 키울 때는 정지 꼬리가 콜라이더에 닿는 거리까지만 커진다.
    const springBone = (state: AvatarForgeState) => gltfJson(exportState(state)).extensions.VRMC_springBone;
    const before = springBone(base);
    const half = springBone(withAvatarForgeVrmAuthoring(base, { hairSway: { global: { hitRadius: 0.5 } } }));
    const wideState = withAvatarForgeVrmAuthoring(base, { hairSway: { global: { hitRadius: 2 } } });
    const wide = springBone(wideState);
    expect(half?.colliders).toEqual(before?.colliders);
    expect(wide?.colliders).toEqual(before?.colliders);
    expect(wide?.colliderGroups).toEqual(before?.colliderGroups);
    let grew = 0;
    before?.springs.forEach((spring, springIndex) => {
      spring.joints.forEach((joint, jointIndex) => {
        const radius = joint.hitRadius ?? 0;
        const last = jointIndex === spring.joints.length - 1;
        const halved = half?.springs[springIndex]?.joints[jointIndex]?.hitRadius ?? 0;
        const widened = wide?.springs[springIndex]?.joints[jointIndex]?.hitRadius ?? 0;
        expect(halved, `${spring.name} #${jointIndex}`).toBeCloseTo(last ? radius : radius * 0.5, 12);
        expect(widened, `${spring.name} #${jointIndex}`).toBeGreaterThanOrEqual(radius - 1e-12);
        expect(widened, `${spring.name} #${jointIndex}`).toBeLessThanOrEqual(radius * 2 + 1e-12);
        if (widened > radius + 1e-9) grew += 1;
      });
    });
    expect(grew, "충돌 반경을 키워도 아무 마디도 굵어지지 않았다").toBeGreaterThan(0);

    // 키운 마디는 정지 꼬리에서 콜라이더를 밀지 않는다(three-vrm 판정 그대로). 원래 굵기 그대로인
    // 마디는 이 배율과 상관없으니 보지 않는다.
    const baseRadius = new Map(
      [...((await loadVrmBytes(exportState(base))).springBoneManager?.joints ?? [])].map((joint) => [
        joint.bone.name,
        joint.settings.hitRadius,
      ]),
    );
    const vrm = await loadVrmBytes(exportState(wideState));
    vrm.scene.updateMatrixWorld(true);
    const scratch = new Vector3();
    let checked = 0;
    for (const joint of vrm.springBoneManager?.joints ?? []) {
      if (joint.settings.hitRadius <= (baseRadius.get(joint.bone.name) ?? 0) + 1e-9) continue;
      checked += 1;
      const tail = joint.bone.localToWorld(joint.initialLocalChildPosition.clone());
      for (const group of joint.colliderGroups) {
        for (const collider of group.colliders) {
          collider.updateWorldMatrix(true, false);
          const gap = collider.shape.calculateCollision(collider.colliderMatrix, tail, 0, scratch);
          expect(
            gap - joint.settings.hitRadius,
            `${joint.bone.name} → ${group.name}: 키운 충돌 반경이 정지 헤어를 민다`,
          ).toBeGreaterThanOrEqual(-1e-6);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("limits a collision radius change to that group's strands", () => {
    const before = gltfJson(exportState(base)).extensions.VRMC_springBone?.springs ?? [];
    const after = gltfJson(
      exportState(withAvatarForgeVrmAuthoring(base, { hairSway: { groups: { bang: { hitRadius: 0.5 } } } })),
    ).extensions.VRMC_springBone?.springs ?? [];
    after.forEach((spring, index) => {
      const ratio = (spring.joints[0]?.hitRadius ?? 0) / (before[index]?.joints[0]?.hitRadius ?? 1);
      expect(ratio, spring.name).toBeCloseTo(spring.name.startsWith("Hair_bang-") ? 0.5 : 1, 9);
    });
  });

  it("limits a group adjustment to that group's chains", () => {
    const bangsOnly = withAvatarForgeVrmAuthoring(base, { hairSway: { groups: { bang: { stiffness: 2 } } } });
    const before = gltfJson(exportState(base)).extensions.VRMC_springBone?.springs ?? [];
    const after = gltfJson(exportState(bangsOnly)).extensions.VRMC_springBone?.springs ?? [];
    after.forEach((spring, index) => {
      const ratio = spring.joints[0].stiffness / before[index].joints[0].stiffness;
      expect(ratio).toBeCloseTo(spring.name.startsWith("Hair_bang-") ? 2 : 1, 9);
    });
    expect(after.some((spring) => spring.name.startsWith("Hair_bang-"))).toBe(true);
  });

  it("tunes one strand without touching its siblings, numbering strands from the screen's left", () => {
    const bangs = listStudioVrmGenerateHairSwayChains(base).filter((chain) => chain.group === "bang");
    expect(bangs.length).toBeGreaterThan(1);
    expect(bangs.map((chain) => chain.order)).toEqual(bangs.map((_chain, index) => index + 1));
    // 화면 왼쪽(-X)이 1번이다. 뒷머리는 id 순(hime-back < hime-back-left)과 화면 순이 갈려 정렬 기준이 뿌리 X 인지까지 잡는다.
    expect(bangs.map((chain) => chain.id)).toEqual(["bang-blunt-0", "bang-blunt-1", "bang-blunt-2", "bang-blunt-3", "bang-blunt-4"]);
    expect(listStudioVrmGenerateHairSwayChains(base).filter((chain) => chain.group === "back").map((chain) => chain.id))
      .toEqual(["hime-back-left", "hime-back", "hime-back-right"]);
    const target = bangs[1];
    if (!target) throw new Error("expected a second bang strand");

    const tuned = withAvatarForgeVrmAuthoring(base, { hairSway: { chains: { [target.id]: { stiffness: 2 } } } });
    const before = gltfJson(exportState(base)).extensions.VRMC_springBone?.springs ?? [];
    const after = gltfJson(exportState(tuned)).extensions.VRMC_springBone?.springs ?? [];
    after.forEach((spring, index) => {
      const ratio = spring.joints[0].stiffness / before[index].joints[0].stiffness;
      expect(ratio, spring.name).toBeCloseTo(spring.name === `Hair_${target.id}` ? 2 : 1, 9);
    });
    expect(after.some((spring) => spring.name === `Hair_${target.id}`)).toBe(true);
  });

  it("keeps every strand a character can have within the stored strand cap", () => {
    // 한 캐릭터의 가닥이 저장 상한보다 많으면 상한에 밀린 가닥의 조정이 버려진다. 슬라이더 끝값까지 훑는다
    // (울프컷 윗머리 레이어처럼 볼륨을 올려야 생기는 가닥이 있다).
    let most = 0;
    for (const style of AVATAR_FORGE_HAIR_STYLE_OPTIONS) {
      for (const bang of AVATAR_FORGE_BANG_STYLE_OPTIONS) {
        for (const ahoge of [0, 1]) {
          for (const length of [AVATAR_FORGE_HAIR_LIMITS.length.min, AVATAR_FORGE_HAIR_LIMITS.length.max]) {
            for (const volume of [AVATAR_FORGE_HAIR_LIMITS.volume.min, AVATAR_FORGE_HAIR_LIMITS.volume.max]) {
              const hair = { ...base.hair, style: style.id, bangStyle: bang.id, ahoge, length, volume };
              most = Math.max(most, listStudioVrmGenerateHairSwayChains(sanitizeAvatarForgeState({ ...base, hair })).length);
            }
          }
        }
      }
    }
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(STUDIO_VRM_HAIR_SWAY_MAX_CHAINS);
  });

  it("lists exactly the groups whose multiplier reaches an exported spring", () => {
    // 정수리 번(elegant-bun)·땋은 머리(braid-scholar)·반묶음(halfup-idol)은 파츠 역할과 체인이 갈린다.
    for (const presetId of ["elegant-bun", "braid-scholar", "halfup-idol", "pop-twin"]) {
      const state = createAvatarForgeState(presetId);
      const before = gltfJson(exportState(state)).extensions.VRMC_springBone?.springs ?? [];
      const listed = listStudioVrmGenerateHairSwayGroups(state);
      for (const group of STUDIO_VRM_HAIR_SWAY_GROUP_IDS) {
        const tuned = withAvatarForgeVrmAuthoring(state, { hairSway: { groups: { [group]: { stiffness: 2 } } } });
        const after = gltfJson(exportState(tuned)).extensions.VRMC_springBone?.springs ?? [];
        const reached = after.some((spring, index) => spring.joints[0].stiffness !== before[index].joints[0].stiffness);
        expect(reached, `${presetId} ${group}`).toBe(listed.includes(group));
      }
    }
  });
});

describe("generate authoring: avatar info and thumbnail", () => {
  it("embeds the author's meta and a thumbnail that three-vrm accepts", async () => {
    const draft = {
      ...createStudioVrmGenerateExportMetaDraft({ avatarName: "하늘 시노" }),
      authors: "하늘 작가",
      contactInformation: "sky@example.com",
      otherLicenseUrl: "https://example.com/terms",
    };
    const validation = validateStudioVrmGenerateExportMeta(draft);
    if (!validation.ok) throw new Error("expected a valid draft");
    // 헤더만 있는 PNG 도 VRM 메타 관점에서는 유효한 이미지 바이트다(로더는 썸네일을 디코드하지 않는다).
    const thumbnail = { mimeType: "image/png" as const, bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]) };
    const bytes = exportState(createAvatarForgeState("soft-bob"), { exportMeta: validation.meta, thumbnail });

    const json = gltfJson(bytes);
    expect(json.images).toEqual([expect.objectContaining({ name: "Thumbnail", mimeType: "image/png" })]);
    expect(json.extensions.VRMC_vrm.meta).toMatchObject({
      name: "하늘 시노",
      authors: ["하늘 작가"],
      licenseUrl: STUDIO_VRM_EXPORT_LICENSE_URL,
      contactInformation: "sky@example.com",
      otherLicenseUrl: "https://example.com/terms",
      thumbnailImage: 0,
      avatarPermission: "onlyAuthor",
      allowRedistribution: false,
    });

    const vrm = await loadVrmBytes(bytes);
    const meta = vrm.meta as { name?: string; authors?: readonly string[] };
    expect(meta.name).toBe("하늘 시노");
    expect(meta.authors).toEqual(["하늘 작가"]);
    // 앱의 캐릭터 라이브러리도 같은 썸네일을 그대로 꺼낸다(meta.thumbnailImage → images[0].bufferView).
    expect(extractEmbeddedVrmThumbnailBytes(bytes)).toEqual({ mimeType: "image/png", bytes: thumbnail.bytes });
  }, 60_000);
});

describe("generate authoring: look-at", () => {
  it("lets three-vrm drive the gaze morphs from the midpoint of the rendered eyes", async () => {
    // 4두신은 head 노드에 큰 조형 스케일이 붙는다. 시선 원점이 그 스케일을 받은 뒤에도 눈 사이여야 한다.
    const mini = STUDIO_VRM_PROPORTION_PRESETS.find((preset) => preset.id === "mini-4");
    const state = sanitizeAvatarForgeState({ ...createAvatarForgeState("wave-diva"), proportions: mini?.proportions });
    const json = gltfJson(exportState(state)) as GltfJson & { extensions: { VRMC_vrm: { lookAt?: { type?: string } } } };
    expect(json.extensions.VRMC_vrm.lookAt?.type).toBe("expression");

    const vrm = await loadVrmBytes(exportState(state));
    const lookAt = vrm.lookAt;
    if (!lookAt) throw new Error("expected three-vrm to build a look-at");
    expect(lookAt.applier).toBeInstanceOf(VRMLookAtExpressionApplier);

    // 30° 를 보면 시선 표정이 1/3 걸린다(expression 형식 기본 범위 90° → 1).
    lookAt.yaw = 30;
    lookAt.update(0);
    expect(vrm.expressionManager?.getValue("lookLeft")).toBeCloseTo(1 / 3, 5);
    expect(vrm.expressionManager?.getValue("lookRight")).toBe(0);

    vrm.scene.updateMatrixWorld(true);
    const eyes = new Box3();
    const vertex = new Vector3();
    vrm.scene.traverse((object) => {
      const mesh = object as SkinnedMesh;
      // MToon 외곽선이 켜지면 재질이 [표면, 외곽선] 배열이 된다.
      const materials = ([] as Material[]).concat(mesh.material ?? []);
      if (!mesh.isSkinnedMesh || !materials.some((material) => material.name.includes("Face_Iris"))) return;
      for (let index = 0; index < mesh.geometry.attributes.position.count; index += 1) {
        eyes.expandByPoint(mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld));
      }
    });
    expect(eyes.isEmpty()).toBe(false);
    expect(lookAt.getLookAtWorldPosition(new Vector3()).distanceTo(eyes.getCenter(new Vector3()))).toBeLessThan(0.002);
  }, 60_000);
});

describe("generate authoring: default style substitution", () => {
  it("keeps edited expressions when an untouched look falls back to the default style", () => {
    const { authoring } = addStudioVrmCustomExpression(undefined, "laugh");
    const recipe = createStudioVrmGenerateRecipe({ state: withExpressions(createAvatarForgeState(), authoring) });
    expect(recipe.appliedDefaultPresetId).toBe(STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID);
    expect(recipe.state.hair.style).not.toBe("none");
    expect(readAvatarForgeVrmAuthoring(recipe.state)?.expressions?.custom?.map((entry) => entry.name)).toEqual(["laugh"]);
  });
});

describe("generate authoring: persistence", () => {
  it("survives the VRM scene document envelope at its largest size", () => {
    // 저장 경계(studio-vrm-scene-document)는 키 하나라도 규칙을 어기면 조형 데이터 전체를 버린다.
    // 가장 큰 저작 설정을 넣어 키 패턴·깊이·노드 한도를 모두 통과하는지 확인한다.
    const everyParam = Object.fromEntries(
      STUDIO_VRM_EXPRESSION_PARAM_KEYS.map((key) => [key, STUDIO_VRM_EXPRESSION_PARAMS[key].max]),
    );
    let expressions: StudioVrmExpressionAuthoring | undefined = {
      presets: Object.fromEntries(STUDIO_VRM_EDITABLE_EXPRESSION_PRESETS.map((spec) => [spec.name, everyParam])),
    };
    for (let index = 0; index < STUDIO_VRM_MAX_CUSTOM_EXPRESSIONS; index += 1) {
      const template = STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES[index % STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES.length];
      expressions = addStudioVrmCustomExpression(expressions, template.id).authoring;
    }
    // 가장 긴 한글 이름도 저장 경계의 문자열 규칙을 지난다.
    const longest = renameStudioVrmCustomExpression(expressions, "mine", "표정".repeat(STUDIO_VRM_CUSTOM_EXPRESSION_NAME_MAX_LENGTH / 2));
    if (!longest.ok) throw new Error("expected the rename to succeed");
    expressions = longest.authoring;
    // 본 수는 범위마다 덮어쓰는 정수라 모든 범위에 넣는다(전체는 자동 3 이 아니어야 남는다).
    const hairSway = {
      global: { stiffness: 2, gravity: 2, drag: 1.2, bones: 8 },
      groups: Object.fromEntries(STUDIO_VRM_HAIR_SWAY_GROUP_IDS.map((id) => [id, { stiffness: 0.5, gravity: 1.5, drag: 0.8, bones: 2 }])),
      chains: Object.fromEntries(
        Array.from({ length: STUDIO_VRM_HAIR_SWAY_MAX_CHAINS }, (_unused, index) => [
          `wavy-inner-left-${index}`,
          { stiffness: 0.5, gravity: 1.5, drag: 0.8, bones: 3 },
        ]),
      ),
    };
    const avatarForge = withAvatarForgeVrmAuthoring(createAvatarForgeState("wave-diva"), { expressions, hairSway });
    expect(readAvatarForgeVrmAuthoring(avatarForge)?.expressions?.custom).toHaveLength(STUDIO_VRM_MAX_CUSTOM_EXPRESSIONS);
    expect(Object.keys(readAvatarForgeVrmAuthoring(avatarForge)?.hairSway?.chains ?? {})).toHaveLength(STUDIO_VRM_HAIR_SWAY_MAX_CHAINS);
    expect(readAvatarForgeVrmAuthoring(avatarForge)?.hairSway).toEqual(hairSway);

    const scene = {
      ...createDefaultStudioVrmSceneDocument(),
      appearance: { ...createDefaultStudioVrmSceneDocument().appearance, avatarForge },
    };
    const serialized = serializeStudioVrmSceneDocument(scene);
    expect(serialized).not.toBeNull();
    const restored = parseStudioVrmSceneDocument(serialized!)?.appearance.avatarForge;
    expect(restored).toEqual(avatarForge);
    expect(readAvatarForgeVrmAuthoring(sanitizeAvatarForgeState(restored))).toEqual(
      readAvatarForgeVrmAuthoring(avatarForge),
    );
  });
});
