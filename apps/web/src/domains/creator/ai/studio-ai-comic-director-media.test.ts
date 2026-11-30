import { Buffer } from "node:buffer";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  inspectStudioAiComicRepairCapabilities,
  invertStudioAiComicEditMaskPixels,
  repairStudioAiComicImageRegion,
  singleLayerStudioAiComicManifest,
  type StudioAiComicRepairImageIo,
} from "./studio-ai-comic-director-media";

import type { StudioAiSettings } from "./studio-ai-client";
import type { StudioFreeRepairRaster } from "./studio-ai-free-image-repair";

const SETTINGS: StudioAiSettings = {
  apiKey: "test-key",
  baseUrl: "https://provider.example/v1",
  imageGenerationPath: "/images/generations",
  imageEditPath: "/images/edits",
  chatCompletionsPath: "/chat/completions",
  imageModel: "image-model",
  textModel: "text-model",
};

const ONE_PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X8hAAAAAAElFTkSuQmCC";

const SOURCE = `data:image/png;base64,${Buffer.from("source").toString("base64")}`;
const MASK = `data:image/png;base64,${Buffer.from("mask").toString("base64")}`;
const REPAIRED = "data:image/png;base64,cmVwYWlyZWQ=";

type Rgba = readonly [number, number, number, number];

function raster(width: number, height: number, color: (x: number, y: number) => Rgba): StudioFreeRepairRaster {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) pixels.set(color(x, y), (y * width + x) * 4);
  }
  return { width, height, pixels };
}

function pixelAt(image: StudioFreeRepairRaster, x: number, y: number): number[] {
  const offset = (y * image.width + x) * 4;
  return [...image.pixels.subarray(offset, offset + 4)];
}

/** 원본은 칸마다 다른 색, 마스크는 [from, to) 정사각형만 불투명 흰색으로 칠한 그림. */
function sourceRaster(size: number): StudioFreeRepairRaster {
  return raster(size, size, (x, y) => [x * 10, y * 10, 90, 255]);
}
function maskRaster(size: number, from: number, to: number): StudioFreeRepairRaster {
  return raster(size, size, (x, y) => (x >= from && x < to && y >= from && y < to ? [255, 255, 255, 255] : [0, 0, 0, 0]));
}

