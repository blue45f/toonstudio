import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";

import { STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH } from "../workspace/server-ai-client";
import {
  blendStudioFreeRepairPixels,
  composeStudioFreeRepairPrompt,
  cutStudioFreeRepairRaster,
  featherStudioFreeRepairMask,
  findStudioFreeRepairMaskBounds,
  fitStudioFreeImagePrompt,
  planStudioFreeRepairCrop,
  repairStudioAiComicImageRegionWithFreeImage,
  runStudioFreeImageMaskEdit,
  STUDIO_FREE_REPAIR_MAX_FEATHER_PX,
  studioFreeRepairFeatherPx,
  studioFreeRepairWindow,
  type StudioFreeRepairBox,
  type StudioFreeRepairCrop,
  type StudioFreeRepairImageIo,
  type StudioFreeRepairRaster,
} from "./studio-ai-free-image-repair";

const WIDTH = 8;
const HEIGHT = 6;
type Rgba = readonly [number, number, number, number];

function raster(width: number, height: number, fill: (x: number, y: number) => Rgba): StudioFreeRepairRaster {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) pixels.set(fill(x, y), (y * width + x) * 4);
  }
  return { width, height, pixels };
}

const WHITE: Rgba = [255, 255, 255, 255];
const CLEAR: Rgba = [0, 0, 0, 0];

/** 원본: 픽셀마다 다른 색. 수리 결과: 전부 순수 빨강. 마스크: (2,2)~(4,3) 흰색. */
const SOURCE = raster(WIDTH, HEIGHT, (x, y) => [x * 20, y * 30, 100, 255]);
const EDITED = raster(WIDTH, HEIGHT, () => [255, 0, 0, 255]);
const MASK = raster(WIDTH, HEIGHT, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 3 ? WHITE : CLEAR));
const EMPTY_MASK = raster(WIDTH, HEIGHT, () => CLEAR);

