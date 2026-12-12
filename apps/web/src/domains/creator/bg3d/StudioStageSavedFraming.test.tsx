// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, type StudioBg3dShot,
} from "./studio-bg3d-scene-document";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";
import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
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

function setup(shots: StudioBg3dShot[] = [first], dialoguePair?: StageDialoguePair) {
  const live = { zoom: 1.25, fovDegrees: 50, twoPointLocked: true };
  const apply = vi.fn();
  const h = {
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
  const view = (busy: boolean) => <StudioStageSavedFraming h={h} busy={busy} dialoguePair={dialoguePair} onApplied={onApplied} />;
  const { rerender } = render(view(false));
  return { h, live, apply, onApplied, refresh: (busy = false) => rerender(view(busy)) };
}

afterEach(cleanup);

describe("장면 도우미의 저장 구도", () => {
  it("정밀 편집에서 컷 전체를 적용할 때는 저장 시 풍경이 없었던 상태까지 기억한다", () => {
    const scene = { ...defaults, background: { ...defaults.background, skyPresetId: "apricot" } };
    const captured = captureStudioBg3dShot(scene, { id: "simple", name: "원경 없음" });
    expect(captured?.shots?.[0].background?.stageScenery).toBe("plain");
    expect(applyStudioBg3dShot(captured, "simple")?.background).not.toHaveProperty("stageScenery");
    const withSkyline = { ...captured, background: { ...scene.background, stageScenery: "skyline" } };
    expect(applyStudioBg3dShot(withSkyline, "simple")?.background.stageScenery).toBe("plain");
  });

  it("구도는 컷의 카메라만 기록해 물체와 배경을 바꿔도 이전 상태를 강제하지 않는다", () => {
    const captured = captureStudioBg3dShot(defaults, { id: "close", name: "주인공" }, "camera");
    const shot = captured?.shots?.[0];
    expect(Object.keys(shot ?? {}).sort()).toEqual(["camera", "id", "name"]);
    expect(shot?.camera).toMatchObject({ ...defaults.camera, twoPointLocked: false });
    const later = { ...captured, background: { ...defaults.background, skyPresetId: "lilac", stageScenery: "park" },
      camera: { ...defaults.camera, fovDegrees: 81 } };
    const recalled = applyStudioBg3dShot(later, "close");
    expect(recalled?.camera.fovDegrees).toBe(defaults.camera.fovDegrees);
    expect(recalled?.background).toEqual(later.background);
  });

  it("현재 구도는 원고의 기존 컷 목록에 저장하고, 다시 쓸 때는 카메라만 한 번 바꾼다", () => {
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

describe("저장한 구도 표시와 순환", () => {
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
    Object.assign(h, castHost, { framingPreviews: { images: [], request, remove: vi.fn() } });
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
    });
    models[1].id = "replacement";
    fireEvent.click(previous());
    expect(choose).toHaveBeenCalledOnce();
    expect(onApplied).toHaveBeenLastCalledWith();
    expect(screen.getByRole("status").textContent).toContain("카메라만");
  });
});
