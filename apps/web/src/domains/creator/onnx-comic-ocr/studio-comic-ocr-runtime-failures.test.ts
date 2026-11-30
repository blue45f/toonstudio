import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioComicOcrRuntime,
  drawStudioComicOcrRegion,
  type StudioComicOcrDrawingContext,
} from "./studio-comic-ocr-runtime";
import {
  DETECTOR_BYTES,
  DICTIONARY_BYTES,
  RECOGNIZER_BYTES,
  box,
  bubblePage,
  failureOf,
  fakeOrt,
  memorySurface,
  pageImage,
  readDeps,
} from "./studio-comic-ocr-runtime.test-support";
import { isStudioComicOcrError, type StudioComicOcrBlock } from "./studio-comic-ocr-types";

function codeOf(failure: unknown): string | null {
  return isStudioComicOcrError(failure) ? failure.code : null;
}

describe("글자 인식 런타임: 실패 사유(검토 재현)", () => {
  it("세션을 만들며 ONNX 런타임 WASM을 받거나 컴파일하지 못하면 inference가 아니라 modelLoad다", async () => {
    const backendFailures = [
      "no available backend found. ERR: [wasm] TypeError: Failed to fetch dynamically imported module: http://localhost/assets/ort-wasm-simd-threaded.jsep.mjs",
      "no available backend found. ERR: [wasm] RuntimeError: Aborted(both async and sync fetching of the wasm failed). Build with -sASSERTIONS for more info.",
      "no available backend found. ERR: [wasm] CompileError: WebAssembly.instantiate(): expected magic word 00 61 73 6d",
    ];
    for (const message of backendFailures) {
      const ort = fakeOrt({ createFailure: new Error(message) });
      const failure = await failureOf(createStudioComicOcrRuntime(readDeps(ort)).readImage("data:x"));
      expect(codeOf(failure)).toBe("modelLoad");
      expect(failure instanceof Error && Reflect.get(failure, "cause")).toMatchObject({ code: "session-create-failed" });
    }
  });

  it("WASM 메모리를 잡지 못하면 memory, 그 밖의 세션 실패는 그대로 inference다", async () => {
    const memory = fakeOrt({ createFailure: new RangeError("WebAssembly.Memory(): could not allocate memory") });
    expect(codeOf(await failureOf(createStudioComicOcrRuntime(readDeps(memory)).readImage("data:x")))).toBe("memory");
    const other = fakeOrt({ createFailure: new Error("Can't create a session. ERROR_CODE: 1, ERROR_MESSAGE: invalid graph") });
    expect(codeOf(await failureOf(createStudioComicOcrRuntime(readDeps(other)).readImage("data:x")))).toBe("inference");
  });

  it("읽기 중 큰 버퍼를 잡지 못하면 memory다", async () => {
    const image = pageImage(bubblePage());
    image.readScaled.mockImplementation(() => {
      throw new RangeError("Array buffer allocation failed");
    });
    const failure = await failureOf(createStudioComicOcrRuntime(readDeps(fakeOrt(), { loadImage: async () => image })).readImage("data:x"));
    expect(codeOf(failure)).toBe("memory");
  });

  it("캔버스 픽셀 버퍼를 만들지 못하면(Out of memory at ImageData creation) memory, 오염된 캔버스는 unreadable이다", () => {
    const failing = (failure: Error): StudioComicOcrDrawingContext<string> => ({
      fillStyle: "#000000",
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
      fillRect: () => undefined,
      drawImage: () => undefined,
      getImageData: () => {
        throw failure;
      },
    });
    const caught = (failure: Error): unknown => {
      try {
        drawStudioComicOcrRegion(failing(failure), "image", box(0, 0, 1, 1), 640, 640);
      } catch (cause) {
        return cause;
      }
      return null;
    };
    const oom = new RangeError("Failed to execute 'getImageData' on 'CanvasRenderingContext2D': Out of memory at ImageData creation");
    expect(codeOf(caught(oom))).toBe("memory");
    expect(codeOf(caught(new DOMException("tainted", "SecurityError")))).toBe("unreadable");
  });

  it("지운 그림을 PNG로 만들지 못하면 inference가 아니라 encode로 끝나고 캔버스를 놓는다", async () => {
    const page = bubblePage();
    const surface = memorySurface(page);
    const encodeFailure = new Error("리터치 PNG 인코딩에 실패했습니다.");
    surface.encodePng.mockRejectedValueOnce(encodeFailure);
    const block: StudioComicOcrBlock = {
      id: "b1",
      kind: "bubble-text",
      textBox: box(50, 50, 150, 100),
      textBoxes: [box(50, 50, 150, 100)],
      container: box(20, 20, 180, 130),
      order: 0,
      lines: [],
      text: "가",
      confidence: 0.9,
      lineHeight: 20,
      colors: { background: { r: 255, g: 255, b: 255 }, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 0 },
    };
    const runtime = createStudioComicOcrRuntime(readDeps(fakeOrt(), { loadImage: async () => pageImage(page, surface) }));
    const failure = await failureOf(runtime.eraseBlocks("data:x", [block]));
    expect(codeOf(failure)).toBe("encode");
    expect(failure instanceof Error && Reflect.get(failure, "cause")).toBe(encodeFailure);
    expect(surface.release).toHaveBeenCalledTimes(1);
  });

  it("팀 에셋·연결된 3D 원본 src는 그림 로더에 넘기지 않고 teamAsset·linked3d로 거절한다", async () => {
    const loadImage = vi.fn(async () => pageImage(bubblePage()));
    const runtime = createStudioComicOcrRuntime(readDeps(fakeOrt(), { loadImage }));
    expect(codeOf(await failureOf(runtime.readImage("work-asset://image/strip-1")))).toBe("teamAsset");
    expect(codeOf(await failureOf(runtime.readImage(" WORK-ASSET://image/%")))).toBe("teamAsset");
    expect(codeOf(await failureOf(runtime.eraseBlocks("studio-opfs-cas:sha256:abc", [])))).toBe("linked3d");
    expect(codeOf(await failureOf(runtime.readImage("bg3d-lt-artifact:bundle/line")))).toBe("linked3d");
    expect(loadImage).not.toHaveBeenCalled();
  });
});

