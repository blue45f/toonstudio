// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerStudioLayerColorPainter } from "../layer/studio-layer-view-color";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { StudioEdgeQuickSlidersAndHoldEyedropper } from "./StudioEdgeQuickSlidersAndHoldEyedropper";

import type { StudioTouchTapPreferences } from "../studio-cuttoon-editor/studio-touch-gesture-policy";

type Dispatch = (type: string, init: Record<string, unknown>) => void;

function dispatcher(host: HTMLElement): Dispatch {
  return (type, init) => {
    const ev = new Event(type, { bubbles: true });
    for (const [k, v] of Object.entries(init)) {
      Object.defineProperty(ev, k, { value: v, configurable: true });
    }
    act(() => {
      host.dispatchEvent(ev);
    });
  };
}

function holdFingers(dispatch: Dispatch, ids: readonly number[], holdMs: number): void {
  ids.forEach((pointerId, index) => {
    dispatch("pointerdown", { pointerId, pointerType: "touch", clientX: 50 + index * 30, clientY: 50, width: 10, height: 10 });
  });
  act(() => {
    vi.advanceTimersByTime(holdMs);
  });
  ids.forEach((pointerId, index) => {
    dispatch("pointerup", { pointerId, pointerType: "touch", clientX: 50 + index * 30, clientY: 50 });
  });
}

function tapFingers(dispatch: Dispatch, ids: readonly number[]): void {
  holdFingers(dispatch, ids, 80);
}

