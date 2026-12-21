// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StudioStagePortraitReview } from "./StudioStagePortraitReview";
import { readPortraitReview } from "./studio-bg3d-camera-composition";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

const camera = createDefaultStudioBg3dSceneDocument().camera;
const shot = { camera, usedFullBodyFallback: false, portraitVisibility: "overlap" } as const;

function setup() {
  const move = vi.fn<(_signal: AbortSignal) => Promise<boolean>>();
  const completed = vi.fn();
  const source = { key: "온실", view: camera };
  const h = {
    viewportApiRef: { current: { readFramingState: () => ({ view: source.view, viewportAspect: 1 }) } },
    readLocationAlignment: () => ({ key: source.key, move }),
  };
  const review = () => readPortraitReview({ ...shot, camera: source.view }, h.readLocationAlignment)!;
  const first = review();
  const ui = (next = first, disabled = false) =>
    <StudioStagePortraitReview h={h} review={next} disabled={disabled} onMoved={completed} />;
  const { unmount, rerender } = render(ui());
  const button = () => screen.getByRole("button", { name: "발밑에 장소 다시 맞추기" });
  return { source, completed, move, button, unmount, render: () => rerender(ui()), update: () => rerender(ui(review())) };
}

describe("구도를 확인한 인물에게만 장소를 다시 맞추기", () => {
  it("시야를 판정할 수 없거나 가리지 않으면 장소 이동을 제안하지 않는다", () => {
    const read = vi.fn();
    for (const status of ["clear", "unknown", undefined] as const) {
      expect(readPortraitReview({ ...shot, portraitVisibility: status }, read)).toBeUndefined();
    }
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["카메라", "장소"])("%s가 바뀐 직후 같은 안내에서 누른 이동을 거절한다", field => {
    const { button, move, source, render: show } = setup();
    const action = button();
    if (field === "장소") source.key = "등대";
    else source.view = { ...camera, fovDegrees: camera.fovDegrees + 1 };
    fireEvent.click(action);
    show();
    expect(move).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each(["다음 구도", "닫기"])("작업 중 %s로 넘어가면 이전 명령과 응답을 무효화한다", async action => {
    const { button, move, completed, source, update, unmount } = setup();
    const pending = Promise.withResolvers<boolean>();
    move.mockReturnValueOnce(pending.promise);
    fireEvent.click(button());
    const [signal] = move.mock.calls[0];
    expect(signal.aborted).toBe(false);
    expect(screen.getByRole("button")).toHaveProperty("disabled", true);
    if (action === "닫기") unmount();
    else {
      source.key = "다른 온실";
      update();
      expect(button()).toHaveProperty("disabled", false);
    }
    expect(signal.aborted).toBe(true);
    await act(async () => { pending.resolve(true); await pending.promise; });
    expect(completed).not.toHaveBeenCalled();
  });

  it("실패해도 같은 장면에서 다시 시도할 수 있다", async () => {
    const { button, move, completed } = setup();
    move.mockRejectedValueOnce(new Error("배경을 준비하지 못했습니다.")).mockResolvedValueOnce(true);
    await act(async () => { fireEvent.click(button()); });
    expect(completed).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(button()); });
    expect(completed).toHaveBeenCalledOnce();
  });
});