describe("글자 인식 런타임: 멈춘 내려받기(검토 재현)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.resetModules();
  });

  it("읽기의 취소 신호를 바이트 로더에 넘긴다", async () => {
    const controller = new AbortController();
    const loadDetectorBytes = vi.fn(async (_signal?: AbortSignal) => DETECTOR_BYTES);
    const loadDictionaryBytes = vi.fn(async (_signal?: AbortSignal) => DICTIONARY_BYTES);
    const runtime = createStudioComicOcrRuntime(readDeps(fakeOrt(), { loadDetectorBytes, loadDictionaryBytes }));
    await runtime.readImage("data:x", { signal: controller.signal });
    expect(loadDetectorBytes.mock.calls[0]?.[0]).toBe(controller.signal);
    expect(loadDictionaryBytes.mock.calls[0]?.[0]).toBe(controller.signal);
  });

  /** 실제 자산 로더와 가짜 fetch. stalled가 참인 자산 요청은 끊길 때까지 답하지 않는다. */
  async function realLoaders(stalled: (url: string) => boolean) {
    const requests: Array<{ readonly url: string; readonly signal: AbortSignal | undefined }> = [];
    vi.stubGlobal("fetch", vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const signal = init?.signal ?? undefined;
      requests.push({ url, signal });
      if (!stalled(url)) {
        const bytes = url.includes("rec-dict") ? DICTIONARY_BYTES : url.includes("bubble-detector") ? DETECTOR_BYTES : RECOGNIZER_BYTES;
        return Promise.resolve(new Response(bytes.slice()));
      }
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
    }));
    vi.resetModules();
    return { assets: await import("../studio-onnx-runtime-assets"), requests };
  }

  it("멈춘 첫 모델 내려받기를 취소하면 그 요청을 끊고, 다시 읽기는 새 요청으로 받아 끝난다", async () => {
    let stall = true;
    const { assets, requests } = await realLoaders((url) => stall && url.includes("bubble-detector"));
    const runtime = createStudioComicOcrRuntime(readDeps(fakeOrt(), {
      loadDetectorBytes: assets.loadStudioComicOcrDetectorBytes,
      loadRecognizerBytes: assets.loadStudioComicOcrRecognizerBytes,
      loadDictionaryBytes: assets.loadStudioComicOcrDictionaryBytes,
    }));
    const controller = new AbortController();
    const first = failureOf(runtime.readImage("data:x", { signal: controller.signal }));
    await vi.waitFor(() => expect(requests.some((request) => request.url.includes("bubble-detector"))).toBe(true));
    controller.abort();
    expect(await first).toMatchObject({ name: "AbortError" });
    const stalledRequest = requests.find((request) => request.url.includes("bubble-detector"));
    expect(stalledRequest?.signal?.aborted).toBe(true);

    stall = false;
    const result = await runtime.readImage("data:x");
    expect(result.blocks).toHaveLength(1);
    expect(requests.filter((request) => request.url.includes("bubble-detector"))).toHaveLength(2);
  });

  it("멈춘 사전 내려받기를 취소한 뒤 다시 읽으면 사전도 새로 받는다(런타임이 끝나지 않는 약속을 기억하지 않는다)", async () => {
    let stall = true;
    const { assets, requests } = await realLoaders((url) => stall && url.includes("rec-dict"));
    const runtime = createStudioComicOcrRuntime(readDeps(fakeOrt(), {
      loadDetectorBytes: async () => DETECTOR_BYTES,
      loadRecognizerBytes: async () => RECOGNIZER_BYTES,
      loadDictionaryBytes: assets.loadStudioComicOcrDictionaryBytes,
    }));
    const controller = new AbortController();
    const first = failureOf(runtime.readImage("data:x", { signal: controller.signal }));
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    controller.abort();
    expect(await first).toMatchObject({ name: "AbortError" });
    stall = false;
    await expect(runtime.readImage("data:x")).resolves.toMatchObject({ width: 200, height: 150 });
    expect(requests).toHaveLength(2);
  });
});
