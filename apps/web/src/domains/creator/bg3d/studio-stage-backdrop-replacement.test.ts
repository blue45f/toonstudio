import { Box3, BoxGeometry, Group, Mesh, Vector3, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dImportedInstances } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { withStudioGeneric3dWorkflowMetadata } from "./studio-bg3d-model-runtime-admission";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME } from "./studio-bg3d-scene-document";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { commitStudioBg3dModelImport } from "./studio-bg3d-stage-import";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { importStageActors, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { readStageBackdropReplacement } from "./studio-stage-backdrop-replacement";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";

// 파일 전달만 대체한다. 배치·접지 검사는 실제 배포 메시와 가져오기 명령을 거친다.
vi.mock("./studio-stage-bundled-records", () => ({
  fetchBundledStageFile: async () => new File([], "backdrop.glb", { type: "model/gltf-binary" }),
}));

type Backdrop = typeof STAGE_BACKDROPS[number];
const yaw = 0.63, ratio = 1.13;
const base: [number, number, number] = [1.36, 0.17, -2.1];
const up = new Vector3(0, 1, 0);

function attachment({ asset, entry }: Backdrop) {
  const file = normalizeStudioBg3dGlbAttachment({
    id: "attachment-" + entry.id, name: asset.fileName, source: "local-library",
    hash: asset.sha256, byteSize: asset.byteSize, mime: STUDIO_BG3D_GLB_MIME,
    rights: entry.attribution
      ? { status: "licensed", commercialUse: true, attributionRequired: true, licenseName: entry.rightsLicenseTier, attribution: entry.attribution }
      : { status: "public-domain", commercialUse: true, attributionRequired: false, licenseName: "CC0-1.0" },
  });
  if (!file) throw new Error("배경 첨부를 만들 수 없습니다.");
  return withStudioGeneric3dWorkflowMetadata(file, { classification: "prop", sourceFormat: "glb" });
}

function cache(row: Backdrop, root: Object3D) {
  const record = { id: "saved-" + row.entry.id, contentHash: row.asset.sha256 };
  root.scale.multiplyScalar(0.71);
  return { root, record, normalizationScale: 0.71, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"), joints: [] };
}

function renderModel(model: BgCustomModelInstance, root: Object3D) {
  const group = new Group().add(root);
  group.position.fromArray(model.position);
  group.rotation.set(...model.rotation);
  group.scale.fromArray(model.scale);
  group.updateMatrixWorld(true);
  rememberStageModelFootprint(group, new Box3().setFromObject(root, true), root);
  return group;
}

function setup(source = STAGE_BACKDROPS[0], root: Object3D = new Mesh(new BoxGeometry(...source.asset.bounds))) {
  const cached = cache(source, root);
  const [wall] = createStudioBg3dImportedInstances(cached.record.id, 0, [1, 1, 1], cached, undefined, {
    classification: "prop", position: base, heightMeters: source.asset.bounds[1] * ratio, rotationYRadians: yaw,
  });
  wall.name = "내가 붙인 가게 이름";
  const actor = createBgCustomModelInstance("actor", 1);
  actor.position = new Vector3(0.4, 0, 1.7).applyAxisAngle(up, yaw).add(new Vector3(...base)).toArray();
  actor.rotation = [0, -0.36, 0];
  actor.locked = true;
  actor.pose = { enabled: true, weight: 1, joints: [{ jointKey: "skin-0:joint-12", rotationOffset: [0, 0.6, 0, 0.8] }] };
  const person = renderModel(actor, new Mesh(new BoxGeometry(0.42, 1.8, 0.34).translate(0, 0.9, 0)));
  const group = renderModel(wall, root);
  const camera = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, fovDegrees: 39 };
  const original: StudioBg3dModelImportActionsContext["physicsRuntimeSourceRef"]["current"] = {
    customModels: [wall, actor], primitives: [], document: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, camera },
  };
  const file = attachment(source);
  const controller = new AbortController();
  const host = {
    physicsRuntimeSourceRef: { current: original }, selectedIdsRef: { current: new Set([actor.id]) },
    attachmentByStorageModelIdRef: { current: new Map([[wall.modelId, file]]) },
    storageModelIdByAttachmentIdRef: { current: new Map([[file.id, wall.modelId]]) },
    genericModelClassifications: new Map<string, "character" | "prop">([[actor.modelId, "character"], [wall.modelId, "prop"]]),
    primitiveObjectsRef: { current: new Map([[wall.id, group], [actor.id, person]]) },
    readyCloneIds: new Set([wall.id, actor.id]), sceneRestoreAbortRef: { current: null }, placementTokenSequenceRef: { current: 0 },
    captureInFlightRef: { current: false }, destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() },
    beginStageImport: () => ({ signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: true }),
    importMarketplaceModelFiles: vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(),
  } satisfies StudioStageSpawnerHostLike;
  const target = readStageBackdropReplacement(host);
  if (!target) throw new Error("교체할 배경이 없습니다.");
  const spec = (next: Backdrop): StageSpawnSpec => ({
    entry: next.entry, replaceInstanceId: target.item.instanceId, replaceSetting: [target.item], replaceBackdrop: true,
  });
  return { original, host, file, wall, actor, person, group, controller, spec, target };
}

