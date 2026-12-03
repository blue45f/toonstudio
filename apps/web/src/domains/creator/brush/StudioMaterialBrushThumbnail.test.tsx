// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createBrushStudioV6Program } from "../brush-lab/brush-studio-v6-engine";
import * as materialEngine from "../brush-lab/brush-studio-v6-material-engine";
import { createBrushStudioV6ProductBrush } from "../brush-lab/brush-studio-v6-product-bridge";
import { StudioMaterialBrushThumbnail } from "./StudioMaterialBrushThumbnail";
import * as runtime from "./studio-material-brush-runtime";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("저장 브러시의 같은 필압·기울기 획을 밝고 어두운 바탕에 한 번씩 렌더링한다", () => {
  const context = {
    clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(),
    beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillRect: vi.fn(), fillStyle: "",
  };
  type SwatchContext = Pick<CanvasRenderingContext2D, keyof typeof context>;
  const canvas: { getContext(kind: "2d"): SwatchContext | null } = HTMLCanvasElement.prototype;
  const getContext = vi.spyOn(canvas, "getContext").mockReturnValue(context);
  vi.spyOn(materialEngine, "renderBrushStudioV6MaterialMarks").mockImplementation(() => undefined);
  const plan = vi.spyOn(runtime, "planStudioMaterialBrush");
  const paint = vi.spyOn(runtime, "renderStudioMaterialBrushMarks").mockImplementation(() => undefined);
  const brush = { ...createBrushStudioV6ProductBrush(createBrushStudioV6Program("velvet-graphite")), color: "#573a23", brushOpacity: 0.65 };
  const { container } = render(<StudioMaterialBrushThumbnail brush={brush} className="h-9 w-24" />);

  expect(getContext).toHaveBeenCalledExactlyOnceWith("2d");
  expect(container.querySelector("canvas")?.getAttribute("aria-hidden")).toBe("true");
  expect(plan).toHaveBeenCalledTimes(1);
  const sample = plan.mock.calls[0]?.[0];
  expect(sample).toMatchObject({ stroke: brush.color, opacity: brush.brushOpacity, brushEnginePrograms: brush.enginePrograms });
  expect(sample?.pressures?.[15]).toBeGreaterThan(sample?.pressures?.[0] ?? 1);
  expect(sample?.tiltXs?.length ?? 0).toBe(32);
  expect(sample?.tiltXs?.[15]).toBeGreaterThan(sample?.tiltXs?.[0] ?? 90);
  expect(context.translate.mock.calls).toEqual([[0, 0], [96, 0]]);
  expect(context.clip).toHaveBeenCalledTimes(2);
  expect(paint).toHaveBeenCalledTimes(2);
  const first = paint.mock.calls[0]?.[1];
  expect(first?.length).toBeGreaterThan(0);
  expect(paint.mock.calls[1]?.[1]).toBe(first);
});

it("화면 밖에서는 1×1 저장소만 유지하고 보일 때만 두 견본을 준비한다", () => {
  let changeVisibility: ((visible: boolean) => void) | undefined;
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(onEntries: (entries: { isIntersecting: boolean }[]) => void) {
      changeVisibility = (visible) => onEntries([{ isIntersecting: visible }]);
    }
    observe = observe;
    disconnect = disconnect;
  });
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const brush = createBrushStudioV6ProductBrush(createBrushStudioV6Program("velvet-graphite"));
  const { container, unmount } = render(<StudioMaterialBrushThumbnail brush={brush} className="h-9 w-24" />);
  const canvas = container.querySelector("canvas");
  expect(observe).toHaveBeenCalledExactlyOnceWith(canvas);
  expect([canvas?.width, canvas?.height]).toEqual([1, 1]);
  expect(getContext).not.toHaveBeenCalled();

  act(() => changeVisibility?.(true));
  expect([canvas?.width, canvas?.height]).toEqual([192, 72]);
  expect(getContext).toHaveBeenCalledExactlyOnceWith("2d");

  act(() => changeVisibility?.(false));
  expect([canvas?.width, canvas?.height]).toEqual([1, 1]);
  expect(getContext).toHaveBeenCalledTimes(1);
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});
