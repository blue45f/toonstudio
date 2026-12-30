// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioFrameAnimationPanel } from "../StudioFrameAnimationPanel";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function start(loop = true) {
  vi.useFakeTimers({ toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  const frames = ["start", "middle", "end"].map(id => ({ id, src: `/${id}.png`, durationMs: 100 }));
  const navigate = vi.fn();
  const edit = vi.fn();
  function Host() {
    const [id, setId] = useState("start");
    return <StudioFrameAnimationPanel
      title="등굣길" onClose={vi.fn()} onFramesChange={edit} onSettingsChange={vi.fn()}
      onActiveFrameChange={next => { navigate(next); setId(next); }}
      onCaptureFrame={vi.fn()} onRemoveAnimation={vi.fn()} onOnionSkinChange={vi.fn()}
      onionSkin={{ enabled: false, prevCount: 1, nextCount: 1, opacity: 0.35, tint: true }}
      element={{ id: "cell", src: `/${id}.png`, width: 400, height: 600, rotation: 0,
        frames, activeFrameId: id, frameFps: 10, frameLoop: loop }}
    />;
  }
  render(<Host />);
  fireEvent.click(screen.getByRole("button", { name: "프레임 애니메이션 재생" }));
  act(() => vi.advanceTimersByTime(132));
  expect(screen.getByAltText("프레임 미리보기").getAttribute("src")).toBe("/middle.png");
  expect(navigate).not.toHaveBeenCalled();
  expect(edit).not.toHaveBeenCalled();
  return { navigate, edit };
}

it("보고 있던 그림을 정지한 뒤 그 프레임의 시간만 바꾼다", () => {
  const { navigate, edit } = start();
  expect(screen.getByRole("button", { name: "프레임 삭제" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "프레임 애니메이션 정지" }));
  act(() => vi.advanceTimersByTime(600));
  expect(navigate.mock.calls).toEqual([["middle"]]);
  expect(screen.getByRole("option", { name: "프레임 2", selected: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "프레임 삭제" }).hasAttribute("disabled")).toBe(false);
  fireEvent.change(screen.getByLabelText(/이 프레임만 다르게/), { target: { value: "450" } });
  expect(edit).toHaveBeenCalledWith([
    expect.objectContaining({ id: "start", durationMs: 100 }),
    expect.objectContaining({ id: "middle", durationMs: 450 }),
    expect.objectContaining({ id: "end", durationMs: 100 }),
  ]);
});

it("재생 중 직접 누른 프레임에 멈추고 방향키로 한 장씩 옮긴다", () => {
  const { navigate, edit } = start();
  const last = screen.getByRole("option", { name: "프레임 3" });
  fireEvent.click(last);
  act(() => vi.advanceTimersByTime(500));
  expect(last.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByAltText("프레임 미리보기").getAttribute("src")).toBe("/end.png");
  fireEvent.keyDown(last, { key: "ArrowLeft" });
  expect(document.activeElement).toBe(screen.getByRole("option", { name: "프레임 2", selected: true }));
  expect(navigate.mock.calls).toEqual([["end"], ["middle"]]);
  expect(edit).not.toHaveBeenCalled();
});

it("한 번만 재생하면 마지막 프레임에 한 번만 멈춘다", () => {
  const { navigate } = start(false);
  act(() => vi.advanceTimersByTime(1000));
  expect(navigate.mock.calls).toEqual([["end"]]);
  expect(screen.getByRole("option", { name: "프레임 3", selected: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "프레임 애니메이션 재생" })).toBeTruthy();
});