describe("StudioEdgeQuickSlidersAndHoldEyedropper (AC-002 T1 · T4 · T5 · T12)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("adjusts size (vertical) and opacity (sideways) on one edge bar with a live paper preview", () => {
    const hostRef = createRef<HTMLDivElement>();
    const onStrokeWidthChange = vi.fn();
    const onOpacityChange = vi.fn();

    render(
      <div ref={hostRef}>
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          strokeWidth={20}
          brushOpacity={0.5}
          currentColor="#112233"
          viewScale={0.5}
          canvasHostRef={hostRef}
          onStrokeWidthChange={onStrokeWidthChange}
          onOpacityChange={onOpacityChange}
          onPickColor={vi.fn()}
        />
      </div>,
    );

    // 막대는 하나다. 세로로 끌면 굵기, 가로로 끌면 진하기.
    expect(screen.getAllByRole("slider")).toHaveLength(1);
    const bar = screen.getByRole("slider", { name: "브러시 굵기·진하기" });
    expect(bar.getAttribute("aria-valuetext")).toBe("20px · 50%");
    expect(bar.textContent).toContain("20px");
    expect(bar.textContent).toContain("50%");
    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 20, clientY: 200 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 21, clientY: 130 }); // upward -> thicker
    // 끄는 동안 종이 가운데에 실제 굵기 점이 비친다.
    expect(document.querySelector('[data-studio-edge-live-preview="brush-size"]')).not.toBeNull();
    // 화면 배율 50%면 20px 붓은 화면에 10px로 찍힌다.
    expect(document.querySelector<HTMLElement>('[data-studio-edge-live-preview="brush-size"] > span')?.style.width).toBe("10px");
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 21, clientY: 130 });
    expect(document.querySelector("[data-studio-edge-live-preview]")).toBeNull();
    expect(onStrokeWidthChange.mock.calls.at(-1)?.[0]).toBeGreaterThan(20);
    expect(onOpacityChange).not.toHaveBeenCalled();

    fireEvent.pointerDown(bar, { pointerId: 2, clientX: 20, clientY: 200 });
    fireEvent.pointerMove(bar, { pointerId: 2, clientX: 80, clientY: 203 }); // toward paper -> stronger
    expect(document.querySelector('[data-studio-edge-live-preview="brush-opacity"]')).not.toBeNull();
    fireEvent.pointerUp(bar, { pointerId: 2, clientX: 80, clientY: 203 });
    expect(onOpacityChange.mock.calls.at(-1)?.[0]).toBeGreaterThan(0.5);

    const sizeCalls = onStrokeWidthChange.mock.calls.length;
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(onOpacityChange.mock.calls.at(-1)?.[0]).toBeGreaterThan(0.5);
    expect(onStrokeWidthChange.mock.calls.length).toBe(sizeCalls);
    fireEvent.keyDown(bar, { key: "ArrowUp" });
    expect(onStrokeWidthChange.mock.calls.at(-1)?.[0]).toBeGreaterThan(20);

    fireEvent.keyDown(bar, { key: "Home" });
    expect(onStrokeWidthChange).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(bar, { key: "End", shiftKey: true });
    expect(onOpacityChange).toHaveBeenLastCalledWith(1);
  });

  it("픽셀 펜의 끝값과 위로 이동한 값이 실제 최대 굵기를 넘지 않는다", () => {
    const onStrokeWidthChange = vi.fn();
    render(<StudioEdgeQuickSlidersAndHoldEyedropper visible pixelPen strokeWidth={63} brushOpacity={1}
      currentColor="#112233" canvasHostRef={createRef<HTMLDivElement>()} onStrokeWidthChange={onStrokeWidthChange}
      onOpacityChange={vi.fn()} onPickColor={vi.fn()} />);
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuemax")).toBe("64");
    fireEvent.keyDown(slider, { key: "ArrowUp" });
    expect(onStrokeWidthChange).toHaveBeenLastCalledWith(64);
    fireEvent.keyDown(slider, { key: "End" });
    expect(onStrokeWidthChange).toHaveBeenLastCalledWith(64);
    fireEvent.pointerDown(slider, { pointerId: 7, clientX: 20, clientY: 200 });
    fireEvent.pointerMove(slider, { pointerId: 7, clientX: 20, clientY: 30 });
    fireEvent.pointerUp(slider, { pointerId: 7, clientX: 20, clientY: 30 });
    expect(onStrokeWidthChange).toHaveBeenLastCalledWith(64);
    fireEvent.keyDown(slider, { key: "Home" });
    expect(onStrokeWidthChange).toHaveBeenLastCalledWith(1);
  });

  it("activates 400ms touch-hold eyedropper loupe and commits sampled color on release (T12)", () => {
    vi.useFakeTimers();
    const hostRef = createRef<HTMLDivElement>();
    const onPickColor = vi.fn();

    render(
      <div ref={hostRef} data-testid="canvas-host">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          strokeWidth={12}
          brushOpacity={1}
          currentColor="#111111"
          holdDelayMs={400}
          canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onPickColor={onPickColor}
          sampleColorAtClientPoint={() => "#d97736"}
        />
      </div>,
    );

    const host = screen.getByTestId("canvas-host");
    fireEvent.pointerDown(host, {
      pointerId: 10,
      pointerType: "touch",
      clientX: 160,
      clientY: 220,
      width: 12,
      height: 12,
    });

    act(() => {
      vi.advanceTimersByTime(420);
    });

    const loupe = document.querySelector('[data-studio-touch-hold-eyedropper="true"]');
    expect(loupe).not.toBeNull();
    expect(loupe?.textContent).toContain("#d97736");

    fireEvent.pointerUp(host, {
      pointerId: 10,
      pointerType: "touch",
      clientX: 160,
      clientY: 220,
    });
    expect(onPickColor).toHaveBeenCalledWith("#d97736");
  });

  it("짧은 톡은 처리하지 않고, 홀드 스크럽·손바닥 가드·펜 호버만 맡는다 (T1 · T4 · T5)", () => {
    vi.useFakeTimers();
    const hostRef = createRef<HTMLDivElement>();
    const onUndo = vi.fn();
    const onRedo = vi.fn();

    render(
      <div ref={hostRef} data-testid="canvas-host">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          strokeWidth={14}
          brushOpacity={1}
          currentColor="#000000"
          palmRejectionEnabled
          canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onPickColor={vi.fn()}
          onUndo={onUndo}
          onRedo={onRedo}
        />
      </div>,
    );

    const host = screen.getByTestId("canvas-host");

    // T5: Palm rejection (contact width >= 28px)
    fireEvent.pointerDown(host, {
      pointerId: 99,
      pointerType: "touch",
      clientX: 100,
      clientY: 100,
      width: 34,
      height: 34,
    });
    expect(screen.getByText("손바닥 터치를 무시했어요")).toBeTruthy();

    vi.setSystemTime(1_760_000_000_000);
    const dispatch = dispatcher(host);

    // 두 손가락 톡: 되돌리기는 history host 한 곳에서만 한다. 여기서 또 부르면 두 번 되돌려진다.
    // event.timeStamp(작은 DOMHighResTimeStamp)와 Date.now()(Unix epoch)가 섞여도 130ms 톡을 스크럽으로 오인하지 않는다.
    dispatch("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50, width: 10, height: 10, timeStamp: 420 });
    dispatch("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 80, clientY: 50, width: 10, height: 10, timeStamp: 430 });
    act(() => {
      vi.advanceTimersByTime(130);
    });
    dispatch("pointerup", { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50, timeStamp: 550 });
    dispatch("pointerup", { pointerId: 2, pointerType: "touch", clientX: 80, clientY: 50, timeStamp: 560 });
    expect(onUndo).not.toHaveBeenCalled();

    // 두 손가락을 누르고 있으면(> 450ms) 같은 단일 시계로 연속 되돌리기
    holdFingers(dispatch, [6, 7], 900);
    expect(onUndo.mock.calls.length).toBeGreaterThanOrEqual(2);

    // 세 손가락 톡도 여기서는 다시 하지 않는다
    tapFingers(dispatch, [3, 4, 5]);
    expect(onRedo).not.toHaveBeenCalled();

    // T4: Stylus hover projection
    dispatch("pointermove", {
      pointerId: 20,
      pointerType: "pen",
      buttons: 0,
      clientX: 240,
      clientY: 180,
      tiltX: 30,
      tiltY: 15,
      twist: 45,
    });
    expect(document.querySelector('[data-studio-stylus-hover-cursor="true"]')).not.toBeNull();
  });

  it("홀드 스크럽은 사용자 손가락 설정을 따른다 — 톡이 꺼진 손가락 수는 반복하지 않는다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_760_000_000_000);
    const hostRef = createRef<HTMLDivElement>();
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const view = (touchTapPreferences: StudioTouchTapPreferences) => (
      <div ref={hostRef} data-testid="canvas-host">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          strokeWidth={14}
          brushOpacity={1}
          currentColor="#000000"
          canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onPickColor={vi.fn()}
          onUndo={onUndo}
          onRedo={onRedo}
          touchTapPreferences={touchTapPreferences}
        />
      </div>
    );
    // 두 손가락 톡을 끄고 세 손가락 톡=되돌리기로 둔 사용자
    const { rerender } = render(view({ twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "undo" }));
    const dispatch = dispatcher(screen.getByTestId("canvas-host"));

    holdFingers(dispatch, [1, 2], 900);
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();

    holdFingers(dispatch, [3, 4, 5], 900);
    expect(onUndo.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(onRedo).not.toHaveBeenCalled();

    // 세 손가락 톡=캔버스만 보기: 반복할 수 없는 동작이라 스크럽하지 않는다(리스너를 다시 달지 않아도 최신 설정을 읽는다)
    onUndo.mockClear();
    rerender(view({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "toggle-ui" }));
    holdFingers(dispatch, [6, 7, 8], 900);
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();

    // 새 기본값: 두 손가락=되돌리기, 세 손가락=다시
    rerender(view({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "redo" }));
    holdFingers(dispatch, [9, 10, 11], 900);
    expect(onRedo.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("계속 다시 하는 중")).toBeTruthy();
  });

  it("showStylusHoverCursor=false일 때 Konva StudioBrushCursor와 겹치는 DOM 원형 호버 커서를 렌더하지 않는다", () => {
    const hostRef = createRef<HTMLDivElement>();
    render(
      <div ref={hostRef} data-testid="canvas-host-no-dup">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          showStylusHoverCursor={false}
          strokeWidth={14}
          brushOpacity={1}
          currentColor="#000000"
          canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onPickColor={vi.fn()}
        />
      </div>,
    );

    const host = screen.getByTestId("canvas-host-no-dup");
    const ev = new Event("pointermove", { bubbles: true });
    Object.assign(ev, { pointerId: 21, pointerType: "pen", buttons: 0, clientX: 180, clientY: 150, tiltX: 15, tiltY: 10 });
    act(() => {
      host.dispatchEvent(ev);
    });
    expect(document.querySelector('[data-studio-stylus-hover-cursor="true"]')).toBeNull();
  });
});

