// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BoxGeometry, Mesh } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveStageDialogueSequence } from "./studio-bg3d-camera-composition";
import {
  applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, type StudioBg3dShot,
} from "./studio-bg3d-scene-document";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";
import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import { useStageFramingSelection } from "./useStageFramingNavigation";
import type { StageFramingExportHost } from "./StudioStageFramingExport";
import type { StageFramingExportOutcome } from "./studio-stage-framing-export";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import { appendStageDialogueSequence } from "./studio-stage-dialogue-sequence";
import type { StageDialoguePair } from "./useStageDialoguePair";
import type { StageCameraLensState } from "./studio-unified-stage-inspector-types";

const first: StudioBg3dShot = {
  id: "saved-a", name: "둘이 걷는 장면",
  camera: { fovDegrees: 28, position: [0, 1.4, 5] },
  background: { skyPresetId: "lilac", stageScenery: "skyline" },
  nodeVisibility: [{ nodeId: "actor", visible: false }],
};
const recallButton = () => screen.getByRole("button", { name: "둘이 걷는 장면 구도 불러오기" });
const saveButton = () => screen.getByRole("button", { name: "현재 구도 저장" });

function setup(shots: StudioBg3dShot[] = [first], dialoguePair?: StageDialoguePair, exportHost: StageFramingExportHost = {}) {
  const live = { zoom: 1.25, fovDegrees: 50, twoPointLocked: true };
  const apply = vi.fn();
  const h = {
    ...exportHost,
    savedShots: shots,
    open: true,
    sharedStageSessionScopeKey: "page-a",
    cutWorkId: "work-a",
    cutDocumentKey: "cut-a",
    immersiveSceneActive: false,
    applySavedShot: vi.fn(),
    captureCurrentFraming: vi.fn(),
    updateCameraLens: vi.fn((update: (camera: StageCameraLensState) => StageCameraLensState) => {
      apply(update(live));
      return true;
    }),
  };
  const onApplied = vi.fn();
  function Panel({ busy }: { busy: boolean }) {
    const selection = useStageFramingSelection(h);
    return <StudioStageSavedFraming h={h} busy={busy} selection={selection} dialoguePair={dialoguePair} onApplied={onApplied} />;
  }
  const { rerender } = render(<Panel busy={false} />);
  return { h, live, apply, onApplied, refresh: (busy = false) => rerender(<Panel busy={busy} />) };
}

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("장면 도우미의 저장 구도", () => {
  it("정밀 편집에서 컷 전체를 적용할 때는 저장 시 풍경이 없었던 상태까지 기억한다", () => {
    const scene = { ...defaults, background: { ...defaults.background, skyPresetId: "apricot" } };
    const captured = captureStudioBg3dShot(scene, { id: "simple", name: "원경 없음" });
    expect(captured?.shots?.[0].background?.stageScenery).toBe("plain");
    expect(applyStudioBg3dShot(captured, "simple")?.background).not.toHaveProperty("stageScenery");
    const withSkyline = { ...captured, background: { ...scene.background, stageScenery: "skyline" } };
    expect(applyStudioBg3dShot(withSkyline, "simple")?.background.stageScenery).toBe("plain");
  });

  it("구도에는 카메라와 삽입 비율만 기록하고 물체·배경·작화는 현재 값을 지킨다", () => {
    const captured = captureStudioBg3dShot(defaults, { id: "close", name: "주인공" }, "camera");
    const shot = captured?.shots?.[0];
    expect(Object.keys(shot ?? {}).sort()).toEqual(["camera", "id", "name", "output"]);
    expect(shot?.output).toEqual({ exportAspectRatio: null });
    expect(shot?.camera).toMatchObject({ ...defaults.camera, twoPointLocked: false, lensShift: [0, 0] });
    const later = { ...captured, output: { ...defaults.output, exportAspectRatio: 16 / 9,
      line: { ...defaults.output.line, widthPx: 2.7 } }, background: { ...defaults.background, skyPresetId: "lilac", stageScenery: "park" },
      lighting: { ...defaults.lighting, ambientIntensity: 0.3 },
      camera: { ...defaults.camera, fovDegrees: 81, lensShift: [0.2, 0] } };
    const recalled = applyStudioBg3dShot(later, "close");
    expect(recalled?.camera.fovDegrees).toBe(defaults.camera.fovDegrees);
    expect(recalled?.camera.lensShift).toEqual([0, 0]);
    expect(recalled?.output).not.toHaveProperty("exportAspectRatio");
    expect(recalled?.output.line).toEqual(later.output.line);
    expect(recalled?.background).toEqual(later.background);
    expect(recalled?.lighting).toEqual(later.lighting);
  });

  it("다른 비율로 촬영한 구도마다 카메라와 비율을 한 번에 불러온다", () => {
    const portrait = { ...first, output: { exportAspectRatio: 9 / 16 } };
    const landscape = { ...first, id: "wide", name: "거리 전경", output: { exportAspectRatio: 16 / 9 } };
    const { h, onApplied, apply } = setup([portrait, landscape]);
    const wide = screen.getByRole("button", { name: "거리 전경 구도 불러오기" });
    expect(recallButton().textContent).toContain("9:16");
    expect(wide.textContent).toContain("16:9");
    fireEvent.click(recallButton());
    fireEvent.click(wide);
    expect(h.updateCameraLens).toHaveBeenNthCalledWith(1, expect.any(Function), 9 / 16);
    expect(h.updateCameraLens).toHaveBeenNthCalledWith(2, expect.any(Function), 16 / 9);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(onApplied).toHaveBeenCalledTimes(2);
    expect(h.applySavedShot).not.toHaveBeenCalled();
  });

  it("현재 구도를 원고의 컷 목록에 저장하고, 비율 지정이 없는 컷을 불러오면 카메라만 한 번 바꾼다", () => {
    const { h, live, apply, onApplied, refresh } = setup([]);
    fireEvent.click(saveButton());
    expect(h.captureCurrentFraming).toHaveBeenCalledOnce();
    h.savedShots = [first];
    refresh();
    fireEvent.click(recallButton());
    expect(apply).toHaveBeenCalledExactlyOnceWith({ ...live, ...first.camera });
    expect(h.applySavedShot).not.toHaveBeenCalled();
    expect(onApplied).toHaveBeenCalledOnce();
  });

  it("최신 수동 촬영분과 저장 시 이미지를 구분하고, 없으면 방향과 높이를 표시한다", () => {
    const shot: StudioBg3dShot = { ...first, camera: { ...first.camera, target: [0, 1, 0] } };
    const { h, refresh } = setup([shot]);
    const diagram = () => recallButton().querySelector("svg path[transform]")?.getAttribute("transform");
    const source = () => recallButton().querySelector("img")?.getAttribute("src");
    expect(diagram()).toBe("rotate(0 20 20)");
    expect(recallButton().textContent).toContain("28°");
    const manual = { shotId: shot.id, url: "blob:manual", stale: false };
    const local = { shotId: stageFramingPreviewKey(shot), url: "blob:local" };
    const refreshSequence = vi.fn(), remove = vi.fn();
    Object.assign(h, { shotThumbnails: { images: [manual], refresh: refreshSequence, remove },
      framingPreviews: { images: [local], remove } });
    refresh();
    expect(source()).toBe("blob:manual");
    manual.stale = true;
    refresh();
    expect(source()).toBe("blob:local");
    h.savedShots = [{ ...shot, camera: { ...shot.camera, position: [-5, 3, 0] } }];
    refresh();
    expect(source()).toBeUndefined();
    expect(diagram()).toBe("rotate(90 20 20)");
    expect(refreshSequence).not.toHaveBeenCalled();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("화자가 화면에서 서 있는 방향과 비율을 표시하고 성공한 구도만 한 번 복사한다", () => {
    const shot: StudioBg3dShot = { ...first, output: { exportAspectRatio: 9 / 16 },
      dialogue: { actorKeys: ["a", "b"], subject: "first", firstOnLeft: false } };
    const { h, refresh } = setup([shot]);
    const request = vi.fn(), remove = vi.fn();
    const direction = () => recallButton().querySelector("svg")?.getAttribute("data-framing");
    const images: { shotId: string; url: string }[] = [];
    Object.assign(h, { framingPreviews: { images, request, remove } });
    expect(direction()).toBe("right");
    expect(recallButton().textContent).toContain("9:16");
    h.updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(recallButton());
    expect(request).not.toHaveBeenCalled();
    for (const [subject, side] of [["both", "both"], ["second", "left"]] as const) {
      h.savedShots = [{ ...shot, dialogue: { actorKeys: ["a", "b"], firstOnLeft: false, subject } }];
      refresh();
      expect(direction()).toBe(side);
    }
    fireEvent.click(recallButton());
    expect(request).toHaveBeenCalledExactlyOnceWith(shot.id);
    images.push({ shotId: stageFramingPreviewKey(shot), url: "blob:opened" });
    refresh();
    expect(recallButton().querySelector("img")?.getAttribute("src")).toBe("blob:opened");
    fireEvent.click(recallButton());
    expect(request).toHaveBeenCalledOnce();
    h.savedShots = [{ ...shot, output: { exportAspectRatio: 1 } }];
    refresh();
    expect(direction()).toBe("right");
    expect(recallButton().textContent).toContain("1:1");
  });

  it("도우미 화면이 갱신되기 전에 삭제되거나 변경된 컷의 옛 카메라를 적용하지 않는다", () => {
    const { h, live, apply, refresh } = setup();
    h.savedShots = [];
    fireEvent.click(recallButton());
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("저장된 구도");
    expect(screen.queryByRole("button", { name: /구도 불러오기/u })).toBeNull();
    h.savedShots = [first];
    refresh();
    h.savedShots = [{ ...first, camera: { projection: "orthographic", zoom: 2.5 } }];
    fireEvent.click(recallButton());
    expect(apply).toHaveBeenCalledExactlyOnceWith({ ...live, projection: "orthographic", zoom: 2.5 });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("캡처 중이거나 몰입 화면에서는 카메라와 저장 컷 목록을 유지한다", () => {
    const { h, refresh } = setup();
    refresh(true);
    fireEvent.click(saveButton());
    fireEvent.click(recallButton());
    h.immersiveSceneActive = true;
    refresh();
    fireEvent.click(saveButton());
    fireEvent.click(recallButton());
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(h.captureCurrentFraming).not.toHaveBeenCalled();
  });

  it("전체 컷 한도와 카메라 없는 컷을 구분하고, 호스트에서 거절하면 성공으로 표시하지 않는다", () => {
    const { h, onApplied } = setup([first, ...Array.from({ length: STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS - 1 },
      (_, n) => ({ id: "light-" + n, name: "조명 " + n }))]);
    expect(saveButton().hasAttribute("disabled")).toBe(true);
    const light = screen.getByRole("button", { name: "조명 1 구도 불러오기" });
    expect(light.hasAttribute("disabled")).toBe(true);
    h.updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(recallButton());
    expect(screen.getByRole("status").textContent).toContain("카메라 작업");
    expect(onApplied).not.toHaveBeenCalled();
  });
});

const second: StudioBg3dShot = { id: "saved-b", name: "얼굴", camera: { fovDegrees: 30 } };
const third: StudioBg3dShot = { id: "saved-c", name: "손", camera: { fovDegrees: 35 } };
const lighting: StudioBg3dShot = { id: "lighting", name: "조명" };
const cards = () => within(screen.getByTestId("stage-framing-list")).getAllByRole("button");
const marks = () => screen.getByTestId("stage-framing-mark");
const next = () => screen.getByRole("button", { name: "다음 구도" });
const previous = () => screen.getByRole("button", { name: "이전 구도" });

describe("대화 구도를 연 뒤 인물 미리보기 준비", () => {
  function waitingPair() {
    vi.useFakeTimers();
    const models = ["a", "b"].map(id => ({ id, modelId: "actor" }));
    const castHost = {
      customModels: models, genericModelClassifications: new Map([["actor", "character"]]),
      readyCloneIds: new Set(["a"]), failedCloneIds: new Set<string>(), effectivelyVisibleLayerIds: new Set(["a", "b"]),
    };
    const cast = resolveStageCast(castHost);
    const actorKeys = [cast.actors[0].key, cast.actors[1].key] as const;
    const choose = vi.fn(), request = vi.fn();
    const camera = { ...defaults.camera, fovDegrees: 30 };
    const shot: StudioBg3dShot = { ...second, camera, dialogue: { actorKeys, subject: "first", firstOnLeft: true } };
    const view = { ...camera };
    const pair = { cast, choose, selection: actorKeys, keys: actorKeys, remember: vi.fn() };
    const f = setup([first, shot], pair);
    const h = Object.assign(f.h, castHost, {
      physicsRuntimeSourceRef: { current: { customModels: models } },
      viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect: 1 }) } },
      framingPreviews: { images: [], request, remove: vi.fn() },
    });
    const recall = () => fireEvent.click(cards()[1]);
    const ready = () => { castHost.readyCloneIds.add("b"); f.refresh(); };
    return { ...f, h, view, shot, actorKeys, pair, choose, request, recall, ready };
  }

  it("한 번 불러온 화자 구도에서 두 인물이 준비되면 카메라를 다시 움직이지 않고 사진만 한 번 요청한다", () => {
    const f = waitingPair();
    f.recall();
    f.refresh();
    expect(f.request).not.toHaveBeenCalled();
    expect(cards()[1].getAttribute("aria-current")).toBe("true");
    act(() => { vi.advanceTimersByTime(4_000); });
    f.ready();
    f.refresh();
    expect(f.request).toHaveBeenCalledExactlyOnceWith(f.shot.id);
    expect(f.h.updateCameraLens).toHaveBeenCalledOnce();
    expect(f.choose).toHaveBeenCalledExactlyOnceWith(f.actorKeys);
    expect(f.onApplied).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("대화 상대가 숨겨져 있으면 구도만 불러오고, 다시 보이게 한 뒤 열면 사진을 요청한다", () => {
    const f = waitingPair();
    f.h.effectivelyVisibleLayerIds.delete("b");
    f.ready();
    f.recall();
    expect(f.h.updateCameraLens).toHaveBeenCalledOnce();
    expect(f.request).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    f.h.effectivelyVisibleLayerIds.add("b");
    f.refresh();
    f.recall();
    expect(f.request).toHaveBeenCalledExactlyOnceWith(f.shot.id);
  });

  it.each(["장면", "시점", "배역", "선택", "구도", "실패", "숨김", "작업 중", "컷", "직접 조작", "표시 편집", "사진 도착"] as const)(
    "인물을 기다리다 %s 변경 시 늦게 준비된 화면을 요청하지 않는다", change => {
      const f = waitingPair();
      f.recall();
      if (change === "장면") f.h.physicsRuntimeSourceRef.current = { customModels: f.h.customModels };
      if (change === "시점") f.view.fovDegrees += 1;
      if (change === "배역") f.h.savedShots[1] = { ...f.shot, dialogue: {
        actorKeys: [f.actorKeys[1], f.actorKeys[0]], subject: "first", firstOnLeft: true,
      } };
      if (change === "선택") f.pair.selection = [f.actorKeys[1], f.actorKeys[0]];
      if (change === "구도") f.h.savedShots[1] = { ...f.shot, output: { exportAspectRatio: 1 } };
      if (change === "실패") f.h.failedCloneIds.add("b");
      if (change === "숨김") f.h.effectivelyVisibleLayerIds.delete("b");
      if (change === "컷") f.h.cutDocumentKey = "other";
      if (change === "직접 조작") fireEvent.wheel(window);
      if (change === "표시 편집") fireEvent.click(marks());
      if (change === "사진 도착") Object.assign(f.h.framingPreviews, {
        images: [{ shotId: stageFramingPreviewKey(f.shot), url: "blob:ready" }],
      });
      f.refresh(change === "작업 중");
      f.h.failedCloneIds.clear();
      f.h.effectivelyVisibleLayerIds.add("b");
      f.ready();
      expect(f.request).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(["미지원", "인물 실패", "카메라 거절", "촬영 완료"] as const)(
    "%s 상태로 구도를 열면 인물 대기를 시작하지 않는다", state => {
      const f = waitingPair();
      if (state === "미지원") Object.assign(f.h, { framingPreviews: undefined });
      if (state === "인물 실패") f.h.failedCloneIds.add("b");
      if (state === "카메라 거절") f.h.updateCameraLens.mockReturnValueOnce(false);
      if (state === "촬영 완료") Object.assign(f.h, { shotThumbnails: {
        images: [{ shotId: f.shot.id, url: "blob:manual", stale: false }], remove: vi.fn(),
      } });
      f.recall();
      expect(vi.getTimerCount()).toBe(0);
      f.h.failedCloneIds.clear();
      f.ready();
      expect(f.request).not.toHaveBeenCalled();
    },
  );

  it("새 구도와 재시도가 이전 대기를 취소하며 준비 기한 뒤에는 다시 눌러야 요청한다", () => {
    const f = waitingPair();
    f.recall();
    fireEvent.click(previous());
    expect(f.request).toHaveBeenCalledExactlyOnceWith(first.id);
    expect(vi.getTimerCount()).toBe(0);
    f.recall(); f.recall();
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.advanceTimersByTime(8_100); });
    f.ready();
    expect(f.request).toHaveBeenCalledOnce();
    f.recall();
    expect(f.request).toHaveBeenLastCalledWith(f.shot.id);
    expect(f.request).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("표시한 구도 PNG 저장", () => {
  const exportButton = () => screen.getByTestId("stage-framing-export");
  const save = () => vi.fn<NonNullable<StageFramingExportHost["exportMarkedFramingAsZip"]>>().mockResolvedValue("requested");
  function mark(...indices: number[]) {
    fireEvent.click(marks());
    for (const index of indices) fireEvent.click(cards()[index]);
    fireEvent.click(marks());
  }

  it("임시 원본으로 찍은 세 컷을 다른 기기에서 순서대로 복원하고 원본이 달라지면 내보내기를 멈춘다", async () => {
    const hash = "sha256:" + "a".repeat(64);
    const models = (modelId: string) => ["a", "b", "c"].map(id => ({ id, modelId }));
    const customModels = models("temporary");
    const objects = new Map(customModels.map(({ id }, index) => {
      const mesh = new Mesh(new BoxGeometry(0.5, 1.8, 0.5));
      mesh.position.set(index - 1, 0.9, id === "b" ? -3 : 0);
      return [id, mesh] as const;
    }));
    const source = {
      customModels, genericModelClassifications: new Map([["temporary", "character"]]),
      attachmentByStorageModelIdRef: { current: new Map([["temporary", { hash }]]) },
      primitiveObjectsRef: { current: objects }, sceneBaseDocument: defaults,
    };
    const { actors } = resolveStageCast(source);
    const actorKeys = [actors[2].key, actors[0].key] as const;
    const sequence = resolveStageDialogueSequence(source, resolveStageCast(source, actorKeys));
    if (!sequence) throw new Error("대화 카메라를 만들지 못했어요.");
    const saved = appendStageDialogueSequence(defaults, { ...sequence, labels: ["둘", "다은", "주연"] });
    if (!saved?.shots) throw new Error("대화 세 컷을 저장하지 못했어요.");
    expect(saved.shots.map(shot => shot.dialogue?.actorKeys)).toEqual([actorKeys, actorKeys, actorKeys]);

    const exportMarkedFramingAsZip = save();
    const current = {
      customModels: models("restored").reverse(), genericModelClassifications: new Map([["restored", "character"]]),
      attachmentByStorageModelIdRef: { current: new Map([["restored", { hash }]]) },
      modelLibrary: [{ id: "restored", contentHash: hash }], exportMarkedFramingAsZip,
    };
    const choose = vi.fn();
    const pair = { cast: resolveStageCast(current), choose, selection: undefined, keys: undefined, remember: vi.fn() };
    const { onApplied, refresh } = setup([...saved.shots], pair, current);
    fireEvent.click(cards()[1]);
    expect(choose).toHaveBeenCalledExactlyOnceWith(actorKeys);
    expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ choice: "speakerB" }));
    mark(0, 1, 2);
    await act(async () => { fireEvent.click(exportButton()); });
    expect(exportMarkedFramingAsZip).toHaveBeenCalledExactlyOnceWith(saved.shots.map(shot => shot.id));
    current.attachmentByStorageModelIdRef.current.set("restored", { hash: "sha256:" + "b".repeat(64) });
    refresh();
    expect(exportButton()).toHaveProperty("disabled", true);
    expect(screen.getByText(/대화 컷의 두 인물/u)).toBeDefined();
  });

  it("같은 이름이어도 표시한 컷만 목록 순으로 번호를 붙이고 완료 전에는 저장하지 않는다", async () => {
    const exportMarkedFramingAsZip = save();
    const { h, onApplied } = setup([first, lighting, second, { ...third, name: first.name }], undefined, { exportMarkedFramingAsZip });
    expect(screen.queryByTestId("stage-framing-export")).toBeNull();
    fireEvent.click(marks());
    fireEvent.click(cards()[3]);
    fireEvent.click(cards()[0]);
    expect(cards().map(card => card.dataset.framingNumber)).toEqual(["001", undefined, undefined, "002"]);
    expect(screen.queryByTestId("stage-framing-export")).toBeNull();
    fireEvent.click(marks());
    expect(exportButton().textContent).toContain("표시한 2컷 PNG 저장 (ZIP)");
    expect(screen.getByRole("button", {
      name: "표시한 2컷 PNG 저장 (ZIP)", description: /현재 배치·포즈·조명으로 PNG를 만들어요/u,
    })).toBe(exportButton());
    expect(exportButton().className).toContain("min-h-11");
    expect(cards()[3].getAttribute("aria-describedby")).toBeTruthy();
    await act(async () => { fireEvent.click(exportButton()); });
    expect(exportMarkedFramingAsZip).toHaveBeenCalledExactlyOnceWith([first.id, third.id]);
    expect(screen.getByText(/PNG 2장이 든 ZIP/u)).toBeDefined();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(h.applySavedShot).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(cards().filter(card => card.dataset.marked)).toHaveLength(2);
    fireEvent.click(marks());
    fireEvent.click(screen.getByTestId("stage-framing-clear"));
    fireEvent.click(marks());
    expect(screen.queryByTestId("stage-framing-export")).toBeNull();
  });

  it("컷을 두 장 이상 표시한 경우에만 모아보기를 선택하고 표시를 바꾸면 다시 끈다", async () => {
    const exportMarkedFramingAsZip = save().mockResolvedValueOnce("requested-with-overview");
    const { h, refresh } = setup([first, second, third], undefined, { exportMarkedFramingAsZip });
    const overview = () => screen.getByRole("checkbox", { name: "컷 모아보기 PNG 포함" });
    mark(2, 0);
    expect(overview()).toHaveProperty("checked", false);
    const label = overview().closest("label");
    if (!label) throw new Error("체크 상자 전체를 누를 수 있는 이름표가 필요해요.");
    expect(label.className).toContain("min-h-11");
    fireEvent.click(label);
    expect(overview()).toHaveProperty("checked", true);
    refresh(true);
    expect(overview()).toHaveProperty("disabled", true);
    refresh();
    await act(async () => { fireEvent.click(exportButton()); });
    expect(exportMarkedFramingAsZip).toHaveBeenCalledExactlyOnceWith([first.id, third.id], { includeContactSheet: true });
    expect(screen.getByText(/2컷과 모아보기 PNG가 든 ZIP/u)).toBeDefined();
    expect(h.applySavedShot).not.toHaveBeenCalled();
    expect(h.updateCameraLens).not.toHaveBeenCalled();

    mark(0, 1);
    expect(overview()).toHaveProperty("checked", false);
    expect(screen.queryByText(/다운로드를 요청/u)).toBeNull();
    await act(async () => { fireEvent.click(exportButton()); });
    expect(exportMarkedFramingAsZip).toHaveBeenLastCalledWith([second.id, third.id]);
  });

  it("모아보기만 빠진 ZIP과 촬영 실패를 구분하고 재시도할 때 선택한 컷을 유지한다", async () => {
    const exportMarkedFramingAsZip = save().mockResolvedValueOnce("overview-too-large")
      .mockResolvedValueOnce("overview-omitted").mockResolvedValueOnce("stopped");
    setup([first, second], undefined, { exportMarkedFramingAsZip });
    mark(0, 1);
    const overview = screen.getByRole("checkbox", { name: "컷 모아보기 PNG 포함" });
    fireEvent.click(overview);
    await act(async () => { fireEvent.click(exportButton()); });
    expect(screen.getByText(/용량 제한으로 모아보기를 빼고 2컷 ZIP/u)).toBeDefined();
    await act(async () => { fireEvent.click(exportButton()); });
    expect(screen.getByText(/모아보기를 만들 수 없어 2컷/u)).toBeDefined();
    fireEvent.click(overview);
    expect(screen.queryByText(/모아보기를 만들 수 없어/u)).toBeNull();
    await act(async () => { fireEvent.click(exportButton()); });
    expect(exportMarkedFramingAsZip).toHaveBeenLastCalledWith([first.id, second.id]);
    expect(screen.getByText(/저장을 마치지 못했어요/u)).toBeDefined();
  });

  it.each([
    ["camera-changed", /카메라 구도가 바뀌어/u],
    ["viewport-changed", /3D 화면이 바뀌어/u],
    ["projection-changed", /화면에 담기는 범위가 바뀌어/u],
  ] as const)("저장 버튼 설명에서 %s 중단 이유를 알려 주고 다시 저장하면 지운다", async (reason, message) => {
    const exportMarkedFramingAsZip = save().mockResolvedValueOnce(reason);
    setup([first], undefined, { exportMarkedFramingAsZip });
    mark(0);
    await act(async () => { fireEvent.click(exportButton()); });
    expect(screen.getByText(message).id).toBe(exportButton().getAttribute("aria-describedby"));
    expect(screen.queryByText(/저장을 마치지 못했어요/u)).toBeNull();
    expect(exportButton().hasAttribute("disabled")).toBe(false);
    await act(async () => { fireEvent.click(exportButton()); });
    expect(screen.queryByText(message)).toBeNull();
    expect(screen.getByText(/다운로드를 요청했어요/u)).toBeDefined();
  });

  it("다른 원고에 같은 구도 ID가 있어도 늦게 끝난 저장의 안내를 옮기지 않는다", async () => {
    let settle: ((value: StageFramingExportOutcome) => void) | undefined;
    const exportMarkedFramingAsZip = save().mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const { h, refresh } = setup([first], undefined, { exportMarkedFramingAsZip });
    mark(0);
    fireEvent.click(exportButton());
    h.cutDocumentKey = "cut-b";
    refresh();
    mark(0);
    await act(async () => { settle?.("camera-changed"); });
    expect(screen.queryByText(/카메라 구도가 바뀌어/u)).toBeNull();
    expect(exportButton().hasAttribute("disabled")).toBe(false);
  });

  it("구도가 한 장일 때도 저장하며 촬영 중에는 객체 범위를 잠그고 취소 뒤 같은 표시로 다시 요청한다", async () => {
    let settle: ((value: StageFramingExportOutcome) => void) | undefined;
    const exportMarkedFramingAsZip = save().mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const change = vi.fn();
    const { refresh } = setup([first], undefined, { exportMarkedFramingAsZip, outputScope: {
      settings: { mode: "excluded", nodeIds: ["actor", "prop"] }, selectedCount: 0, missingCount: 0, disabled: false, error: null, change,
    } });
    expect(screen.queryByTestId("stage-framing-next")).toBeNull();
    mark(0);
    const reset = () => screen.getByRole<HTMLButtonElement>("button", { name: "전체 객체로 변경" });
    expect(screen.getByRole("button", { name: /PNG 저장 \(ZIP\)/u, description: /객체 2개와 하위 객체를 빼고/u })).toBe(exportButton());
    expect(screen.queryByRole("checkbox", { name: "컷 모아보기 PNG 포함" })).toBeNull();
    act(() => exportButton().focus());
    fireEvent.click(exportButton());
    fireEvent.click(exportButton());
    expect(exportButton().hasAttribute("disabled")).toBe(true);
    expect(reset().disabled).toBe(true);
    expect(exportMarkedFramingAsZip).toHaveBeenCalledTimes(1);
    refresh(true);
    refresh();
    await act(async () => { settle?.("stopped"); });
    expect(screen.queryByText(/다운로드를 요청/u)).toBeNull();
    expect(exportButton().hasAttribute("disabled")).toBe(false);
    await act(async () => { fireEvent.click(exportButton()); });
    expect(exportMarkedFramingAsZip).toHaveBeenCalledTimes(2);
    expect(cards()[0].dataset.framingNumber).toBe("001");
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(reset());
    expect(change).toHaveBeenCalledExactlyOnceWith("all");
  });

  it("표시 뒤 순서 변경·원고 교체·모델 준비 중에는 잘못된 파일을 만들지 않는다", () => {
    const exportMarkedFramingAsZip = save();
    const { h, refresh } = setup([first, second], undefined, { exportMarkedFramingAsZip });
    mark(0, 1);
    h.savedShots = [second, first];
    fireEvent.click(exportButton());
    expect(exportMarkedFramingAsZip).not.toHaveBeenCalled();
    h.shotBatchBlockedReason = "모델 준비 중";
    refresh();
    expect(exportButton().hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("모델 준비 중")).toBeDefined();
    h.shotBatchBlockedReason = null;
    refresh();
    h.sharedStageSessionScopeKey = "another-page";
    fireEvent.click(exportButton());
    expect(exportMarkedFramingAsZip).not.toHaveBeenCalled();
    refresh();
    expect(screen.queryByTestId("stage-framing-export")).toBeNull();
  });

  it("숨긴 그룹의 대화 상대가 빠진 상태로 저장하지 않고 다시 보이면 기존 표시로 저장한다", async () => {
    const exportMarkedFramingAsZip = save();
    const ids = new Set(["a", "b"]);
    const host = { customModels: [{ id: "a", modelId: "actor" }, { id: "b", modelId: "actor", parentId: "group" }],
      genericModelClassifications: new Map([["actor", "character"]]), readyCloneIds: new Set(ids),
      effectivelyVisibleLayerIds: ids, exportMarkedFramingAsZip };
    const [a, b] = resolveStageCast(host).actors;
    const shot: StudioBg3dShot = { ...second, dialogue: { actorKeys: [a.key, b.key], subject: "both", firstOnLeft: true } };
    const { refresh } = setup([first, shot], undefined, host);
    mark(1);
    expect(exportButton()).toHaveProperty("disabled", false);
    ids.delete("b");
    fireEvent.click(exportButton());
    expect(exportMarkedFramingAsZip).not.toHaveBeenCalled();
    refresh();
    expect(exportButton()).toHaveProperty("disabled", true);
    ids.add("b");
    refresh();
    await act(async () => { fireEvent.click(exportButton()); });
    expect(exportMarkedFramingAsZip).toHaveBeenCalledExactlyOnceWith([shot.id]);
  });

  it("연결한 인물의 누락과 대화 상대 교체를 확인하고 촬영에서 제외된 인물을 알린다", () => {
    const exportMarkedFramingAsZip = save();
    const { h, refresh } = setup([first], undefined, {
      exportMarkedFramingAsZip, targetHasLinkedCharacters: true, includeSharedCharactersInCapture: true,
      sharedCharacters: [{ elementId: "actor", runtimeKey: "actor-runtime", placementHash: "sha256:abcd", label: "주연",
        stageTransform: { position: [0, 0, 0], rotationY: 0 }, locked: false }],
    });
    mark(0);
    expect(exportButton().hasAttribute("disabled")).toBe(true);
    h.sharedCharacterCaptureElementIds = ["actor"];
    refresh();
    expect(exportButton().hasAttribute("disabled")).toBe(false);
    expect(screen.getByText(/원고 인물 1명 포함/u)).toBeDefined();
    h.includeSharedCharactersInCapture = false;
    h.sharedCharacterCaptureElementIds = [];
    refresh();
    expect(exportButton().hasAttribute("disabled")).toBe(true);
    h.sharedStageMutationKind = "unlink";
    refresh();
    expect(screen.getByText(/원고 인물 제외/u)).toBeDefined();
    h.savedShots = [{ ...first, dialogue: { actorKeys: ["gone", "other"], subject: "both", firstOnLeft: true } }];
    refresh();
    expect(exportButton().hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/대화 컷의 두 인물/u)).toBeDefined();
    expect(exportMarkedFramingAsZip).not.toHaveBeenCalled();
  });
});

describe("저장한 구도 표시와 순환", () => {
  it("중앙 구도와 이웃 구도를 오갈 때 저장한 가로·세로 렌즈 이동값을 복원한다", () => {
    const centered = captureStudioBg3dShot(defaults, { id: "center", name: "정면" }, "camera");
    const saved = captureStudioBg3dShot({
      ...centered, camera: { ...defaults.camera, lensShift: [-0.15, 0.12] },
    }, { id: "offset", name: "이동" });
    if (!saved?.shots) throw new Error("구도를 저장하지 못했습니다.");
    const { h } = setup([...saved.shots, { id: "angle", name: "화각만", camera: { fovDegrees: 30 } }]);
    let live: StageCameraLensState = { ...defaults.camera, lensShift: [0.2, 0] };
    h.updateCameraLens.mockImplementation(update => {
      live = { ...live, ...update(live) };
      return true;
    });
    fireEvent.click(cards()[0]);
    expect(live.lensShift).toEqual([0, 0]);
    fireEvent.click(next());
    expect(cards()[1].getAttribute("aria-current")).toBe("true");
    expect(live.lensShift).toEqual([-0.15, 0.12]);
    fireEvent.click(next());
    expect(live).toMatchObject({ fovDegrees: 30, lensShift: [-0.15, 0.12] });
    fireEvent.click(previous());
    fireEvent.click(previous());
    expect(cards()[0].getAttribute("aria-current")).toBe("true");
    expect(live.lensShift).toEqual([0, 0]);
    expect(h.applySavedShot).not.toHaveBeenCalled();
  });

  it("표시는 카메라나 원고를 바꾸지 않고, 목록 순으로 표시한 구도만 앞뒤로 순환한다", () => {
    const shots = [first, lighting, second, third];
    const before = JSON.stringify(shots);
    const { h, apply, live, onApplied } = setup(shots);
    fireEvent.click(marks());
    expect(saveButton().hasAttribute("disabled")).toBe(true);
    expect(cards()[1].hasAttribute("disabled")).toBe(true);
    fireEvent.click(cards()[3]);
    fireEvent.click(cards()[0]);
    expect(cards().map(card => card.getAttribute("aria-pressed"))).toEqual(["true", "false", "false", "true"]);
    fireEvent.click(marks());
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(h.captureCurrentFraming).not.toHaveBeenCalled();
    expect(JSON.stringify(shots)).toBe(before);
    act(() => next().focus());
    fireEvent.click(next());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...first.camera });
    expect(document.activeElement).toBe(next());
    expect(cards()[0].getAttribute("aria-current")).toBe("true");
    fireEvent.click(previous());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...third.camera });
    fireEvent.click(next());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...first.camera });
    // 표시 밖의 컷을 직접 열면 다음 화살표는 그 자리에서 가장 가까운 표시로 간다.
    fireEvent.click(cards()[2]);
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...second.camera });
    fireEvent.click(next());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...third.camera });
    expect(onApplied).toHaveBeenCalledTimes(5);
    expect(h.applySavedShot).not.toHaveBeenCalled();
    fireEvent.click(marks());
    fireEvent.click(screen.getByTestId("stage-framing-clear"));
    expect(document.activeElement).toBe(marks());
    fireEvent.click(marks());
    fireEvent.click(previous());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...second.camera });
  });

  it("방향키와 처음·끝 키로 카메라가 있는 카드만 탐색하고 Esc로 표시 편집을 취소한다", () => {
    const { h, refresh } = setup([first, lighting, second, third]);
    fireEvent.click(marks());
    act(() => cards()[0].focus());
    fireEvent.keyDown(cards()[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(cards()[2]);
    expect(cards().map(card => card.tabIndex)).toEqual([-1, -1, 0, -1]);
    fireEvent.keyDown(cards()[2], { key: "End" });
    expect(document.activeElement).toBe(cards()[3]);
    fireEvent.keyDown(cards()[3], { key: "ArrowUp" });
    expect(document.activeElement).toBe(cards()[0]);
    fireEvent.keyDown(cards()[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(cards()[3]);
    fireEvent.keyDown(cards()[3], { key: "Home" });
    fireEvent.click(cards()[0]);
    fireEvent.keyDown(cards()[0], { key: "Escape" });
    expect(document.activeElement).toBe(marks());
    expect(cards()[0].hasAttribute("data-marked")).toBe(false);
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    act(() => cards()[2].focus());
    h.savedShots = [first, third];
    refresh();
    expect(document.activeElement).toBe(cards()[0]);
  });

  it("같은 이름의 컷을 구분하고 이름·순서 변경에는 표시를 유지하되 삭제 후 복구와 새 세션에는 넘기지 않는다", () => {
    const same = { ...second, name: first.name };
    const { h, refresh, apply, live } = setup([first, same, third]);
    expect(cards()[0].getAttribute("aria-label")).toMatch(/^#1 /u);
    expect(cards()[1].getAttribute("aria-label")).toMatch(/^#2 /u);
    fireEvent.click(marks());
    fireEvent.click(cards()[1]);
    fireEvent.click(marks());
    h.savedShots = [third, first, second];
    refresh();
    expect(cards()[2].getAttribute("data-marked")).toBe("true");
    fireEvent.click(next());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...second.camera });
    h.savedShots = [third, first];
    refresh();
    h.savedShots = [first, second, third];
    refresh();
    expect(cards()[1].hasAttribute("data-marked")).toBe(false);
    expect(cards()[1].hasAttribute("aria-current")).toBe(false);
    fireEvent.click(marks());
    fireEvent.click(cards()[1]);
    fireEvent.click(marks());
    h.cutDocumentKey = "cut-b";
    fireEvent.click(next());
    expect(apply).toHaveBeenCalledOnce();
    refresh();
    fireEvent.click(next());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...first.camera });
    h.sharedStageSessionScopeKey = "page-b";
    refresh();
    expect(cards()[0].hasAttribute("aria-current")).toBe(false);
    fireEvent.click(marks());
    h.open = false;
    refresh();
    expect(screen.queryByTestId("stage-saved-framing")).toBeNull();
    h.open = true;
    refresh();
    expect(marks().textContent).toContain("넘길 구도 표시");
  });

  it("카메라 거절·작업 중·늦은 삭제에는 위치를 진행하지 않고 최신 카메라만 한 번 적용한다", () => {
    const { h, apply, live, onApplied, refresh } = setup([first, lighting, second, third]);
    fireEvent.click(previous());
    expect(apply).toHaveBeenLastCalledWith({ ...live, ...third.camera });
    h.updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(next());
    expect(cards()[3].getAttribute("aria-current")).toBe("true");
    expect(onApplied).toHaveBeenCalledOnce();
    refresh(true);
    expect(marks().hasAttribute("disabled")).toBe(true);
    fireEvent.click(next());
    refresh();
    h.immersiveSceneActive = true;
    fireEvent.click(previous());
    h.immersiveSceneActive = false;
    h.savedShots = [lighting, second, third];
    fireEvent.click(next());
    expect(screen.getByRole("status").textContent).toContain("저장된 구도");
    expect(apply).toHaveBeenCalledOnce();
    h.savedShots = [lighting, { ...second, camera: { zoom: 8 } }, third];
    fireEvent.click(next());
    expect(apply).toHaveBeenLastCalledWith({ ...live, zoom: 8 });
    expect(onApplied).toHaveBeenCalledTimes(2);
  });

  it("화살표로도 화자·비율·미리보기를 직접 클릭과 같이 복원하고 교체된 인물은 대신 고르지 않는다", () => {
    const models = [{ id: "a", modelId: "actor" }, { id: "b", modelId: "actor" }];
    const castHost = { customModels: models, genericModelClassifications: new Map([["actor", "character"]]) };
    const cast = resolveStageCast(castHost);
    const actorKeys = [cast.pair[1].key, cast.pair[0].key] as const;
    const shot: StudioBg3dShot = { ...second, output: { exportAspectRatio: 9 / 16 },
      dialogue: { actorKeys, subject: "first", firstOnLeft: true } };
    const choose = vi.fn(), request = vi.fn();
    const { h, onApplied } = setup([first, shot], { cast, choose, selection: undefined, keys: undefined, remember: vi.fn() });
    Object.assign(h, castHost, {
      viewportApiRef: { current: { readFramingState: () => ({ view: defaults.camera, viewportAspect: 1 }) } },
      framingPreviews: { images: [], request, remove: vi.fn() },
    });
    fireEvent.click(marks());
    fireEvent.click(cards()[1]);
    fireEvent.click(marks());
    expect(request).not.toHaveBeenCalled();
    h.updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(next());
    expect(request).not.toHaveBeenCalled();
    expect(choose).not.toHaveBeenCalled();
    fireEvent.click(next());
    expect(request).toHaveBeenCalledExactlyOnceWith(shot.id);
    expect(choose).toHaveBeenCalledExactlyOnceWith(actorKeys);
    expect(onApplied).toHaveBeenCalledExactlyOnceWith({
      choice: "speakerB", actorKeys: cast.pair.map(actor => actor.key), aspectRatio: 9 / 16,
      view: { ...defaults.camera, fovDegrees: 30 },
    });
    models[1].id = "replacement";
    fireEvent.click(previous());
    expect(choose).toHaveBeenCalledTimes(2);
    expect(choose).toHaveBeenLastCalledWith(actorKeys);
    expect(resolveStageCast(castHost, actorKeys)).toMatchObject({ stale: true, pair: [] });
    expect(request).toHaveBeenCalledOnce();
    expect(onApplied).toHaveBeenLastCalledWith();
    expect(screen.getByRole("status").textContent).toContain("구도만");
    models[1].id = "b";
    h.readyCloneIds = new Set(["a"]);
    fireEvent.click(next());
    expect(request).toHaveBeenCalledOnce();
    h.readyCloneIds = new Set(["a", "b"]);
    fireEvent.click(next());
    expect(request).toHaveBeenCalledTimes(2);
  });
});
