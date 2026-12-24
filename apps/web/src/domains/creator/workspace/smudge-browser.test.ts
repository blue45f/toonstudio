import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS,
  getStudioSmudgeStrokeMixOptions as settingsStrokeMixOptions,
  setStudioSmudgeMixSettings,
} from "../brush/studio-smudge-mix-settings";
import { planStudioRasterRetouchRegion } from "../render/studio-raster-retouch-region";
import { cropRetouchTip, type RetouchTip } from "./retouch-tip";
import { getStudioSmudgeStrokeMixOptions, smudgeStrokeImage } from "./smudge-browser";
import { smudgeReadMargin } from "./smudge-path";
import { runStudioSmudgeWorker } from "./smudge-worker-client";

const mocks = vi.hoisted(() => ({
  encodePng: vi.fn(),
  loadImage: vi.fn(),
  runWorker: vi.fn(),
}));

vi.mock("./flood-fill", () => ({
  loadFloodFillSourceImage: mocks.loadImage,
}));
vi.mock("./retouch-browser", () => ({
  encodeStudioRetouchCanvasPng: mocks.encodePng,
  loadStudioRetouchSourceImage: mocks.loadImage,
  studioRetouchSourceDimensions: (image: { naturalHeight: number; naturalWidth: number }) => ({
    height: image.naturalHeight,
    width: image.naturalWidth,
  }),
}));
vi.mock("./smudge-worker-client", () => ({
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
    // 도장이 닿는 20 px 에, 꺾인 자리의 바깥에서 읽을 수 있는 5 px 를 더 뗀다.
    expect({ x, y, width, height }).toEqual({ x: 955, y: 14_945, width: 91, height: 111 });
    expect(width * height).toBeLessThan(2_000 * 30_000 / 1_000);
    expect(mocks.runWorker).toHaveBeenCalledWith(expect.objectContaining({
      w: width,
      h: height,
      radiusPx: 20,
      points: [{ x: 25, y: 25 }, { x: 65, y: 85 }],
    }), { executionMode: "worker", signal });
    expect(putImageData).toHaveBeenCalledWith(
      expect.objectContaining({ width, height }),
      x,
      y,
    );
    expect(mocks.encodePng).toHaveBeenCalledWith(canvas, { signal });
  });
});

describe("그림에 닿지 않은 획", () => {
  it("그림 옆을 지나가기만 하면 색을 읽을 자리에는 들어와도 그림을 다시 만들지 않는다", async () => {
    stubSmudgeHost();
    // 400×300 그림에 반지름 20 px 붓. 도장은 그림의 왼쪽 가장자리에서 5 px 떨어져 지나간다.
    await expect(smudgeStrokeImage("data:image/webp;base64,source", [{ x: -25 / 400, y: 0.2 }, { x: -25 / 400, y: 0.8 }], 0.05, 0.5))
      .resolves.toBe("data:image/webp;base64,source");
    expect(mocks.runWorker).not.toHaveBeenCalled();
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

describe("Studio smudge browser — 그리기 브러시의 모양", () => {
  const tip: RetouchTip = {
    cells: new Uint8Array(128 * 128).fill(200), follows: true, rest: 0, angle: 0.2, wander: 0,
    layers: [{
      width: 2, height: 2, texels: Uint8Array.from([0, 80, 160, 240]), kept: new Uint8Array(256).fill(9),
      reads: [{ uX: 0.5, uY: 0.25, u0: 1, vX: -0.25, vY: 0.5, v0: 2, weight: 1 }],
    }],
  };

  it("붓끝은 그림의 원래 크기에 맞춰 한 번 만들고, 떼어 낸 네모에 맞춰 옮겨 보낸다", async () => {
    const send = stubSmudgeHost(), place = vi.fn(() => tip);
    const { request } = await send({ tip: place });
    expect(place).toHaveBeenCalledExactlyOnceWith(400, 300);
    const { x, y } = planStudioRasterRetouchRegion([{ x: 160, y: 150 }, { x: 240, y: 150 }], 20, 400, 300, smudgeReadMargin(20))!;
    expect(x).toBeGreaterThan(0);
    expect(request.tip).toStrictEqual(cropRetouchTip(tip, x, y));
    expect(request.tip).not.toStrictEqual(tip);
  });

  it("둥근 붓의 요청에는 붓끝 항목이 없다", async () => {
    const { request } = await stubSmudgeHost()();
    expect("tip" in request).toBe(false);
  });
});