describe("누르고 있는 동안 편집기가 다시 그려질 때", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  /** 편집기처럼 그릴 때마다 새 함수를 넘긴다. */
  function openHold() {
    vi.useFakeTimers();
    const hostRef = createRef<HTMLDivElement>();
    const picked: string[] = [];
    const [started, undone] = [vi.fn(), vi.fn()];
    let color = "#cc3366";
    const tree = () => (
      <div ref={hostRef} data-testid="canvas-host">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible strokeWidth={12} brushOpacity={1} currentColor="#111111" canvasHostRef={hostRef}
          onStrokeWidthChange={() => {}} onOpacityChange={() => {}} sampleColorAtClientPoint={() => color}
          onPickColor={(hex) => { picked.push(hex); }} onSamplingStart={() => { started(); }} onUndo={() => { undone(); }} onRedo={() => {}}
        />
      </div>
    );
    const view = render(tree());
    const dispatch = dispatcher(screen.getByTestId("canvas-host"));
    const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    const at = { clientX: 80, clientY: 120, width: 10, height: 10 };
    return {
      picked, started, undone, wait,
      rerender: () => view.rerender(tree()),
      setColor: (next: string) => { color = next; },
      press: (pointerId = 1) => dispatch("pointerdown", { pointerId, pointerType: "touch", ...at }),
      release: (pointerId = 1) => dispatch("pointerup", { pointerId, pointerType: "touch", ...at }),
    };
  }

  it("누르는 중에도, 색을 보여 주는 중에도 다시 그려진 뒤 손을 떼면 색을 뽑는다", () => {
    const hold = openHold();
    hold.press();
    hold.wait(200);
    hold.rerender();
    hold.wait(300);
    expect(document.querySelector("[data-studio-touch-hold-eyedropper]")?.textContent).toContain("#cc3366");
    hold.rerender();
    expect(document.querySelector("[data-studio-touch-hold-eyedropper]")).not.toBeNull();
    hold.release();
    expect(hold.picked).toEqual(["#cc3366"]);
    expect(document.querySelector("[data-studio-touch-hold-eyedropper]")).toBeNull();
  });

  it("뽑기 시작할 때 한 번만 그리던 획을 거두라고 알리고, 짧게 누르면 알리지 않는다", () => {
    const hold = openHold();
    hold.press();
    hold.wait(80);
    hold.release();
    expect(hold.started).not.toHaveBeenCalled();
    hold.press();
    hold.wait(500);
    expect(hold.started).toHaveBeenCalledTimes(1);
    hold.release();
    expect(hold.started).toHaveBeenCalledTimes(1);
  });

  it("거둔 획이 화면에서 사라진 뒤의 색으로 고쳐 보여 준다", () => {
    const hold = openHold();
    hold.setColor("#111111");
    hold.press();
    hold.wait(400);
    hold.setColor("#cc3366");
    hold.wait(100);
    expect(document.querySelector("[data-studio-touch-hold-eyedropper]")?.textContent).toContain("#cc3366");
    hold.release();
  });

  it("두 손가락을 누르고 있는 동안 다시 그려져도 이어서 되돌린다", () => {
    const hold = openHold();
    hold.press(1);
    hold.press(2);
    hold.wait(500);
    const before = hold.undone.mock.calls.length;
    hold.rerender();
    hold.wait(800);
    expect(hold.undone.mock.calls.length).toBeGreaterThan(before);
    hold.release(1);
    hold.release(2);
  });
});

