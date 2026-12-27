import { readFileSync } from "node:fs";
import { Box3, Group, Vector3 } from "three";
import { expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dImportedInstances } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { captureStudioStageReplacement, readStudioStageSettingItems } from "./studio-bg3d-selected-model-replacement";
import { commitStudioBg3dModelImport } from "./studio-bg3d-stage-import";
import { loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { fitStudioStageBackdrop } from "./studio-stage-setting-backdrop";
import { studioStageBackdrop } from "./studio-stage-sky";
import { canFitStageSetting, captureStageSettingFit } from "./studio-stage-setting-fit";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES } from "./studio-stage-webtoon-scenes";

type Profile = "mobile" | "desktop";
type Spec = ReturnType<typeof planWebtoonStageScene>[number];

function scene(id: string) {
  const found = WEBTOON_STAGE_SCENES.find(entry => entry.id === id);
  if (!found) throw new Error("검증할 장소를 찾지 못했습니다.");
  return found;
}

async function load({ entry, rotationYRadians, positionOffset, poseId }: Spec, index: number) {
  const { root } = await loadStageMesh(entry.assetUrl);
  const character = entry.kind === "rigged-character";
  const classification = character ? "character" : "prop";
  const cached = {
    root, normalizationScale: 1, record: { id: entry.id, contentHash: `sha256:${entry.sha256}` as const },
    runtimeVariant: studioBg3dModelRuntimeVariant("webgl"), joints: character ? collectStudioBg3dThreeJoints(root) : [],
  };
  const [model] = createStudioBg3dImportedInstances(entry.id, index, [1, 1, 1], cached, undefined, {
    classification, position: positionOffset, heightMeters: entry.defaultHeightMeters ?? entry.furnitureHeightMeters,
    rotationYRadians, poseId,
  });
  model.name = entry.labelKo;
  const group = new Group();
  if (character) {
    createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
    group.position.fromArray(model.position);
    group.rotation.set(...model.rotation);
    group.scale.fromArray(model.scale);
    group.add(root);
    group.updateMatrixWorld(true);
    rememberStageModelFootprint(group, new Box3().setFromObject(root, true), root);
  }
  return { model, cached, entry, group, classification };
}

async function setup(profile: Profile, from = "coffee-break", to = "before-sunrise", jump = 0) {
  const source = scene(from), next = scene(to);
  const previous = await Promise.all(planWebtoonStageScene(source, profile, true).map(load));
  const destination = planWebtoonStageScene(next, profile, false);
  const props = await Promise.all(destination.map(load));
  const actors = previous.filter(item => item.classification === "character");
  if (jump) {
    const { model, group } = actors[0];
    if (!model.pose) throw new Error("배역의 시작 포즈가 없습니다.");
    model.pose = { ...model.pose, soleLift: jump / model.scale[1] };
    model.position[1] += jump;
    group.position.fromArray(model.position);
    group.updateMatrixWorld(true);
  }
  const customModels = previous.map(item => item.model);
  const { position, target, fovDegrees } = source.withCast;
  const camera = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position, target, fovDegrees };
  const document = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, camera };
  const original = { customModels, document, primitives: [] };
  const controller = new AbortController();
  const h = {
    genericModelClassifications: new Map(previous.map(item => [item.model.modelId, item.classification])),
    primitiveObjectsRef: { current: new Map(actors.map(item => [item.model.id, item.group])) },
    attachmentByStorageModelIdRef: { current: new Map(previous.map(item => [item.model.modelId, { hash: item.cached.record.contentHash }])) },
    physicsRuntimeSourceRef: { current: original },
    selectedIdsRef: { current: new Set([actors[0].model.id]) },
    viewportApiRef: { current: { readView: () => camera } },
    readyCloneIds: new Set(customModels.map(model => model.id)),
    beginStageImport: () => ({ signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: false }),
  } satisfies StudioStageSpawnerHostLike;
  const items = readStudioStageSettingItems(h);
  const replacement = captureStudioStageReplacement(h, items[0].instanceId, items);
  if (!replacement) throw new Error("교체할 배경을 선택하지 못했습니다.");
  const models = [{ ...destination[0], replaceInstanceId: items[0].instanceId, replaceSetting: items, fitSetting: next.id }, ...destination.slice(1)];
  const fit = captureStageSettingFit(h, models, replacement);
  if (!fit?.replacement.assertSettingFit) throw new Error("배경 맞춤 계획이 없습니다.");
  const ctx = { modelRootCacheRef: { current: new Map(props.map(item => [studioBg3dModelCacheKey(item.model.modelId, "webgl"), item.cached])) } };
  const shifted = (delta: readonly number[]): BgCustomModelInstance[] => props.map(({ model }) => ({
    ...model, position: new Vector3(...model.position).add(new Vector3().fromArray(delta)).toArray(),
  }));
  return { h, original, ctx, actors, props, models, items, controller, fit, shifted, check: fit.replacement.assertSettingFit };
}

