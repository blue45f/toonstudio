// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioSplitWipeOverlay } from "./StudioSplitWipeOverlay";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("StudioSplitWipeOverlay", () => {
  it("비율에 따라 clip-path와 라벨 백분율을 렌더링한다", () => {
    const onRatioChange = vi.fn();
    const { container } = render(
      <StudioSplitWipeOverlay
        ratio={0.35}
        onRatioChange={onRatioChange}
        leftLabel="3D 원경"
        rightLabel="선화 추출"
        leftContent={<div>LEFT</div>}
        rightContent={<div>RIGHT</div>}
      />,
    );

    const leftLayer = container.querySelector<HTMLElement>('[data-studio-split-wipe-left="true"]');
    expect(leftLayer?.style.clipPath).toBe("inset(0px 65% 0px 0px)");
    expect(leftLayer?.className).not.toContain("pointer-events-none");

    const slider = screen.getByRole("slider", { name: "3D 원경과 선화 추출 비교 분할선" });
    expect(slider.className).toContain("pointer-events-auto");
    expect(slider.getAttribute("aria-valuenow")).toBe("35");
    expect(slider.getAttribute("aria-valuetext")).toBe("3D 원경 35%, 선화 추출 65%");
    expect(screen.getByText("3D 원경")).toBeTruthy();
    expect(screen.getByText("선화 추출")).toBeTruthy();
  });

  it("키보드 화살표·Shift·Home·End 및 더블클릭으로 분할 비율을 정밀 제어한다", () => {
    const onRatioChange = vi.fn();
    render(
      <StudioSplitWipeOverlay
        ratio={0.5}
        onRatioChange={onRatioChange}
        leftLabel="전"
        rightLabel="후"
        leftContent={<span>A</span>}
        rightContent={<span>B</span>}
        ariaLabel="비교 슬라이더"
      />,
    );

    const slider = screen.getByRole("slider", { name: "비교 슬라이더" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onRatioChange).toHaveBeenLastCalledWith(0.52);

    fireEvent.keyDown(slider, { key: "ArrowLeft", shiftKey: true });
    expect(onRatioChange).toHaveBeenLastCalledWith(0.4);

    fireEvent.keyDown(slider, { key: "Home" });
    expect(onRatioChange).toHaveBeenLastCalledWith(0);

    fireEvent.keyDown(slider, { key: "End" });
    expect(onRatioChange).toHaveBeenLastCalledWith(1);

    fireEvent.doubleClick(slider);
    expect(onRatioChange).toHaveBeenLastCalledWith(0.5);
  });

  it("포인터 드래그로 컨테이너 폭 대비 비율을 계산한다", () => {
    const onRatioChange = vi.fn();
    const { container } = render(
      <StudioSplitWipeOverlay
        ratio={0.5}
        onRatioChange={onRatioChange}
        leftLabel="원본"
        rightLabel="후보정"
        leftContent={<span>L</span>}
        rightContent={<span>R</span>}
      />,
    );

    const root = container.querySelector<HTMLElement>('[data-studio-split-wipe="true"]')!;
    vi.spyOn(root, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 0,
      width: 400,
      height: 300,
      right: 500,
      bottom: 300,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });

    const slider = screen.getByRole("slider");
    fireEvent.pointerDown(slider, { pointerId: 1, clientX: 300 });
    expect(onRatioChange).toHaveBeenLastCalledWith(0.5);

    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 400 });
    expect(onRatioChange).toHaveBeenLastCalledWith(0.75);

    fireEvent.pointerUp(slider, { pointerId: 1, clientX: 400 });
    expect(root.dataset.dragging).toBe("false");
  });

  it("드래그 중 컨테이너 rect를 캐시하고 동일 프레임 pointermove를 rAF로 병합하며 리사이즈 시 무효화한다", () => {
    let nextRafId = 1;
    const rafQueue = new Map<number, FrameRequestCallback>();
    const requestFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    const cancelFrame = vi.fn((id: number) => {
      rafQueue.delete(id);
    });
    const flushFrame = () => {
      const pending = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of pending) {
        cb(performance.now());
      }
    };
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);

    const onRatioChange = vi.fn();
    const { container, unmount } = render(
      <StudioSplitWipeOverlay
        ratio={0.5}
        onRatioChange={onRatioChange}
        leftLabel="원본"
        rightLabel="후보정"
        leftContent={<span>L</span>}
        rightContent={<span>R</span>}
      />,
    );

    const root = container.querySelector<HTMLElement>('[data-studio-split-wipe="true"]')!;
    let currentRect = {
      left: 100,
      top: 0,
      width: 400,
      height: 300,
      right: 500,
      bottom: 300,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    };
    const rectSpy = vi.spyOn(root, "getBoundingClientRect").mockImplementation(() => currentRect);

    const slider = screen.getByRole("slider");
    fireEvent.pointerDown(slider, { pointerId: 1, clientX: 300 });
    expect(onRatioChange).toHaveBeenCalledTimes(1);
    expect(onRatioChange).toHaveBeenLastCalledWith(0.5);
    expect(rectSpy).toHaveBeenCalledTimes(1);

    // 첫 pointermove는 캐시된 rect로 즉시 반영하고, 같은 프레임 추가 이동은 rAF로 병합한다.
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 400 });
    expect(onRatioChange).toHaveBeenCalledTimes(2);
    expect(onRatioChange).toHaveBeenLastCalledWith(0.75);
    expect(rectSpy).toHaveBeenCalledTimes(1);

    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 420 });
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 460 });
    expect(onRatioChange).toHaveBeenCalledTimes(2);
    expect(rectSpy).toHaveBeenCalledTimes(1);

    flushFrame();
    expect(onRatioChange).toHaveBeenCalledTimes(3);
    expect(onRatioChange).toHaveBeenLastCalledWith(0.9);
    expect(rectSpy).toHaveBeenCalledTimes(1);

    // 리사이즈 발생 시 캐시된 rect가 무효화되어 다음 이동에서 새 치수를 다시 읽는다.
    currentRect = { ...currentRect, left: 0, x: 0, width: 500, right: 500 };
    window.dispatchEvent(new Event("resize"));
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 250 });
    flushFrame();
    expect(rectSpy).toHaveBeenCalledTimes(2);
    expect(onRatioChange).toHaveBeenLastCalledWith(0.5);

    // 대기 중인 이동이 있을 때 pointerUp이 오면 rAF를 취소하고 마지막 좌표를 즉시 반영한다.
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 300 });
    fireEvent.pointerUp(slider, { pointerId: 1, clientX: 300 });
    expect(cancelFrame).toHaveBeenCalled();
    expect(onRatioChange).toHaveBeenLastCalledWith(0.6);
    expect(root.dataset.dragging).toBe("false");

    // 드래그 중 언마운트 시 예약된 rAF를 정리한다.
    fireEvent.pointerDown(slider, { pointerId: 2, clientX: 250 });
    fireEvent.pointerMove(slider, { pointerId: 2, clientX: 350 });
    const cancelCountBeforeUnmount = cancelFrame.mock.calls.length;
    unmount();
    expect(cancelFrame.mock.calls.length).toBeGreaterThan(cancelCountBeforeUnmount);
  });
});
