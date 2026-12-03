import { describe, expect, it } from "vitest";

import { buildStudioShadingLineBarrier } from "./studio-shading-lineart-barrier";
import { composeStudioShadingLineArtReference } from "./studio-shading-lineart-compose";

import type { StudioFillReferenceLayer } from "../studio-fill-reference";

const SIZE = 8;

const layer = (id: string, extra: Partial<StudioFillReferenceLayer> = {}): StudioFillReferenceLayer => ({
  id,
  name: id,
  src: `data:${id}`,
  x: 0,
  y: 0,
  width: SIZE,
  height: SIZE,
  ...extra,
});

/** 흰 종이에 가운데 세로 검은 선 한 줄이 있는 스캔 선화(불투명). */
function scanPixels(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let index = 0; index < SIZE * SIZE; index += 1) {
    const ink = index % SIZE === SIZE / 2;
    data[index * 4] = ink ? 0 : 255;
    data[index * 4 + 1] = ink ? 0 : 255;
    data[index * 4 + 2] = ink ? 0 : 255;
    data[index * 4 + 3] = 255;
  }
  return data;
}

/** globalAlpha를 픽셀 알파에 곱해 돌려주는 가짜 2D 캔버스(실제 캔버스처럼 불투명도를 굽는다). */
function fakeCanvas() {
  const draws: number[] = [];
  const context = {
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: "low",
    clearRect() {},
    setTransform() {},
    drawImage() {
      draws.push(context.globalAlpha);
    },
    getImageData(_x: number, _y: number, width: number, height: number) {
      const data = scanPixels();
      const alpha = draws.at(-1) ?? 1;
      for (let index = 3; index < data.length; index += 4) data[index] = Math.round((data[index] ?? 0) * alpha);
      return { data, width, height };
    },
  };
  const canvas = { width: SIZE, height: SIZE, getContext: () => context as unknown as CanvasRenderingContext2D };
  return { canvas, draws };
}

describe("composeStudioShadingLineArtReference", () => {
  it("레이어 불투명도를 굽지 않아, 불투명도를 낮춘 스캔 선화도 흰 바탕을 종이로 읽고 선만 벽으로 쓴다", async () => {
    const { canvas, draws } = fakeCanvas();
    const reference = await composeStudioShadingLineArtReference(
      {
        target: layer("target"),
        targetNatural: { width: SIZE, height: SIZE },
        layer: layer("scan", { opacity: 0.5 }),
        width: SIZE,
        height: SIZE,
      },
      {
        createCanvas: () => canvas,
        loadImage: async () => ({ width: SIZE, height: SIZE, naturalWidth: SIZE, naturalHeight: SIZE }) as unknown as CanvasImageSource & {
          readonly width: number;
          readonly height: number;
        },
      },
    );

    expect(draws).toEqual([1]);
    const result = buildStudioShadingLineBarrier({ reference, mask: new Uint8Array(SIZE * SIZE).fill(1) });
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.lineRatio).toBeLessThanOrEqual(0.4);
    expect(result.barrier[SIZE / 2]).toBe(1);
    expect(result.barrier[0]).toBe(0);
  });
});