function pixelAt(value: StudioFreeRepairRaster | Uint8ClampedArray, width: number, x: number, y: number): number[] {
  const pixels = value instanceof Uint8ClampedArray ? value : value.pixels;
  const offset = (y * width + x) * 4;
  return [...pixels.slice(offset, offset + 4)];
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function fakeIo(mask: StudioFreeRepairRaster = MASK) {
  const crops: Array<{ crop: StudioFreeRepairCrop; edge: number; focus?: string }> = [];
  const placed: Array<{ crop: StudioFreeRepairCrop; window: StudioFreeRepairBox }> = [];
  const written: StudioFreeRepairRaster[] = [];
  const io: StudioFreeRepairImageIo = {
    read: async (dataUrl) => (dataUrl === "data:image/png;base64,mask" ? mask : SOURCE),
    cropReference: async (_dataUrl, crop, edge, focus) => {
      crops.push({ crop, edge, ...(focus ? { focus } : {}) });
      return focus ? "Zm9jdXM=" : "cmVmZXJlbmNl";
    },
    placeEdited: async (_editedDataUrl, crop, window) => {
      placed.push({ crop, window });
      return cutStudioFreeRepairRaster(EDITED, window).pixels;
    },
    write: (value) => {
      written.push(value);
      return "data:image/png;base64,cmVwYWlyZWQ=";
    },
  };
  return { io, crops, placed, written };
}

const REPAIR_INPUT = {
  sourceImageDataUrl: "data:image/png;base64,source",
  maskDataUrl: "data:image/png;base64,mask",
  prompt: "fix the fingers",
  target: "hands" as const,
  parentCandidateId: "candidate-1",
  referenceMaxEdge: 512,
};

describe("무료 이미지 AI 마스크 수리 — 픽셀 계산", () => {
  it("칠한 픽셀만 감싸는 사각형을 찾고, 칠한 곳이 없으면 null이다", () => {
    expect(findStudioFreeRepairMaskBounds(MASK)).toEqual({ x: 2, y: 2, width: 3, height: 2 });
    expect(findStudioFreeRepairMaskBounds(EMPTY_MASK)).toBeNull();
    // 반투명하거나 검게 칠한 픽셀은 칠한 것으로 보지 않는다(레이어 분리와 같은 덮임 계산).
    const faint = raster(WIDTH, HEIGHT, (x, y) => (x === 1 && y === 1 ? [255, 255, 255, 8] : x === 5 && y === 4 ? [0, 0, 0, 255] : CLEAR));
    expect(findStudioFreeRepairMaskBounds(faint)).toBeNull();
  });

  it("잘라 보낼 정사각형은 칠한 영역을 모두 담고, 들어가는 축은 원본 안으로 밀어 넣는다", () => {
    const corner = planStudioFreeRepairCrop({ x: 900, y: 10, width: 100, height: 60 }, 1024, 1408);
    expect(corner.size).toBe(Math.max(Math.round(1024 / 4), 140));
    expect(corner.x + corner.size).toBeLessThanOrEqual(1024);
    expect(corner.x).toBeLessThanOrEqual(900);
    expect(corner.y).toBe(0);
    expect(corner.y + corner.size).toBeGreaterThanOrEqual(70);

    // 칠한 영역이 거의 전부면 긴 변 크기까지 키우고, 짧은 축은 가운데 두고 흰색으로 채운다.
    const wide = planStudioFreeRepairCrop({ x: 0, y: 0, width: 1792, height: 1024 }, 1792, 1024);
    expect(wide).toEqual({ x: 0, y: Math.round((1024 - 1792) / 2), size: 1792 });
  });

  it("섞음 비율은 칠하지 않은 픽셀에서 언제나 0이고 칠한 영역 가장자리에서 안쪽으로만 올라간다", () => {
    const weights = featherStudioFreeRepairMask(MASK, 2);
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const painted = x >= 2 && x <= 4 && y >= 2 && y <= 3;
        const weight = weights[y * WIDTH + x]!;
        if (painted) expect(weight).toBeCloseTo(0.5);
        else expect(weight).toBe(0);
      }
    }
    // 부드럽게 하지 않으면 칠한 픽셀은 원래 덮임(1)을 그대로 쓴다.
    expect(featherStudioFreeRepairMask(MASK, 0)[2 * WIDTH + 3]).toBe(1);
  });

  it("가장 가는 붓(12px) 획 가운데도 수리 결과가 온전히 들어간다", () => {
    const featherPx = studioFreeRepairFeatherPx({ x: 0, y: 0, size: 1024 });
    expect(featherPx).toBe(STUDIO_FREE_REPAIR_MAX_FEATHER_PX);
    const band = raster(64, 40, (_x, y) => (y >= 10 && y <= 21 ? WHITE : CLEAR));
    const weights = featherStudioFreeRepairMask(band, featherPx);
    expect(weights[15 * 64 + 30]).toBe(1);
    expect(weights[16 * 64 + 30]).toBe(1);
    expect(weights[10 * 64 + 30]).toBeCloseTo(1 / featherPx);
    expect(weights[9 * 64 + 30]).toBe(0);
    expect(weights[22 * 64 + 30]).toBe(0);
  });

  it("칠한 영역 깊은 곳은 수리 결과 바이트를 그대로 쓰고 칠하지 않은 곳은 원본 바이트를 그대로 둔다", () => {
    const size = 24;
    const source = raster(size, size, (x, y) => [x * 9, y * 9, 77, 255]);
    const edited = raster(size, size, () => [12, 200, 34, 255]);
    const mask = raster(size, size, (x, y) => (x >= 4 && x <= 19 && y >= 4 && y <= 19 ? WHITE : CLEAR));
    const out = blendStudioFreeRepairPixels(source.pixels, edited.pixels, featherStudioFreeRepairMask(mask, 5));
    expect(pixelAt(out, size, 12, 12)).toEqual([12, 200, 34, 255]);
    expect(pixelAt(out, size, 1, 1)).toEqual(pixelAt(source, size, 1, 1));
    expect(pixelAt(out, size, 22, 12)).toEqual(pixelAt(source, size, 22, 12));
  });

  it("투명한 원본 가장자리에서도 수리 색이 어두워지지 않는다(불투명도를 곱해 섞는다)", () => {
    const source = new Uint8ClampedArray([0, 0, 0, 0]);
    const edited = new Uint8ClampedArray([200, 180, 160, 255]);
    const out = blendStudioFreeRepairPixels(source, edited, new Float32Array([0.52]));
    expect([...out]).toEqual([200, 180, 160, 133]);
    // 불투명한 원본은 단순 선형 섞기와 같다.
    const opaque = blendStudioFreeRepairPixels(new Uint8ClampedArray([60, 60, 100, 255]), edited, new Float32Array([0.5]));
    expect([...opaque]).toEqual([130, 120, 130, 255]);
  });

  it("편집 프롬프트는 유지 지시를 앞에 두고, 아무리 긴 지시도 서버 상한 안으로 자른다", () => {
    const prompt = composeStudioFreeRepairPrompt("hands", "make the fingers five per hand");
    expect(prompt.startsWith("Image 0 is a crop of a finished webtoon panel.")).toBe(true);
    expect(prompt).toContain("Image 1 is the same crop with everything outside the area to change darkened");
    expect(prompt).toContain("Change: fix the hands and fingers: make the fingers five per hand");

    const long = composeStudioFreeRepairPrompt("text-artifact", "x".repeat(3_000));
    expect(long.length).toBeLessThanOrEqual(STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH);
    expect(long).toContain("Keep the framing");
    expect(long).toContain("Do not add text");
  });

  it("프롬프트 맞춤은 앞 줄을 지키고 지시만 서버 상한 안으로 자른다", () => {
    const lines = (text: string) => `Keep everything else.\nRequest: ${text}`;
    expect(fitStudioFreeImagePrompt(lines, "  a red kite  ")).toBe("Keep everything else.\nRequest: a red kite");
    const fitted = fitStudioFreeImagePrompt(lines, "z".repeat(5_000));
    expect(fitted.length).toBe(STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH);
    expect(fitted.startsWith("Keep everything else.\nRequest: zzz")).toBe(true);
  });

  it("섞기 창은 정사각형을 가장자리 폭만큼 넓혀 원본 안으로 자르고, 창 안쪽 픽셀만 그대로 잘라 낸다", () => {
    expect(studioFreeRepairWindow({ x: 2, y: 1, size: 4 }, WIDTH, HEIGHT)).toEqual({ x: 2, y: 1, width: 4, height: 4 });
    expect(studioFreeRepairWindow({ x: 2, y: 1, size: 4 }, WIDTH, HEIGHT, 3)).toEqual({ x: 0, y: 0, width: 8, height: 6 });
    expect(studioFreeRepairWindow({ x: -384, y: 0, size: 1792 }, 1024, 1792, 6)).toEqual({ x: 0, y: 0, width: 1024, height: 1792 });
    const cut = cutStudioFreeRepairRaster(SOURCE, { x: 2, y: 1, width: 3, height: 2 });
    expect(cut.width).toBe(3);
    expect(pixelAt(cut, 3, 0, 0)).toEqual(pixelAt(SOURCE, WIDTH, 2, 1));
    expect(pixelAt(cut, 3, 2, 1)).toEqual(pixelAt(SOURCE, WIDTH, 4, 2));
  });

  it("칠한 영역이 잘라 낸 정사각형 가장자리에 닿아도 창 밖 이웃까지 보고 가장자리를 부드럽게 한다", () => {
    // 3×2 마스크의 왼쪽 끝(x=2)은 정사각형 왼쪽 끝과 같다. 넓힌 창이 x=1(칠하지 않음)까지 담아야 비율이 1이 아니다.
    const crop = planStudioFreeRepairCrop(findStudioFreeRepairMaskBounds(MASK)!, WIDTH, HEIGHT);
    expect(crop.x).toBe(2);
    const featherPx = studioFreeRepairFeatherPx(crop);
    const window = studioFreeRepairWindow(crop, WIDTH, HEIGHT, Math.ceil(featherPx) + 1);
    const weights = featherStudioFreeRepairMask(cutStudioFreeRepairRaster(MASK, window), featherPx);
    expect(weights[(2 - window.y) * window.width + (2 - window.x)]).toBeCloseTo(0.5);
  });
});