describe("길게 눌러 색 뽑기", () => {
  const colors = new WeakMap<HTMLCanvasElement, readonly number[]>();
  const stages: InstanceType<typeof studioKonvaRuntime.Stage>[] = [];
  afterEach(() => {
    cleanup();
    for (const stage of stages.splice(0)) stage.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** 무대에 레이어를 아래부터 놓고 누르고 있는다. 판마다 한 가지 색으로 차 있고, 색이 없으면 비어 있다. 뽑은 색을 돌려준다. */
  function hold(layers: readonly { readonly color?: readonly number[]; readonly isArtwork?: boolean; readonly name?: string }[], overlay?: readonly number[]): string {
    // jsdom은 그림을 그리지 못한다. 어느 판의 색을 읽는지만 본다.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function getContext(this: HTMLCanvasElement) {
      const read: Record<string, unknown> = { canvas: this, getImageData: () => ({ data: colors.get(this) ?? [0, 0, 0, 0] }) };
      return new Proxy({}, { get: (_target, key) => read[String(key)] ?? (() => undefined), set: () => true }) as never;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 100));
    vi.useFakeTimers();
    const hostRef = createRef<HTMLDivElement>();
    const onPickColor = vi.fn();
    render(
      <div ref={hostRef} data-testid="canvas-host">
        <div data-testid="stage" />
        <canvas data-testid="live-ink" />
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible strokeWidth={12} brushOpacity={1} currentColor="#111111" canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()} onOpacityChange={vi.fn()} onPickColor={onPickColor}
        />
      </div>,
    );
    const stage = new studioKonvaRuntime.Stage({ container: screen.getByTestId<HTMLDivElement>("stage"), width: 100, height: 100 });
    stages.push(stage);
    for (const { color, isArtwork, name } of layers) {
      const layer = new studioKonvaRuntime.Layer({ name });
      if (isArtwork) layer.add(new studioKonvaRuntime.Group({ name: STUDIO_KONVA_DOCUMENT_SHADOW_NAME }));
      stage.add(layer);
      if (color) colors.set(layer.getNativeCanvasElement(), color);
    }
    if (overlay) colors.set(screen.getByTestId<HTMLCanvasElement>("live-ink"), overlay);
    holdFingers(dispatcher(screen.getByTestId("canvas-host")), [1], 420);
    return onPickColor.mock.lastCall?.[0] as string;
  }

  const PAPER = { color: [255, 255, 255, 255] };
  const GUIDE = { color: [37, 99, 235, 255] };
  const RED = [255, 0, 0, 255];

  it("원고 위에 얹은 안내선·자의 색이 아니라 그 아래 그림의 색을 뽑는다", () => {
    expect(hold([PAPER, { color: RED, isArtwork: true }, GUIDE, {}, GUIDE])).toBe("#ff0000");
  });

  it("파랗게 보는 레이어에서도 누르고 있는 동안 원고의 색으로 보이고 그 색을 뽑는다. 떼면 다시 파랗게 보인다", () => {
    const shown: boolean[] = [];
    const forget = registerStudioLayerColorPainter((ownColor) => {
      shown.push(ownColor);
      const artwork = studioKonvaRuntime.stages.at(-1)!.getLayers().find((layer) => layer.find(`.${STUDIO_KONVA_DOCUMENT_SHADOW_NAME}`).length > 0)!;
      colors.set(artwork.getNativeCanvasElement(), ownColor ? RED : GUIDE.color);
    });
    expect(hold([PAPER, { ...GUIDE, isArtwork: true }, GUIDE])).toBe("#ff0000");
    expect(shown).toEqual([true, false]);
    forget();
  });

  it("그림이 없는 자리에서는 안내선이 지나도 종이의 색을 뽑는다", () => {
    expect(hold([PAPER, { isArtwork: true }, GUIDE])).toBe("#ffffff");
  });

  // 다 그은 획도 몇 초 동안은 원고가 아니라 원고 위의 이 레이어들에만 있다.
  it.each(["studio-live-draft", "studio-draft-preview-normal", "studio-draft-preview-settled-source-over-0"])("아직 원고에 확정하지 않은 획(%s)은 안내선 아래에서도 뽑는다", (name) => {
    expect(hold([PAPER, { isArtwork: true }, { color: RED, name }, GUIDE])).toBe("#ff0000");
  });

  it("무대 밖에 그리는 진행 중인 획은 그대로 뽑는다", () => {
    expect(hold([PAPER, { color: RED, isArtwork: true }, GUIDE], [0, 128, 0, 255])).toBe("#008000");
  });

  it("원고가 어디에 놓였는지 모르면 맨 위의 색을 뽑는다", () => {
    expect(hold([PAPER, GUIDE])).toBe("#2563eb");
  });
});
