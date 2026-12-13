// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { StudioStageFramingTrace, StudioStageFramingTraceBoundary, StudioStageFramingTraceFrame } from "./StudioStageFramingTrace";
import { StudioStageGuidePicker } from "./StudioStageGuidePicker";

const toggle = () => screen.getByTestId("stage-dialogue-toggle");
const guide = () => screen.queryByTestId("stage-dialogue-guide-overlay");
const off = () => screen.getByRole("button", { name: "가이드 끔" });
const cells = () => within(screen.getByTestId("stage-dialogue-grid")).getAllByRole("button");
const places = () => Array.from(guide()?.querySelectorAll("[data-dialogue-cell]") ?? [], node => Number(node.getAttribute("data-dialogue-cell")));
const eye = () => screen.getByRole("slider", { name: "시선 기준선 높이" });

function setup(compare = false) {
  const onChange = vi.fn();
  const state = { open: true, enabled: true, busy: false, scope: "a", width: 320, height: 254, ratio: 9 / 16 };
  const view = () => {
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: state.width, viewportHeight: state.height, aspectRatio: state.ratio,
    });
    return (
      <StudioStageFramingTraceBoundary enabled={state.enabled}>
        <div data-studio-bg3d-workspace="simple">
          {state.open && <StudioStageGuidePicker key={state.scope} active="none" busy={state.busy} onChange={onChange} />}
          <input aria-label="다른 입력" />
          {compare && <StudioStageFramingTrace ratio={state.ratio} canShow={() => true} cards={[{
            shot: { id: "speaker", name: "화자", camera: { fovDegrees: 30 } }, label: "화자", cache: undefined, previewKey: "speaker",
            image: { shotId: "speaker", url: "blob:speaker", width: 144, height: 256, stale: false, byteLength: 300 },
          }]} />}
        </div>
        {createPortal(<div data-testid="viewport"><canvas />{frame && <StudioStageFramingTraceFrame frame={frame} />}</div>, document.body)}
      </StudioStageFramingTraceBoundary>
    );
  };
  const { rerender } = render(view());
  return { state, onChange, refresh: () => rerender(view()) };
}

afterEach(cleanup);

describe("3D 구도 잡기의 대사 가이드", () => {
  it("폭 143px 세로 컷과 가로 컷의 실제 출력 프레임 안에서만 말풍선과 눈높이를 보여 준다", () => {
    const { state, onChange, refresh } = setup();
    const canvas = screen.getByTestId("viewport").querySelector("canvas");
    expect(guide()).toBeNull();
    fireEvent.click(toggle());
    const portrait = screen.getByTestId("stage-framing-trace-frame");
    expect(portrait.style.width).toBe("142.875px");
    expect(portrait.contains(guide())).toBe(true);
    expect(guide()?.getAttribute("viewBox")).toBe("0 0 142.875 254");
    expect(guide()?.classList.contains("pointer-events-none")).toBe(true);
    expect(guide()?.getAttribute("aria-hidden")).toBe("true");
    expect(guide()?.textContent).toContain("①");
    expect(guide()?.textContent).toContain("②");
    expect(places()).toEqual([0, 2]);
    expect(eye().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByTestId("stage-dialogue-eye-toggle"));
    fireEvent.change(eye(), { target: { value: "50" } });
    const line = () => screen.getByTestId("stage-dialogue-eye-line").getAttribute("transform");
    expect(line()).toBe("translate(0 127)");
    fireEvent.click(cells()[2]);
    fireEvent.click(cells()[7]);
    state.ratio = 16 / 9;
    refresh();
    expect(places()).toEqual([0, 7]);
    expect(portrait.isConnected).toBe(false);
    expect(guide()?.getAttribute("viewBox")).toBe("0 0 320 180");
    expect(line()).toBe("translate(0 90)");
    expect(guide()?.parentElement?.style.top).toBe("37px");
    expect(canvas?.childElementCount).toBe(0);
    expect(screen.getByTestId("viewport").querySelector("canvas")).toBe(canvas);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("한 자리만 보이다가 둘을 다시 켜도 번호가 겹치지 않고 순서·초기 위치를 다시 정할 수 있다", () => {
    setup();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: "말풍선 하나" }));
    expect(places()).toEqual([0]);
    expect(screen.getByTestId("stage-dialogue-swap").hasAttribute("disabled")).toBe(true);
    fireEvent.click(cells()[2]);
    expect(places()).toEqual([2]);
    fireEvent.click(screen.getByRole("button", { name: "말풍선 둘" }));
    expect(places()).toEqual([2, 0]);
    fireEvent.click(cells()[0]);
    fireEvent.click(cells()[6]);
    expect(places()).toEqual([2, 6]);
    fireEvent.click(screen.getByTestId("stage-dialogue-swap"));
    expect(places()).toEqual([6, 2]);
    fireEvent.click(screen.getByRole("button", { name: "처음 위치" }));
    expect(places()).toEqual([0, 2]);
  });

  it("방향키는 빈칸으로 초점만 옮기고 조작부를 접어도 안내가 남으며 Esc는 대사 가이드만 닫는다", () => {
    const { onChange } = setup();
    fireEvent.click(toggle());
    act(() => cells()[0].focus());
    fireEvent.keyDown(cells()[0], { key: "ArrowDown" });
    fireEvent.keyDown(cells()[3], { key: "ArrowRight" });
    expect(document.activeElement).toBe(cells()[4]);
    expect(cells().filter(cell => cell.tabIndex === 0)).toEqual([cells()[4]]);
    expect(places()).toEqual([0, 2]);
    fireEvent.click(cells()[4]);
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("group", { name: "말풍선 자리" })).toBeNull();
    expect(places()).toEqual([4, 2]);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(places()).toEqual([4, 2]);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId("stage-dialogue-eye-toggle"));
    expect(fireEvent.keyDown(eye(), { key: "Escape" })).toBe(false);
    expect(guide()).toBeNull();
    expect(document.activeElement).toBe(toggle());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("같은 프레임의 비교 이미지는 보존하고 대사 가이드와 전체 안내선 끄기를 구분한다", () => {
    const { onChange } = setup(true);
    fireEvent.change(screen.getByTestId("stage-framing-trace-select"), { target: { value: "speaker" } });
    const reference = screen.getByTestId("stage-framing-trace-overlay");
    fireEvent.click(toggle());
    expect(guide()?.parentElement).toBe(reference.parentElement);
    expect(off().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByTestId("stage-dialogue-off"));
    expect(guide()).toBeNull();
    expect(document.activeElement).toBe(toggle());
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(toggle());
    fireEvent.click(off());
    expect(guide()).toBeNull();
    expect(off().getAttribute("aria-pressed")).toBe("true");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("none");
    expect(screen.getByTestId("stage-framing-trace-overlay")).toBe(reference);
  });

  it("작업 전환·원고 교체·화면 축소·촬영 후에는 안내가 자동으로 되살아나지 않는다", () => {
    const { state, refresh } = setup();
    const reset = (leave: () => void, restore?: () => void) => {
      fireEvent.click(toggle());
      expect(places()).toEqual([0, 2]);
      leave();
      refresh();
      expect(guide()).toBeNull();
      restore?.();
      refresh();
      expect(toggle().getAttribute("aria-expanded")).toBe("false");
      expect(guide()).toBeNull();
    };
    reset(() => { state.scope = "b"; });
    reset(() => { state.open = false; }, () => { state.open = true; });
    reset(() => { state.enabled = false; }, () => { state.enabled = true; });
    reset(() => { state.busy = true; }, () => { state.busy = false; });
    reset(() => { state.height = 100; }, () => { state.height = 254; });
  });
});
