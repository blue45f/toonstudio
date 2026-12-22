import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";

import { STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH } from "../workspace/server-ai-client";

import {
  composeStudioFreeLayerExpandPrompt,
  composeStudioFreeLayerRemovePrompt,
  editStudioFreeLayerWithFreeImage,
  eraseStudioFreeLayerOnDevice,
  expandStudioFreeLayerWithFreeImage,
  rasterizeStudioFreeLayerSelectionMask,
  snapshotStudioFreeLayerSource,
  STUDIO_FREE_LAYER_AI_REMOVE_MIN_DILATION_PX,
  type StudioFreeLayerEditRuntimeIo,
} from "./studio-free-image-layer-edit";
import { STUDIO_FREE_REPAIR_MAX_FEATHER_PX, type StudioFreeRepairImageIo, type StudioFreeRepairRaster } from "./studio-ai-free-image-repair";

import type { PixelSelection } from "../studio-selection-tools";

type Rgba = readonly [number, number, number, number];
const KLEIN = "@cf/black-forest-labs/flux-2-klein-4b";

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

const SOURCE_URL = "data:image/png;base64,c291cmNl";
const MASK_URL = "data:image/png;base64,bWFzaw==";
const GREEN: Rgba = [0, 200, 0, 255];

/** 쓴 raster를 data URL로 기억했다가 그대로 읽어 주는 입출력. 모델 결과는 전부 초록이다. */
function memoryIo(entries: Record<string, StudioFreeRepairRaster>) {
  const store = new Map<string, StudioFreeRepairRaster>(Object.entries(entries));
  const written: StudioFreeRepairRaster[] = [];
  const references: Array<{ x: number; y: number; size: number; focus: boolean }> = [];
  let sequence = 0;
  const repair: StudioFreeRepairImageIo = {
    read: async (dataUrl) => store.get(dataUrl) ?? null,
    cropReference: async (_dataUrl, crop, _edge, focus) => {
      references.push({ x: crop.x, y: crop.y, size: crop.size, focus: Boolean(focus) });
      return focus ? "Zm9jdXM=" : "cmVmZXJlbmNl";
    },
    placeEdited: async (_editedDataUrl, _crop, window) => raster(window.width, window.height, () => GREEN).pixels,
    write: (value) => {
      sequence += 1;
      const dataUrl = `data:image/png;base64,d3JpdHRlbi${sequence}`;
      store.set(dataUrl, value);
      written.push(value);
      return dataUrl;
    },
  };
  const unused = () => {
    throw new Error("이 시험에서는 쓰지 않는 입출력이에요.");
  };
  const io: StudioFreeLayerEditRuntimeIo = { loadImage: unused, createCanvas: unused, encodePng: unused, yieldControl: unused, repair };
  return { io, repair, store, written, references };
}

interface Captured {
  readonly path: string;
  readonly body: Record<string, unknown>;
}

function stubServer(translated = "a sunset sky with soft clouds") {
  const captured: Captured[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const path = new URL(request.url).pathname;
    captured.push({ path, body: JSON.parse(await request.clone().text()) as Record<string, unknown> });
    return path === "/api/studio-ai/chat"
      ? json({ content: translated, provider: "gemini", model: "gemini-3.8-flash" })
      : json({
        image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/png", width: 1024, height: 1024 },
        provider: "cloudflare",
        model: KLEIN,
        quota: { userDailyLimit: 10, userRemaining: 9 },
      });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, captured };
}

const SOURCE = raster(40, 30, (x, y) => [x * 6, y * 8, 90, 255]);
/** (18,12)~(21,15)을 칠한 마스크. */
const MASK = raster(40, 30, (x, y) => (x >= 18 && x <= 21 && y >= 12 && y <= 15 ? [255, 255, 255, 255] : [0, 0, 0, 0]));

const COMMON = { sourceDataUrl: SOURCE_URL, elementId: "layer-1", referenceMaxEdge: 512, referenceModel: KLEIN } as const;

