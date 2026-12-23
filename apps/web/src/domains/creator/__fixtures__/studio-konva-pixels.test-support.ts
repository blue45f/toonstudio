/**
 * Konva로 그린 색을 화소 그대로 읽는 시험 도구.
 *
 * jsdom의 캔버스는 그림을 그리지 못하고, 잉크 캔버스(`studio-ink-canvas.test-support`)는 투명도만 센다. 색을 섞은 결과가 중요한 부품은
 * Chromium과 같은 엔진(Skia)을 쓰는 Konva의 Node 캔버스에 그려 확인한다. 시험은 Node 환경에서 돌린다(jsdom을 켜지 않는다).
 */
import "konva/napi-backend";
import { KonvaRenderer } from "react-konva/lib/ReactKonvaCore";

import { studioKonvaRuntime } from "../render/studio-konva-runtime";

import type { ReactNode } from "react";

export type StudioPixel = readonly [red: number, green: number, blue: number, alpha: number];

/** `width`×`height` 무대 하나에 React 노드를 그린다. `pixel`은 다시 그린 뒤 그 자리의 색을 읽는다. */
export function createStudioKonvaPixels(width: number, height: number) {
  // Node에는 무대를 붙일 DOM이 없다. Konva는 그때 `container` 없이 만드는데, 타입은 늘 있다고 본다.
  const stage = new studioKonvaRuntime.Stage({ width, height, container: undefined as unknown as HTMLDivElement });
  const layer = new studioKonvaRuntime.Layer();
  stage.add(layer);
  const fail = (error: unknown) => { throw error; };
  const root = KonvaRenderer.createContainer(layer, 1, null, false, null, "", fail, fail, fail, () => undefined, null);
  const read = (canvas: HTMLCanvasElement, x: number, y: number): StudioPixel => {
    const [red = 0, green = 0, blue = 0, alpha = 0] = canvas.getContext("2d")?.getImageData(x, y, 1, 1).data ?? [];
    return [red, green, blue, alpha];
  };
  return {
    stage,
    layer,
    render(node: ReactNode) {
      KonvaRenderer.updateContainerSync(node, root, null, null);
      KonvaRenderer.flushSyncWork();
    },
    pixel(x: number, y: number): StudioPixel {
      layer.draw();
      return read(layer.getNativeCanvasElement(), x, y);
    },
    /** 내보내기처럼 `pixelRatio`배로 새로 그린 그림에서, 무대 좌표 (x, y)의 색을 읽는다. */
    exportedPixel(x: number, y: number, pixelRatio: number): StudioPixel {
      return read(stage.toCanvas({ pixelRatio }), Math.floor(x * pixelRatio), Math.floor(y * pixelRatio));
    },
  };
}