it.each([
  ["desktop", 0], ["mobile", 0], ["mobile", 0.14],
] as const)("%s에서 첫 배역의 점프 높이 %sm를 유지하며 원룸 발판에 맞추고 한 번에 되돌린다", async (profile, jump) => {
  const { original, actors, props, h, models, ctx, fit, shifted, check } = await setup(profile, "coffee-break", "before-sunrise", jump);
  const before = JSON.stringify(original);
  expect(fit.offset[1]).toBeCloseTo(-0.1635, 2);
  const placements = shifted(fit.offset);
  expect(() => check(ctx, shifted([0, 0, 0]))).toThrow("발이나 얼굴");
  if (jump) {
    // 공중에 떠 있는 발의 평균에 배경을 놓거나, 그사이 화면의 배역이 움직였으면 거부한다.
    const [x, y, z] = fit.offset;
    expect(() => check(ctx, shifted([x, y + jump / 2, z]))).toThrow("발이나 얼굴");
    actors[0].group.position.y += 0.04;
    expect(() => check(ctx, placements)).toThrow("발이나 얼굴");
    actors[0].group.position.fromArray(actors[0].model.position);
  }
  expect(() => check(ctx, placements)).not.toThrow();
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(original));
  const commit = vi.fn<StudioBg3dModelImportActionsContext["commitImmediateHistoryTransition"]>(
    (primitives, customModels, document, prior, options) => {
      if (!prior) throw new Error("교체 전 장면이 없습니다.");
      commitStudioBg3dHistoryTransition(refs, {
        before: prior, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
      });
    });
  const kept = { ...original, customModels: actors.map(item => item.model) };
  const result = { ...kept, customModels: [...kept.customModels, ...placements] };
  const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(
    async (_files, _rights, _signal, _mount, plans, camera, request) => {
      expect(camera).toBeUndefined();
      expect(plans?.[0]?.position).toEqual(fit.offset.map((value, i) => value + models[0].positionOffset[i]));
      if (!request?.assertSettingFit || !request.isCurrent(original)) throw new Error("교체 검사가 없습니다.");
      request.assertSettingFit(ctx, placements);
      commitStudioBg3dModelImport({
        commitImmediateHistoryTransition: commit,
        replaceCanonicalDocumentState: vi.fn<StudioBg3dModelImportActionsContext["replaceCanonicalDocumentState"]>(),
        setSelectedIds: vi.fn(), setRefTick: vi.fn(),
      }, kept, placements, camera, original);
      h.physicsRuntimeSourceRef.current = result;
      return true;
    },
  );
  const fetchModel: typeof fetch = async () =>
    new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + models[0].entry.assetUrl, import.meta.url))));
  expect(await importStageActors({ ...h, importMarketplaceModelFiles: importer }, models, fetchModel)).toBe(true);
  expect(JSON.stringify(original)).toBe(before);
  expect(commit).toHaveBeenCalledOnce();
  expect(refs.historyRef.current).toHaveLength(2);
  expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject(original);
  expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toMatchObject(result);
  const restored = reopenStageActors(result.customModels, [...actors, ...props].map(item => item.entry));
  expect(restored.map(item => item.position)).toEqual(result.customModels.map(item => item.position));
});