describe("그림 레이어 AI 지우기·채우기·넓히기 — 무료 AI 경로", () => {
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

  it("지우기는 번역 없이 지우기 프롬프트로 한 번 보내고, 넓힌 마스크 밖 픽셀은 원본 그대로 둔다", async () => {
    const { captured } = stubServer();
    const { io, written } = memoryIo({ [SOURCE_URL]: SOURCE, [MASK_URL]: MASK });

    const result = await editStudioFreeLayerWithFreeImage({ ...COMMON, mode: "remove", maskDataUrl: MASK_URL, prompt: "무시해요", io });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(captured.map((request) => request.path)).toEqual(["/api/studio-ai/images"]);
    expect(String(captured[0]?.body.prompt)).toBe(composeStudioFreeLayerRemovePrompt());
    expect(String(captured[0]?.body.prompt)).toContain("Do not add any new object");
    // AI 지우기 마스크는 엔진의 가장자리 섞기 폭(최대 5px)보다 1px 넓게, 긴 변에 따른 반경(2px)이 아니라 6px 넓혀 쓴다
    // (12~27, 6~21). 그래야 원래 칠한 가장자리까지 결과가 온전히 덮여 물체 테두리가 비치지 않는다.
    expect(STUDIO_FREE_LAYER_AI_REMOVE_MIN_DILATION_PX).toBe(STUDIO_FREE_REPAIR_MAX_FEATHER_PX + 1);
    const dilated = written[0];
    expect(dilated && pixelAt(dilated, 12, 6)).toEqual([255, 255, 255, 255]);
    expect(dilated && pixelAt(dilated, 27, 21)).toEqual([255, 255, 255, 255]);
    expect(dilated && pixelAt(dilated, 11, 12)).toEqual([0, 0, 0, 0]);
    expect(dilated && pixelAt(dilated, 20, 22)).toEqual([0, 0, 0, 0]);
    const output = written.at(-1);
    expect([output?.width, output?.height]).toEqual([40, 30]);
    for (let y = 0; y < 30; y += 1) {
      for (let x = 0; x < 40; x += 1) {
        if (x >= 12 && x <= 27 && y >= 6 && y <= 21) continue;
        expect(output && pixelAt(output, x, y)).toEqual(pixelAt(SOURCE, x, y));
      }
    }
    expect(output && pixelAt(output, 18, 12)).toEqual([...GREEN]);
    expect(output && pixelAt(output, 20, 14)).toEqual([...GREEN]);
    // 출처는 보내기 전에 "편집"으로 고정하고 응답 모델로 확정한다.
    expect(result.data.provenance).toMatchObject({ action: "edited", provider: "cloudflare", model: KLEIN, transport: "server", promptVersion: 1 });
  });

  it("채우기는 한국어 지시를 영어로 옮긴 뒤 Request 줄에 싣고, 아무리 길어도 서버 상한 안으로 자른다", async () => {
    const { captured } = stubServer();
    const { io } = memoryIo({ [SOURCE_URL]: SOURCE, [MASK_URL]: MASK });

    const result = await editStudioFreeLayerWithFreeImage({ ...COMMON, mode: "fill", maskDataUrl: MASK_URL, prompt: "창밖 노을 하늘과 구름", io });

    expect(result.ok).toBe(true);
    expect(captured.map((request) => request.path)).toEqual(["/api/studio-ai/chat", "/api/studio-ai/images"]);
    expect(captured[0]?.body).toMatchObject({ task: "translation", user: "창밖 노을 하늘과 구름" });
    const prompt = String(captured[1]?.body.prompt);
    expect(prompt.startsWith("Image 0 is a crop of a finished illustration.")).toBe(true);
    expect(prompt.endsWith("Request: a sunset sky with soft clouds")).toBe(true);

    const long = stubServer();
    const huge = await editStudioFreeLayerWithFreeImage({ ...COMMON, mode: "fill", maskDataUrl: MASK_URL, prompt: "y".repeat(3_000), io });
    expect(huge.ok).toBe(true);
    const longPrompt = String(long.captured.at(-1)?.body.prompt);
    expect(longPrompt.length).toBeLessThanOrEqual(STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH);
    expect(longPrompt).toContain("Do not add text, captions, logos or watermarks.");
  });

  it("채우기 지시가 비었거나 칠한 곳이 없으면 요청하지 않는다", async () => {
    const { fetchMock } = stubServer();
    const empty = raster(40, 30, () => [0, 0, 0, 0]);
    const { io } = memoryIo({ [SOURCE_URL]: SOURCE, [MASK_URL]: empty });
    await expect(editStudioFreeLayerWithFreeImage({ ...COMMON, mode: "fill", maskDataUrl: MASK_URL, prompt: "  ", io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
    await expect(editStudioFreeLayerWithFreeImage({ ...COMMON, mode: "fill", maskDataUrl: MASK_URL, prompt: "구름", io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
    await expect(editStudioFreeLayerWithFreeImage({ ...COMMON, mode: "remove", maskDataUrl: MASK_URL, prompt: "", io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("넓히기는 비대칭 여백으로 넓힌 크기를 돌려주고 원래 그림은 이음매 밖에서 바이트까지 같다", async () => {
    const { captured } = stubServer();
    const source = raster(20, 30, (x, y) => [x * 9, y * 7, 40, 255]);
    const { io, written, references } = memoryIo({ [SOURCE_URL]: source });

    const result = await expandStudioFreeLayerWithFreeImage({ ...COMMON, padding: { left: 10, right: 0, top: 0, bottom: 0 }, io });

    expect(result).toMatchObject({ ok: true, data: { width: 30, height: 30 } });
    expect(captured.map((request) => request.path)).toEqual(["/api/studio-ai/images"]);
    expect(String(captured[0]?.body.prompt)).toBe(composeStudioFreeLayerExpandPrompt());
    expect(String(captured[0]?.body.prompt)).not.toContain("middle");
    expect(references).toEqual([{ x: 0, y: 0, size: 30, focus: false }, { x: 0, y: 0, size: 30, focus: true }]);
    const output = written.at(-1);
    expect([output?.width, output?.height]).toEqual([30, 30]);
    expect(output && pixelAt(output, 0, 15)).toEqual([...GREEN]);
    for (let y = 0; y < 30; y += 1) {
      for (let x = 13; x < 30; x += 1) expect(output && pixelAt(output, x, y)).toEqual(pixelAt(source, x - 10, y));
    }
  });

  it("넓힌 크기가 상한을 넘거나 여백이 비었으면 요청하지 않는다", async () => {
    const { fetchMock } = stubServer();
    const big: StudioFreeRepairRaster = { width: 3000, height: 3000, pixels: new Uint8ClampedArray(0) };
    const { io } = memoryIo({ [SOURCE_URL]: big });
    await expect(expandStudioFreeLayerWithFreeImage({ ...COMMON, padding: { left: 0, right: 0, top: 0, bottom: 2000 }, io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
    // 휴대 기기 상한(한 변 2,896px)도 보내기 전에 막는다.
    await expect(expandStudioFreeLayerWithFreeImage({ ...COMMON, padding: { left: 0, right: 0, top: 0, bottom: 100 }, pixelLimit: 8_388_608, io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
    await expect(expandStudioFreeLayerWithFreeImage({ ...COMMON, padding: { left: 0, right: 0, top: 0, bottom: 0 }, io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("하루 장수를 다 썼다는 서버 오류는 그대로 돌려준다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: "FREE_AI_IMAGE_DAILY_LIMIT", message: "limit" }, 429)));
    const { io } = memoryIo({ [SOURCE_URL]: SOURCE, [MASK_URL]: MASK });
    await expect(editStudioFreeLayerWithFreeImage({ ...COMMON, mode: "remove", maskDataUrl: MASK_URL, prompt: "", io }))
      .resolves.toMatchObject({ ok: false, code: "free_exhausted" });
  });
});

interface FakeImage {
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly pixels?: StudioFreeRepairRaster;
}

/** 그린 그림의 픽셀을 그대로 돌려주는 가짜 2D 캔버스(내용 인식 채우기용). */
function fakeSurface(width: number, height: number) {
  let data = new Uint8ClampedArray(width * height * 4);
  const calls: string[] = [];
  const ctx = {
    drawImage: (image: FakeImage) => {
      calls.push("drawImage");
      if (image.pixels) data = new Uint8ClampedArray(image.pixels.pixels);
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(data) }),
    putImageData: (image: { data: Uint8ClampedArray }) => {
      data = new Uint8ClampedArray(image.data);
    },
  };
  const canvas = { width, height, toDataURL: () => "data:image/png;base64,c25hcA==" };
  return { canvas, ctx, calls, pixels: () => data };
}

function asIo(parts: {
  readonly loadImage: (src: string, signal?: AbortSignal) => Promise<FakeImage>;
  readonly createCanvas?: (width: number, height: number) => unknown;
  readonly encodePng?: (canvas: unknown) => Promise<string>;
  readonly repair?: StudioFreeRepairImageIo;
}): StudioFreeLayerEditRuntimeIo {
  // 시험용 가짜는 브라우저 타입의 일부만 흉내 낸다.
  return {
    loadImage: parts.loadImage as unknown as StudioFreeLayerEditRuntimeIo["loadImage"],
    createCanvas: (parts.createCanvas ?? (() => null)) as unknown as StudioFreeLayerEditRuntimeIo["createCanvas"],
    encodePng: (parts.encodePng ?? (async () => "data:image/png;base64,ZXJhc2Vk")) as unknown as StudioFreeLayerEditRuntimeIo["encodePng"],
    yieldControl: async () => undefined,
    repair: parts.repair ?? memoryIo({}).repair,
  };
}

describe("스냅숏과 선택 마스크", () => {
  it("data:image는 다시 인코딩하지 않고 크기만 읽는다", async () => {
    const createCanvas = vi.fn(() => fakeSurface(4, 3));
    const io = asIo({ loadImage: async () => ({ naturalWidth: 4, naturalHeight: 3 }), createCanvas });
    await expect(snapshotStudioFreeLayerSource(SOURCE_URL, { maxPixels: 100, io }))
      .resolves.toEqual({ ok: true, dataUrl: SOURCE_URL, width: 4, height: 3 });
    expect(createCanvas).not.toHaveBeenCalled();
  });

  it("그 밖 원본은 자연 크기 캔버스에 그려 PNG로 바꾸고, 다 쓴 캔버스는 놓아 준다", async () => {
    const surface = fakeSurface(4, 3);
    const io = asIo({ loadImage: async () => ({ naturalWidth: 4, naturalHeight: 3 }), createCanvas: () => surface });
    await expect(snapshotStudioFreeLayerSource("blob:https://studio.test/1", { maxPixels: 100, io }))
      .resolves.toEqual({ ok: true, dataUrl: "data:image/png;base64,c25hcA==", width: 4, height: 3 });
    expect(surface.calls).toEqual(["drawImage"]);
    expect([surface.canvas.width, surface.canvas.height]).toEqual([0, 0]);
  });

  it("다른 출처로 오염돼 읽을 수 없거나 로드에 실패하면 unreadable, 상한을 넘으면 그리기 전에 tooLarge", async () => {
    const tainted = fakeSurface(4, 3);
    const throwing = { ...tainted, canvas: { ...tainted.canvas, toDataURL: () => { throw new DOMException("tainted", "SecurityError"); } } };
    const loadImage = async () => ({ naturalWidth: 4, naturalHeight: 3 });
    await expect(snapshotStudioFreeLayerSource("https://other.test/a.png", { maxPixels: 100, io: asIo({ loadImage, createCanvas: () => throwing }) }))
      .resolves.toEqual({ ok: false, code: "unreadable" });
    await expect(snapshotStudioFreeLayerSource("https://other.test/a.png", { maxPixels: 100, io: asIo({ loadImage: async () => { throw new Error("load"); } }) }))
      .resolves.toEqual({ ok: false, code: "unreadable" });
    const createCanvas = vi.fn(() => fakeSurface(10, 10));
    await expect(snapshotStudioFreeLayerSource("blob:https://studio.test/2", { maxPixels: 100, io: asIo({ loadImage: async () => ({ naturalWidth: 20, naturalHeight: 10 }), createCanvas }) }))
      .resolves.toEqual({ ok: false, code: "tooLarge", pixels: 200, limit: 100 });
    expect(createCanvas).not.toHaveBeenCalled();
  });

  it("캔버스 픽셀 선택은 반전을 되돌린 자연 좌표 마스크로 굽는다", () => {
    const moves: Array<[number, number]> = [];
    const recorder = {
      canvas: { width: 0, height: 0, toDataURL: () => "data:image/png;base64,c2VsZWN0aW9u" },
      ctx: {
        fillStyle: "", strokeStyle: "", globalCompositeOperation: "", filter: "", lineWidth: 0, lineCap: "round", lineJoin: "round",
        beginPath: () => undefined, closePath: () => undefined, fill: () => undefined, stroke: () => undefined,
        fillRect: () => undefined, clearRect: () => undefined, drawImage: () => undefined,
        moveTo: (x: number, y: number) => moves.push([x, y]), lineTo: (x: number, y: number) => moves.push([x, y]),
      },
    };
    const io = asIo({ loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }), createCanvas: (width, height) => ({ ...fakeSurface(width, height), ...recorder }) });
    const selection: PixelSelection = { featherPx: 0, invert: false, subpaths: [{ mode: "add", points: [{ x: 0, y: 0 }, { x: 0.25, y: 0 }, { x: 0.25, y: 0.5 }] }] };
    const mask = rasterizeStudioFreeLayerSelectionMask(selection, { width: 200, flipped: true, flippedY: false }, { width: 400, height: 300 }, io);
    expect(mask).toBe("data:image/png;base64,c2VsZWN0aW9u");
    expect(moves).toEqual([[400, 0], [300, 0], [300, 150]]);
    expect(rasterizeStudioFreeLayerSelectionMask({ featherPx: 0, invert: false, subpaths: [] }, { width: 200 }, { width: 400, height: 300 }, io)).toBeNull();
  });
});

describe("기기에서 지우기", () => {
  afterEach(() => vi.unstubAllGlobals());

  const SMALL = raster(16, 16, (x, y) => [x * 10, y * 10, 120, 255]);
  const HOLE = raster(16, 16, (x, y) => (x >= 6 && x <= 9 && y >= 6 && y <= 9 ? [255, 255, 255, 255] : [0, 0, 0, 0]));

  function deviceIo() {
    const memory = memoryIo({ [SOURCE_URL]: SMALL, [MASK_URL]: HOLE });
    const surfaces: Array<ReturnType<typeof fakeSurface>> = [];
    const encodePng = vi.fn(async (_canvas: unknown) => "data:image/png;base64,ZXJhc2Vk");
    const io = asIo({
      loadImage: async (src) => {
        const pixels = memory.store.get(src);
        if (!pixels) throw new Error("없는 그림");
        return { naturalWidth: pixels.width, naturalHeight: pixels.height, pixels };
      },
      createCanvas: (width, height) => {
        const surface = fakeSurface(width, height);
        surfaces.push(surface);
        return surface;
      },
      encodePng,
      repair: memory.repair,
    });
    return { io, surfaces, encodePng };
  }

  it("넓힌 마스크로 주변 무늬를 메우고 이미지 경로 요청은 한 번도 보내지 않는다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { io, surfaces, encodePng } = deviceIo();

    const result = await eraseStudioFreeLayerOnDevice({ sourceDataUrl: SOURCE_URL, maskDataUrl: MASK_URL, io });

    expect(result).toEqual({ ok: true, src: "data:image/png;base64,ZXJhc2Vk" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(encodePng).toHaveBeenCalledTimes(1);
    const out = surfaces.at(-1)?.pixels();
    // 구멍 밖(넓힌 반경 2px 밖)은 원본 그대로다.
    expect(out && [...out.slice(0, 4)]).toEqual(pixelAt(SMALL, 0, 0));
    // 돌려준 그림의 캔버스는 래스터 편집 표면 캐시가 이어서 그리므로 남기고, 나머지 임시 캔버스만 비운다.
    const encoded = encodePng.mock.calls[0]?.[0];
    const sizes = surfaces.map(({ canvas }) => [canvas === encoded, canvas.width, canvas.height]);
    expect(sizes.filter(([kept]) => kept)).toEqual([[true, 16, 16]]);
    expect(sizes.length).toBeGreaterThan(1);
    for (const [kept, width, height] of sizes) if (!kept) expect([width, height]).toEqual([0, 0]);
  });

  it("인코딩이 실패하거나 인코딩 직후 취소되면 캔버스를 모두 비운다", async () => {
    const failing = deviceIo();
    failing.encodePng.mockRejectedValueOnce(new Error("encode"));
    await expect(eraseStudioFreeLayerOnDevice({ sourceDataUrl: SOURCE_URL, maskDataUrl: MASK_URL, io: failing.io }))
      .resolves.toEqual({ ok: false, code: "failed" });
    for (const { canvas } of failing.surfaces) expect([canvas.width, canvas.height]).toEqual([0, 0]);

    const cancelled = deviceIo();
    const controller = new AbortController();
    cancelled.encodePng.mockImplementationOnce(async () => {
      controller.abort();
      return "data:image/png;base64,bGF0ZQ==";
    });
    await expect(eraseStudioFreeLayerOnDevice({ sourceDataUrl: SOURCE_URL, maskDataUrl: MASK_URL, signal: controller.signal, io: cancelled.io }))
      .resolves.toEqual({ ok: false, code: "cancelled" });
    for (const { canvas } of cancelled.surfaces) expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it("빈 마스크는 emptyMask, 취소된 신호에서는 멈추고 인코딩하지 않는다", async () => {
    const empty = deviceIo();
    const blank = raster(16, 16, () => [0, 0, 0, 0]);
    const blankIo = { ...empty.io, repair: memoryIo({ [MASK_URL]: blank }).repair };
    await expect(eraseStudioFreeLayerOnDevice({ sourceDataUrl: SOURCE_URL, maskDataUrl: MASK_URL, io: blankIo }))
      .resolves.toEqual({ ok: false, code: "emptyMask" });

    const { io, encodePng } = deviceIo();
    const controller = new AbortController();
    controller.abort();
    await expect(eraseStudioFreeLayerOnDevice({ sourceDataUrl: SOURCE_URL, maskDataUrl: MASK_URL, signal: controller.signal, io }))
      .resolves.toEqual({ ok: false, code: "cancelled" });
    expect(encodePng).not.toHaveBeenCalled();
  });
});
