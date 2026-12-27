// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_STAGE_ALL_ACTOR_ENTRIES,
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  findStudioStageActorCatalogEntry,
  isStudioStageCastModel,
  STUDIO_STAGE_QUICK_PROP_CATALOG,
  STUDIO_STAGE_VRM_CHARACTER_CATALOG,
} from "./studio-stage-actor-catalog";
import {
  applySelectedCharacterHeightMeters,
  arrangeCharactersFaceToFaceOnHost,
  canArrangeStudioStageCharacters,
  executeShelfEntryOnHost,
  fetchStageActorEntryAsFile,
  importStageActors,
  readStudioStageReplacementTarget,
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
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";
import { planStageFormationModels, type StageFormation } from "./studio-stage-formation";
import { COMPOSITE_PRESETS } from "../workspace/background-3d-composites";
import { snapshotStudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import { STAGE_BUNDLE_DIMENSIONS } from "./studio-stage-bundle-metrics";
import { STUDIO_STAGE_MESHY_PROP_PACK, STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { readStudioStageSettingItems } from "./studio-bg3d-selected-model-replacement";
import { studioBg3dModelRequestUrl } from "./studio-bg3d-model-request-url";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const fetchAsset: typeof fetch = async (input) =>
  new Response(Uint8Array.from(readFileSync(join(publicDir, new URL(String(input), "https://toonstudio.test").pathname))));

function catalogEntry(id: string) {
  const entry = findStudioStageActorCatalogEntry(id);
  if (!entry) throw new Error(`카탈로그에 인물이 없습니다. ${id}`);
  return entry;
}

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
    expect([...prepared.vrmFiles]).toEqual(prepared.files);

    const sameName = new File([rawBuffer], "HeroAvatar.glb");
    const mixed = await prepareStageModelFilesWithVrmSupport([sameName, vrmFile]);
    expect(mixed.files.map((file) => file.name)).toEqual(["HeroAvatar.glb", "HeroAvatar.glb"]);
    expect(mixed.vrmFiles.has(sameName)).toBe(false);
    expect([...mixed.vrmFiles][0]).toBe(mixed.files[1]);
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

  it("번들 원본의 Mixamo 관절과 각 메시의 FACS 표정을 VRM 1.0 바인딩대로 해석한다", () => {
    const bytes = readFileSync(join(publicDir, catalogEntry("ts-vrm-hero-v1-romance-female").assetUrl));
    const json = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12))) as {
      nodes: { name: string; mesh?: number }[];
      meshes: { extras?: { targetNames?: string[] } }[];
      extensions: { VRMC_vrm: { expressions: { preset: Record<string, {
        morphTargetBinds: { node: number; index: number; weight: number }[];
      }> } } };
    };
    const map = resolveStageHumanoidJointMap(json.nodes.map((node, i) => ({
      key: String(i), name: `rig:${node.name}`,
    })));
    expect(map.get("leftUpperArm")?.name).toBe("rig:mixamorig:LeftArm");
    expect(map.get("rightLowerLeg")?.name).toBe("rig:mixamorig:RightLeg");
    expect(map.get("chest")?.name).toBe("rig:mixamorig:Spine2");

    const targets = json.meshes.flatMap((mesh, i) => (mesh.extras?.targetNames ?? []).map((name, index) => ({
      key: `mesh-${i}:target-${index}`, name,
    })));
    for (const [stage, vrm] of [["joy", "happy"], ["angry", "angry"], ["sorrow", "sad"], ["surprised", "surprised"]] as const) {
      const preset = STUDIO_STAGE_EXPRESSION_PRESETS.find((entry) => entry.id === stage);
      const binds = json.extensions.VRMC_vrm.expressions.preset[vrm]?.morphTargetBinds;
      if (!preset || !binds) throw new Error(`표정 키가 없습니다. ${stage}`);
      const weights = buildStageExpressionMorphWeights(targets, preset);
      expect(weights).toHaveLength(binds.length);
      for (const bind of binds) {
        const key = `mesh-${json.nodes[bind.node]?.mesh}:target-${bind.index}`;
        expect(weights.find((entry) => entry.key === key)?.weight).toBeCloseTo(bind.weight, 5);
      }
    }
  });

  it("선택한 배경의 실제 바닥 중앙을 기준으로 묶음을 교체하고 카드의 카메라는 넘기지 않는다", async () => {
    const selected = { id: "selected", modelId: "shared-file", name: "작업실", position: [0, 0, 0] as const };
    const kept = { ...selected, id: "hand-placed" };
    const scene = { current: { customModels: [selected, kept] } };
    const mesh = new Mesh(new BoxGeometry(4, 6, 2), new MeshBasicMaterial());
    mesh.position.set(4, 3.5, -2);
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(
      async (_files, _rights, _signal, _mount, _placements, _camera, replacement) => {
        if (!replacement?.isCurrent(scene.current)) return false;
        scene.current = { customModels: [kept, { ...selected, id: "new-set" }, { ...selected, id: "new-table" }] };
        return true;
      },
    );
    const host = {
      physicsRuntimeSourceRef: scene, selectedIds: new Set([selected.id]),
      genericModelClassifications: new Map([[selected.modelId, "prop"]]),
      primitiveObjectsRef: { current: new Map([[selected.id, mesh]]) },
      beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: true }),
      importMarketplaceModelFiles: importer,
    };
    const actors = [
      { entry: catalogEntry("stage-prop-desk-set"), positionOffset: [1, 0, -2], replaceInstanceId: selected.id,
        initialCamera: { position: [0, 2, 6], target: [0, 1, 0], fovDegrees: 30 } },
      { entry: catalogEntry("stage-prop-cafe-table"), positionOffset: [3, 0, -3], rotationYRadians: 0.7 },
    ] as const;
    try {
      expect(readStudioStageReplacementTarget(host)).toEqual({ id: selected.id, name: "작업실" });
      await expect(importStageActors(host, actors, fetchAsset)).resolves.toBe(true);
      expect(importer.mock.calls[0]?.[4]).toMatchObject([
        { classification: "prop", position: [4, 0.5, -2] },
        { classification: "prop", position: [6, 0.5, -3], rotationYRadians: 0.7 },
      ]);
      expect(importer.mock.calls[0]?.[5]).toBeUndefined();
      expect(importer.mock.calls[0]?.[6]).toMatchObject({ instanceId: selected.id, modelId: selected.modelId });
      expect(importer.mock.calls[0]?.[6]?.isCurrent()).toBe(false);
      expect(scene.current.customModels[0]).toBe(kept);
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("장소 교체는 같은 파일을 쓴 물체 중 직접 고른 두 개만 첫 물체의 위치에서 한 번에 바꾼다", async () => {
    const anchor = { id: "stop", modelId: "set", name: "정류장", position: [4, 0, -2] as const };
    const vending = { ...anchor, id: "machine", name: "자판기" };
    const keep = { ...anchor, id: "custom" };
    const scene = { current: { customModels: [vending, anchor, keep], document: { nodes: [] } } };
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(
      async (_files, _rights, _signal, _mount, _placements, _camera, replacement) => {
        if (!replacement?.isCurrent(scene.current)) return false;
        scene.current = { ...scene.current, customModels: [keep, { ...anchor, id: "new" }] };
        return true;
      },
    );
    const host = {
      physicsRuntimeSourceRef: scene, selectedIds: new Set([keep.id]),
      genericModelClassifications: new Map([[anchor.modelId, "prop"]]), importMarketplaceModelFiles: importer,
      beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: true }),
    };
    const [second, first] = readStudioStageSettingItems(host);
    if (!first || !second) throw new Error("교체할 두 물체가 필요합니다.");
    const spec = {
      entry: catalogEntry("stage-prop-desk-set"), replaceInstanceId: anchor.id, replaceSetting: [first, second],
      initialCamera: { position: [0, 1, 6], target: [1, 2, 0], fovDegrees: 34 },
    } as const;
    const request = vi.fn<typeof fetch>(fetchAsset);
    expect(await importStageActors(host, [{ ...spec, replaceSetting: [] }], request)).toBe(false);
    expect(await importStageActors(host, [{ ...spec, replaceSetting: [first, first] }], request)).toBe(false);
    expect(await importStageActors(host, [{ ...spec, replaceInstanceId: keep.id }], request)).toBe(false);
    expect(await importStageActors(host, [{ entry: spec.entry, replaceSetting: spec.replaceSetting }], request)).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(await importStageActors(host, [spec], request)).toBe(true);
    expect(importer).toHaveBeenCalledOnce();
    expect(importer.mock.calls[0]?.[4]).toMatchObject([{ classification: "prop", position: anchor.position }]);
    expect(importer.mock.calls[0]?.[5]).toBeUndefined();
    expect(importer.mock.calls[0]?.[6]?.targets.map(target => target.instanceId)).toEqual(["stop", "machine"]);
    expect(scene.current.customModels[0]).toBe(keep);
    expect(await importStageActors(host, [spec], request)).toBe(false);
    expect(request).toHaveBeenCalledOnce();
  });

  it.each(["잠금", "이름", "교체", "구도 연계"])("받는 중 두 번째 물체의 %s 변경도 장소 교체 전체를 멈춘다", async change => {
    const first = { id: "stop", modelId: "source", name: "정류장", locked: false, position: [0, 0, 0] as const };
    const second = { ...first, id: "machine", name: "자판기" };
    const shot = { id: "cut", name: "대화", nodeVisibility: [{ nodeId: "other", visible: true }] };
    const scene = { customModels: [first, second], document: { nodes: [], shots: [shot] } };
    const host = {
      physicsRuntimeSourceRef: { current: scene }, genericModelClassifications: new Map([[first.modelId, "prop"]]),
      importMarketplaceModelFiles: vi.fn(), beginStageImport: () =>
        ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: false }),
    };
    const result = await importStageActors(host, [{
      entry: catalogEntry("stage-prop-desk-set"), replaceInstanceId: first.id, replaceSetting: readStudioStageSettingItems(host),
    }], async input => {
      if (change === "잠금") second.locked = true;
      if (change === "이름") second.name = "새 이름";
      if (change === "교체") scene.customModels[1] = { ...second };
      if (change === "구도 연계") shot.nodeVisibility.push({ nodeId: second.id, visible: false });
      return fetchAsset(input);
    });
    expect(result).toBe(false);
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("선택·대상·배경 분류가 불일치하거나 인물을 섞으면 파일 요청 전에 거절한다", async () => {
    const target = { id: "set", modelId: "library", position: [0, 0, 0] as const };
    const host = {
      physicsRuntimeSourceRef: { current: { customModels: [target] } }, selectedIds: new Set([target.id]),
      genericModelClassifications: new Map([[target.modelId, "prop"]]),
      beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: false }),
      importMarketplaceModelFiles: vi.fn().mockResolvedValue(true),
    };
    const desk = { entry: catalogEntry("stage-prop-desk-set"), replaceInstanceId: target.id };
    const request = vi.fn<typeof fetch>(fetchAsset);
    expect(await importStageActors(host, [{ ...desk, replaceInstanceId: "other" }], request)).toBe(false);
    expect(await importStageActors(host, [{ ...desk, entry: catalogEntry("stage-pose-neutral") }], request)).toBe(false);
    expect(await importStageActors(host, [{ entry: desk.entry },
      { ...desk, entry: catalogEntry("stage-prop-cafe-table") }], request)).toBe(false);
    for (const selectedIds of [new Set<string>(), new Set(["set", "other"])]) {
      expect(readStudioStageReplacementTarget({ ...host, selectedIds })).toBeNull();
    }
    for (const classification of ["character", "creature", ""]) {
      const changed = { ...host, genericModelClassifications: new Map([[target.modelId, classification]]) };
      expect(readStudioStageReplacementTarget(changed)).toBeNull();
      expect(await importStageActors(changed, [desk], request)).toBe(false);
    }
    for (const patch of [{ locked: true }, { visible: false }, { parentId: "parent" }, { linkedSourceId: "source" },
      { billboard: "upright" }, { pose: { enabled: true, weight: 1, joints: [] } }]) {
      const changed = { ...host, physicsRuntimeSourceRef: { current: { customModels: [{ ...target, ...patch }] } } };
      expect(readStudioStageReplacementTarget(changed)).toBeNull();
    }
    for (const child of [{ id: "child", parentId: "set" }, { id: "linked", linkedSourceId: "set" }]) {
      const changed = { ...host, physicsRuntimeSourceRef: { current: { customModels: [target], primitives: [child] } } };
      expect(await importStageActors(changed, [desk], request)).toBe(false);
    }
    expect(request).not.toHaveBeenCalled();
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it.each(["선택", "원고", "이동", "잠금"])("파일을 받는 동안 %s 상태가 바뀌면 교체하지 않는다", async change => {
    const target = { id: "set", modelId: "background", locked: false, position: [0, 0, 0] as [number, number, number] };
    const scene = { current: { customModels: [target] } };
    const selectedIdsRef = { current: new Set([target.id]) };
    const importer = vi.fn().mockResolvedValue(true);
    const host = {
      physicsRuntimeSourceRef: scene, selectedIdsRef, selectedIds: selectedIdsRef.current,
      genericModelClassifications: new Map([[target.modelId, "prop"]]), importMarketplaceModelFiles: importer,
      beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: false }),
    };
    const result = await importStageActors(host, [
      { entry: catalogEntry("stage-prop-desk-set"), replaceInstanceId: target.id },
    ], async input => {
      if (change === "선택") selectedIdsRef.current = new Set(["other"]);
      if (change === "원고") scene.current = { ...scene.current };
      if (change === "이동") target.position[0] += 1;
      if (change === "잠금") target.locked = true;
      return fetchAsset(input);
    });
    expect(result).toBe(false);
    expect(importer).not.toHaveBeenCalled();
  });

  it("빈 장면에만 첫 구도를 넘기고 충돌한 묶음은 상대 위치를 유지한 채 옮긴다", async () => {
    const initialCamera = { position: [0, 2, 6], target: [0, 1, 0], fovDegrees: 30 } as const;
    const actors = [
      { entry: catalogEntry("stage-prop-desk-set"), positionOffset: [0, 0, 0], initialCamera },
      { entry: catalogEntry("stage-pose-neutral"), positionOffset: [1, 0, 0.6], rotationYRadians: 0.5 },
    ] as const;
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const host = { importMarketplaceModelFiles: importer };
    await expect(importStageActors(host, actors, fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[0]?.[5]).toEqual(initialCamera);
    expect(importer.mock.calls[0]?.[4]?.map(item => item.position)).toEqual([[0, 0, 0], [1, 0, 0.6]]);
    const existing = { id: "table", position: [0, 0, 0] } as const;
    await expect(importStageActors({ ...host, customModels: [existing] }, actors, fetchAsset)).resolves.toBe(true);
    const [desk, person] = importer.mock.calls[1]?.[4] ?? [];
    if (!desk?.position || !person?.position) throw new Error("묶음의 두 모델 좌표가 필요합니다.");
    expect(desk.position).not.toEqual(existing.position);
    expect(person.position[0] - desk.position[0]).toBeCloseTo(1);
    expect(person.position[2] - desk.position[2]).toBeCloseTo(0.6);
    expect(person.rotationYRadians).toBe(0.5);
    expect(actors[0].positionOffset).toEqual([0, 0, 0]);
    expect(importer.mock.calls[1]?.[5]).toBeUndefined();
    const signal = new AbortController().signal;
    await expect(importStageActors({
      ...host, beginStageImport: () => ({ signal, isCurrent: () => true, allowInitialCamera: false }),
    }, actors, fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[2]?.[2]).toBe(signal);
    expect(importer.mock.calls[2]?.[5]).toBeUndefined();
  });

  it("연결 인물이 있는 장면은 첫 배경에 한해서만 허용한 구도를 넘긴다", async () => {
    const camera = { position: [0, 2, 6], target: [0, 1, 0], fovDegrees: 30 } as const;
    const actor = { elementId: "lead", label: "주인공", runtimeKey: "lead", placementHash: "sha256:lead",
      stageTransform: { position: [0, 0, 0], rotationY: 0 } } as const;
    const set = { entry: catalogEntry("stage-prop-desk-set"), positionOffset: [0, 0, -2], initialCamera: camera } as const;
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const host = { sharedCharacters: [actor], importMarketplaceModelFiles: importer };
    const allow = () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: true });
    await expect(importStageActors(host, [set], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[0][5]).toBeUndefined();
    await expect(importStageActors({ ...host, beginStageImport: allow }, [set], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[1][5]).toEqual(camera);
    await expect(importStageActors({ ...host, beginStageImport: allow },
      [set, { entry: catalogEntry("stage-pose-neutral"), positionOffset: [1, 0, 0] }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[2][5]).toBeUndefined();
  });

  it("상대역이 있는 장면에 장소 소품만 추가할 때 허용된 환경과 구도를 구분한다", async () => {
    const camera = { position: [0, 2, 6], target: [0, 1, 0], fovDegrees: 30, atmosphere: "apricot", scenery: "street" } as const;
    const set = { entry: catalogEntry("stage-prop-desk-set"), positionOffset: [0, 0, -2], initialCamera: camera } as const;
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const session = { signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: false };
    const host = {
      customModels: [{ id: "guest", modelId: "guest", position: [0, 0, 0] as const }],
      importMarketplaceModelFiles: importer, beginStageImport: () => ({ ...session, allowInitialBackdrop: true }),
    };
    await expect(importStageActors(host, [set], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[0][5]).toEqual({ ...camera, backdropOnly: true });
    await expect(importStageActors({ ...host, beginStageImport: () => session }, [set], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[1][5]).toBeUndefined();
    await expect(importStageActors(host,
      [set, { entry: catalogEntry("stage-pose-neutral"), positionOffset: [1, 0, 0] }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[2][5]).toBeUndefined();
  });

  it("닫힌 모달과 다운로드 도중 바뀐 원고로는 가져오기를 시작하지 않는다", async () => {
    const actor = { entry: catalogEntry("stage-pose-neutral") };
    const importer = vi.fn().mockResolvedValue(true);
    const request = vi.fn<typeof fetch>(fetchAsset);
    const controller = new AbortController();
    let current = true;
    const host = {
      importMarketplaceModelFiles: importer,
      beginStageImport: () => ({ signal: controller.signal, isCurrent: () => current, allowInitialCamera: true }),
    };
    await expect(importStageActors({ ...host, beginStageImport: () => null }, [actor], request)).resolves.toBe(false);
    expect(request).not.toHaveBeenCalled();
    const switched = importStageActors(host, [actor], request);
    current = false;
    await expect(switched).resolves.toBe(false);
    current = true;
    const closed = importStageActors(host, [actor], request);
    controller.abort();
    await expect(closed).resolves.toBe(false);
    expect(request).toHaveBeenCalledWith(`${actor.entry.assetUrl}?sha256=${actor.entry.sha256}`, { signal: controller.signal });
    expect(importer).not.toHaveBeenCalled();
  });

  it("spawns VRM characters, props, and dialogue duos into the shared 3D space and aligns them face-to-face", async () => {
    const models: BgCustomModelInstance[] = [];

    const mockFetch = vi.fn<typeof fetch>(fetchAsset);
    const importFiles = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(
      async (files, _rights, _signal, _mount, placements) => {
        for (const [index, file] of files.entries()) {
          const placement = placements?.[index];
          const position = placement?.position ?? [0, 0.4, 0];
          models.push({
            id: `inst-${models.length + 1}`,
            modelId: `storage-${models.length + 1}`,
            name: file.name,
            position: [position[0], position[1], position[2]],
            rotation: [0, placement?.rotationYRadians ?? 0, 0],
            scale: [1, 1, 1],
          });
        }
        return true;
      },
    );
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
      commitStageFormation: (formation) => {
        const next = planStageFormationModels(models, formation.models, "redo", {});
        if (!next) return false;
        models.splice(0, models.length, ...next);
        return true;
      },
      getCustomModels: () => models,
      importMarketplaceModelFiles: importFiles,
      updateCustomModelTransform: vi.fn<NonNullable<StudioStageSpawnerHostLike["updateCustomModelTransform"]>>((id, key, axis, value) => {
        const found = models.find(item => item.id === id);
        if (!found) return;
        if (typeof key === "object") Object.assign(found, key);
        else if (typeof axis === "number" && value !== undefined) found[key][axis] = value;
      }),
      updateCustomModelPose: vi.fn(),
      changeSelectedGenericModelClassification: vi.fn(),
      groundSelectedEntity: vi.fn(),
      addSceneTemplate: vi.fn(() => true),
      addComposite: vi.fn(),
    };

    const lumi = catalogEntry("stage-vrm-lumi");
    const ok = await spawnStageActorOnHost(host, lumi, { fetchImpl: mockFetch });
    expect(ok).toBe(true);
    expect(models).toHaveLength(1);
    expect(models[0]?.position).toEqual([0, 0, 0]);
    expect(importFiles.mock.calls[0]?.[0][0]?.name).toBe("stage-vrm-lumi.vrm");
    expect(importFiles.mock.calls[0]?.[1]).toMatchObject({ status: "licensed", licenseName: "VRM Public License 1.0" });
    expect(importFiles.mock.calls[0]?.[4]).toEqual([{
      classification: "character", position: [0, 0, 0], heightMeters: 1.66, relaxedPose: true, label: lumi.labelKo,
    }]);
    expect(host.changeSelectedGenericModelClassification).not.toHaveBeenCalled();
    expect(host.groundSelectedEntity).not.toHaveBeenCalled();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(host.updateCustomModelPose).not.toHaveBeenCalled();

    // 로딩 도중에는 임의의 키로 바꾸지 않는다. 모델이 보이면 해당 모델의 실측 키를 사용한다.
    expect(applySelectedCharacterHeightMeters(host, 1.85)).toBe(false);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    const actor = new Mesh(new BoxGeometry(0.43, 1.66, 0.3));
    const loaded = { ...host, selectedCustomModel: models[0], primitiveObjectsRef: { current: new Map([["inst-1", actor]]) } };
    expect(applySelectedCharacterHeightMeters(loaded, 1.85)).toBe(true);
    expect(models[0]?.scale[1]).toBeCloseTo(1.85 / 1.66, 2);
    actor.geometry.dispose();

    // 2인 대화 투샷 소환 및 마주 보기 정렬
    models.length = 0;
    expect(await spawnDialogueDuoOnHost(host, { fetchImpl: mockFetch })).toBe(true);
    expect(importFiles).toHaveBeenCalledTimes(2);
    expect(importFiles.mock.calls[1]?.[1]).toMatchObject({ status: "public-domain", licenseName: "CC0-1.0" });
    expect(importFiles.mock.calls[1]?.[4]).toEqual([
      { classification: "character", position: [-0.65, 0, 0], rotationYRadians: Math.PI / 2, heightMeters: 1.6614, relaxedPose: true, label: "서연 (로맨스 여성 주연)" },
      { classification: "character", position: [0.65, 0, 0], rotationYRadians: -Math.PI / 2, heightMeters: 1.8432, relaxedPose: true, label: "도윤 (오피스 로맨스 남주)" },
    ]);
    expect(models).toHaveLength(2);
    expect(models.map(({ name }) => name)).toEqual(["ts-vrm-hero-v1-romance-female.vrm", "ts-vrm-hero-v1-romance-male.vrm"]);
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
    expect(await executeShelfEntryOnHost(host, { id: "prop-desk", category: "props" }, { fetchImpl: mockFetch })).toBe(true);
    expect(importFiles.mock.calls[2]?.[0][0]?.name).toBe("stage-prop-desk-set.glb");
    expect(importFiles.mock.calls[2]?.[3]).toBe("floor");
    expect(importFiles.mock.calls[2]?.[4]).toEqual([{ classification: "prop", label: catalogEntry("stage-prop-desk-set").labelKo }]);
    expect(host.addComposite).not.toHaveBeenCalled();
    expect(await executeShelfEntryOnHost({ addComposite: host.addComposite }, { id: "prop-desk", category: "props" })).toBe(true);
    expect(host.addComposite).toHaveBeenCalledWith("prop_creator_workstation_desk");

    expect(STUDIO_STAGE_POSE_MANNEQUIN_CATALOG.length).toBeGreaterThanOrEqual(6);
    expect(STUDIO_STAGE_QUICK_PROP_CATALOG.length).toBeGreaterThanOrEqual(6);
  });

  it("원고용 웹툰 VRM을 먼저 보여 주고 저장된 원본 ID와 검증값을 보존한다", () => {
    expect(STUDIO_STAGE_VRM_CHARACTER_CATALOG.slice(0, 4).map((entry) => entry.id)).toEqual([
      "ts-vrm-hero-v1-romance-female", "ts-vrm-hero-v1-romance-male",
      "ts-vrm-hero-v1-academy-female-blazer", "ts-vrm-hero-v1-academy-male",
    ]);
    const webtoon = STUDIO_STAGE_VRM_CHARACTER_CATALOG.filter((entry) => entry.id.startsWith("ts-vrm-hero-"));
    expect(webtoon).toHaveLength(8);
    expect(webtoon.every((entry) => entry.rightsLicenseTier === "CC0-1.0")).toBe(true);
    expect(catalogEntry("ts-vrm-hero-v1-academy-female").assetUrl).toBe("/vrm/toonstudio-hero-v1/academy-female.vrm");
    expect(catalogEntry("stage-vrm-erika").assetUrl).toBe("/vrm/Erika.vrm");
    expect(catalogEntry("stage-vrm-robert").assetUrl).toBe("/vrm/Robert.vrm");
    expect(new Set(STUDIO_STAGE_ALL_ACTOR_ENTRIES.map((entry) => entry.id)).size).toBe(STUDIO_STAGE_ALL_ACTOR_ENTRIES.length);
    for (const entry of STUDIO_STAGE_ALL_ACTOR_ENTRIES) {
      const bytes = readFileSync(join(publicDir, entry.assetUrl));
      expect(bytes.length, entry.id).toBe(entry.byteLength);
      expect(createHash("sha256").update(bytes).digest("hex"), entry.id).toBe(entry.sha256);
      if (entry.thumbnailUrl) expect(existsSync(join(publicDir, entry.thumbnailUrl)), entry.id).toBe(true);
    }
  });

  it("소품을 하나씩 추가해도 묶음과 같은 높이로 놓고 바닥을 기준으로 정렬한다", async () => {
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const sizes: Readonly<Record<string, number>> = {
      "meshy-prop-open-laptop": 0.22, "meshy-prop-cat-ear-headband": 0.17,
      "meshy-prop-adventurer-goggles": 0.066, "meshy-prop-star-wand": 0.52,
    };
    for (const entry of STUDIO_STAGE_VERIFIED_PROP_PACK) {
      const expected = sizes[entry.id] ?? STAGE_BUNDLE_DIMENSIONS[entry.id][1];
      expect(await spawnStageActorOnHost({ importMarketplaceModelFiles: importer }, entry, { fetchImpl: fetchAsset }), entry.id).toBe(true);
      const [placed] = snapshotStudioBg3dImportPlacements(importer.mock.lastCall?.[4] ?? [], ["glb"]);
      expect(placed?.heightMeters, entry.id).toBeCloseTo(expected, 5);
      expect(placed?.gripTarget, entry.id).toBeUndefined();
      importer.mockClear();
    }
  });

  it("꽃다발은 손에 들 때만 그립을 기준으로 놓고 배경 소품으로 둘 때는 42cm 높이를 유지한다", async () => {
    const entry = STUDIO_STAGE_VERIFIED_PROP_PACK.find(item => item.id === "webtoon-peony-bouquet");
    if (!entry) throw new Error("꽃다발이 목록에 없습니다.");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const host = { importMarketplaceModelFiles: importer };
    const gripTarget = { assetId: entry.id, actorId: "actor", actorModelId: "sian", hand: "left" } as const;
    const current = () => true;
    await expect(importStageActors(host, [{ entry, gripTarget }], fetchAsset, current)).resolves.toBe(true);
    const grip = importer.mock.calls[0];
    expect(grip?.[7]).toBe(current);
    expect(snapshotStudioBg3dImportPlacements(grip?.[4] ?? [], ["glb"])).toEqual([{ classification: "prop", label: entry.labelKo, gripTarget }]);
    await expect(importStageActors(host, [{ entry }], fetchAsset)).resolves.toBe(true);
    expect(snapshotStudioBg3dImportPlacements(importer.mock.calls[1]?.[4] ?? [], ["glb"]))
      .toEqual([{ classification: "prop", label: entry.labelKo, heightMeters: 0.42 }]);
    expect(() => snapshotStudioBg3dImportPlacements([{ classification: "prop", heightMeters: 0.42, gripTarget }], ["glb"])).toThrow();
  });

  it("가구 카드에 맞는 모델과 실제 등록된 도형만 연결한다", async () => {
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const host = { importMarketplaceModelFiles: importer, addComposite: vi.fn() };
    expect(catalogEntry("stage-prop-desk-set").assetUrl).toContain("ergonomic-chair-desk");
    expect(catalogEntry("stage-prop-cafe-table").assetUrl).toContain("table-chair-set");
    expect(catalogEntry("stage-prop-bed").assetUrl).toContain("bed-single");
    for (const entry of STUDIO_STAGE_QUICK_PROP_CATALOG) {
      if (entry.compositePresetId) {
        expect(COMPOSITE_PRESETS.some((preset) => preset.id === entry.compositePresetId), entry.id).toBe(true);
      }
      expect(await spawnStageActorOnHost(host, entry, { fetchImpl: fetchAsset }), entry.id).toBe(true);
      const args = importer.mock.calls.at(-1);
      expect(args?.[3]).toBe("floor");
      expect(args?.[4]?.[0]?.classification).toBe("prop");
      if (entry.id === "stage-prop-bed") expect(args?.[4]?.[0]?.heightMeters).toBe(0.667);
    }
    expect(host.addComposite).not.toHaveBeenCalled();
  });

  it("바이트 수·해시·응답 형식이 다른 파일은 반입하지 않는다", async () => {
    const entry = catalogEntry("stage-pose-neutral");
    const bytes = Uint8Array.from(readFileSync(join(publicDir, entry.assetUrl)));
    await expect(fetchStageActorEntryAsFile(entry, async () => new Response(bytes.slice(1)))).rejects.toThrow(/일치/);
    bytes[bytes.length - 1] = 0xff ^ (bytes[bytes.length - 1] ?? 0);
    await expect(fetchStageActorEntryAsFile(entry, async () => new Response(bytes))).rejects.toThrow(/일치/);
    await expect(fetchStageActorEntryAsFile(entry, async () => new Response("<html>", {
      headers: { "content-type": "text/html" },
    }))).rejects.toThrow(/바이너리/);
  });

  it("투샷의 두 번째 파일 검증 실패와 한 사람만 추가된 잘못된 성공 응답을 구분한다", async () => {
    const existing = { id: "existing", modelId: "existing-model", name: "배경" };
    const models = [existing];
    const importFiles = vi.fn(async () => {
      models.push({ id: "one", modelId: "romance", name: "인물" });
      return true;
    });
    const host: StudioStageSpawnerHostLike = {
      getCustomModels: () => models,
      importMarketplaceModelFiles: importFiles,
      updateCustomModelTransform: vi.fn(),
      selectedCustomModel: existing,
    };
    expect(await spawnDialogueDuoOnHost(host, {
      fetchImpl: async (url) => new URL(String(url), "https://toonstudio.test").pathname.endsWith("/romance-male.vrm")
        ? new Response(null, { status: 404 }) : fetchAsset(url),
    })).toBe(false);
    expect(importFiles).not.toHaveBeenCalled();
    expect(models).toEqual([existing]);
    expect(await spawnDialogueDuoOnHost(host, { fetchImpl: fetchAsset })).toBe(false);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(await spawnDialogueDuoOnHost({
      importMarketplaceModelFiles: async () => false,
    }, { fetchImpl: fetchAsset })).toBe(false);
  });

  it("배경·소품·빈 모델을 세지 않고 자리가 찬 경우에만 옆으로 배치한다", async () => {
    const props = [
      { id: "room", modelId: "tripo-stage-convenience-store" },
      { id: "table", modelId: "desk", name: "캐릭터 포즈용 책상" },
      { id: "empty", modelId: "", name: "stage-vrm-lumi" },
    ];
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const host = { importMarketplaceModelFiles: importer, genericModelClassifications: new Map([["desk", "prop"]]) };
    const actor = catalogEntry("stage-pose-neutral");
    expect(await spawnStageActorOnHost({ ...host, customModels: props }, actor, { fetchImpl: fetchAsset })).toBe(true);
    expect(importer.mock.calls[0]?.[4]).toEqual([{ classification: "character", position: [0, 0, 0], heightMeters: 1.72, label: actor.labelKo }]);
    const cast = [...props, { id: "person", modelId: "stage-vrm-lumi", locked: true }];
    expect(await spawnStageActorOnHost({ ...host, customModels: cast }, actor, { fetchImpl: fetchAsset })).toBe(true);
    expect(importer.mock.calls[1]?.[4]?.[0]?.position).toEqual([0.68, 0, 0]);
    const prop = STUDIO_STAGE_MESHY_PROP_PACK.find((entry) => entry.id === "meshy-prop-school-backpack");
    if (!prop) throw new Error("가방 소품이 등록되지 않았습니다.");
    expect(await spawnStageActorOnHost({ ...host, customModels: cast }, prop, { fetchImpl: fetchAsset })).toBe(true);
    expect(importer.mock.calls[2]?.[4]).toEqual([{ classification: "prop", label: prop.labelKo, heightMeters: 0.44 }]);
    expect(importer.mock.calls[2]?.[1]).toMatchObject({
      status: "licensed", licenseName: "paid-api-commercial", aiGenerated: "yes", aiTraining: "prohibited",
    });
  });

  it("분류된 인물과 저장 인물만 마주 보게 정렬하고 숨김·잠금·미분류 모델을 보호한다", () => {
    const transform = vi.fn();
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const props = [
      { id: "empty", modelId: "", name: "stage-vrm-erika" },
      { id: "furniture", modelId: "desk", name: "stage-vrm-erika" },
      { id: "background", modelId: "tripo-stage-office", name: "교실" },
      { id: "locked", modelId: "stage-vrm-lumi", locked: true },
      { id: "hidden", modelId: "stage-vrm-robert", visible: false },
      { id: "unclassified", modelId: "unknown", name: "character prop" },
    ];
    const host: StudioStageSpawnerHostLike = {
      customModels: props,
      commitStageFormation: commit,
      updateCustomModelTransform: transform,
      genericModelClassifications: new Map([["desk", "prop"], ["actor", "character"]]),
    };
    expect(canArrangeStudioStageCharacters(host)).toBe(false);
    expect(arrangeCharactersFaceToFaceOnHost(host)).toBe(false);
    expect(transform).not.toHaveBeenCalled();
    expect(isStudioStageCastModel({ id: "one", modelId: "local-1", name: "stage-vrm-erika.glb 1" })).toBe(true);
    expect(arrangeCharactersFaceToFaceOnHost({ ...host, customModels: [
      { id: "one", modelId: "actor" }, { id: "two", modelId: "local-1", name: "stage-vrm-erika.glb 1" }, ...props,
    ] })).toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    expect(new Set(commit.mock.calls[0][0].models.map(({ id }) => id))).toEqual(new Set(["one", "two"]));
    expect(transform).not.toHaveBeenCalled();
  });

  it("연결 인물의 편집 충돌을 확인한 뒤에만 같은 장면의 로컬 인물을 옮긴다", () => {
    const update = vi.fn();
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => false);
    const before = { position: [0, 0, 1] as const, rotationY: 0 };
    const actor = {
      elementId: "linked", runtimeKey: "live", label: "인물",
      placementHash: studioShared3dCharacterStageTransformHash(before), stageTransform: before,
    };
    const host: StudioStageSpawnerHostLike = {
      updateCustomModelTransform: update,
      commitSharedCharacterTransform: vi.fn(),
      commitStageFormation: commit,
      sharedCharacters: [actor],
      customModels: [{ id: "local", modelId: "stage-vrm-lumi", position: [0.5, 0, 1] }],
    };
    expect(canArrangeStudioStageCharacters(host)).toBe(true);
    expect(arrangeCharactersFaceToFaceOnHost(host)).toBe(false);
    expect(commit.mock.calls[0][0]).toMatchObject({
      linked: [{ elementId: "linked", runtimeKey: "live", before, after: { position: [-0.65, 0, 1], rotationY: Math.PI / 2 } }],
      models: [{ id: "local", after: { position: [0.65, 0, 1], rotationY: -Math.PI / 2 } }],
    });
    expect(arrangeCharactersFaceToFaceOnHost({ ...host, commitStageFormation: undefined })).toBe(false);
    expect(arrangeCharactersFaceToFaceOnHost({ ...host, sharedCharacters: [{ ...actor, placementHash: "sha256:old" }] })).toBe(false);
    expect(commit).toHaveBeenCalledOnce();
    expect(host.commitSharedCharacterTransform).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("단차 위 인물의 키를 렌더 전에 연속 조절해도 발 위치와 비율을 보존한다", () => {
    const mesh = new Mesh(new BoxGeometry(0.55, 1.6, 0.42));
    mesh.position.set(2, 1.15, -3);
    const transform = vi.fn();
    const selected: BgCustomModelInstance = {
      id: "person", modelId: "stage-vrm-lumi", position: [2, 1.15, -3], rotation: [0, 0, 0], scale: [1, 1, 1],
    };
    const host = {
      primitiveObjectsRef: { current: new Map([[selected.id, mesh]]) },
      selectedCustomModel: selected, updateCustomModelTransform: transform,
    };
    expect(applySelectedCharacterHeightMeters(host, 2)).toBe(true);
    expect(transform).toHaveBeenCalledExactlyOnceWith("person", {
      position: [2, expect.closeTo(1.35), -3], scale: [1.25, 1.25, 1.25],
    }, { snap: false });
    selected.position = [2, 1.35, -3];
    selected.scale = [1.25, 1.25, 1.25];
    expect(applySelectedCharacterHeightMeters(host, 1.8)).toBe(true);
    expect(transform).toHaveBeenLastCalledWith("person", {
      position: [2, expect.closeTo(1.25), -3], scale: [1.125, 1.125, 1.125],
    }, { snap: false });
    expect(applySelectedCharacterHeightMeters({ ...host, frozenCut: true }, 1.6)).toBe(false);
    expect(transform).toHaveBeenCalledTimes(2);
    mesh.geometry.dispose();
  });

  it("현재 보이는 3D 모델의 실제 높이로 배율과 발바닥 위치를 맞춘다", () => {
    const mesh = new Mesh(new BoxGeometry(0.6, 2, 0.4));
    mesh.position.y = 1.5;
    mesh.scale.set(1.2, 1.5, 1.2);
    const transform = vi.fn();
    const selected = { id: "person", modelId: "stage-vrm-lumi", position: [0, 1.5, 0], scale: [1.2, 1.5, 1.2] } as const;
    const host = {
      primitiveObjectsRef: { current: new Map([[selected.id, mesh]]) },
      selectedCustomModel: selected,
      updateCustomModelTransform: transform,
    };
    expect(applySelectedCharacterHeightMeters(host, 1.8)).toBe(true);
    expect(transform).toHaveBeenCalledExactlyOnceWith("person", {
      scale: [0.72, 0.9, 0.72], position: [0, expect.closeTo(0.9), 0],
    }, { snap: false });
    expect(applySelectedCharacterHeightMeters({ ...host, selectedCustomModel: { ...selected, locked: true } }, 1.7)).toBe(false);
    expect(applySelectedCharacterHeightMeters({ ...host, selectedCustomModel: { ...selected, modelId: "prop-desk" } }, 1.7)).toBe(false);
    expect(applySelectedCharacterHeightMeters(host, Number.NaN)).toBe(false);
    expect(transform).toHaveBeenCalledTimes(1);
    mesh.geometry.dispose();
  });
});

describe("3D 모델 다운로드의 파일 신원", () => {
  it("공개 고정명 모델만 해시로 구분하고 기존 서명·내용주소는 유지한다", () => {
    const digest = "a".repeat(64);
    const url = "/assets/3d/desk.glb";
    for (const entry of STUDIO_STAGE_ALL_ACTOR_ENTRIES) {
      const request = new URL(studioBg3dModelRequestUrl(entry.assetUrl, entry.sha256), "https://toonstudio.test");
      const identity = request.searchParams.get("sha256")
        ?? request.pathname.split("/").at(-1)?.replace(/\.(?:glb|vrm)$/iu, "");
      expect(identity).toBe(entry.sha256);
    }
    expect(studioBg3dModelRequestUrl(url, digest)).toBe(`${url}?sha256=${digest}`);
    expect(studioBg3dModelRequestUrl("/vrm/hero.vrm", `sha256:${digest}`)).toBe(`/vrm/hero.vrm?sha256=${digest}`);
    for (const unchanged of [
      "https://cdn.example/model.glb?signed=fixture", `${url}?signed=fixture`, `${url}#preview`,
      `/assets/studio/bundle-v2/models/${digest}.glb`, `/vrm/${digest}.vrm`, "/assets/3d/desk.webp",
    ]) expect(studioBg3dModelRequestUrl(unchanged, digest)).toBe(unchanged);
    expect(() => studioBg3dModelRequestUrl(url, "invalid")).toThrow(TypeError);
    expect(() => studioBg3dModelRequestUrl(url, "A".repeat(64))).toThrow(TypeError);
    expect(() => studioBg3dModelRequestUrl("/assets/3d/../desk.glb", digest)).toThrow(TypeError);
  });

  it("같은 경로의 새 모델은 이전 HTTP 캐시와 분리하고 구형 바이트는 계속 거부한다", async () => {
    const base = catalogEntry("stage-pose-neutral");
    const oldBytes = createMinimalGlbBuffer({ asset: { version: "2.0", generator: "old" } });
    const newBytes = createMinimalGlbBuffer({ asset: { version: "2.0", generator: "new" } });
    const entry = (buffer: ArrayBuffer) => ({
      ...base, byteLength: buffer.byteLength, sha256: createHash("sha256").update(new Uint8Array(buffer)).digest("hex"),
    });
    const previous = entry(oldBytes);
    const current = entry(newBytes);
    const oldRequest = `${base.assetUrl}?sha256=${previous.sha256}`;
    const newRequest = `${base.assetUrl}?sha256=${current.sha256}`;
    const request = vi.fn<typeof fetch>(async input =>
      new Response(String(input) === newRequest ? newBytes.slice(0) : oldBytes.slice(0)));
    await expect(fetchStageActorEntryAsFile(previous, request)).resolves.toHaveProperty("size", oldBytes.byteLength);
    await expect(fetchStageActorEntryAsFile(current, request)).resolves.toHaveProperty("size", newBytes.byteLength);
    expect(request).toHaveBeenNthCalledWith(1, oldRequest);
    expect(request).toHaveBeenNthCalledWith(2, newRequest);
    expect(oldRequest).not.toBe(newRequest);
    await expect(fetchStageActorEntryAsFile(current, async () => new Response(oldBytes.slice(0))))
      .rejects.toThrow(/원본/);
  });
});
