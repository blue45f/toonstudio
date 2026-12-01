// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShimmerTitle } from "./shimmer-title";

const fxMocks = vi.hoisted(() => ({
  playSfx: vi.fn(),
  resumeAudio: vi.fn(),
  triggerParticleBurst: vi.fn(),
}));

vi.mock("@toonstudio/core/fx", () => fxMocks);

function mockReducedMotion(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("ShimmerTitle 접근성·모션 하드닝", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReducedMotion(false);
  });

  afterEach(() => {
    cleanup();
  });

  it("as='h1'|'h2'|'h3' 일 때 헤딩 시맨틱을 유지하고 내부 button 으로 상호작용을 위임한다", () => {
    render(<ShimmerTitle as="h2">핵심 색인</ShimmerTitle>);

    const heading = screen.getByRole("heading", { level: 2, name: "핵심 색인" });
    expect(heading.tagName).toBe("H2");
    expect(heading.getAttribute("role")).toBeNull();

    const button = screen.getByRole("button", { name: "핵심 색인" });
    expect(button.tagName).toBe("BUTTON");
    expect(heading.contains(button)).toBe(true);
    expect(button.className).toContain("motion-reduce:active:scale-100");
  });

  it("우클릭·터치 스크롤 pointerDown 은 무시하고 좌클릭 마우스에서만 발화한다", () => {
    render(<ShimmerTitle>한 권의 색인</ShimmerTitle>);
    const target = screen.getByRole("button", { name: "한 권의 색인" });

    fireEvent.pointerDown(target, { button: 2, pointerType: "mouse" });
    fireEvent.pointerDown(target, { button: 0, pointerType: "touch" });
    expect(fxMocks.playSfx).not.toHaveBeenCalled();
    expect(fxMocks.triggerParticleBurst).not.toHaveBeenCalled();

    fireEvent.pointerDown(target, { button: 0, pointerType: "mouse", clientX: 40, clientY: 50 });
    expect(fxMocks.resumeAudio).toHaveBeenCalledTimes(1);
    expect(fxMocks.playSfx).toHaveBeenCalledWith("pop");
    expect(fxMocks.triggerParticleBurst).toHaveBeenCalledTimes(1);
  });

  it("prefers-reduced-motion: reduce 환경에서는 파티클과 효과음을 발화하지 않는다", () => {
    mockReducedMotion(true);
    render(<ShimmerTitle as="h1">정적 제목</ShimmerTitle>);

    const button = screen.getByRole("button", { name: "정적 제목" });
    fireEvent.pointerDown(button, { button: 0, pointerType: "mouse", clientX: 10, clientY: 10 });
    fireEvent.keyDown(button, { key: "Enter" });

    expect(fxMocks.resumeAudio).not.toHaveBeenCalled();
    expect(fxMocks.playSfx).not.toHaveBeenCalled();
    expect(fxMocks.triggerParticleBurst).not.toHaveBeenCalled();
  });

  it("키보드 반복 입력(repeat)과 자식 버블링 이벤트는 무시하고 직접 단발 입력만 발화한다", () => {
    render(
      <ShimmerTitle>
        <span data-testid="inner-child">내부 텍스트</span>
      </ShimmerTitle>,
    );
    const button = screen.getByRole("button", { name: "내부 텍스트" });

    fireEvent.keyDown(button, { key: "Enter", repeat: true });
    fireEvent.keyDown(screen.getByTestId("inner-child"), { key: "Enter" });
    expect(fxMocks.playSfx).not.toHaveBeenCalled();

    fireEvent.keyDown(button, { key: " " });
    expect(fxMocks.playSfx).toHaveBeenCalledTimes(1);
    expect(fxMocks.triggerParticleBurst).toHaveBeenCalledTimes(1);
  });
});
