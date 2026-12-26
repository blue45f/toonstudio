// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { StudioBg3dShotThumbnail } from "./studio-bg3d-shot-thumbnail-cache";
import { StudioStageFramingTraceBoundary, StudioStageFramingTraceFrame } from "./StudioStageFramingTrace";
import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import { useStageFramingSelection } from "./useStageFramingNavigation";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";

const portrait: StudioBg3dShot = {
  id: "a", name: "화자", camera: { fovDegrees: 32 }, output: { exportAspectRatio: 9 / 16 },
  dialogue: { actorKeys: ["a", "b"], subject: "first", firstOnLeft: true },
};
const other: StudioBg3dShot = { ...portrait, id: "b", camera: { fovDegrees: 35 } };
const wide: StudioBg3dShot = { ...portrait, id: "wide", name: "교실", output: { exportAspectRatio: 16 / 9 } };
const shots: StudioBg3dShot[] = [portrait, other, wide, { id: "lights", name: "조명" }];
const image: StudioBg3dShotThumbnail = {
  shotId: stageFramingPreviewKey(portrait), width: 144, height: 256, url: "blob:portrait", stale: false, byteLength: 300,
};
const wideImage = { ...image, shotId: stageFramingPreviewKey(wide), url: "blob:wide", width: 256, height: 144 };
const select = () => screen.getByRole("combobox", { name: "구도 겹쳐 보기" });
const choose = (id = portrait.id) => fireEvent.change(select(), { target: { value: id } });
const overlay = () => screen.queryByTestId("stage-framing-trace-overlay");
const frame = () => screen.getByTestId("stage-framing-trace-frame");

function setup() {
  const h = {
    open: true, isCapturing: false, sharedStageSessionScopeKey: "session-a", cutDocumentKey: "cut-a", cutWorkId: "work-a",
    savedShots: shots, ltExportAspectRatio: 9 / 16 as number | null, immersiveSceneActive: false,
    updateCameraLens: vi.fn(() => true), captureCurrentFraming: vi.fn(),
    framingPreviews: { images: [image, wideImage], request: vi.fn(), remove: vi.fn() },
    shotThumbnails: { images: new Array<StudioBg3dShotThumbnail>(), remove: vi.fn() },
  };
  const state = { enabled: true, viewport: true, panel: true, busy: false, width: 960, height: 640 };
  const onApplied = vi.fn();
  function View() {
    const selection = useStageFramingSelection(h);
    const crop = resolveStudioBg3dCaptureFrame({
      viewportWidth: state.width, viewportHeight: state.height, aspectRatio: h.ltExportAspectRatio,
    });
    return (
      <StudioStageFramingTraceBoundary enabled={state.enabled}>
        {state.panel && <StudioStageSavedFraming h={h} selection={selection} busy={state.busy} onApplied={onApplied} />}
        {createPortal(
          <div data-testid="viewport">
            <canvas />
            {state.viewport && crop && <StudioStageFramingTraceFrame frame={crop} />}
          </div>, document.body,
        )}
      </StudioStageFramingTraceBoundary>
    );
  }
  const { rerender } = render(<View />);
  return { h, state, onApplied, refresh: () => rerender(<View />) };
}

afterEach(cleanup);

