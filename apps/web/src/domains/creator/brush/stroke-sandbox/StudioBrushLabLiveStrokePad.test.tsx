// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBrushLabLiveStrokePad } from "./StudioBrushLabLiveStrokePad";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioBrushLabLiveStrokePad", () => {
  it("기본 면도날 G펜 시연 획과 서브픽셀 품질 텔레메트리를 렌더링하고 4종 필감 프리셋을 전환한다", () => {
    render(<StudioBrushLabLiveStrokePad lang="ko" />);

    const pad = screen.getByTestId("brush-lab-live-stroke-pad");
    expect(pad).toBeTruthy();

    const chosen = () => screen.getByRole("button", { name: /, 붓 고르기$/u }).textContent;
    const choose = (name: string) => {
      const before = chosen() ?? "";
      fireEvent.keyDown(screen.getByRole("button", { name: /, 붓 고르기$/u }), { key: "Enter" });
      expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(4);
      expect(screen.getByRole("menuitemcheckbox", { name: before }).getAttribute("aria-checked")).toBe("true");
      const item = screen.getByRole("menuitemcheckbox", { name });
      expect(item.getAttribute("aria-checked")).toBe("false");
      fireEvent.click(item);
    };
    expect(chosen()).toBe("마스터 면도날 G펜");

    const telemetry = screen.getByTestId("brush-lab-live-pad-telemetry");
    expect(telemetry.textContent).toContain("원시 샘플 11");
    expect(telemetry.textContent).toContain("보정 지연 2.6ms");

    choose("수채 번짐 워시");
    expect(chosen()).toBe("수채 번짐 워시");
    expect(telemetry.textContent).toContain("보정 지연 3.4ms");

    choose("셀 음영 칼단면");
    expect(chosen()).toBe("셀 음영 칼단면");
    expect(telemetry.textContent).toContain("보정 지연 2.9ms");

    choose("로판 안광 글로우");
    expect(chosen()).toBe("로판 안광 글로우");
    expect(telemetry.textContent).toContain("보정 지연 3.1ms");
  });

  it("포인터 스트로크 입력·캔버스 지우기·시연 획 재생·두께 및 테이퍼 조절이 2D 컨텍스트 유무와 무관하게 동작한다", () => {
    const clearRect = vi.fn();
    const beginPath = vi.fn();
    const arc = vi.fn();
    const fill = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      (() =>
        ({
          clearRect,
          beginPath,
          arc,
          fill,
          fillStyle: "#000",
          globalAlpha: 1,
        }) as unknown as CanvasRenderingContext2D) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    );

    render(<StudioBrushLabLiveStrokePad lang="ko" />);
    expect(clearRect).toHaveBeenCalled();
    expect(fill).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("brush-lab-live-pad-clear-btn"));
    expect(screen.getByTestId("brush-lab-live-pad-telemetry").textContent).toContain(
      "원시 샘플 0 → 정제 스탬프 0",
    );

    fireEvent.click(screen.getByLabelText("테스트 브러시 크기 키우기"));
    expect(screen.getByTestId("brush-lab-live-stroke-pad").textContent).toContain("12px");
    fireEvent.click(screen.getByLabelText("테스트 브러시 크기 줄이기"));
    expect(screen.getByTestId("brush-lab-live-stroke-pad").textContent).toContain("10px");

    fireEvent.click(screen.getByRole("button", { name: "75%" }));
    expect(screen.getByRole("button", { name: "75%" }).getAttribute("aria-pressed")).toBe("true");

    const canvas = screen.getByTestId("brush-lab-live-pad-canvas");
    fireEvent.pointerDown(canvas, { pointerId: 7, pointerType: "pen", pressure: 0.72, clientX: 40, clientY: 50, timeStamp: 100 });
    fireEvent.pointerMove(canvas, { pointerId: 7, pointerType: "pen", pressure: 0.85, clientX: 110, clientY: 68, timeStamp: 116 });
    fireEvent.pointerMove(canvas, { pointerId: 7, pointerType: "pen", pressure: 0.24, clientX: 196, clientY: 42, timeStamp: 132 });
    fireEvent.pointerUp(canvas, { pointerId: 7, pointerType: "pen", pressure: 0.1, clientX: 196, clientY: 42, timeStamp: 140 });

    expect(screen.getByTestId("brush-lab-live-pad-telemetry").textContent).toContain("원시 샘플 3");

    fireEvent.click(screen.getByTestId("brush-lab-live-pad-replay-btn"));
    expect(screen.getByTestId("brush-lab-live-pad-telemetry").textContent).toContain("원시 샘플 11");
  });

  it("모든 조작 버튼이 44px(min-h-11) 터치 타깃을 만족하며 en 로케일에서 한글이 0글자다", () => {
    const { container } = render(<StudioBrushLabLiveStrokePad lang="en" />);

    expect(container.textContent).not.toMatch(/[가-힣]/u);
    for (const labeled of container.querySelectorAll<HTMLElement>("[aria-label]")) {
      expect(labeled.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }

    // 붓 고르기는 공용 이름표 단추(44px 이상)이고, 고르면 붓 네 개가 나온다. 나머지는 판이 직접 그린 단추다.
    const picker = screen.getByRole("button", { name: /, Choose a brush$/u });
    expect(picker.className).toContain("more-menu__trigger");
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")].filter((button) => button !== picker);
    expect(buttons.length).toBeGreaterThanOrEqual(8);
    for (const button of buttons) {
      expect(button.className).toContain("min-h-11");
    }
    fireEvent.keyDown(picker, { key: "Enter" });
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(4);
    expect(screen.getByRole("menu").textContent).not.toMatch(/[가-힣]/u);
  });

  it("pointerdown에서 DOMRect를 캐시해 pointermove 중 재측정하지 않고 scroll·종료 시 무효화한다", () => {
    render(<StudioBrushLabLiveStrokePad lang="ko" />);
    const canvas = screen.getByTestId("brush-lab-live-pad-canvas");
    let rectTop = 20;
    const rectSpy = vi.spyOn(canvas, "getBoundingClientRect").mockImplementation(() => ({
      x: 0, y: rectTop, left: 0, top: rectTop, right: 320, bottom: rectTop + 160, width: 320, height: 160, toJSON: () => ({}),
    }));

    fireEvent.pointerDown(canvas, { pointerId: 5, pointerType: "pen", pressure: 0.7, clientX: 40, clientY: 50, timeStamp: 10 });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(canvas, { pointerId: 5, pointerType: "pen", pressure: 0.8, clientX: 90, clientY: 70, timeStamp: 20 });
    fireEvent.pointerMove(canvas, { pointerId: 5, pointerType: "pen", pressure: 0.85, clientX: 140, clientY: 80, timeStamp: 30 });
    expect(rectSpy).toHaveBeenCalledTimes(1);

    rectTop = 90;
    window.dispatchEvent(new Event("scroll"));
    fireEvent.pointerMove(canvas, { pointerId: 5, pointerType: "pen", pressure: 0.9, clientX: 190, clientY: 140, timeStamp: 40 });
    expect(rectSpy).toHaveBeenCalledTimes(2);

    fireEvent.pointerUp(canvas, { pointerId: 5, pointerType: "pen", pressure: 0.1, clientX: 190, clientY: 140, timeStamp: 50 });
    fireEvent.pointerDown(canvas, { pointerId: 6, pointerType: "pen", pressure: 0.6, clientX: 50, clientY: 120, timeStamp: 60 });
    expect(rectSpy).toHaveBeenCalledTimes(3);
    fireEvent.pointerCancel(canvas, { pointerId: 6 });
    fireEvent.pointerDown(canvas, { pointerId: 7, pointerType: "pen", pressure: 0.6, clientX: 60, clientY: 120, timeStamp: 70 });
    expect(rectSpy).toHaveBeenCalledTimes(4);
  });
});
