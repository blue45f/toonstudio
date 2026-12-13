// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { StudioStageFramingTrace, StudioStageFramingTraceBoundary, StudioStageFramingTraceFrame } from "./StudioStageFramingTrace";
import { StudioStageGuidePicker } from "./StudioStageGuidePicker";

const toggle = () => screen.getByRole("button", { name: "흑백으로 확인" });
const active = (canvas: HTMLCanvasElement) => canvas.classList.contains("grayscale");
const fixtures: HTMLElement[] = [];

function setup() {
  const host = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.className = "main";
  const hud = document.createElement("canvas");
  host.append(canvas, hud);
  document.body.append(host);
  fixtures.push(host);
  const onChange = vi.fn();
  const state: { enabled: boolean; busy: boolean; framing: boolean; scope: string; colorCanvas: HTMLCanvasElement | null } = {
    enabled: true, busy: false, framing: true, scope: "a", colorCanvas: canvas,
  };
  const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 320, viewportHeight: 254, aspectRatio: 9 / 16 });
  if (!frame) throw new Error("원고에 넣을 프레임이 필요합니다.");
  const view = () => {
    return (
      <StudioStageFramingTraceBoundary enabled={state.enabled}>
        {state.framing && <StudioStageGuidePicker key={state.scope} busy={state.busy} active="none" onChange={onChange} />}
        <StudioStageFramingTrace ratio={9 / 16} canShow={() => true} cards={[{
          shot: { id: "portrait", name: "표정", camera: { fovDegrees: 30 } }, label: "표정", cache: undefined, previewKey: "portrait",
          image: { shotId: "portrait", url: "blob:portrait", width: 144, height: 256, stale: false, byteLength: 500 },
        }]} />
        {createPortal(<StudioStageFramingTraceFrame frame={frame} colorCanvas={state.colorCanvas} />, host)}
      </StudioStageFramingTraceBoundary>
    );
  };
  const { rerender, unmount } = render(view());
  return { host, canvas, hud, state, refresh: () => rerender(view()), onChange, unmount };
}

afterEach(() => {
  cleanup();
  for (const node of fixtures.splice(0)) node.remove();
  vi.restoreAllMocks();
});

describe("장면 도우미의 화면 명암 확인", () => {
  it("원고 색이나 비교 컷, HUD, 안내선을 건드리지 않고 주 캔버스 표시만 되돌린다", () => {
    const { host, canvas, hud, onChange } = setup();
    const context = vi.spyOn(canvas, "getContext");
    const readPixels = vi.spyOn(canvas, "toDataURL");
    fireEvent.click(screen.getByTestId("stage-dialogue-toggle"));
    fireEvent.change(screen.getByTestId("stage-framing-trace-select"), { target: { value: "portrait" } });
    const overlay = screen.getByTestId("stage-framing-trace-overlay");
    const guides = screen.getByTestId("stage-dialogue-guide-overlay");
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(toggle().textContent).toContain("원래 색으로");
    expect(toggle().textContent).toContain("원고와 비교 컷은 그대로");
    expect(host.querySelectorAll(".grayscale")).toHaveLength(1);
    expect(active(canvas)).toBe(true);
    expect(active(hud)).toBe(false);
    expect(overlay.closest(".grayscale")).toBeNull();
    expect(guides.closest(".grayscale")).toBeNull();
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(canvas.className).toBe("main");
    expect(screen.getByTestId("stage-framing-trace-overlay")).toBe(overlay);
    expect(screen.getByTestId("stage-dialogue-guide-overlay")).toBe(guides);
    expect(context).not.toHaveBeenCalled();
    expect(readPixels).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("촬영, 렌더러 사용 불가, 작업 전환, 원고 교체, 닫기 뒤에는 원래 색으로 돌아온다", () => {
    const { canvas, state, refresh, unmount } = setup();
    for (const key of ["enabled", "busy", "framing"] as const) {
      fireEvent.click(toggle());
      expect(active(canvas)).toBe(true);
      state[key] = !state[key];
      refresh();
      expect(active(canvas)).toBe(false);
      expect(screen.queryByTestId("stage-value-toggle")).toBeNull();
      state[key] = !state[key];
      refresh();
      expect(toggle().getAttribute("aria-pressed")).toBe("false");
    }
    fireEvent.click(toggle());
    state.colorCanvas = null;
    refresh();
    expect(active(canvas)).toBe(false);
    expect(screen.queryByTestId("stage-value-toggle")).toBeNull();
    state.colorCanvas = canvas;
    refresh();
    fireEvent.click(toggle());
    state.scope = "b";
    refresh();
    expect(active(canvas)).toBe(false);
    fireEvent.click(toggle());
    unmount();
    expect(canvas.className).toBe("main");
  });

  it("같은 뷰의 새 장치나 다른 편집기 캔버스로 흑백 상태를 넘기지 않는다", () => {
    const { host, canvas, state, refresh } = setup();
    fireEvent.click(toggle());
    const next = document.createElement("canvas");
    host.append(next);
    state.colorCanvas = next;
    refresh();
    expect(active(canvas)).toBe(false);
    expect(active(next)).toBe(false);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle());
    expect(active(next)).toBe(true);
    const foreign = document.createElement("canvas");
    document.body.append(foreign);
    fixtures.push(foreign);
    state.colorCanvas = foreign;
    refresh();
    expect(active(next)).toBe(false);
    expect(active(foreign)).toBe(false);
    expect(screen.queryByTestId("stage-value-toggle")).toBeNull();
  });

  it("탭을 가리거나 그래픽 컨텍스트를 잃으면 다시 켜기 전까지 표시를 중단한다", () => {
    const { canvas } = setup();
    fireEvent.click(toggle());
    fireEvent(canvas, new Event("webglcontextlost"));
    expect(active(canvas)).toBe(false);
    fireEvent.click(toggle());
    expect(active(canvas)).toBe(true);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    expect(active(canvas)).toBe(false);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
  });
});