describe("구도 겹쳐 보기", () => {
  it("일반 구도는 세로 삽입 영역에 겹치고, 비율 변경 후 카메라를 다시 불러왔을 때만 촬영한다", () => {
    const { h, state, refresh } = setup();
    const shot: StudioBg3dShot = { id: "walk", name: "산책", camera: { fovDegrees: 35 } };
    state.width = 1600;
    state.height = 960;
    h.savedShots = [shot];
    h.framingPreviews.images = [{ ...image, shotId: stageFramingPreviewKey(shot, 9 / 16) }];
    refresh();
    const recall = screen.getByRole("button", { name: "산책 구도 불러오기" });
    choose(shot.id);
    expect(overlay()?.getAttribute("src")).toBe(image.url);
    expect(frame().style).toMatchObject({ left: "530px", top: "0px", width: "540px", height: "960px" });
    fireEvent.click(recall);
    expect(h.framingPreviews.request).not.toHaveBeenCalled();
    h.ltExportAspectRatio = 16 / 9;
    refresh();
    expect(overlay()).toBeNull();
    expect(recall.querySelector("img")).toBeNull();
    expect(select()).toHaveProperty("disabled", true);
    h.updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(recall);
    expect(h.framingPreviews.request).not.toHaveBeenCalled();
    fireEvent.click(recall);
    expect(h.framingPreviews.request).toHaveBeenCalledExactlyOnceWith(shot.id);
    h.framingPreviews.images = [{ ...wideImage, shotId: stageFramingPreviewKey(shot, 16 / 9) }];
    refresh();
    choose(shot.id);
    expect(overlay()?.getAttribute("src")).toBe(wideImage.url);
    expect(shot).not.toHaveProperty("output");
  });

  it("출력 캔버스 밖의 세로 프레임에만 기준 이미지를 겹치고 다른 구도를 불러와도 같은 이미지를 유지한다", () => {
    const { h, onApplied, refresh } = setup();
    const viewport = screen.getByTestId("viewport");
    const canvas = viewport.querySelector("canvas");
    const before = JSON.stringify(h.savedShots);
    expect(overlay()).toBeNull();
    choose();
    const picture = screen.getByTestId("stage-framing-trace-overlay");
    expect(frame().parentElement).toBe(viewport);
    expect(frame().contains(picture)).toBe(true);
    expect(frame().style).toMatchObject({ left: "300px", top: "0px", width: "360px", height: "640px" });
    expect(frame().classList.contains("pointer-events-none")).toBe(true);
    expect(picture.classList.contains("object-contain")).toBe(true);
    expect(picture.getAttribute("aria-hidden")).toBe("true");
    expect(picture.getAttribute("src")).toBe(image.url);
    expect(picture.style.opacity).toBe("0");
    Object.defineProperties(picture, { naturalWidth: { value: 144 }, naturalHeight: { value: 256 } });
    fireEvent.load(picture);
    expect(picture.style.opacity).toBe("0.26");
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(h.framingPreviews.request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "#2 · 화자 구도 불러오기" }));
    refresh();
    expect(overlay()).toBe(picture);
    expect(onApplied).toHaveBeenCalledOnce();
    expect(h.framingPreviews.request).toHaveBeenCalledExactlyOnceWith(other.id);
    fireEvent.click(screen.getByRole("button", { name: "겹쳐 보기 끄기" }));
    expect(overlay()).toBeNull();
    expect(document.activeElement).toBe(select());
    expect(viewport.querySelector("canvas")).toBe(canvas);
    expect(canvas?.childElementCount).toBe(0);
    expect(h.captureCurrentFraming).not.toHaveBeenCalled();
    expect(h.updateCameraLens).toHaveBeenCalledOnce();
    expect(JSON.stringify(h.savedShots)).toBe(before);
  });

  it("동명 컷과 이미지·구도 누락 및 비율 차이를 구분하고 가로 프레임은 위아래로 맞춘다", () => {
    const { h, refresh } = setup();
    const options = () => within(select()).getAllByRole("option");
    expect(options().map(option => option.textContent)).toEqual([
      "끄기", "#1 · 화자", "#2 · 화자 · 미리보기 없음", "교실 · 비율 다름", "조명 · 구도 없음",
    ]);
    expect(options().map(option => option.hasAttribute("disabled"))).toEqual([false, false, true, true, true]);
    choose(wide.id);
    expect(overlay()).toBeNull();
    choose();
    h.ltExportAspectRatio = 16 / 9;
    refresh();
    expect(overlay()).toBeNull();
    choose(wide.id);
    expect(overlay()?.getAttribute("src")).toBe(wideImage.url);
    expect(frame().style).toMatchObject({ left: "0px", top: "50px", width: "960px", height: "540px" });
    h.framingPreviews.images = [image];
    refresh();
    expect(overlay()).toBeNull();
    expect(select().hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/현재 삽입 비율과 맞는/)).toBeTruthy();
    h.framingPreviews.images = [];
    refresh();
    expect(screen.getByText(/현재 구도를 저장해/)).toBeTruthy();
  });

  it("수동 썸네일이 오래되면 다른 이미지로 바꾸지 않고, 캐시 교체·삭제·깨진 이미지의 잔상을 지운다", () => {
    const { h, refresh } = setup();
    const manual = { ...image, shotId: portrait.id, url: "blob:manual" };
    h.shotThumbnails.images = [manual];
    refresh();
    choose();
    expect(overlay()?.getAttribute("src")).toBe(manual.url);
    h.shotThumbnails.images = [{ ...manual, stale: true }];
    refresh();
    expect(overlay()).toBeNull();
    choose();
    expect(overlay()?.getAttribute("src")).toBe(image.url);
    h.framingPreviews.images = [{ ...image, url: "blob:new" }];
    refresh();
    expect(overlay()).toBeNull();
    h.framingPreviews.images = [image];
    refresh();
    expect(overlay()).toBeNull();
    choose();
    h.savedShots = [other, wide];
    refresh();
    h.savedShots = shots;
    refresh();
    expect(overlay()).toBeNull();
    choose();
    fireEvent.error(screen.getByTestId("stage-framing-trace-overlay"));
    expect(h.framingPreviews.remove).toHaveBeenCalledExactlyOnceWith(image.shotId, image.url);
    expect(h.shotThumbnails.remove).not.toHaveBeenCalled();
    expect(overlay()).toBeNull();
  });

  it("원고·세션·화면·탭·촬영 상태가 바뀌면 다시 돌아와도 이전 선택을 표시하지 않는다", () => {
    const { h, state, refresh } = setup();
    const reset = (change: () => void, restore?: () => void) => {
      choose();
      expect(overlay()).toBeTruthy();
      change();
      refresh();
      expect(overlay()).toBeNull();
      restore?.();
      refresh();
      expect(overlay()).toBeNull();
    };
    reset(() => { h.cutDocumentKey = "cut-b"; });
    reset(() => { h.cutWorkId = "work-b"; });
    reset(() => { h.sharedStageSessionScopeKey = "session-b"; });
    reset(() => { state.width = 1200; });
    reset(() => { state.enabled = false; }, () => { state.enabled = true; });
    reset(() => { state.busy = true; }, () => { state.busy = false; });
    reset(() => { state.panel = false; }, () => { state.panel = true; });
    reset(() => { state.viewport = false; }, () => { state.viewport = true; });
    reset(() => { h.immersiveSceneActive = true; }, () => { h.immersiveSceneActive = false; });
    reset(() => { h.open = false; }, () => { h.open = true; });
    reset(() => { fireEvent(window, new Event("pagehide")); });
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    try {
      reset(() => {
        hidden.mockReturnValue(true);
        fireEvent(document, new Event("visibilitychange"));
      }, () => { hidden.mockReturnValue(false); });
    } finally { hidden.mockRestore(); }
  });

  it("도우미보다 먼저 바뀐 원고와 캐시를 선택 직전과 이미지 로딩 직후 확인한다", () => {
    const { h, refresh } = setup();
    h.savedShots = [other, wide];
    choose();
    expect(overlay()).toBeNull();
    h.savedShots = shots;
    h.isCapturing = true;
    choose();
    expect(overlay()).toBeNull();
    h.isCapturing = false;
    h.cutDocumentKey = "cut-b";
    choose();
    expect(overlay()).toBeNull();
    refresh();
    choose();
    const pending = screen.getByTestId("stage-framing-trace-overlay");
    h.framingPreviews.images = [{ ...image, url: "blob:replacement" }];
    Object.defineProperties(pending, { naturalWidth: { value: image.width }, naturalHeight: { value: image.height } });
    fireEvent.load(pending);
    expect(overlay()).toBeNull();
    expect(h.framingPreviews.remove).not.toHaveBeenCalled();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("실제 픽셀 비율까지 확인하고 썸네일 반올림만 허용한다", () => {
    const { h, refresh } = setup();
    h.ltExportAspectRatio = 2 / 3;
    const shot = { ...portrait, output: { exportAspectRatio: 2 / 3 } };
    h.savedShots = [shot];
    const rounded = { ...image, shotId: stageFramingPreviewKey(shot), width: 171 };
    h.framingPreviews.images = [{ ...rounded, width: 176 }];
    refresh();
    expect(select().hasAttribute("disabled")).toBe(true);
    h.framingPreviews.images = [rounded];
    refresh();
    choose();
    const picture = screen.getByTestId("stage-framing-trace-overlay");
    Object.defineProperties(picture, { naturalWidth: { value: 142 }, naturalHeight: { value: 256 } });
    fireEvent.load(picture);
    expect(overlay()).toBeNull();
    expect(h.framingPreviews.remove).toHaveBeenCalledExactlyOnceWith(rounded.shotId, rounded.url);
  });
});