/** data URL별 픽셀을 돌려주는 가짜 입출력. 결과(REPAIRED)는 요청한 크기의 빨간 그림으로 읽는다. */
function fakeIo(images: Readonly<Record<string, StudioFreeRepairRaster>>) {
  const reads: Array<{ dataUrl: string; size?: { readonly width: number; readonly height: number } }> = [];
  const writes: StudioFreeRepairRaster[] = [];
  const io: StudioAiComicRepairImageIo = {
    async read(dataUrl, size) {
      reads.push(size ? { dataUrl, size } : { dataUrl });
      if (dataUrl === REPAIRED) return size ? raster(size.width, size.height, () => [255, 0, 0, 255]) : null;
      return images[dataUrl] ?? null;
    },
    write(image) {
      writes.push(image);
      return `data:image/png;base64,${Buffer.from(`written-${writes.length}`).toString("base64")}`;
    },
  };
  return { io, reads, writes };
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

describe("AI Comic Director media operations", () => {
  it("fails closed when the configured provider has no edit path", () => {
    expect(inspectStudioAiComicRepairCapabilities({
      ...SETTINGS,
      imageEditPath: "",
    })).toEqual({
      available: false,
      maskEdit: false,
      outpaint: false,
      reason: "현재 연결에 이미지 편집 경로가 없습니다.",
    });
  });

  it("sends exactly one multipart mask edit request and records repair lineage", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(init?.body).toBeInstanceOf(FormData);
      const form = init?.body as FormData;
      expect(form.get("model")).toBe("image-model");
      expect(form.get("prompt")).toBe("오른손만 자연스럽게 수정");
      expect(form.get("image")).toBeInstanceOf(Blob);
      expect(form.get("mask")).toBeInstanceOf(Blob);
      return new Response(JSON.stringify({
        data: [{ b64_json: "cmVwYWlyZWQ=" }],
      }), { status: 200 });
    });
    globalThis.fetch = fetchMock as typeof fetch;
    const { io } = fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 2, 6) });

    const result = await repairStudioAiComicImageRegion({
      settings: SETTINGS,
      sourceImageDataUrl: SOURCE,
      maskDataUrl: MASK,
      prompt: "오른손만 자연스럽게 수정",
      target: "hands",
      parentCandidateId: "candidate-1",
      io,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://provider.example/v1/images/edits",
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        // 결과는 원본에 칠한 영역만 섞어 다시 쓴 PNG다(가짜 입출력의 두 번째 쓰기).
        imageDataUrl: `data:image/png;base64,${Buffer.from("written-2").toString("base64")}`,
        repair: {
          version: 1,
          target: "hands",
          parentCandidateId: "candidate-1",
          provider: "provider.example",
          model: "image-model",
        },
      },
    });
  });

  it("never retries a failed provider request or pretends whole-panel generation was a repair", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      error: { message: "mask unsupported" },
    }), { status: 400, statusText: "Bad Request" }));
    globalThis.fetch = fetchMock as typeof fetch;

    const result = await repairStudioAiComicImageRegion({
      settings: SETTINGS,
      sourceImageDataUrl: SOURCE,
      maskDataUrl: MASK,
      prompt: "손 수리",
      target: "hands",
      parentCandidateId: "candidate-1",
      io: fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 2, 6) }).io,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      ok: false,
      code: "http_error",
    });
  });

  it("공식 OpenAI 마스크 편집에서 GPT Image 모델과 별칭에 PNG 출력 형식을 지정한다", async () => {
    for (const model of ["gpt-image-1.5", "gpt-image-2.6-sunburst", "chatgpt-image-latest"]) {
      const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const form = init?.body as FormData;
        expect(form.get("model")).toBe(model);
        expect(form.get("response_format")).toBeNull();
        expect(form.get("output_format")).toBe("png");
        expect(form.get("image")).toBeInstanceOf(Blob);
        expect(form.get("mask")).toBeInstanceOf(Blob);
        return new Response(JSON.stringify({ data: [{ b64_json: "cmVwYWlyZWQ=" }] }), { status: 200 });
      });
      globalThis.fetch = fetchMock as typeof fetch;

      const result = await repairStudioAiComicImageRegion({
        settings: { ...SETTINGS, baseUrl: "https://api.openai.com/v1", imageModel: model },
        sourceImageDataUrl: SOURCE,
        maskDataUrl: MASK,
        prompt: "얼굴 표정만 수정",
        target: "face",
        parentCandidateId: "candidate-2",
        io: fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 2, 6) }).io,
      });

      expect(result.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("classifies non-JSON upstream HTTP 502 errors as http_error rather than parse_error", async () => {
    const fetchMock = vi.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502, statusText: "Bad Gateway" }));
    globalThis.fetch = fetchMock as typeof fetch;

    const result = await repairStudioAiComicImageRegion({
      settings: { ...SETTINGS, imageModel: "gpt-image-1.5" },
      sourceImageDataUrl: SOURCE,
      maskDataUrl: MASK,
      prompt: "배경 수정",
      target: "background",
      parentCandidateId: "candidate-3",
      io: fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 2, 6) }).io,
    });

    expect(result).toMatchObject({ ok: false, code: "http_error" });
  });

  it("편집기 마스크를 Images Edits 극성으로 뒤집는다: 칠한 곳은 투명, 칠하지 않은 곳은 불투명 검정", () => {
    const inverted = invertStudioAiComicEditMaskPixels(new Uint8ClampedArray([
      255, 255, 255, 255, // 불투명 흰색으로 칠함 → 편집할 곳
      0, 0, 0, 0, // 투명(칠하지 않음) → 보호
      255, 255, 255, 10, // 덮임 0.04(하한 이하) → 보호
      128, 128, 128, 255, // 덮임 0.5 → 편집할 곳
      255, 255, 255, 128, // 반투명 흰색(덮임 0.5) → 편집할 곳
    ]));
    expect([...inverted]).toEqual([
      0, 0, 0, 0,
      0, 0, 0, 255,
      0, 0, 0, 255,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ]);
  });

  it("칠한 곳만 투명한 마스크를 보내고, 결과는 칠한 영역 안쪽에만 섞어 칠하지 않은 픽셀을 그대로 둔다", async () => {
    let sentMask = "";
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const mask = (init?.body as FormData).get("mask");
      sentMask = mask instanceof Blob ? await mask.text() : "";
      return new Response(JSON.stringify({ data: [{ b64_json: "cmVwYWlyZWQ=" }] }), { status: 200 });
    });
    globalThis.fetch = fetchMock as typeof fetch;
    const source = sourceRaster(12);
    const { io, reads, writes } = fakeIo({ [SOURCE]: source, [MASK]: maskRaster(12, 3, 9) });

    const result = await repairStudioAiComicImageRegion({
      settings: SETTINGS,
      sourceImageDataUrl: SOURCE,
      maskDataUrl: MASK,
      prompt: "가운데만 고쳐 주세요",
      target: "background",
      parentCandidateId: "candidate-4",
      io,
    });

    expect(result.ok).toBe(true);
    expect(writes).toHaveLength(2);
    // 첫 쓰기 = 보낸 마스크: 칠한 6×6만 alpha 0, 나머지는 불투명 검정.
    const [editMask, composed] = writes;
    if (!editMask || !composed) throw new Error("마스크와 결과를 모두 써야 한다");
    expect(sentMask).toBe("written-1");
    expect(pixelAt(editMask, 5, 5)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(editMask, 3, 3)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(editMask, 2, 3)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(editMask, 0, 0)).toEqual([0, 0, 0, 255]);
    // 결과는 원본 크기로 맞춰 읽는다(제공자가 다른 크기를 돌려줘도 원본 크기로 섞는다).
    expect(reads).toContainEqual({ dataUrl: REPAIRED, size: { width: 12, height: 12 } });
    // 칠하지 않은 픽셀은 원본과 바이트까지 같고, 칠한 영역 안쪽은 결과(빨강)다.
    for (const [x, y] of [[0, 0], [2, 5], [9, 9], [11, 0], [5, 11]] as const) {
      expect(pixelAt(composed, x, y)).toEqual(pixelAt(source, x, y));
    }
    expect(pixelAt(composed, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(composed, 6, 6)).toEqual([255, 0, 0, 255]);
    // 가장자리는 부드럽게 섞여 원본도 결과도 아니다.
    const edge = pixelAt(composed, 3, 5);
    expect(edge).not.toEqual(pixelAt(source, 3, 5));
    expect(edge).not.toEqual([255, 0, 0, 255]);
  });

  it("칠한 곳이 없거나 마스크 크기가 원본과 다르면 요청을 보내지 않는다", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;
    const base = { settings: SETTINGS, sourceImageDataUrl: SOURCE, maskDataUrl: MASK, prompt: "손 수리", target: "hands" as const, parentCandidateId: "candidate-5" };

    const empty = await repairStudioAiComicImageRegion({ ...base, io: fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 0, 0) }).io });
    expect(empty).toEqual({ ok: false, code: "invalid_input", error: "다시 그릴 영역을 먼저 칠해 주세요." });

    const mismatched = await repairStudioAiComicImageRegion({ ...base, io: fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(6, 1, 4) }).io });
    expect(mismatched).toEqual({ ok: false, code: "invalid_input", error: "수리 이미지 또는 마스크가 올바르지 않습니다." });

    const unreadable = await repairStudioAiComicImageRegion({ ...base, io: fakeIo({ [SOURCE]: sourceRaster(8) }).io });
    expect(unreadable).toMatchObject({ ok: false, code: "invalid_input" });

    const controller = new AbortController();
    controller.abort();
    const cancelled = await repairStudioAiComicImageRegion({
      ...base,
      signal: controller.signal,
      io: fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 2, 6) }).io,
    });
    expect(cancelled).toEqual({ ok: false, code: "network_error", error: "수리 요청이 취소되었습니다." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("다른 출처 URL 결과는 픽셀을 읽을 수 없어 그대로 돌려주고, 읽지 못한 data URL 결과는 해석 실패로 알린다", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ data: [{ url: "https://cdn.provider.example/out.png" }] }), { status: 200 })) as typeof fetch;
    const remote = fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 2, 6) });
    const remoteResult = await repairStudioAiComicImageRegion({
      settings: SETTINGS, sourceImageDataUrl: SOURCE, maskDataUrl: MASK, prompt: "손 수리", target: "hands", parentCandidateId: "candidate-6", io: remote.io,
    });
    expect(remoteResult).toMatchObject({ ok: true, data: { imageDataUrl: "https://cdn.provider.example/out.png" } });
    expect(remote.writes).toHaveLength(1);

    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ data: [{ b64_json: "YnJva2Vu" }] }), { status: 200 })) as typeof fetch;
    const broken = await repairStudioAiComicImageRegion({
      settings: SETTINGS, sourceImageDataUrl: SOURCE, maskDataUrl: MASK, prompt: "손 수리", target: "hands", parentCandidateId: "candidate-7",
      io: fakeIo({ [SOURCE]: sourceRaster(8), [MASK]: maskRaster(8, 2, 6) }).io,
    });
    expect(broken).toEqual({ ok: false, code: "parse_error", error: "수리 결과를 해석하지 못했습니다." });
  });

  it("describes an honest non-editable single-layer fallback", () => {
    expect(singleLayerStudioAiComicManifest("candidate-1", ONE_PIXEL)).toMatchObject({
      version: 1,
      method: "single-layer",
      editable: false,
      sourceCandidateId: "candidate-1",
      layers: [
        {
          id: "candidate-1:scene",
          name: "AI 장면 이미지",
          role: "provider-layer",
          imageDataUrl: ONE_PIXEL,
        },
      ],
    });
  });
});
