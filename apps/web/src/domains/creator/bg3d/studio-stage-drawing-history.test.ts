import { createHash } from "node:crypto";
import { Euler, MeshBasicMaterial, SphereGeometry, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { solveStudioMannequinDuoPlacement } from "../scene-3d/studio-mannequin-duo-composition";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "../scene-3d/studio-mannequin-model";
import { findStudioMannequinPosePreset } from "../scene-3d/studio-mannequin-poses";
import { createStudioMannequinSceneFigure } from "../scene-3d/studio-mannequin-scene-figure";
import {
  createStudioMannequinMaterialPalette, createStudioMannequinToonGradientTexture, disposeStudioMannequinMaterialPalette,
} from "../scene-3d/studio-mannequin-scene-materials";
import { captureDrawingPair, readDrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import { buildMannequinStageModel } from "../scene-3d/studio-mannequin-stage-model";
import { highFiveHands } from "../scene-3d/use-studio-mannequin-hand-pose";
import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { withStudioGeneric3dWorkflowMetadata } from "./studio-bg3d-model-runtime-admission";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import * as contact from "./studio-stage-drawing-contact";
import { planStageRecast } from "./studio-stage-recast";
import { loadStageDrawing } from "./studio-stage-recast.test-fixture";

type Model = BgCustomModelInstance;
type Scene = StudioBg3dHistorySnapshot;

function cacheModel(root: Object3D, id: string, contentHash: `sha256:${string}`, byteSize: number) {
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const file = normalizeStudioBg3dGlbAttachment({
    id: "attachment-" + id, name: id + ".glb", source: "local-library",
    hash: contentHash, byteSize, mime: STUDIO_BG3D_GLB_MIME,
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!file) throw new Error("인물의 첨부를 만들지 못했습니다.");
  const attachment = withStudioGeneric3dWorkflowMetadata(file, { classification: "character", sourceFormat: "glb" });
  const cached = { root, record: { id, contentHash, byteSize }, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgl") };
  return { cached, attachment, model: createBgCustomModelInstance(id, 0) };
}

async function cast(name: "sian" | "seoyun", profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(name, profile);
  return cacheModel(root, entry.id, `sha256:${entry.sha256}`, entry.byteLength);
}

// 포즈 편집기에서 실제로 맞댄 손을 두 GLB에 따로 저장한다. 두 인형은 한꺼번에 같은 만큼 돌려서 옮긴다.
async function drawings() {
  const preset = findStudioMannequinPosePreset("couple-high-five");
  if (!preset) throw new Error("하이파이브 자세가 없습니다.");
  const pair = solveStudioMannequinDuoPlacement({ presetId: preset.id, leadPose: preset.pose });
  const gradient = createStudioMannequinToonGradientTexture();
  const palette = createStudioMannequinMaterialPalette("wood", gradient);
  const material = new MeshBasicMaterial(), handleGeometry = new SphereGeometry();
  const figures = (["lead", "partner"] as const).map(id => {
    const figure = createStudioMannequinSceneFigure({
      id, initialEcorcheState: highFiveHands(pair, id),
      spec: buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS),
      pose: id === "lead" ? pair.leadPose : pair.partnerPose,
      materials: { palette: () => palette, selected: material, handle: material, handleGeometry, outline: material, outlineVisible: () => false },
    });
    if (id === "partner") figure.setPlacement(pair.partnerOffset, pair.partnerYawRad);
    figure.root.updateMatrixWorld(true);
    return figure;
  });
  try {
    const captured = captureDrawingPair(figures);
    const meshes = await Promise.all(figures.map((figure, index) =>
      buildMannequinStageModel(figure.bodyMeshes(), palette, captured[index])));
    const floor = Math.min(...meshes.map(mesh => mesh.min[1]));
    return await Promise.all(meshes.map(async ({ bytes, min, max }, index) => {
      const { scene } = await new GLTFLoader().parseAsync(bytes, "");
      const hash = `sha256:${createHash("sha256").update(new Uint8Array(bytes)).digest("hex")}` as const;
      const drawing = cacheModel(scene, "drawing-" + index, hash, bytes.byteLength);
      if (!readDrawingFigure(scene)?.palm) throw new Error("접촉한 두 손을 불러올 수 없습니다.");
      const center = new Vector3((min[0] + max[0]) / 2, min[1] - floor, (min[2] + max[2]) / 2);
      const { model, cached } = drawing;
      model.rotation = [0, 0.56, 0];
      model.position = center.applyEuler(new Euler(...model.rotation)).add(new Vector3(2, 0.12, -1)).toArray();
      model.scale = new Vector3().setScalar(1 / cached.normalizationScale).toArray();
      return drawing;
    }));
  } finally {
    for (const figure of figures) figure.dispose();
    disposeStudioMannequinMaterialPalette(palette);
    for (const asset of [material, handleGeometry, gradient]) asset.dispose();
  }
}

let pair: Awaited<ReturnType<typeof drawings>>;
let actors: Awaited<ReturnType<typeof cast>>[];
beforeAll(async () => {
  pair = await drawings();
  actors = await Promise.all([cast("sian", "desktop"), cast("seoyun", "mobile")]);
});
afterEach(() => { vi.restoreAllMocks(); });

function editor({ separate = false, reverse = false, sameActor = false, sources = pair } = {}) {
  const [a, b] = reverse ? [...sources].reverse() : sources;
  const targets = sameActor ? [actors[0], actors[0]] : actors;
  const records = [...sources, ...actors];
  const attachments = new Map(records.map(item => [item.cached.record.id, item.attachment]));
  const storageIds = new Map(records.map(item => [item.attachment.id, item.cached.record.id]));
  const cache = new Map(records.map(item => [studioBg3dModelCacheKey(item.cached.record.id, "webgl"), item.cached]));
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const live: { current: Scene } = { current: { primitives: [], customModels: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } };
  const ctx = {
    ...refs, physicsRuntimeSourceRef: live, modelRootCacheRef: { current: cache }, canRecastStageFamily: vi.fn(() => true),
  };
  function commit(after: Scene, commandId: string) {
    commitStudioBg3dHistoryTransition(refs, {
      before: live.current, after: createStudioBg3dHistorySnapshot(after), commandId, source: "menu",
    });
    live.current = after;
  }
  function step(action: "undo" | "redo") {
    const change = stepStudioBg3dCommandHistory(refs, action);
    if (!change) throw new Error(action);
    live.current = change.state;
  }
  resetStudioBg3dCommandHistory(refs, live.current);
  if (separate) commit({ ...live.current, customModels: [a.model] }, "studio.bg3d.model.import");
  commit({ ...live.current, customModels: [b.model, a.model] }, "studio.bg3d.model.import");
  function plan(index: 0 | 1) {
    const source = index === 0 ? a : b;
    const drawing = readDrawingFigure(source.cached.root);
    if (!drawing) throw new Error("원본 인형이 없습니다.");
    const target = targets[index];
    const item = { instanceId: source.model.id, modelId: source.model.modelId };
    const result = planStageRecast(ctx, {
      ...item, targets: [item], isCurrent: () => true,
      cast: { drawing, sourceHash: source.attachment.hash, targetHash: target.attachment.hash },
    }, [target.model], attachments, storageIds);
    if (!result) throw new Error("인형 교체 실패");
    return { ...live.current, customModels: result.customModels, document: result.document };
  }
  function first(commandId = "studio.bg3d.model.recast") {
    commit(plan(0), commandId);
    return live.current;
  }
  return { first, second: () => plan(1), commit, step, live, ctx, refs, cache, storageIds, a, b };
}

// 손 표면의 수치 계산과 분리해 호출 순서와 양쪽 결과를 검증한다.
function traceContact() {
  return vi.spyOn(contact, "matchDrawingPalms").mockImplementation((first, second) => {
    const update = ({ model }: contact.DrawingContactActor, weight: number) => {
      if (!model.pose) throw new Error("배역의 자세가 없습니다.");
      return { ...model, pose: { ...model.pose, weight } };
    };
    return [update(first, 0.71), update(second, 0.86)] as const;
  });
}

it.each([{ reverse: false, sameActor: false }, { reverse: true, sameActor: true }])(
  "두 번째에만 두 손을 맞추고 한 번에 되돌린다 · 역순 $reverse · 같은 배역 $sameActor", options => {
    const match = traceContact();
    const { first, second, commit, step, live, a, b } = editor(options);
    const prior = first();
    expect(match).not.toHaveBeenCalled();
    const result = second();
    expect(match).toHaveBeenCalledOnce();
    const [previous, current] = match.mock.calls[0];
    expect([previous.model.id, current.model.id]).toEqual([a.model.id, b.model.id]);
    expect(previous.point.distanceTo(current.point)).toBeLessThan(1e-6);
    expect(previous.normal.dot(current.normal)).toBeCloseTo(-1, 6);
    expect(previous.side).not.toBe(current.side);
    expect(previous.root === current.root).toBe(options.sameActor);
    expect(result.customModels.map(model => model.pose?.weight)).toEqual([0.86, 0.71]);
    expect(prior.customModels.map(model => model.pose?.weight)).toEqual([undefined, 1]);
    for (const model of result.customModels) {
      const node = result.document.nodes.find(node => node.id === model.id);
      expect(node?.kind === "model" && node.pose).toEqual(model.pose);
    }
    commit(result, "studio.bg3d.model.recast");
    step("undo");
    expect(live.current).toEqual(prior);
    step("redo");
    expect(live.current).toEqual(result);
  },
);

it("이력이 기록되기 전 바꾼 관절과 두 자리의 이동, 잠금, 숨김, 손 소품을 덮어쓰지 않는다", () => {
  const match = traceContact();
  const { first, second, live, ctx } = editor();
  const prior = first();
  const [source, cast] = prior.customModels;
  const pose = cast.pose;
  if (!pose) throw new Error("첫 배역이 없습니다.");
  const movedJoint = pose.joints.map((joint, index) =>
    index ? joint : { ...joint, rotationOffset: [0.6, 0, 0, 0.8] as const });
  const changed: Model[] = [
    { ...cast, pose: { ...pose, joints: movedJoint } },
    { ...cast, pose: { ...pose, weight: 0.9 } },
    { ...cast, position: [1, 2, 3] }, { ...cast, rotation: [0, 0, 0] }, { ...cast, scale: [1.3, 1.3, 1.3] },
    { ...cast, locked: true }, { ...cast, visible: false },
  ];
  const prop = {
    ...createBgCustomModelInstance(cast.modelId, 0), parentId: cast.id,
    handGrip: { side: "right" as const, before: pose.joints.slice(0, 1) },
  };
  const cases: Model[][] = [
    ...changed.map(model => [source, model]),
    [{ ...source, position: [1, 2, 3] }, cast],
    [source, cast, prop],
  ];
  for (const models of cases) {
    live.current = { ...prior, customModels: models };
    const result = second();
    expect(result.customModels[1]).toBe(models[1]);
    expect(result.customModels[0].pose?.enabled).toBe(true);
  }
  live.current = prior;
  ctx.canRecastStageFamily.mockReturnValue(false);
  expect(second().customModels[1]).toBe(cast);
  expect(match).not.toHaveBeenCalled();
});

it("편집했다가 같은 값으로 다시 맞춘 이력과 실행 취소로 비활성화된 편집을 구분한다", () => {
  const match = traceContact();
  const { first, second, live, commit, step } = editor();
  const prior = first();
  const [source, cast] = prior.customModels;
  const edited: Scene = { ...prior, customModels: [source, { ...cast, rotation: [0, 0.8, 0] }] };
  commit(edited, "studio.bg3d.model.rotate");
  commit(prior, "studio.bg3d.model.rotate");
  expect(second().customModels[1]).toBe(cast);
  expect(match).not.toHaveBeenCalled();
  step("undo");
  step("undo");
  expect(live.current).toEqual(prior);
  second();
  expect(match).toHaveBeenCalledOnce();
  const document = { ...prior.document, camera: { ...prior.document.camera, fovDegrees: 51 } };
  commit({ ...prior, document }, "studio.bg3d.camera");
  expect(second().document.camera).toEqual(document.camera);
  expect(match).toHaveBeenCalledTimes(2);
});

it("같은 인형을 따로 추가했거나 첫 교체 명령을 확인할 수 없으면 각자 입힌다", () => {
  const match = traceContact();
  const separate = editor({ separate: true });
  separate.first();
  expect(separate.second().customModels[1]).toBe(separate.live.current.customModels[1]);

  const unrelated = editor();
  unrelated.first("studio.bg3d.model.import");
  expect(unrelated.second().customModels[1]).toBe(unrelated.live.current.customModels[1]);

  const restored = editor();
  const prior = restored.first();
  resetStudioBg3dCommandHistory(restored.refs, prior);
  expect(restored.second().customModels[1]).toBe(prior.customModels[1]);

  const stale = editor();
  stale.first();
  const states = stale.refs.historyRef.current;
  states[2] = { ...states[2], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  expect(stale.second().customModels[1]).toBe(stale.live.current.customModels[1]);

  const missing = editor();
  missing.first();
  missing.refs.historyCommandTimelineRef.current = null;
  expect(missing.second().customModels[1]).toBe(missing.live.current.customModels[1]);
  expect(match).not.toHaveBeenCalled();
});

it("상대 인형의 임시 첨부나 이전 캐시가 사라졌을 때는 선택한 인형의 교체만 진행한다", () => {
  const match = traceContact();
  const session = editor();
  session.first();
  session.storageIds.delete(session.a.attachment.id);
  expect(session.second().customModels[1]).toBe(session.live.current.customModels[1]);
  const lost = editor();
  lost.first();
  lost.cache.delete(studioBg3dModelCacheKey(lost.a.model.modelId, "webgl"));
  expect(lost.second().customModels[1]).toBe(lost.live.current.customModels[1]);
  expect(match).not.toHaveBeenCalled();
});

it("접촉을 계산할 수 없을 때도 두 번째 배역은 원래 관절로 입힌다", () => {
  const match = traceContact().mockReturnValueOnce(null).mockImplementationOnce(() => { throw new Error("깨진 스킨"); });
  const { first, second } = editor();
  const prior = first();
  for (let i = 0; i < 2; i++) {
    const result = second();
    expect(result.customModels[1]).toBe(prior.customModels[1]);
    expect(result.customModels[0].pose?.weight).toBe(1);
  }
  expect(match).toHaveBeenCalledTimes(2);
});

it("함께 가져왔어도 한쪽에만 손바닥 접점이 있으면 양쪽 모두 단독 교체로 남긴다", async () => {
  const match = traceContact();
  const { cached } = await loadStageDrawing("partner", "calm");
  const { id, contentHash, byteSize } = cached.record;
  cached.root.scale.setScalar(1);
  cached.root.updateMatrixWorld(true);
  const solo = cacheModel(cached.root, id, contentHash, byteSize);
  for (const reverse of [true, false]) {
    const { first, second } = editor({ sources: [pair[0], solo], reverse });
    const prior = first();
    expect(second().customModels[1]).toBe(prior.customModels[1]);
  }
  expect(match).not.toHaveBeenCalled();
});
