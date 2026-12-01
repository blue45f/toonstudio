import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";

import {
  buildStudioFreeExtendCanvas,
  checkStudioFreeExtend,
  extendStudioAiComicImageWithFreeImage,
  featherStudioFreeExtendMask,
  layoutStudioFreeExtendForPadding,
  planStudioFreeExtendPadding,
} from "./studio-ai-free-image-extend";
import type { StudioFreeRepairImageIo, StudioFreeRepairRaster } from "./studio-ai-free-image-repair";

type Rgba = readonly [number, number, number, number];

function raster(width: number, height: number, fill: (x: number, y: number) => Rgba): StudioFreeRepairRaster {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) pixels.set(fill(x, y), (y * width + x) * 4);
  }
  return { width, height, pixels };
}

function pixelAt(value: StudioFreeRepairRaster, x: number, y: number): number[] {
  const offset = (y * value.width + x) * 4;
  return [...value.pixels.slice(offset, offset + 4)];
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

/** 쓴 raster를 data URL로 기억했다가 그대로 읽어 주는 입출력. 모델 결과는 전부 초록으로 둔다. */
function memoryIo(source: StudioFreeRepairRaster) {
  const store = new Map<string, StudioFreeRepairRaster>([["data:image/png;base64,c291cmNl", source]]);
  const written: StudioFreeRepairRaster[] = [];
  const references: Array<{ x: number; y: number; size: number; focus: boolean }> = [];
  let sequence = 0;
  const io: StudioFreeRepairImageIo = {
    read: async (dataUrl) => store.get(dataUrl) ?? null,
    cropReference: async (_dataUrl, crop, _edge, focus) => {
      references.push({ x: crop.x, y: crop.y, size: crop.size, focus: Boolean(focus) });
      return focus ? "Zm9jdXM=" : "cmVmZXJlbmNl";
    },
    placeEdited: async (_editedDataUrl, _crop, window) => {
      const green = raster(window.width, window.height, () => [0, 200, 0, 255]);
      return green.pixels;
    },
    write: (value) => {
      sequence += 1;
      const dataUrl = `data:image/png;base64,d3JpdHRlbi0${sequence}`;
      store.set(dataUrl, value);
      written.push(value);
      return dataUrl;
    },
  };
  return { io, written, references };
}

describe("컷 비율 확장 — 계획과 픽셀", () => {
  it("정사각형 후보는 가로 컷이면 좌우로, 세로 컷이면 위아래로 나눠 넓히고 이미 맞으면 넓히지 않는다", () => {
    expect(planStudioFreeExtendPadding(1024, 1024, 4 / 3)).toEqual({ left: 170, right: 171, top: 0, bottom: 0 });
    expect(planStudioFreeExtendPadding(1024, 1024, 3 / 4)).toEqual({ left: 0, right: 0, top: 170, bottom: 171 });
    expect(planStudioFreeExtendPadding(1024, 1024, 1)).toBeNull();
    expect(planStudioFreeExtendPadding(1024, 1024, 1.01)).toBeNull();
    expect(planStudioFreeExtendPadding(1024, 1024, Number.NaN)).toBeNull();
  });

  it("변마다 다른 여백도 넓힌 사각형을 정사각형 가운데 두고, 비었거나 잘못됐거나 너무 크면 거절한다", () => {
    expect(layoutStudioFreeExtendForPadding(800, 600, { left: 0, right: 0, top: 0, bottom: 300 })).toEqual({
      ok: true,
      layout: { padding: { left: 0, right: 0, top: 0, bottom: 300 }, side: 900, outputBox: { x: 50, y: 0, width: 800, height: 900 } },
    });
    expect(layoutStudioFreeExtendForPadding(800, 600, { left: 200, right: 0, top: 0, bottom: 0 })).toMatchObject({
      ok: true,
      layout: { side: 1000, outputBox: { x: 0, y: 200, width: 1000, height: 600 } },
    });
    expect(layoutStudioFreeExtendForPadding(800, 600, { left: 0, right: 0, top: 0, bottom: 0 })).toEqual({ ok: false, reason: "not-needed" });
    expect(layoutStudioFreeExtendForPadding(800, 600, { left: -1, right: 0, top: 0, bottom: 10 })).toEqual({ ok: false, reason: "invalid" });
    expect(layoutStudioFreeExtendForPadding(800, 600, { left: 0.5, right: 0, top: 0, bottom: 0 })).toEqual({ ok: false, reason: "invalid" });
    expect(layoutStudioFreeExtendForPadding(800, 3000, { left: 0, right: 0, top: 0, bottom: 1200 })).toEqual({ ok: false, reason: "too-large" });
  });

  it("원본은 여백 안쪽 제자리에 그대로 옮기고, 마스크는 여백에만 칠한다", () => {
    const source = raster(4, 2, (x, y) => [x * 10, y * 10, 99, 255]);
    const { canvas, mask } = buildStudioFreeExtendCanvas(source, { left: 2, right: 1, top: 1, bottom: 0 });
    expect([canvas.width, canvas.height]).toEqual([7, 3]);
    expect(pixelAt(canvas, 2, 1)).toEqual(pixelAt(source, 0, 0));
    expect(pixelAt(canvas, 5, 2)).toEqual(pixelAt(source, 3, 1));
    expect(pixelAt(canvas, 0, 0)).toEqual([128, 128, 128, 255]);
    expect(pixelAt(mask, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(mask, 2, 1)).toEqual([0, 0, 0, 0]);
  });

  it("섞음 비율은 여백에서 1, 원래 그림은 여백 옆 몇 px만 줄어들고 그 안쪽은 0이다", () => {
    const mask = raster(20, 4, (x) => (x < 5 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
    const weights = featherStudioFreeExtendMask(mask, 3);
    expect(weights[0]).toBe(1);
    expect(weights[4]).toBe(1);
    expect(weights[5]).toBeCloseTo(3 / 4);
    expect(weights[7]).toBeCloseTo(1 / 4);
    expect(weights[8]).toBe(0);
    expect(weights[19]).toBe(0);
  });

  it("keep 밖(결과에서 버리는 띠)의 여백 쪽으로는 원래 그림을 섞지 않는다", () => {
    // 10×10 정사각형: 가운데 6×6이 원래 그림, 나머지는 여백. 결과로 남기는 것은 2~7행 전체(keep)라 위·아래 띠는 버린다.
    const mask = raster(10, 10, (x, y) => (x >= 2 && x < 8 && y >= 2 && y < 8 ? [0, 0, 0, 0] : [255, 255, 255, 255]));
    const weights = featherStudioFreeExtendMask(mask, 1, { x: 0, y: 2, width: 10, height: 6 });
    const at = (x: number, y: number) => weights[y * 10 + x]!;
    expect(at(0, 4)).toBe(1);
    expect(at(2, 4)).toBeCloseTo(1 / 2);
    expect(at(4, 2)).toBe(0);
    expect(at(4, 7)).toBe(0);
    expect(at(4, 0)).toBe(1);
  });
});

describe("컷 비율 확장 — 요청과 합성", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetFreeAiRuntimeBudget();
    setUserAiConfiguration(EMPTY_AI_CONFIGURATION);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetFreeAiRuntimeBudget();
    setUserAiConfiguration(EMPTY_AI_CONFIGURATION);
  });

  it("정사각형 후보를 4:3 컷에 맞게 넓히고, 원래 그림 안쪽 픽셀은 그대로 둔 채 여백만 채운다", async () => {
    const prompts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      const body = JSON.parse(await request.clone().text()) as { prompt: string; references: unknown[] };
      prompts.push(body.prompt);
      expect(body.references).toHaveLength(2);
      return json({
        image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/png", width: 1024, height: 1024 },
        provider: "cloudflare",
        model: "@cf/black-forest-labs/flux-2-klein-4b",
      });
    }));
    const source = raster(30, 30, (x, y) => [x * 8, y * 8, 50, 255]);
    const { io, written, references } = memoryIo(source);

    const result = await extendStudioAiComicImageWithFreeImage({
      sourceImageDataUrl: "data:image/png;base64,c291cmNl",
      targetAspect: 4 / 3,
      parentCandidateId: "candidate-a",
      referenceMaxEdge: 512,
      referenceModel: "@cf/black-forest-labs/flux-2-klein-4b",
      io,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Return image 0 with every flat gray part filled");
    expect(prompts[0]).toContain("Change: Extend the picture naturally");
    expect(prompts[0]).not.toContain("Change: fix");
    // 컷 비율(40×30)의 긴 변으로 만든 40×40 정사각형 전체를 보낸다(캔버스 밖 흰 띠가 없다).
    expect(references).toEqual([
      { x: 0, y: 0, size: 40, focus: false },
      { x: 0, y: 0, size: 40, focus: true },
    ]);
    // 모델에 보낸 캔버스: 원래 그림은 정사각형 가운데(5, 5)에, 나머지는 회색. 마스크는 회색 자리만 칠한다.
    const [canvas, mask] = written;
    expect([canvas!.width, canvas!.height]).toEqual([40, 40]);
    expect(pixelAt(canvas!, 5, 5)).toEqual(pixelAt(source, 0, 0));
    expect(pixelAt(canvas!, 20, 2)).toEqual([128, 128, 128, 255]);
    expect(pixelAt(mask!, 20, 2)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(mask!, 20, 20)).toEqual([0, 0, 0, 0]);
    const output = written.at(-1)!;
    expect([output.width, output.height]).toEqual([40, 30]);
    // 좌우 여백은 5px씩: 여백은 모델 결과(초록), 원래 그림은 여백에서 2px(가장자리 폭) 넘게 떨어지면 원본 그대로.
    expect(pixelAt(output, 0, 10)).toEqual([0, 200, 0, 255]);
    expect(pixelAt(output, 39, 10)).toEqual([0, 200, 0, 255]);
    for (let x = 8; x <= 31; x += 1) expect(pixelAt(output, x, 15)).toEqual(pixelAt(source, x - 5, 15));
    // 결과의 위·아래 테두리는 그림 테두리라 이음매가 없으므로, 여백에서 떨어진 원래 그림은 맨 윗줄·맨 아랫줄도 그대로다.
    for (const y of [0, 1, 28, 29]) {
      for (let x = 8; x <= 31; x += 1) expect(pixelAt(output, x, y)).toEqual(pixelAt(source, x - 5, y));
    }
    expect(result.data.repair).toMatchObject({ target: "outpaint", parentCandidateId: "candidate-a", provider: "cloudflare" });
    expect(result.data.imageProvenance).toMatchObject({ action: "generated", provider: "cloudflare", transport: "server" });
  });

  it("세로 컷이면 위아래로 넓히고, 결과는 컷 비율 크기만 돌려준다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({
      image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/png", width: 1024, height: 1024 },
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-2-klein-4b",
    })));
    const source = raster(30, 30, (x, y) => [x * 8, y * 8, 50, 255]);
    const { io, written } = memoryIo(source);

    const result = await extendStudioAiComicImageWithFreeImage({
      sourceImageDataUrl: "data:image/png;base64,c291cmNl",
      targetAspect: 3 / 4,
      parentCandidateId: "candidate-a",
      referenceMaxEdge: 512,
      io,
    });

    expect(result.ok).toBe(true);
    const output = written.at(-1)!;
    expect([output.width, output.height]).toEqual([30, 40]);
    expect(pixelAt(output, 10, 0)).toEqual([0, 200, 0, 255]);
    expect(pixelAt(output, 10, 39)).toEqual([0, 200, 0, 255]);
    for (let y = 8; y <= 31; y += 1) expect(pixelAt(output, 15, y)).toEqual(pixelAt(source, 15, y - 5));
  });

  it("이미 컷 비율과 같으면 요청하지 않고 알린다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    const { io } = memoryIo(raster(30, 30, () => [10, 10, 10, 255]));

    const result = await extendStudioAiComicImageWithFreeImage({
      sourceImageDataUrl: "data:image/png;base64,c291cmNl",
      targetAspect: 1,
      parentCandidateId: "candidate-a",
      referenceMaxEdge: 512,
      io,
    });

    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("요청 전에 넓힐 곳과 크기 상한을 확인해 알맞은 오류를 낸다", async () => {
    const sized = (width: number, height: number): StudioFreeRepairImageIo => ({
      ...memoryIo(raster(1, 1, () => [0, 0, 0, 255])).io,
      read: async () => ({ width, height, pixels: new Uint8ClampedArray(0) }),
    });
    await expect(checkStudioFreeExtend({ sourceImageDataUrl: "data:image/png;base64,c291cmNl", targetAspect: 4 / 3, io: sized(1024, 1024) }))
      .resolves.toEqual({ ok: true, data: { width: 1365, height: 1024 } });
    await expect(checkStudioFreeExtend({ sourceImageDataUrl: "data:image/png;base64,c291cmNl", targetAspect: 1, io: sized(1024, 1024) }))
      .resolves.toMatchObject({ ok: false, error: "이미 컷 비율과 같아 넓힐 곳이 없어요." });
    // 720×3000 컷: 넓힌 크기의 긴 변(4267)이 정사각형 상한(4096)을 넘는다.
    await expect(checkStudioFreeExtend({ sourceImageDataUrl: "data:image/png;base64,c291cmNl", targetAspect: 720 / 3000, io: sized(1024, 1024) }))
      .resolves.toMatchObject({ ok: false, error: expect.stringContaining("한 번에 넓힐 수 없어요") });
    await expect(checkStudioFreeExtend({ sourceImageDataUrl: "https://example.invalid/a.png", targetAspect: 4 / 3, io: sized(1024, 1024) }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("data URL이 아니면 요청하지 않는다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);

    const result = await extendStudioAiComicImageWithFreeImage({
      sourceImageDataUrl: "https://example.invalid/candidate.png",
      targetAspect: 4 / 3,
      parentCandidateId: "candidate-a",
      referenceMaxEdge: 512,
      io: memoryIo(raster(4, 4, () => [0, 0, 0, 255])).io,
    });

    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
