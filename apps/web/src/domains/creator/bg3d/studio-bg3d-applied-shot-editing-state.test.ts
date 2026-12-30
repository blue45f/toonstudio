// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dCutCopy } from "../workspace/shared-3d-insert-contract";
import { appendStageDialogueSequence, type StageDialogueSequence } from "./studio-stage-dialogue-sequence";
import { attachStudioBg3dEditorShotHost } from "./studio-bg3d-editor-shot-host";
import type { StudioBg3dShotBatchExportRunContext } from "./studio-bg3d-shot-batch-export-run";
import { applyStudioBg3dAtmosphere } from "./studio-bg3d-atmosphere-command";
import { createDefaultStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dCameraSettings, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dCaptureBackgroundSnapshot } from "./studio-bg3d-capture-background";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import type { StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { actingFixture } from "./studio-stage-framing-acting.test-fixture";

function copyDestination(previewAspectRatio: number | null): StudioBg3dCutCopy {
  const page = { id: "page", canvasW: 720, canvasH: 1280, bg: "#fff", bgGrad: null, groups: [], elements: [] };
  return { source: { page, bundleId: "backdrop" }, frameId: null, previewAspectRatio };
}

function fixture() {
  const primitives: BgPrimitive[] = [{ id: "hidden-box", kind: "box", position: [0, 0, 0], rotation: [0, 0, 0],
    scale: [1, 1, 1], color: "#ffffff", visible: false }];
  const customModels: BgCustomModelInstance[] = [];
  const document = adaptStudioBg3dRuntimeToDocument({ primitives, customModels,
    baseDocument: createDefaultStudioBg3dSceneDocument(), attachmentByStorageModelId: new Map() }).document;
  const applyView = vi.fn(() => false);
  const pending = { current: { ...document.camera, fovDegrees: 21 } as StudioBg3dCameraSettings | null };
  const commitHistory = vi.fn((_primitives: readonly BgPrimitive[], _models: readonly BgCustomModelInstance[],
    _document: StudioBg3dSceneDocument, _before: StudioBg3dHistorySnapshot,
    _options?: { readonly preserveBeforeCamera?: boolean }) => {});
  const setters = {
    setPrimitives: vi.fn(), setCustomModels: vi.fn(), setSceneBaseDocument: vi.fn(), setLineArtPreview: vi.fn(),
    setViewportHinted: vi.fn(), setSelectedIds: vi.fn<(value: (current: ReadonlySet<string>) => ReadonlySet<string>) => void>(), setError: vi.fn(),
  };
  const host: Record<string, unknown> = {
    primitives, customModels, sceneBaseDocument: document, ...setters,
    commitImmediateHistoryTransition: commitHistory,
    viewportApiRef: { current: { applyView, readView: () => document.camera } },
    pendingInitialCameraRef: pending,
  };
  const bind = () => attachStudioBg3dEditorShotHost(host as unknown as StudioBg3dEditorHostBag);
  bind();
  const callback = host.commitAppliedShot;
  if (typeof callback !== "function") throw new Error("실제 컷 적용 callback이 연결되지 않았습니다.");
  const apply = (after: StudioBg3dSceneDocument, preserveEditingState?: boolean) => {
    const result: unknown = Reflect.apply(callback, host, [document, after,
      preserveEditingState === undefined ? undefined : { preserveEditingState }]);
    return result;
  };
  return { document, primitives, customModels, pending, applyView, commitHistory, setters, apply, host, bind };
}

it("실제 두 배역의 연기와 카메라를 한 번에 되돌릴 수 있고 준비 중인 배역은 건드리지 않는다", async () => {
  const f = fixture();
  const cast = actingFixture(f.document, f.primitives);
  const actors = await Promise.all([loadStageActor("seoyun", "mobile"), loadStageActor("kyohan-ink", "desktop")]);
  const cache = new Map(actors.map(({ root }, i) => {
    const id = cast.saved[i].modelId;
    const file = cast.attachments.get(id);
    if (!file) throw new Error("배역 첨부를 찾지 못했어요.");
    prepareStageFaceOffsets(root, file.hash);
    return [studioBg3dModelCacheKey(id, "webgl"), {
      root, joints: collectStudioBg3dThreeJoints(root), runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
      record: { id, contentHash: file.hash, byteSize: file.byteSize },
    }] as const;
  }));
  const ready = new Set(cast.current.map(actor => actor.id));
  const replace = vi.fn();
  const bind = (customModels: BgCustomModelInstance[], document: StudioBg3dSceneDocument) => {
    Object.assign(f.host, {
      open: true, modelRenderer: {}, customModels, sceneBaseDocument: document, canonicalRevision: 4,
      physicsRuntimeSourceRef: { current: { revision: 4, primitives: f.primitives, customModels, document } },
      captureInFlightRef: { current: false }, physicsPhaseRef: { current: "idle" },
      cameraLensGestureBeforeViewRef: { current: null }, cameraLensGestureLatestViewRef: { current: null },
      cameraLensGestureTimerRef: { current: null }, attachmentByStorageModelIdRef: { current: cast.attachments },
      effectivelyVisibleLayerIds: new Set(ready), readyCloneIds: ready, failedCloneIds: new Set(),
      modelRootCacheRef: { current: cache }, replaceCanonicalDocumentState: replace,
    });
    f.bind();
  };
  bind(cast.saved, cast.documentFor(cast.saved));
  const save = f.host.saveActingFraming;
  if (typeof save !== "function") throw new Error("표정과 시선을 저장할 명령이 없어요.");
  expect(Reflect.apply(save, f.host, [cast.keys])).toBe(true);
  const stored = f.commitHistory.mock.calls[0][2];
  const shot = stored.shots?.[0];
  expect(shot?.acting).toEqual(cast.acting);
  const editing = cast.documentFor(cast.current, stored);
  Object.assign(f.host, { viewportApiRef: { current: { applyView: f.applyView, readView: () => ({ ...editing.camera, fovDegrees: 21 }) } } });
  bind(cast.current, editing);
  const recall = f.host.recallActingFraming;
  if (typeof recall !== "function") throw new Error("표정과 시선을 불러올 명령이 없어요.");
  ready.delete("second");
  expect(Reflect.apply(recall, f.host, [shot?.id])).toBe(false);
  expect(replace).not.toHaveBeenCalled();
  expect(f.applyView).not.toHaveBeenCalled();
  ready.add("second");
  expect(Reflect.apply(recall, f.host, [shot?.id])).toBe(true);
  expect(f.commitHistory).toHaveBeenCalledTimes(2);
  const [, models, after, before, options] = f.commitHistory.mock.calls[1];
  expect(before.customModels).toEqual(cast.current);
  expect(before.document.camera.fovDegrees).toBe(21);
  expect(options?.preserveBeforeCamera).toBe(true);
  expect(after.camera).toMatchObject(stored.camera);
  expect(models[0].morph).toEqual(cast.saved[0].morph);
  expect(models[1].morph).toBeUndefined();
  expect(models[2]).toBe(cast.current[2]);
  expect(replace).toHaveBeenCalledExactlyOnceWith({ customModels: models, document: after });
  expect(f.setters.setSelectedIds).not.toHaveBeenCalled();
});

describe("저장한 구도의 카메라와 삽입 비율", () => {
  function setup() {
    const f = fixture();
    const document = { ...f.document, output: { ...f.document.output, exportAspectRatio: 16 / 9 } };
    const host = Object.assign(f.host, {
      sceneBaseDocument: document, captureInFlightRef: { current: false }, physicsPhaseRef: { current: "idle" },
      cameraLensGestureBeforeViewRef: { current: null }, cameraLensGestureLatestViewRef: { current: null },
      cameraLensGestureTimerRef: { current: null },
    });
    attachStudioBg3dEditorShotHost(host as unknown as StudioBg3dEditorHostBag);
    const update = f.host.updateCameraLens;
    if (typeof update !== "function") throw new Error("저장한 구도를 적용할 명령이 없습니다.");
    const recall = (fovDegrees: number, aspect?: number | null) =>
      Reflect.apply(update, host, [() => ({ fovDegrees }), aspect]) as unknown;
    return { ...f, document, recall };
  }

  it.each([["가로에서 세로", 32, 9 / 16], ["비율만 변경", undefined, 1], ["자동으로 복귀", undefined, null]] as const)(
    "%s 변경 전후를 한 번에 기록한다", (_label, fov, ratio) => {
      const { document, recall, commitHistory, setters } = setup();
      const lens = fov ?? document.camera.fovDegrees;
      expect(recall(lens, ratio)).toBe(true);
      expect(commitHistory).toHaveBeenCalledOnce();
      const [, , after, before, options] = commitHistory.mock.calls[0];
      expect(before.document.output.exportAspectRatio).toBe(16 / 9);
      expect(before.document.camera).toEqual(document.camera);
      expect(after.camera.fovDegrees).toBe(lens);
      expect(after.output.exportAspectRatio ?? null).toBe(ratio);
      expect(after.output.line).toEqual(document.output.line);
      expect(after.output.tone).toEqual(document.output.tone);
      expect(options?.preserveBeforeCamera).toBe(true);
      expect(setters.setSceneBaseDocument).toHaveBeenCalledExactlyOnceWith(after);
      expect(setters.setLineArtPreview).not.toHaveBeenCalled();
    },
  );

  it.each([9 / 16, null])("복사 도중 불러온 비율 %s을 원본에 기록하지 않는다", ratio => {
    const { host, recall, document, commitHistory } = setup();
    const cutCopy = copyDestination(1);
    const setCutCopy = vi.fn();
    Object.assign(host, { cutCopy, setCutCopy });
    expect(recall(25, Number.NaN)).toBe(false);
    expect(setCutCopy).not.toHaveBeenCalled();
    expect(recall(25, ratio)).toBe(true);
    expect(setCutCopy).toHaveBeenCalledExactlyOnceWith({ ...cutCopy, previewAspectRatio: ratio });
    const [, , after, before] = commitHistory.mock.calls[0];
    expect(after.camera.fovDegrees).toBe(25);
    expect(before.document.output).toEqual(document.output);
    expect(after.output).toEqual(document.output);
  });

  it("비율 미지정은 현재 삽입 비율을 유지하며 손상된 비율은 카메라까지 거절한다", () => {
    const { document, recall, commitHistory, setters } = setup();
    expect(recall(18, Number.NaN)).toBe(false);
    expect(setters.setSceneBaseDocument).not.toHaveBeenCalled();
    expect(recall(document.camera.fovDegrees)).toBe(true);
    expect(commitHistory).not.toHaveBeenCalled();
    expect(setters.setSceneBaseDocument.mock.calls[0]?.[0]?.output.exportAspectRatio).toBe(16 / 9);
  });
});

describe("세 구도가 하나인 대화 컷", () => {
  function setup(originalRatio?: number) {
    const f = fixture();
    const document = {
      ...f.document, output: { ...f.document.output, exportAspectRatio: originalRatio },
      shots: [{ id: "prior", name: "기존 구도", camera: f.document.camera }], activeShotId: "prior",
    };
    const host = Object.assign(f.host, {
      sceneBaseDocument: document, captureInFlightRef: { current: false }, cameraLensGestureBeforeViewRef: { current: null },
      physicsPhaseRef: { current: "idle" }, attachmentByStorageModelIdRef: { current: new Map() },
    });
    attachStudioBg3dEditorShotHost(host as unknown as StudioBg3dEditorHostBag);
    const save = f.host.saveDialogueSequence;
    if (typeof save !== "function") throw new Error("대화 3컷 저장이 연결되지 않았습니다.");
    const shot = (fovDegrees: number) => ({ ...document.camera, fovDegrees });
    const sequence: StageDialogueSequence = { firstOnLeft: false, actorKeys: ["one", "two"], cameras: [shot(40), shot(30), shot(31)], labels: ["두 사람", "다은", "준"] };
    return { ...f, document, host, sequence, run: () => Reflect.apply(save, host, [sequence]) as unknown };
  }

  it("현재 파일만 복사할 컷 비율로 촬영하고 구도 PNG와 고급 출력에는 저장한 비율을 유지한다", async () => {
    const { host, commitHistory, setters, document, sequence } = setup(9 / 16);
    const scene = appendStageDialogueSequence(document, sequence);
    if (!scene?.shots) throw new Error("대화 컷을 만들지 못했습니다.");
    const ids = scene.shots.slice(1).map(shot => shot.id);
    const render = vi.fn((context: StudioBg3dShotBatchExportRunContext) => async () => {
      const source = context.readCurrentCanonicalSceneForShot();
      expect(source?.shots?.length).toBe(context.currentSceneFile ? 1 : 4);
      expect(source?.output.exportAspectRatio).toBe(context.currentSceneFile ? 16 / 9 : 9 / 16);
      if (context.currentSceneFile) expect(source?.shots?.[0].output?.exportAspectRatio).toBe(16 / 9);
    });
    Object.assign(host, {
      createStudioBg3dShotBatchExportRunner: render,
      open: true, operation: "update", cutCopy: copyDestination(16 / 9),
      pendingInitialCameraRef: { current: null }, shotBatchAbortRef: { current: null },
      sceneBaseDocument: scene, shotBatchSelectedIds: ["prior"], selectedShotBatchPasses: ["depth"],
      shotBatchIncludeLayeredPsd: true, shotBatchIncludeContactSheet: true, shotBatchExportHeight: 640,
      recoveryScope: { durability: "memory", authUserId: "guest", workId: "test", pageId: "page", elementId: "scene" },
    });
    attachStudioBg3dEditorShotHost(host as unknown as StudioBg3dEditorHostBag);
    const quick = host.exportMarkedFramingAsZip;
    const advanced = host.exportSavedShotsAsZip;
    const current = host.exportCurrentSceneFile;
    if (typeof quick !== "function" || typeof advanced !== "function" || typeof current !== "function") throw new Error("컷 내보내기 연결이 필요합니다.");
    await Reflect.apply(quick, host, [ids]);
    await Reflect.apply(advanced, host, []);
    await Reflect.apply(current, host, ["beauty", new AbortController().signal]);
    expect(render).toHaveBeenCalledTimes(3);
    expect(render.mock.calls[0][0]).toMatchObject({ shotBatchSelectedIds: ["prior"], selectedShotBatchPasses: ["depth"],
      shotBatchIncludeLayeredPsd: true, shotBatchIncludeContactSheet: true, shotBatchExportHeight: 640 });
    expect(render.mock.calls[1][0]).toMatchObject({ shotBatchSelectedIds: ids, selectedShotBatchPasses: ["beauty"],
      shotBatchIncludeLayeredPsd: false, shotBatchIncludeContactSheet: false, shotBatchExportHeight: 2160 });
    expect(commitHistory).not.toHaveBeenCalled();
    expect(setters.setSceneBaseDocument).not.toHaveBeenCalled();
    expect(setters.setSelectedIds).not.toHaveBeenCalled();
  });

  it.each([16 / 9, null])("복사할 컷의 비율 %s은 현재 구도와 대화 세 컷에만 기록한다", ratio => {
    const { host, run, commitHistory, document } = setup(9 / 16);
    host.cutCopy = copyDestination(ratio);
    const capture = host.captureCurrentFraming;
    if (typeof capture !== "function") throw new Error("현재 구도 저장이 연결되지 않았습니다.");
    Reflect.apply(capture, host, []);
    expect(run()).toBe(true);
    expect(commitHistory).toHaveBeenCalledTimes(2);
    for (const [index, [, , after, before]] of commitHistory.mock.calls.entries()) {
      expect(before.document.output.exportAspectRatio).toBe(9 / 16);
      expect(after.output).toEqual(document.output);
      expect(after.shots?.[0]).toEqual(before.document.shots?.[0]);
      expect(after.shots?.slice(1).map(shot => shot.output?.exportAspectRatio))
        .toEqual(index === 0 ? [ratio] : [ratio, ratio, ratio]);
    }
  });

  it("카메라만 세 개 넣고 기존 활성 컷과 보고 있는 화면을 유지한다", () => {
    const { run, commitHistory, setters, document, applyView } = setup();
    expect(run()).toBe(true);
    expect(commitHistory).toHaveBeenCalledTimes(1);
    const [, , after, before, options] = commitHistory.mock.calls[0];
    expect(before.document.shots).toHaveLength(1);
    expect(before.document.activeShotId).toBe("prior");
    expect(options).toEqual({ preserveBeforeCamera: true });
    expect(after.activeShotId).toBe("prior");
    expect(after.shots?.slice(1).map(shot => shot.dialogue?.subject)).toEqual(["both", "first", "second"]);
    expect(after.shots?.slice(1).every(shot => shot.dialogue?.firstOnLeft === false)).toBe(true);
    expect(after.shots?.slice(1).every(shot => shot.output?.exportAspectRatio === null)).toBe(true);
    expect(after.camera).toEqual(document.camera);
    expect(after.shots?.slice(1).map(s => s.name)).toEqual(["2. 두 사람", "3. 다은", "4. 준"]);
    expect(after.shots?.slice(1).map(s => s.camera?.fovDegrees)).toEqual([40, 30, 31]);
    expect(after.shots?.every(s => !s.nodeVisibility && !s.lighting && !s.background)).toBe(true);
    expect(new Set(after.shots?.map(s => s.id)).size).toBe(4);
    expect(setters.setSceneBaseDocument).toHaveBeenCalledExactlyOnceWith(after);
    expect(setters.setCustomModels).not.toHaveBeenCalled();
    expect(applyView).not.toHaveBeenCalled();
  });

  it("배치 도중이나 다른 촬영 중이면 대화 컷을 하나도 추가하지 않는다", () => {
    const { document, host, run, setters, commitHistory, sequence } = setup();
    host.captureInFlightRef.current = true;
    expect(run()).toBe(false);
    host.captureInFlightRef.current = false;
    host.placementActive = true;
    expect(run()).toBe(false);
    expect(setters.setSceneBaseDocument).not.toHaveBeenCalled();
    expect(commitHistory).not.toHaveBeenCalled();
    const almostFull = { ...document, shots: Array.from({ length: 62 }, (_, i) =>
      ({ ...document.shots[0], id: i ? "shot-" + i : "prior" })) };
    expect(appendStageDialogueSequence(almostFull, sequence)).toBeNull();
    expect(almostFull.shots).toHaveLength(62);
    expect(appendStageDialogueSequence(document, { ...sequence, actorKeys: ["a", "a"] })).toBeNull();
    expect(appendStageDialogueSequence(document, { ...sequence, actorKeys: ["b".repeat(1025), "a"] })).toBeNull();
    expect(appendStageDialogueSequence(document, { ...sequence, labels: ["공동", "왼쪽", " "] })).toBeNull();
    expect(document.shots).toHaveLength(1);
  });
});

describe("실제 컷 적용 callback의 편집 상태 보존", () => {
  it("실제 투명 배경 체크박스 callback과 캡처·재열기를 거쳐도 기상 단색으로 돌아온다", () => {
    const initial = applyStudioBg3dAtmosphere(createDefaultStudioBg3dSceneDocument(), { kind: "preset", id: "golden-hour" });
    if (!initial) throw new Error("기상 장면 초기화 실패");
    let document = initial;
    const host: Record<string, unknown> = { sceneBaseDocument: initial, setError: vi.fn(),
      setSceneBaseDocument: (update: StudioBg3dSceneDocument | ((current: StudioBg3dSceneDocument) => StudioBg3dSceneDocument)) => {
        document = typeof update === "function" ? update(document) : update;
      } };
    attachStudioBg3dEditorShotHost(host as unknown as StudioBg3dEditorHostBag);
    const toggle = host.updateBackgroundTransparency;
    if (typeof toggle !== "function") throw new Error("실제 투명 배경 callback이 없습니다.");
    Reflect.apply(toggle, host, [true]);
    expect(document.output.transparentBackground).toBe(true);
    const snapshot = createStudioBg3dCaptureBackgroundSnapshot({ background: document.background, transparent: true });
    const encoded = serializeStudioBg3dSceneDocument({ ...document, background: snapshot.background });
    const reopened = encoded ? parseStudioBg3dSceneDocument(encoded) : null;
    if (!reopened) throw new Error("투명 출력 장면 재열기 실패");
    document = reopened;
    expect(document.background.mode).toBe("color");
    Reflect.apply(toggle, host, [false]);
    expect(document.output.transparentBackground).toBe(false);
    expect(document.background).toEqual(initial.background);
  });

  it("기상 설정은 문서·history만 바꾸고 카메라·미리보기·선택·객체 배열을 유지한다", () => {
    const f = fixture();
    const after = applyStudioBg3dAtmosphere(f.document, { kind: "preset", id: "golden-hour" });
    if (!after) throw new Error("기상 변경 준비 실패");
    const pending = f.pending.current;
    expect(f.apply(after, true)).toBe(true);
    expect(f.commitHistory).toHaveBeenCalledOnce();
    expect(f.commitHistory.mock.calls[0]?.[0]).toBe(f.primitives);
    expect(f.commitHistory.mock.calls[0]?.[1]).toBe(f.customModels);
    expect(f.commitHistory.mock.calls[0]?.[4]).toEqual({ preserveBeforeCamera: true });
    expect(f.setters.setSceneBaseDocument).toHaveBeenCalledWith(after);
    for (const setter of [f.setters.setPrimitives, f.setters.setCustomModels, f.setters.setLineArtPreview,
      f.setters.setViewportHinted, f.setters.setSelectedIds]) expect(setter).not.toHaveBeenCalled();
    expect(f.applyView).not.toHaveBeenCalled();
    expect(f.pending.current).toBe(pending);
  });

  it("기본 컷 적용은 기존 카메라·미리보기·표시·선택 복원 경로를 유지한다", () => {
    const f = fixture(), after = { ...f.document, camera: { ...f.document.camera, fovDegrees: 55 } };
    expect(f.apply(after)).toBe(true);
    expect(f.commitHistory.mock.calls[0]?.[4]).toBeUndefined();
    expect(f.setters.setPrimitives).toHaveBeenCalledOnce();
    expect(f.setters.setCustomModels).toHaveBeenCalledOnce();
    expect(f.setters.setLineArtPreview).toHaveBeenCalledWith(after.output.line.enabled);
    expect(f.setters.setViewportHinted).toHaveBeenCalledWith(true);
    expect(f.applyView).toHaveBeenCalledWith(after.camera);
    expect(f.pending.current).toBe(after.camera);
    const updateSelection = f.setters.setSelectedIds.mock.calls[0]?.[0];
    if (!updateSelection) throw new Error("기존 컷 선택 복원 callback이 없습니다.");
    expect([...updateSelection(new Set(["hidden-box"]))]).toEqual([]);
  });

  it.each(["camera", "nodes", "metadata", "shot"] as const)("%s도 바뀐 요청은 보존 옵션으로 적용하지 않는다", (kind) => {
    const f = fixture();
    const after = kind === "camera" ? { ...f.document, camera: { ...f.document.camera, fovDegrees: 55 } }
      : kind === "nodes" ? { ...f.document, nodes: [] }
      : kind === "metadata" ? { ...f.document, meta: { hiddenTags: ["Other"] } }
      : { ...f.document, activeShotId: "another-shot" };
    expect(f.apply(after, true)).toBe(false);
    expect(f.commitHistory).not.toHaveBeenCalled();
    expect(f.setters.setSceneBaseDocument).not.toHaveBeenCalled();
    expect(f.setters.setError).toHaveBeenCalledOnce();
  });
});
