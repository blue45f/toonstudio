/**
 * 재단 안내선을 실제로 그려 본다: 화면에는 보이고, 무대를 떠 낸 그림에는 없다.
 *
 * jsdom은 캔버스를 그리지 못하므로 Node에서 Konva의 Skia 캔버스에 그려 화소를 읽는다.
 */
import "konva/napi-backend";
import { KonvaRenderer } from "react-konva/lib/ReactKonvaCore";
import { afterEach, describe, expect, it } from "vitest";

import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { resetStudioGuideColorForTests, setStudioGuideColor } from "./studio-guide-color";
import { setStudioPrintFramesVisible } from "./studio-print-frame-visibility";
import { readStudioStageInDocumentView } from "./studio-stage-document-view";
import { StudioPrintFrameLayer } from "./StudioPrintFrameLayer";

import type { ReactNode } from "react";

const SIZE = 100;
/** 재단선은 x=20과 x=80, 도련선은 x=10과 x=90, 기본 틀은 x=30과 x=70에 온다. */
const FRAMES = [{ trim: { x: 20, y: 20, width: 60, height: 60 }, bleed: 10, inner: { x: 30, y: 30, width: 40, height: 40 } }];
type Pixel = readonly [red: number, green: number, blue: number, alpha: number];

const stages: InstanceType<typeof studioKonvaRuntime.Stage>[] = [];
afterEach(() => {
  for (const stage of stages.splice(0)) stage.destroy();
  setStudioPrintFramesVisible(true);
  resetStudioGuideColorForTests();
});

/** 배율이 `scale`인 무대에 노드를 그린다. */
function mount(node: ReactNode, scale = 1) {
  // Node에는 무대를 붙일 DOM이 없다. Konva는 그때 `container` 없이 만드는데, 타입은 늘 있다고 본다.
  const stage = new studioKonvaRuntime.Stage({ width: SIZE * scale, height: SIZE * scale, scaleX: scale, scaleY: scale, container: undefined as unknown as HTMLDivElement });
  stages.push(stage);
  const fail = (error: unknown) => { throw error; };
  const root = KonvaRenderer.createContainer(stage, 1, null, false, null, "", fail, fail, fail, () => undefined, null);
  KonvaRenderer.updateContainerSync(node, root, null, null);
  KonvaRenderer.flushSyncWork();
  const pixels = (canvas: HTMLCanvasElement, y: number): readonly Pixel[] => {
    const { data } = canvas.getContext("2d")!.getImageData(0, y, canvas.width, 1);
    return Array.from({ length: canvas.width }, (_value, x) => [data[4 * x]!, data[4 * x + 1]!, data[4 * x + 2]!, data[4 * x + 3]!]);
  };
  return {
    stage,
    /** 화면에 붙은 판의 가로 한 줄. */
    row(y: number): readonly Pixel[] {
      const [layer] = stage.getLayers();
      if (layer === undefined) return [];
      layer.draw();
      return pixels(layer.getNativeCanvasElement(), y);
    },
    /** 무대를 떠 낸 그림에서 색이 있는 화소의 수. */
    captured(pixelRatio: number): number {
      const canvas = stage.toCanvas({ pixelRatio });
      return Array.from({ length: canvas.height }, (_value, y) => pixels(canvas, y)).flat().filter(([, , , alpha]) => alpha > 0).length;
    },
  };
}
const painted = (row: readonly Pixel[]): readonly number[] => row.flatMap(([, , , alpha], x) => (alpha > 0 ? [x] : []));
const over = ([red, green, blue, alpha]: Pixel, ground: number): readonly number[] => [red, green, blue].map((value) => (value * alpha + ground * (255 - alpha)) / 255);
function contrast(a: readonly number[], b: readonly number[]): number {
  const light = (color: readonly number[]) => {
    const [red = 0, green = 0, blue = 0] = color.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05;
  };
  return Math.max(light(a), light(b)) / Math.min(light(a), light(b));
}

describe("StudioPrintFrameLayer", () => {
  it("화면에 재단선을 긋고, 무대를 떠 낸 그림에는 아무것도 남기지 않는다", () => {
    const view = mount(<StudioPrintFrameLayer frames={FRAMES} effScale={1} isExporting={false} />);
    const row = painted(view.row(50));
    for (const x of [20, 80]) expect(row).toContain(x);
    expect(row).not.toContain(50);
    for (const pixelRatio of [1, 2]) expect(view.captured(pixelRatio)).toBe(0);
    expect(view.stage.toDataURL({ pixelRatio: 2 })).toBe(mount(null).stage.toDataURL({ pixelRatio: 2 }));
    // 떠 낸 뒤에도 화면에는 그대로 있다.
    expect(painted(view.row(50))).toEqual(row);
  });

  it("확대한 화면에서 문서 전체를 떠 낼 때도 빠지고, 화면은 떠 내기 전으로 돌아온다", () => {
    const scale = 3;
    const view = mount(<StudioPrintFrameLayer frames={FRAMES} effScale={scale} isExporting={false} />, scale);
    const row = painted(view.row(50 * scale));
    expect(readStudioStageInDocumentView(view.stage, { documentWidth: SIZE, documentHeight: SIZE, effectiveScale: scale }, () => view.captured(1 / scale))).toBe(0);
    expect(painted(view.row(50 * scale))).toEqual(row);
  });

  it("흰 그림과 검은 그림 위에서 모두 또렷하고, 확대해도 굵어지지 않는다", () => {
    for (const scale of [1, 4]) {
      const row = mount(<StudioPrintFrameLayer frames={FRAMES} effScale={scale} isExporting={false} />, scale).row(50 * scale);
      const line = row.slice(16 * scale, 24 * scale).filter(([, , , alpha]) => alpha > 0);
      expect(line.length).toBeLessThanOrEqual(5);
      for (const ground of [255, 0]) expect(Math.max(...line.map((pixel) => contrast(over(pixel, ground), [ground, ground, ground])))).toBeGreaterThan(3);
    }
  });

  it("안내선의 색을 따른다", () => {
    setStudioGuideColor("#ff0000");
    const [red, green, blue] = mount(<StudioPrintFrameLayer frames={FRAMES} effScale={1} isExporting={false} />).row(50)[20]!;
    expect([red > 200, green < 120, blue < 120]).toEqual([true, true, true]);
  });

  it("내보낼 때와, 숨겼을 때와, 재단 안내선이 없거나 손상됐을 때는 레이어도 두지 않는다", () => {
    const layers = (frames: unknown, isExporting = false) => mount(<StudioPrintFrameLayer frames={frames} effScale={1} isExporting={isExporting} />).stage.getLayers().length;
    expect(layers(FRAMES)).toBe(1);
    expect(layers(FRAMES, true)).toBe(0);
    for (const frames of [undefined, null, [], [{ trim: null, bleed: 0, inner: null }], "A4"]) expect(layers(frames)).toBe(0);
    setStudioPrintFramesVisible(false);
    expect(layers(FRAMES)).toBe(0);
  });

  it("누르거나 끄는 일을 가로채지 않는다", () => {
    const { stage } = mount(<StudioPrintFrameLayer frames={FRAMES} effScale={1} isExporting={false} />);
    expect(stage.getLayers()[0]!.listening()).toBe(false);
    expect(stage.getIntersection({ x: 20, y: 50 })).toBeNull();
  });
});
