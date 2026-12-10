import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS,
  getStudioSmudgeStrokeMixOptions as settingsStrokeMixOptions,
  setStudioSmudgeMixSettings,
} from "./brush/studio-smudge-mix-settings";
import { getStudioSmudgeStrokeMixOptions, smudgeStrokeImage } from "./studio-smudge-browser";
import { runStudioSmudgeWorker } from "./studio-smudge-worker-client";

const mocks = vi.hoisted(() => ({
  encodePng: vi.fn(),
  loadImage: vi.fn(),
  runWorker: vi.fn(),
}));

vi.mock("./studio-flood-fill", () => ({
  loadFloodFillSourceImage: mocks.loadImage,
}));
vi.mock("./studio-retouch-browser", () => ({
  encodeStudioRetouchCanvasPng: mocks.encodePng,
  loadStudioRetouchSourceImage: mocks.loadImage,
  studioRetouchSourceDimensions: (image: { naturalHeight: number; naturalWidth: number }) => ({
    height: image.naturalHeight,
    width: image.naturalWidth,
  }),
}));
vi.mock("./studio-smudge-worker-client", () => ({
  runStudioSmudgeWorker: mocks.runWorker,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Studio smudge browser dirty-region orchestration", () => {
  it("reads, transfers, and writes only the stroke ROI while forwarding cancellation", async () => {
    const signal = new AbortController().signal;
    const getImageData = vi.fn((x: number, y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    }));
    const putImageData = vi.fn();
    const drawImage = vi.fn();
    const context = { drawImage, getImageData, putImageData };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => context),
    };
    vi.stubGlobal("document", {
      createElement: vi.fn((tag: string) => {
        expect(tag).toBe("canvas");
        return canvas;
      }),
    });
    vi.stubGlobal("ImageData", class FakeImageData {
      readonly data: Uint8ClampedArray;
      readonly width: number;
      readonly height: number;

      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data;
        this.width = width;
        this.height = height;
      }
    });
    mocks.loadImage.mockResolvedValue({ naturalWidth: 2_000, naturalHeight: 30_000 });
    mocks.runWorker.mockImplementation(async (request) => ({ data: request.data }));
    mocks.encodePng.mockResolvedValue("data:image/png;base64,roi");

    await expect(smudgeStrokeImage(
      "data:image/png;base64,source",
      [{ x: 0.49, y: 0.499 }, { x: 0.51, y: 0.501 }],
      0.01,
      0.5,
      { signal },
    )).resolves.toBe("data:image/png;base64,roi");

    expect(mocks.loadImage).toHaveBeenCalledWith("data:image/png;base64,source", signal);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2_000, 30_000);
    expect(getImageData).toHaveBeenCalledOnce();
    const [x, y, width, height] = getImageData.mock.calls[0]!;
    expect({ x, y, width, height }).toEqual({ x: 958, y: 14_948, width: 85, height: 105 });
    expect(width * height).toBeLessThan(2_000 * 30_000 / 1_000);
    expect(mocks.runWorker).toHaveBeenCalledWith(expect.objectContaining({
      w: width,
      h: height,
      radiusPx: 20,
      points: [{ x: 22, y: 22 }, { x: 62, y: 82 }],
    }), { executionMode: "worker", signal });
    expect(putImageData).toHaveBeenCalledWith(
      expect.objectContaining({ width, height }),
      x,
      y,
    );
    expect(mocks.encodePng).toHaveBeenCalledWith(canvas, { signal });
  });
});

/** 캔버스·ImageData 대역을 끼우고, Worker 가 받은 요청을 돌려주는 실행 함수를 만든다. */
function stubSmudgeHost() {
  const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    })),
    putImageData: vi.fn(),
  };
  vi.stubGlobal("document", {
    createElement: vi.fn(() => ({ width: 0, height: 0, getContext: vi.fn(() => context) })),
  });
  vi.stubGlobal("ImageData", class FakeImageData {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  mocks.loadImage.mockResolvedValue({ naturalWidth: 400, naturalHeight: 300 });
  mocks.runWorker.mockImplementation(async (request) => ({ data: request.data }));
  mocks.encodePng.mockResolvedValue("data:image/png;base64,smudged");
  return async (opts?: Parameters<typeof smudgeStrokeImage>[4]) => {
    await expect(smudgeStrokeImage(
      "data:image/png;base64,source",
      [{ x: 0.4, y: 0.5 }, { x: 0.6, y: 0.5 }],
      0.05,
      0.5,
      opts,
    )).resolves.toBe("data:image/png;base64,smudged");
    expect(mocks.runWorker).toHaveBeenCalledOnce();
    // vi.mock 이 바꿔 끼운 runStudioSmudgeWorker 는 mocks.runWorker 와 같은 대역이라, 호출 인자를 원래 타입으로 읽는다.
    const [request, options] = vi.mocked(runStudioSmudgeWorker).mock.calls[0]!;
    mocks.runWorker.mockClear();
    return { request, options };
  };
}

describe("Studio smudge browser — 가장자리 단단함·색 섞기 방식", () => {
  afterEach(() => {
    setStudioSmudgeMixSettings(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
  });

  it("opts 의 hardness·mixModel 을 Worker 요청에 싣는다", async () => {
    const run = stubSmudgeHost();
    const signal = new AbortController().signal;
    const { request, options } = await run({ flipX: true, signal, hardness: 0.4, mixModel: "pigment" });
    expect(request).toMatchObject({ radiusPx: 20, strength: 0.5, hardness: 0.4, mixModel: "pigment" });
    // 반전·취소 신호 같은 다른 옵션은 예전 자리 그대로다(요청에 섞이지 않는다).
    expect(request).not.toHaveProperty("flipX");
    expect(request).not.toHaveProperty("signal");
    expect(options).toEqual({ executionMode: "worker", signal });
  });

  it("한 항목만 주면 그 항목만 값이 있다", async () => {
    const run = stubSmudgeHost();
    const hardnessOnly = (await run({ hardness: 1 })).request;
    expect([hardnessOnly.hardness, hardnessOnly.mixModel]).toEqual([1, undefined]);
    const mixModelOnly = (await run({ mixModel: "pigment" })).request;
    expect([mixModelOnly.hardness, mixModelOnly.mixModel]).toEqual([undefined, "pigment"]);
    // 0 과 "rgb" 도 값이므로 그대로 싣는다(거르는 것은 설정 모듈의 몫이다).
    expect((await run({ hardness: 0, mixModel: "rgb" })).request).toMatchObject({ hardness: 0, mixModel: "rgb" });
  });

  it("두 항목을 주지 않으면 요청에도 값이 없다", async () => {
    const run = stubSmudgeHost();
    for (const opts of [undefined, {}, { flipY: true }]) {
      const { request } = await run(opts);
      expect(request.hardness).toBeUndefined();
      expect(request.mixModel).toBeUndefined();
    }
  });

  it("패널 설정을 획 옵션으로 바꾸는 함수를 다시 내보내고, 그 값을 펼쳐 넘기면 요청까지 닿는다", async () => {
    expect(getStudioSmudgeStrokeMixOptions).toBe(settingsStrokeMixOptions);
    const run = stubSmudgeHost();

    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({});
    const untouched = (await run({ ...getStudioSmudgeStrokeMixOptions() })).request;
    expect(untouched.hardness).toBeUndefined();
    expect(untouched.mixModel).toBeUndefined();

    setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 40 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ hardness: 0.4, mixModel: "pigment" });
    expect((await run({ ...getStudioSmudgeStrokeMixOptions() })).request)
      .toMatchObject({ hardness: 0.4, mixModel: "pigment" });
  });
});
