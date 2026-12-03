// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePointerTilt } from "./use-pointer-tilt";

let reducedMotion = false;
let finePointer = true;

function TiltHarness({
  maxTilt = 6,
  disabled = false,
  perspectivePx,
  enableSpecularRim,
}: {
  readonly maxTilt?: number;
  readonly disabled?: boolean;
  readonly perspectivePx?: number;
  readonly enableSpecularRim?: boolean;
}) {
  const tilt = usePointerTilt<HTMLDivElement>({
    maxTilt,
    disabled,
    perspectivePx,
    enableSpecularRim,
  });
  return (
    <div
      ref={tilt.ref}
      {...tilt.handlers}
      data-testid="tilt-box"
    >
      Tilt surface
    </div>
  );
}

beforeEach(() => {
  reducedMotion = false;
  finePointer = true;
  document.documentElement.removeAttribute("data-design-theme");
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(16);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches:
      query.includes("prefers-reduced-motion: reduce")
        ? reducedMotion
        : query.includes("hover: hover")
          ? finePointer
          : false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-design-theme");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubBoxRect(element: HTMLElement) {
  element.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("usePointerTilt", () => {
  it("정밀 포인터 이동 시 틸트·광택·시차 CSS 변수를 갱신하고 이탈 시 0deg로 복원한다", () => {
    render(<TiltHarness maxTilt={6} />);
    const box = screen.getByTestId("tilt-box");
    stubBoxRect(box);

    fireEvent.pointerEnter(box, { pointerType: "mouse" });
    fireEvent.pointerMove(box, { clientX: 160, clientY: 20, pointerType: "mouse" });

    expect(box.dataset.tiltActive).toBe("true");
    expect(box.style.getPropertyValue("--tilt-rx")).toBe("3.60deg");
    expect(box.style.getPropertyValue("--tilt-ry")).toBe("3.60deg");
    expect(box.style.getPropertyValue("--sheen-x")).toBe("80.0%");
    expect(box.style.getPropertyValue("--sheen-y")).toBe("20.0%");
    expect(box.style.getPropertyValue("--stage-px")).toBe("0.600");
    expect(box.style.getPropertyValue("--stage-py")).toBe("-0.600");

    fireEvent.pointerLeave(box);
    expect(box.dataset.tiltActive).toBe("false");
    expect(box.style.getPropertyValue("--tilt-rx")).toBe("0deg");
    expect(box.style.getPropertyValue("--tilt-ry")).toBe("0deg");
    expect(box.style.getPropertyValue("--stage-px")).toBe("0");
  });

  it("prefers-reduced-motion: reduce 또는 contrast 테마에서는 틸트를 비활성화한다", () => {
    reducedMotion = true;
    const { rerender } = render(<TiltHarness maxTilt={6} />);
    const box = screen.getByTestId("tilt-box");
    stubBoxRect(box);

    fireEvent.pointerEnter(box, { pointerType: "mouse" });
    fireEvent.pointerMove(box, { clientX: 180, clientY: 10, pointerType: "mouse" });
    expect(box.style.getPropertyValue("--tilt-rx")).toBe("");

    reducedMotion = false;
    document.documentElement.setAttribute("data-design-theme", "contrast");
    rerender(<TiltHarness maxTilt={6} />);
    fireEvent.pointerMove(box, { clientX: 180, clientY: 10, pointerType: "mouse" });
    expect(box.style.getPropertyValue("--tilt-rx")).toBe("");
  });

  it("disabled가 true로 전환되면 즉시 0deg 원점으로 되돌린다", () => {
    const { rerender } = render(<TiltHarness maxTilt={6} disabled={false} />);
    const box = screen.getByTestId("tilt-box");
    stubBoxRect(box);

    fireEvent.pointerMove(box, { clientX: 150, clientY: 25, pointerType: "mouse" });
    expect(box.style.getPropertyValue("--tilt-ry")).toBe("3.00deg");

    rerender(<TiltHarness maxTilt={6} disabled={true} />);
    expect(box.style.getPropertyValue("--tilt-rx")).toBe("0deg");
    expect(box.style.getPropertyValue("--tilt-ry")).toBe("0deg");
  });

  it("perspectivePx와 enableSpecularRim=false 옵션을 하위 호환 형태로 반영한다", () => {
    render(<TiltHarness maxTilt={4} perspectivePx={1100} enableSpecularRim={false} />);
    const box = screen.getByTestId("tilt-box");
    stubBoxRect(box);

    fireEvent.pointerMove(box, { clientX: 150, clientY: 25, pointerType: "mouse" });
    expect(box.style.getPropertyValue("--stage-perspective")).toBe("1100px");
    expect(box.dataset.specularRim).toBe("false");
    expect(box.style.getPropertyValue("--sheen-x")).toBe("");
    expect(box.style.getPropertyValue("--sheen-y")).toBe("");
  });
});