it.each(["desktop", "mobile"] as const)("%s에서 자동으로 열린 실내 창틀만 제과점 거리로 바꾸고 수동 안개와 투명 출력을 보존한다", async profile => {
  const { fit, h, items, models, original } = await setup(profile, "coffee-break", "bakery");
  const sky = fit.replacement.settingSky;
  if (!sky) throw new Error("교체할 원경이 없습니다.");
  const background = {
    ...original.document.background, ...studioStageBackdrop("sage", "room"), stageScenery: "room" as const,
  };
  const document = { ...original.document, background };
  expect(fitStudioStageBackdrop(document, ...sky)).toEqual({
    ...original.document.background, ...studioStageBackdrop("apricot", "street"), stageScenery: "street",
  });
  const painted = { ...background, fogColor: "#8a8195" };
  expect(fitStudioStageBackdrop({ ...document, background: painted }, ...sky)).toBe(painted);
  expect(fitStudioStageBackdrop({ ...document, output: { ...document.output, transparentBackground: true } }, ...sky)).toBe(background);
  expect(fitStudioStageBackdrop(original.document, ...sky)).toBe(original.document.background);
  const id = items[0].modelId;
  h.attachmentByStorageModelIdRef.current.set(id, { hash: `sha256:${"b".repeat(64)}` });
  const source = captureStudioStageReplacement(h, items[0].instanceId, items);
  if (!source) throw new Error("소품 묶음을 확인할 수 없습니다.");
  const restored = captureStageSettingFit(h, models, source);
  expect(restored).toBeDefined();
  expect(restored?.replacement.settingSky).toBeUndefined();
});

it("제과점 외벽이 카메라를 가리거나 복제본 위치나 원본 해시가 달라지면 새 배경을 반영하지 않는다", async () => {
  const { check, ctx, fit, shifted, props, actors } = await setup("mobile", "coffee-break", "bakery");
  expect(() => check(ctx, shifted([0.024, 0, 1.709]))).toThrow("발이나 얼굴");
  expect(() => check(ctx, shifted(fit.offset))).not.toThrow();
  actors[0].group.position.x += 0.05;
  expect(() => check(ctx, shifted(fit.offset))).toThrow();
  actors[0].group.position.x -= 0.05;
  props[0].cached.record.contentHash = `sha256:${"a".repeat(64)}`;
  expect(() => check(ctx, shifted(fit.offset))).toThrow();
});

it("인물이 떠 버리는 장소와 잠긴 인물, 남은 소품, 연결 원고는 일반 교체만 제공한다", async () => {
  const { actors, h, items, check, ctx, fit, shifted } = await setup("mobile", "before-sunrise", "bakery");
  expect(() => check(ctx, shifted(fit.offset))).toThrow("발이나 얼굴");
  expect(canFitStageSetting(h, items)).toBe(true);
  expect(canFitStageSetting({ ...h, frozenCut: true }, items)).toBe(false);
  expect(canFitStageSetting({ ...h, sharedCharacterCaptureElementIds: ["linked"] }, items)).toBe(false);
  actors[0].model.locked = true;
  expect(canFitStageSetting(h, items)).toBe(false);
  actors[0].model.locked = false;
  h.physicsRuntimeSourceRef.current.customModels.push({ ...actors[0].model, id: "extra" });
  expect(canFitStageSetting(h, items)).toBe(false);
});

it("파일을 받는 도중 구도·포즈·선택이 달라지거나 세션이 닫히면 장면과 이력을 건드리지 않는다", async () => {
  const { actors, h, models, controller, original } = await setup("mobile", "deadline", "last-bus");
  const importer = vi.fn().mockResolvedValue(true);
  for (const change of [
    () => { original.document.camera.fovDegrees += 2; },
    () => { actors[0].model.pose = undefined; },
    () => { h.selectedIdsRef.current = new Set(h.selectedIdsRef.current); },
    () => controller.abort(),
  ]) {
    let changed = false;
    const fetchModel = vi.fn<typeof fetch>(async input => {
      // 두 파일을 함께 요청한 다음 첫 응답이 돌아오기 전에 변경한다.
      await Promise.resolve();
      const url = new URL(String(input), "https://toonstudio.test");
      if (!changed) {
        changed = true;
        change();
      }
      return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + url.pathname, import.meta.url))));
    });
    expect(await importStageActors({ ...h, importMarketplaceModelFiles: importer }, models, fetchModel)).toBe(false);
    expect(fetchModel).toHaveBeenCalledTimes(2);
    expect(importer).not.toHaveBeenCalled();
    expect(h.physicsRuntimeSourceRef.current).toBe(original);
  }
});
