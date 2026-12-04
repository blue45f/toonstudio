// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  STUDIO_STAGE_QUICK_PROP_CATALOG,
  STUDIO_STAGE_VRM_CHARACTER_CATALOG,
} from "./studio-stage-actor-catalog";
import {
  applySelectedCharacterHeightMeters,
  arrangeCharactersFaceToFaceOnHost,
  executeShelfEntryOnHost,
  normalizeVrmBytesToStageGlb,
  prepareStageModelFilesWithVrmSupport,
  spawnDialogueDuoOnHost,
  spawnStageActorOnHost,
  type StudioStageSpawnerHostLike,
} from "./studio-stage-actor-spawner";
import {
  STUDIO_STAGE_ACTING_POSE_PRESETS,
  STUDIO_STAGE_EXPRESSION_PRESETS,
  buildStageExpressionMorphWeights,
  buildStagePoseJointOverrides,
  resolveStageHumanoidJointMap,
} from "./studio-stage-pose-presets";

function createMinimalGlbBuffer(jsonObj: Record<string, unknown>): ArrayBuffer {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(jsonObj));
  const paddedJsonLen = Math.ceil(jsonBytes.byteLength / 4) * 4;
  const binBytes = new Uint8Array([0, 0, 0, 0]);
  const totalLen = 12 + 8 + paddedJsonLen + 8 + binBytes.byteLength;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  view.setUint32(12, paddedJsonLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.byteLength, 20 + paddedJsonLen);
  const binOffset = 20 + paddedJsonLen;
  view.setUint32(binOffset, binBytes.byteLength, true);
  view.setUint32(binOffset + 4, 0x004e4942, true);
  out.set(binBytes, binOffset + 8);
  return out.buffer;
}