describe("무료 이미지 AI 마스크 수리 — 요청과 합성", () => {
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

  it("칠한 영역 주변만 참조로 한 번 보내고, 칠하지 않은 픽셀은 원본 그대로 합성한다", async () => {
    const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      requests.push({ path: new URL(request.url).pathname, body: JSON.parse(await request.clone().text()) as Record<string, unknown> });
      return json({
        image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/png", width: 1024, height: 1024 },
        provider: "cloudflare",
        model: "@cf/black-forest-labs/flux-2-klein-4b",
        quota: { userDailyLimit: 10, userRemaining: 6 },
      });
    }));
    const { io, crops, written } = fakeIo();

    const result = await repairStudioAiComicImageRegionWithFreeImage({
      ...REPAIR_INPUT,
      referenceModel: "@cf/black-forest-labs/flux-2-klein-4b",
      io,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(requests.map((request) => request.path)).toEqual(["/api/studio-ai/images"]);
    expect(requests[0]!.body).toMatchObject({
      references: [
        { contentType: "image/jpeg", base64: "cmVmZXJlbmNl" },
        { contentType: "image/jpeg", base64: "Zm9jdXM=" },
      ],
    });
    expect(String(requests[0]!.body.prompt)).toContain("Change: fix the hands and fingers: fix the fingers");
    expect(crops).toEqual([
      { crop: { x: 2, y: 1, size: 4 }, edge: 504 },
      { crop: { x: 2, y: 1, size: 4 }, edge: 504, focus: "data:image/png;base64,mask" },
    ]);

    const out = written[0]!;
    expect(out.width).toBe(WIDTH);
    expect(out.height).toBe(HEIGHT);
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const painted = x >= 2 && x <= 4 && y >= 2 && y <= 3;
        if (!painted) expect(pixelAt(out, WIDTH, x, y)).toEqual(pixelAt(SOURCE, WIDTH, x, y));
      }
    }
    // 3×2로 얇게 칠한 영역은 전부 가장자리(거리 1)라 2px 부드럽게 하면 절반씩 섞인다: (60,60,100)와 빨강의 중간.
    expect(pixelAt(out, WIDTH, 3, 2)).toEqual([158, 30, 50, 255]);
    expect(result.data.imageDataUrl).toBe("data:image/png;base64,cmVwYWlyZWQ=");
    expect(result.data.repair).toMatchObject({
      version: 1,
      target: "hands",
      parentCandidateId: "candidate-1",
      prompt: "fix the fingers",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-2-klein-4b",
    });
    // 수리 결과도 AI 생성물이다. 출처(Cloudflare·서버 경로·klein)를 함께 돌려줘 게시 고지가 빠지지 않게 한다.
    expect(result.data.imageProvenance).toMatchObject({
      action: "generated",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-2-klein-4b",
      transport: "server",
    });
  });

  it("그림 밖을 늘리는 영역 확장이나 PNG가 아닌 결과는 받지 않는다", async () => {
    const fetchMock = vi.fn(async () => json({
      image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/png", width: 1024, height: 1024 },
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-2-klein-4b",
    }));
    vi.stubGlobal("fetch", fetchMock);

    const outpaint = await repairStudioAiComicImageRegionWithFreeImage({ ...REPAIR_INPUT, target: "outpaint", io: fakeIo().io });
    expect(outpaint).toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();

    const { io } = fakeIo();
    const broken = await repairStudioAiComicImageRegionWithFreeImage({ ...REPAIR_INPUT, io: { ...io, write: () => "data:," } });
    expect(broken).toMatchObject({ ok: false, code: "parse_error" });
  });

  it("칠한 곳이 없거나 지시가 비거나 data URL이 아니면 요청하지 않는다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);

    const empty = await repairStudioAiComicImageRegionWithFreeImage({ ...REPAIR_INPUT, io: fakeIo(EMPTY_MASK).io });
    expect(empty).toMatchObject({ ok: false, code: "invalid_input" });

    const blank = await repairStudioAiComicImageRegionWithFreeImage({ ...REPAIR_INPUT, prompt: "   ", io: fakeIo().io });
    expect(blank).toMatchObject({ ok: false, code: "invalid_input" });

    const remote = await repairStudioAiComicImageRegionWithFreeImage({
      ...REPAIR_INPUT,
      sourceImageDataUrl: "https://example.invalid/candidate.png",
      io: fakeIo().io,
    });
    expect(remote).toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("이미지를 읽다 브라우저가 예외를 던져도 던지지 않고 번역된 오류로 돌려준다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    const { io } = fakeIo();

    const result = await repairStudioAiComicImageRegionWithFreeImage({
      ...REPAIR_INPUT,
      io: { ...io, read: async () => { throw new Error("SecurityError: tainted canvas"); } },
    });

    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    expect(result.ok ? "" : result.error).not.toContain("SecurityError");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("서버가 하루 장수를 다 썼다고 하면 그 오류를 그대로 돌려주고 원본을 쓰지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: "FREE_AI_IMAGE_DAILY_LIMIT", message: "limit" }, 429)));
    const { io, written } = fakeIo();

    const result = await repairStudioAiComicImageRegionWithFreeImage({ ...REPAIR_INPUT, io });

    expect(result.ok).toBe(false);
    expect(written).toHaveLength(0);
  });

  it("composePrompt를 주면 대상별 수리 프롬프트 대신 쓰고 지시를 서버 상한 안으로 자른다", async () => {
    const prompts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      prompts.push(String((JSON.parse(await request.clone().text()) as { prompt: unknown }).prompt));
      return json({ image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/png", width: 1024, height: 1024 }, provider: "cloudflare", model: "@cf/black-forest-labs/flux-2-klein-4b" });
    }));
    const { io } = fakeIo();
    const result = await runStudioFreeImageMaskEdit({
      sourceImageDataUrl: REPAIR_INPUT.sourceImageDataUrl,
      maskDataUrl: REPAIR_INPUT.maskDataUrl,
      target: "background",
      recordPrompt: "구름",
      instruction: async () => "w".repeat(3_000),
      weights: featherStudioFreeRepairMask,
      parentCandidateId: "layer-1",
      referenceMaxEdge: 512,
      imageProvenance: undefined,
      composePrompt: (text) => `Lead line.\nRequest: ${text}`,
      io,
    });
    expect(result.ok).toBe(true);
    expect(prompts[0]?.startsWith("Lead line.\nRequest: www")).toBe(true);
    expect(prompts[0]?.length).toBe(STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH);
    expect(prompts[0]).not.toContain("webtoon panel");
  });

  it("보내기 전에 취소되면 요청하지 않는다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();

    const result = await repairStudioAiComicImageRegionWithFreeImage({ ...REPAIR_INPUT, signal: controller.signal, io: fakeIo().io });

    expect(result).toMatchObject({ ok: false, code: "network_error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