describe("원고에서 인물 뒤의 배경만 교체하기", () => {
  it.each(STAGE_BACKDROPS.map((source, i) => ({ source, next: STAGE_BACKDROPS[(i + 1) % STAGE_BACKDROPS.length] })))(
    "$source.entry.id의 바닥과 앞면을 유지해 $next.entry.id로 바꾸고 이력 한 건으로 되돌린다",
    async ({ source, next }) => {
      const { original, host, spec, actor, wall, target } = setup(source, (await loadStageMesh(source.entry.assetUrl)).root);
      expect(target.item.name).toBe(wall.name);
      expect(target.entry).toBe(source.entry);
      const before = JSON.stringify(original);
      const cached = cache(next, (await loadStageMesh(next.entry.assetUrl)).root);
      const ctx = { modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(cached.record.id, "webgl"), cached]]) } };
      const refs: StudioBg3dHistoryCommandRefs = {
        historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
      };
      resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(original));
      const commit = vi.fn<StudioBg3dModelImportActionsContext["commitImmediateHistoryTransition"]>(
        (primitives, customModels, document, prior, options) => {
          if (!prior) throw new Error("교체 직전 장면이 없습니다.");
          expect(options?.commandId).toBe("studio.bg3d.model.replace-background");
          const after = { primitives: [...primitives], customModels: [...customModels], document };
          commitStudioBg3dHistoryTransition(refs, { before: prior, after: createStudioBg3dHistorySnapshot(after), commandId: options?.commandId });
          host.physicsRuntimeSourceRef.current = after;
        });
      host.importMarketplaceModelFiles.mockImplementation(async (_files, rights, _signal, mount, plans, camera, request) => {
        if (!request?.assertSettingFit || !plans?.[0]?.position) throw new Error("배경 교체 계획이 없습니다.");
        expect(camera).toBeUndefined();
        expect(rights?.licenseName).toBe(next.entry.rightsLicenseTier);
        expect(rights?.attribution).toBe(next.entry.attribution);
        expect(plans).toHaveLength(1);
        expect(plans[0].rotationYRadians).toBeCloseTo(yaw, 6);
        expect(plans[0].heightMeters).toBeCloseTo(next.asset.bounds[1] * ratio, 4);
        const delta = new Vector3(...plans[0].position).sub(new Vector3(...base)).applyAxisAngle(up, -yaw);
        expect(delta.x).toBeCloseTo(0, 4);
        expect(delta.y).toBeCloseTo(0, 4);
        expect(delta.z).toBeCloseTo((source.asset.bounds[2] - next.asset.bounds[2]) * ratio / 2, 3);
        const kept = stageImportScene(host, request, plans);
        expect(kept.customModels).toEqual([actor]);
        const placed = createStudioBg3dImportedInstances(cached.record.id, 1, [1, 1, 1], cached, mount, plans[0]);
        request.assertSettingFit(ctx, placed);
        commitStudioBg3dModelImport({
          commitImmediateHistoryTransition: commit,
          replaceCanonicalDocumentState: vi.fn<StudioBg3dModelImportActionsContext["replaceCanonicalDocumentState"]>(),
          setSelectedIds: vi.fn(), setRefTick: vi.fn(),
        }, kept, placed, camera, original);
        return true;
      });
      expect(await importStageActors(host, [spec(next)])).toBe(true);
      const result = host.physicsRuntimeSourceRef.current;
      expect(result.customModels[0]).toBe(actor);
      expect(result.customModels[1].modelId).toBe(cached.record.id);
      expect(result.document.camera).toBe(original.document.camera);
      expect(result.document.background).toBe(original.document.background);
      expect(JSON.stringify(original)).toBe(before);
      expect(commit).toHaveBeenCalledOnce();
      expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject(original);
      expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toMatchObject(result);
    },
  );

  it("이름이 같아도 원본이 다르거나 숨김·편집·연결·비균일 배율이 적용된 물체는 제안하지 않는다", () => {
    const { host, file, wall, group, original } = setup();
    const read = () => readStageBackdropReplacement(host);
    wall.name = STAGE_BACKDROPS[0].entry.labelKo;
    expect(readStageBackdropReplacement({ ...host, modelLibrary: [{ id: wall.modelId, contentHash: STAGE_BACKDROPS[1].asset.sha256 }] })).toBeUndefined();
    host.attachmentByStorageModelIdRef.current.delete(wall.modelId);
    expect(read()).toBeUndefined();
    host.attachmentByStorageModelIdRef.current.set(wall.modelId, { ...file, byteSize: file.byteSize + 1 });
    expect(read()).toBeUndefined();
    host.attachmentByStorageModelIdRef.current.set(wall.modelId, file);
    expect(read()?.item.instanceId).toBe(wall.id);
    expect(readStageBackdropReplacement({ ...host, effectivelyVisibleLayerIds: new Set() })).toBeUndefined();
    for (const change of [{ locked: true }, { visible: false }, { parentId: "parent" }, { linkedSourceId: "linked" }, { tags: ["간판"] }]) {
      original.customModels[0] = { ...wall, ...change };
      expect(read()).toBeUndefined();
    }
    original.customModels[0] = wall;
    wall.scale[0] *= 1.3;
    group.scale.fromArray(wall.scale);
    expect(read()).toBeUndefined();
  });

  it("숨긴 복제본도 세며 등록 배경이 여럿이면 선택한 한 개만 대상으로 삼는다", async () => {
    const { host, wall, original, spec } = setup();
    const copy = { ...wall, id: "copy", visible: false };
    original.customModels.push(copy);
    expect(readStageBackdropReplacement(host)).toBeUndefined();
    host.selectedIdsRef.current = new Set([wall.id]);
    expect(readStageBackdropReplacement(host)?.item.instanceId).toBe(wall.id);
    expect(readStageBackdropReplacement(host)?.alternatives).toEqual(STAGE_BACKDROPS.slice(1));
    copy.modelId = "other";
    host.attachmentByStorageModelIdRef.current.set(copy.modelId, attachment(STAGE_BACKDROPS[1]));
    expect(readStageBackdropReplacement(host)?.alternatives).toEqual(STAGE_BACKDROPS.slice(2));
    copy.visible = true;
    expect(readStageBackdropReplacement(host)?.alternatives).toEqual(STAGE_BACKDROPS.slice(2));
    copy.visible = false;
    expect(await importStageActors(host, [spec(STAGE_BACKDROPS[1])])).toBe(false);
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("명시한 대상이 없거나 같은 배경, 카탈로그를 흉내 낸 항목, 추가 배치와 섞인 요청은 거절한다", async () => {
    const { host, spec } = setup();
    const next = spec(STAGE_BACKDROPS[1]);
    const begin = vi.spyOn(host, "beginStageImport");
    expect(await importStageActors(host, [spec(STAGE_BACKDROPS[0])])).toBe(false);
    expect(await importStageActors(host, [{ entry: next.entry, replaceBackdrop: true }])).toBe(false);
    expect(await importStageActors(host, [{ ...next, entry: { ...next.entry, assetUrl: "/upload.glb" } }])).toBe(false);
    expect(await importStageActors(host, [next, { entry: STAGE_BACKDROPS[2].entry }])).toBe(false);
    expect(await importStageActors(host, [next], undefined, () => true)).toBe(false);
    expect(begin).not.toHaveBeenCalled();
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it.each(["선택", "잠금", "다운로드 취소", "새 배치", "출처", "장면 복원", "이동", "렌더 위치", "새 배경"])(
    "파일을 받는 동안 %s 변경 시 기존 배치를 유지한다", async action => {
      const { host, wall, spec, original, controller, group } = setup();
      const request = importStageActors(host, [spec(STAGE_BACKDROPS[1])]);
      if (action === "선택") host.selectedIdsRef.current = new Set([wall.id]);
      if (action === "잠금") wall.locked = true;
      if (action === "다운로드 취소") controller.abort();
      if (action === "새 배치") host.placementTokenSequenceRef.current += 1;
      if (action === "출처") host.attachmentByStorageModelIdRef.current.set(wall.modelId, attachment(STAGE_BACKDROPS[2]));
      if (action === "장면 복원") host.physicsRuntimeSourceRef.current = { ...original };
      if (action === "이동") wall.position[2] += 0.1;
      if (action === "렌더 위치") group.position.x += 0.03;
      if (action === "새 배경") original.customModels.push({ ...wall, id: "second" });
      expect(await request).toBe(false);
      expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
    },
  );

  it("확정 직전에 캐시 불일치, 다른 위치의 파일, 인물과 겹침 또는 뒤늦은 잠금이 생기면 거부한다", async () => {
    const { host, actor, person, original, wall, spec } = setup();
    const next = STAGE_BACKDROPS[1];
    const cached = cache(next, new Mesh(new BoxGeometry(...next.asset.bounds)));
    const ctx = { modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(cached.record.id, "webgl"), cached]]) } };
    host.importMarketplaceModelFiles.mockImplementation(async (_files, _rights, _signal, mount, plans, _camera, request) => {
      if (!plans || !request?.assertSettingFit) throw new Error("교체 대상이 없습니다.");
      const check = request.assertSettingFit;
      const placed = createStudioBg3dImportedInstances(cached.record.id, 1, [1, 1, 1], cached, mount, plans[0]);
      expect(() => check(ctx, placed)).not.toThrow();
      cached.record.contentHash = STAGE_BACKDROPS[0].asset.sha256;
      expect(() => check(ctx, placed)).toThrow(/기존 배경/);
      cached.record.contentHash = next.asset.sha256;
      placed[0].position[0] += 0.2;
      expect(() => check(ctx, placed)).toThrow(/기존 배경/);
      placed[0].position[0] -= 0.2;
      actor.position = [...base];
      person.position.fromArray(actor.position);
      expect(() => check(ctx, placed)).toThrow(/기존 배경/);
      wall.locked = true;
      expect(() => stageImportScene(host, request, plans)).toThrow();
      return false;
    });
    expect(await importStageActors(host, [spec(next)])).toBe(false);
    expect(host.importMarketplaceModelFiles).toHaveBeenCalledOnce();
    expect(host.physicsRuntimeSourceRef.current).toBe(original);
  });
});