describe("Unified 3D Stage Actor Spawner & Pose Presets", () => {
  it("normalizes VRM GLB headers by deduplicating extensionsUsed and stripping VRM-only extensionsRequired", async () => {
    const rawBuffer = createMinimalGlbBuffer({
      asset: { version: "2.0" },
      extensionsUsed: ["VRM", "KHR_materials_unlit", "VRM"],
      extensionsRequired: ["VRMC_vrm", "VRMC_materials_mtoon"],
    });
    const normalized = normalizeVrmBytesToStageGlb(rawBuffer);
    const view = new DataView(normalized.buffer, normalized.byteOffset, normalized.byteLength);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    const jsonLen = view.getUint32(12, true);
    const parsed = JSON.parse(
      new TextDecoder("utf-8").decode(normalized.subarray(20, 20 + jsonLen)).trim(),
    );
    expect(parsed.extensionsUsed).toEqual(["VRM", "KHR_materials_unlit"]);
    expect(parsed.extensionsRequired).toBeUndefined();

    const vrmFile = new File([rawBuffer], "HeroAvatar.vrm", { type: "application/octet-stream" });
    const prepared = await prepareStageModelFilesWithVrmSupport([vrmFile]);
    expect(prepared.hadVrm).toBe(true);
    expect(prepared.files).toHaveLength(1);
    expect(prepared.files[0]?.name).toBe("HeroAvatar.glb");
    expect(prepared.files[0]?.type).toBe("model/gltf-binary");
  });

  it("maps VRM/Mixamo/Blender humanoid joints accurately and generates unit quaternion overrides", () => {
    const joints = [
      { key: "j0", name: "J_Sec_R_SkirtSide0" },
      { key: "j1", name: "J_Bip_C_Hips" },
      { key: "j2", name: "J_Bip_C_Spine" },
      { key: "j3", name: "J_Bip_C_Chest" },
      { key: "j4", name: "J_Bip_C_Head" },
      { key: "j5", name: "J_Bip_L_UpperArm" },
      { key: "j6", name: "J_Bip_L_LowerArm" },
      { key: "j7", name: "J_Bip_R_UpperArm" },
      { key: "j8", name: "J_Bip_R_LowerArm" },
      { key: "j9", name: "J_Bip_L_UpperLeg" },
      { key: "j10", name: "J_Bip_L_LowerLeg" },
      { key: "j11", name: "J_Bip_R_UpperLeg" },
      { key: "j12", name: "J_Bip_R_LowerLeg" },
    ];
    const map = resolveStageHumanoidJointMap(joints);
    expect(map.get("hips")?.key).toBe("j1");
    expect(map.get("head")?.key).toBe("j4");
    expect(map.get("leftUpperArm")?.key).toBe("j5");

    const seatedPreset = STUDIO_STAGE_ACTING_POSE_PRESETS.find((p) => p.id === "chair-seated")!;
    const overrides = buildStagePoseJointOverrides(joints, seatedPreset);
    expect(overrides.length).toBeGreaterThan(6);
    for (const item of overrides) {
      const len = Math.hypot(...item.rotation);
      expect(len).toBeCloseTo(1, 3);
    }

    const joyPreset = STUDIO_STAGE_EXPRESSION_PRESETS.find((p) => p.id === "joy")!;
    const morphWeights = buildStageExpressionMorphWeights(
      [
        { key: "m0", name: "Face_Blendshape.Fcl_ALL_Neutral" },
        { key: "m1", name: "Face_Blendshape.Fcl_ALL_Joy" },
      ],
      joyPreset,
    );
    expect(morphWeights).toEqual([{ key: "m1", weight: 0.85 }]);
  });

  it("spawns VRM characters, props, and dialogue duos into the shared 3D space and aligns them face-to-face", async () => {
    const models: Array<{
      id: string;
      modelId: string;
      name: string;
      position: [number, number, number];
      rotation: [number, number, number];
      scale: [number, number, number];
    }> = [];

    const mockFetch = vi.fn(async () => new Response(
      createMinimalGlbBuffer({ asset: { version: "2.0" } }),
      { status: 200, headers: { "content-type": "model/gltf-binary" } },
    )) as unknown as typeof fetch;

    const host: StudioStageSpawnerHostLike = {
      get customModels() {
        return models;
      },
      get selectedCustomModel() {
        return models.at(-1) ?? null;
      },
      selectedModelJoints: [
        { key: "j-arm-l", name: "J_Bip_L_UpperArm" },
        { key: "j-arm-r", name: "J_Bip_R_UpperArm" },
      ],
      importMarketplaceModelFiles: vi.fn(async (files) => {
        const nextId = `inst-${models.length + 1}`;
        models.push({
          id: nextId,
          modelId: `storage-${models.length + 1}`,
          name: files[0]?.name ?? "actor",
          position: [0, 0.4, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        });
        return true;
      }),
      updateCustomModelTransform: vi.fn((id: string, key: "position" | "rotation" | "scale", axis: 0 | 1 | 2, value: number) => {
        const found = models.find((item) => item.id === id);
        if (found) found[key][axis] = value;
      }),
      updateCustomModelPose: vi.fn(),
      changeSelectedGenericModelClassification: vi.fn(),
      groundSelectedEntity: vi.fn(),
      addSceneTemplate: vi.fn(() => true),
      addComposite: vi.fn(),
    };

    const lumi = STUDIO_STAGE_VRM_CHARACTER_CATALOG[0]!;
    const ok = await spawnStageActorOnHost(host, lumi, { fetchImpl: mockFetch });
    expect(ok).toBe(true);
    expect(models).toHaveLength(1);
    expect(models[0]?.position).toEqual([0, 0, 0]);
    expect(host.changeSelectedGenericModelClassification).toHaveBeenCalledWith("character");
    expect(host.groundSelectedEntity).toHaveBeenCalled();

    // 신장 185cm 조정
    expect(applySelectedCharacterHeightMeters(host, 1.85)).toBe(true);
    expect(models[0]?.scale[1]).toBeCloseTo(1.85 / 1.7, 2);

    // 2인 대화 투샷 소환 및 마주 보기 정렬
    models.length = 0;
    await spawnDialogueDuoOnHost(host, { fetchImpl: mockFetch });
    expect(models).toHaveLength(2);
    expect(models[0]?.position[0]).toBe(-0.65);
    expect(models[1]?.position[0]).toBe(0.65);

    models[0]!.position = [-2, 0.5, 1];
    models[1]!.position = [3, 0.5, 1];
    expect(arrangeCharactersFaceToFaceOnHost(host, 1.4)).toBe(true);
    expect(models[0]?.position).toEqual([-0.7, 0, 1]);
    expect(models[1]?.position).toEqual([0.7, 0, 1]);

    // 소재 쉘프 항목 실동작 검증
    expect(await executeShelfEntryOnHost(host, { id: "room-classroom", category: "rooms" })).toBe(true);
    expect(host.addSceneTemplate).toHaveBeenCalledWith("classroom");
    expect(await executeShelfEntryOnHost(host, { id: "prop-desk", category: "props" })).toBe(true);
    expect(host.addComposite).toHaveBeenCalledWith("desk_set");

    expect(STUDIO_STAGE_POSE_MANNEQUIN_CATALOG.length).toBeGreaterThanOrEqual(6);
    expect(STUDIO_STAGE_QUICK_PROP_CATALOG.length).toBeGreaterThanOrEqual(6);
  });
});
