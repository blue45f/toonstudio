import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioComicOcrRuntime,
  drawStudioComicOcrRegion,
  readStudioComicOcrImage,
  type StudioComicOcrDrawingContext,
  type StudioComicOcrRuntimeDeps,
  type StudioComicOcrRuntimeImage,
} from "./studio-comic-ocr-runtime";
import {
  DETECTOR_BYTES,
  DICTIONARY_BYTES,
  WASM_SESSION_OPTIONS,
  box,
  failureOf,
  fakeOrt,
  filledPage,
  memorySurface,
  pageImage,
  paint,
  pixelAt,
  readDeps,
  type Page,
} from "./studio-comic-ocr-runtime.test-support";
import {
  STUDIO_COMIC_OCR_LIMITS,
  isStudioComicOcrError,
  type StudioComicOcrBlock,
  type StudioComicOcrRgb,
} from "./studio-comic-ocr-types";

describe("글자 인식 런타임: 가짜 ORT로 공급자 계약 고정", () => {
  it("검출기·인식기를 WASM 세션으로 차례로 돌리고, 검출기 세션을 놓은 뒤에야 인식기 세션을 만든다", async () => {
    const ort = fakeOrt();
    const runtime = createStudioComicOcrRuntime(readDeps(ort));

    const result = await runtime.readImage("data:image/png;base64,AAAA");

    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ kind: "bubble-text", text: "가\n가", container: box(20, 20, 180, 130) });
    expect(result.blocks[0]?.confidence).toBeCloseTo(0.95, 5);
    expect(ort.events).toEqual([
      "create:detector",
      "run:detector",
      "release:detector",
      "create:recognizer",
      "run:recognizer",
      "run:recognizer",
      "release:recognizer",
    ]);
    // 글줄 인식기에서만 오류 이상을 기록하며 검출기와 공유 런타임의 기본 설정은 유지한다.
    expect(ort.createOptions).toEqual([WASM_SESSION_OPTIONS, { ...WASM_SESSION_OPTIONS, logSeverityLevel: 3 }]);
    const detectorFeed = ort.detectorFeeds[0];
    expect(detectorFeed?.images).toMatchObject({ type: "float32", dims: [1, 3, 640, 640] });
    expect(detectorFeed?.orig_target_sizes?.type).toBe("int32");
    expect(detectorFeed?.orig_target_sizes?.dims).toEqual([1, 2]);
    expect([...(detectorFeed?.orig_target_sizes?.data ?? [])]).toEqual([200, 150]);
    expect(ort.recognizerFeeds.map((feed) => feed.x?.dims)).toEqual([[1, 3, 48, 640], [1, 3, 48, 640]]);
  });

  it("int64 labels를 내는 원본 그래프는 malformed-output이 되어 inference로 끝난다(int32 파생본이 필요한 이유)", async () => {
    const ort = fakeOrt({ labelsType: "int64" });
    const failure = await failureOf(createStudioComicOcrRuntime(readDeps(ort)).readImage("data:image/png;base64,AAAA"));

    expect(isStudioComicOcrError(failure) && failure.code).toBe("inference");
    expect(failure instanceof Error && Reflect.get(failure, "cause")).toMatchObject({ code: "malformed-output" });
    // 실패해도 만든 세션을 모두 놓고, 인식기는 만들지 않는다.
    expect(ort.events).toEqual(["create:detector", "run:detector", "release:detector"]);
  });

  it("검출 중에 취소하면 AbortError로 끝나고 세션을 놓는다", async () => {
    const controller = new AbortController();
    const ort = fakeOrt({ onDetectorRun: () => controller.abort() });
    const failure = await failureOf(
      createStudioComicOcrRuntime(readDeps(ort)).readImage("data:image/png;base64,AAAA", { signal: controller.signal }),
    );
    expect(failure).toMatchObject({ name: "AbortError" });
    expect(ort.events).toEqual(["create:detector", "run:detector", "release:detector"]);
  });

  it("모델·사전을 내려받는 중에 취소하면 끝나기를 기다리지 않고 바로 AbortError로 끝낸다", async () => {
    // 로더는 신호를 받지 않는 공유 내려받기다. 끝나지 않는 내려받기에서도 취소가 바로 들어야 한다.
    const never = Promise.withResolvers<Uint8Array>();
    const modelController = new AbortController();
    const ort = fakeOrt();
    const modelWait = createStudioComicOcrRuntime(readDeps(ort, {
      loadDetectorBytes: () => {
        setTimeout(() => modelController.abort(), 0);
        return never.promise;
      },
    })).readImage("data:x", { signal: modelController.signal });
    await expect(modelWait).rejects.toMatchObject({ name: "AbortError" });
    expect(ort.create).not.toHaveBeenCalled();

    const dictionaryController = new AbortController();
    const dictionaryWait = createStudioComicOcrRuntime(readDeps(fakeOrt(), {
      loadDictionaryBytes: () => {
        setTimeout(() => dictionaryController.abort(), 0);
        return never.promise;
      },
    })).readImage("data:x", { signal: dictionaryController.signal });
    await expect(dictionaryWait).rejects.toMatchObject({ name: "AbortError" });
  });

  it("같은 길이라도 SHA-256이 다른 모델 바이트는 modelIntegrity로 거절하고 세션을 만들지 않는다", async () => {
    const tampered = DETECTOR_BYTES.slice();
    tampered[tampered.length - 1] ^= 0xff;
    const ort = fakeOrt();
    const failure = await failureOf(
      createStudioComicOcrRuntime(readDeps(ort, { loadDetectorBytes: async () => tampered })).readImage("data:image/png;base64,AAAA"),
    );
    expect(isStudioComicOcrError(failure) && failure.code).toBe("modelIntegrity");
    expect(failure instanceof Error && Reflect.get(failure, "cause")).toMatchObject({ code: "model-digest-mismatch" });
    expect(ort.create).not.toHaveBeenCalled();
  });

  it("ONNX 런타임을 받지 못하면 modelLoad, 세션을 만들지 못하면 inference다", async () => {
    const network = new TypeError("Failed to fetch dynamically imported module");
    const offline = fakeOrt();
    const notLoaded = await failureOf(
      createStudioComicOcrRuntime(readDeps(offline, { loadRuntime: () => Promise.reject(network) })).readImage("data:x"),
    );
    expect(isStudioComicOcrError(notLoaded) && notLoaded.code).toBe("modelLoad");
    expect(notLoaded instanceof Error && Reflect.get(notLoaded, "cause")).toBe(network);

    const broken = fakeOrt({ createFailure: new Error("wasm instantiate failed") });
    const notCreated = await failureOf(createStudioComicOcrRuntime(readDeps(broken)).readImage("data:x"));
    expect(isStudioComicOcrError(notCreated) && notCreated.code).toBe("inference");
    expect(notCreated instanceof Error && Reflect.get(notCreated, "cause")).toMatchObject({ code: "session-create-failed" });
  });

  it("그림을 읽지 못한 오류는 그대로 내보내고 모델은 건드리지 않는다", async () => {
    const ort = fakeOrt();
    const loadDetectorBytes = vi.fn(async () => DETECTOR_BYTES);
    const unreadable = await failureOf(createStudioComicOcrRuntime(readDeps(ort, {
      loadDetectorBytes,
      loadImage: async () => pageImage(filledPage(0, 0, () => [0, 0, 0])),
    })).readImage("data:x"));
    expect(isStudioComicOcrError(unreadable) && unreadable.code).toBe("unreadable");
    expect(loadDetectorBytes).not.toHaveBeenCalled();
  });
});

describe("글자 인식 런타임: 자산 로더(가짜 fetch)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function freshRuntime(ort: ReturnType<typeof fakeOrt>, respond: (url: string) => Response) {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) =>
      respond(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)));
    vi.resetModules();
    const assets = await import("../studio-onnx-runtime-assets");
    const runtimeModule = await import("./studio-comic-ocr-runtime");
    return runtimeModule.createStudioComicOcrRuntime(readDeps(ort, {
      loadDetectorBytes: assets.loadStudioComicOcrDetectorBytes,
      loadRecognizerBytes: assets.loadStudioComicOcrRecognizerBytes,
      loadDictionaryBytes: assets.loadStudioComicOcrDictionaryBytes,
    }));
  }

  it("검출기 파일 길이가 등록 정보와 다르면 modelIntegrity로 끝나고 세션을 만들지 않는다", async () => {
    const ort = fakeOrt();
    const runtime = await freshRuntime(ort, (url) => new Response(
      url.includes("comic-text-bubble-detector") ? new Uint8Array(16) : DICTIONARY_BYTES.slice(),
    ));
    const failure = await failureOf(runtime.readImage("data:x"));
    expect(isStudioComicOcrError(failure) && failure.code).toBe("modelIntegrity");
    expect(ort.create).not.toHaveBeenCalled();
  });

  it("사전 SHA-256이 다르면 모델을 받기 전에 modelIntegrity로 끝난다", async () => {
    const ort = fakeOrt();
    const tampered = DICTIONARY_BYTES.slice();
    tampered[2] = tampered[2] === 0x41 ? 0x42 : 0x41;
    const requested: string[] = [];
    const runtime = await freshRuntime(ort, (url) => {
      requested.push(url);
      return new Response(tampered);
    });
    const failure = await failureOf(runtime.readImage("data:x"));
    expect(isStudioComicOcrError(failure) && failure.code).toBe("modelIntegrity");
    expect(requested.every((url) => url.includes("korean-ppocrv5-mobile-rec-dict"))).toBe(true);
    expect(ort.create).not.toHaveBeenCalled();
  });

  it("받기에 실패하면 HTTP 상태를 담은 modelLoad로 끝난다", async () => {
    const ort = fakeOrt();
    const runtime = await freshRuntime(ort, () => new Response("missing", { status: 404 }));
    const failure = await failureOf(runtime.readImage("data:x"));
    expect(isStudioComicOcrError(failure) && [failure.code, failure.detail]).toEqual(["modelLoad", { status: 404 }]);
  });
});

function eraseBlock(overrides: Partial<StudioComicOcrBlock> = {}): StudioComicOcrBlock {
  const textBox = box(70, 60, 130, 90);
  return {
    id: "b1",
    kind: "bubble-text",
    textBox,
    textBoxes: [textBox],
    container: box(40, 40, 160, 120),
    order: 0,
    lines: [{ box: textBox, text: "가", confidence: 0.9 }],
    text: "가",
    confidence: 0.9,
    lineHeight: 30,
    colors: { background: { r: 250, g: 240, b: 230 }, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 0 },
    ...overrides,
  };
}

const BACKGROUND: readonly [number, number, number] = [250, 240, 230];
const OUTLINE: readonly [number, number, number] = [10, 10, 10];

/** 테두리선이 있는 말풍선(배경색 BACKGROUND)과 그 안의 검은 글자. */
function eraseScene(): Page {
  const page = filledPage(200, 160, () => [120, 160, 200]);
  paint(page, box(40, 40, 160, 120), OUTLINE);
  paint(page, box(43, 43, 157, 117), BACKGROUND);
  paint(page, box(75, 65, 125, 85), [0, 0, 0]);
  return page;
}

function rgbArray(rgb: StudioComicOcrRgb): number[] {
  return [rgb.r, rgb.g, rgb.b, 255];
}

describe("글자 인식 런타임: 원문 지우기", () => {
  function eraseDeps(image: StudioComicOcrRuntimeImage, overrides: Partial<StudioComicOcrRuntimeDeps> = {}): StudioComicOcrRuntimeDeps {
    return readDeps(fakeOrt(), { loadImage: async () => image, ...overrides });
  }

  it("말풍선 안 평평한 바탕은 배경색 단색으로 지우고, 말풍선 테두리와 바깥은 건드리지 않는다", async () => {
    const page = eraseScene();
    const surface = memorySurface(page);
    const runtime = createStudioComicOcrRuntime(eraseDeps(pageImage(page, surface)));

    const erased = await runtime.eraseBlocks("data:image/png;base64,b3JpZ2luYWw=", [eraseBlock()]);

    expect(erased).toEqual({ src: "data:image/png;base64,ZXJhc2Vk", width: 200, height: 160 });
    expect(surface.encodePng).toHaveBeenCalledTimes(1);
    expect(surface.release).not.toHaveBeenCalled();
    for (const [x, y] of [[75, 65], [100, 75], [124, 84]]) {
      expect(pixelAt(surface.pixels, 200, x, y)).toEqual(rgbArray(eraseBlock().colors.background));
    }
    // 테두리선(40–43)과 말풍선 밖은 그대로다.
    expect(pixelAt(surface.pixels, 200, 41, 80)).toEqual([...OUTLINE, 255]);
    expect(pixelAt(surface.pixels, 200, 100, 41)).toEqual([...OUTLINE, 255]);
    expect(pixelAt(surface.pixels, 200, 10, 10)).toEqual([120, 160, 200, 255]);
  });

  it("말풍선 밖 글자는 내용 인식 채우기로 마스크 픽셀만 바꾼다", async () => {
    // 줄무늬 바탕 위의 검은 글자.
    const page = filledPage(200, 160, (x) => (x % 8 < 4 ? [200, 180, 160] : [180, 160, 140]));
    paint(page, box(80, 70, 120, 86), [0, 0, 0]);
    const surface = memorySurface(page);
    const textBox = box(78, 68, 122, 88);
    const block = eraseBlock({
      kind: "free-text",
      textBox,
      textBoxes: [textBox],
      container: undefined,
      lines: [{ box: textBox, text: "가", confidence: 0.9 }],
      lineHeight: 20,
      colors: { background: { r: 190, g: 170, b: 150 }, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 10 },
    });
    const runtime = createStudioComicOcrRuntime(eraseDeps(pageImage(page, surface)));

    await runtime.eraseBlocks("data:x", [block]);

    // r_f = clamp(round(0.18 × 20), 4, 14) = 4 → 마스크는 [74, 64, 126, 92).
    let changedOutside = 0;
    let blackInside = 0;
    for (let y = 0; y < 160; y += 1) {
      for (let x = 0; x < 200; x += 1) {
        const inside = x >= 74 && x < 126 && y >= 64 && y < 92;
        const before = pixelAt(page.rgba, 200, x, y);
        const after = pixelAt(surface.pixels, 200, x, y);
        if (!inside && before.join() !== after.join()) changedOutside += 1;
        if (inside && after.slice(0, 3).join() === "0,0,0") blackInside += 1;
      }
    }
    expect(changedOutside).toBe(0);
    expect(blackInside).toBe(0);
  });

  it("말풍선 밖 글자 상자 안이라도 글자 잉크에서 r_f보다 먼 그림은 지우지 않는다(검토 재현)", async () => {
    // 회색 바탕 위 검은 글리프 셋과, 같은 글자 상자 오른쪽 끝의 연보라 그림 칸.
    const page = filledPage(200, 160, () => [90, 100, 96]);
    for (const left of [64, 80, 96]) paint(page, box(left, 70, left + 10, 86), [0, 0, 0]);
    paint(page, box(120, 66, 132, 90), [190, 170, 230]);
    const surface = memorySurface(page);
    const textBox = box(60, 64, 134, 92);
    const block = eraseBlock({
      kind: "free-text",
      textBox,
      textBoxes: [textBox],
      container: undefined,
      lines: [{ box: box(62, 66, 108, 90), text: "가나다", confidence: 0.9 }],
      lineHeight: 20,
      colors: { background: { r: 90, g: 100, b: 96 }, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 0 },
    });

    await createStudioComicOcrRuntime(eraseDeps(pageImage(page, surface))).eraseBlocks("data:x", [block]);

    // r_f = 4: 잉크 [64, 106)를 넓힌 [60, 110) 밖의 그림 칸 [120, 132)은 그대로다.
    for (const [x, y] of [[120, 66], [126, 78], [131, 89]]) {
      expect(pixelAt(surface.pixels, 200, x, y)).toEqual([190, 170, 230, 255]);
    }
    for (const [x, y] of [[64, 70], [85, 78], [105, 85]]) {
      expect(pixelAt(surface.pixels, 200, x, y).slice(0, 3)).not.toEqual([0, 0, 0]);
    }
  });

  it("반투명 말풍선은 단색으로 지운 자리도 원래 알파(150)를 지킨다(검토 재현)", async () => {
    // 투명 레이어 위 흰 말풍선(알파 150)과 불투명한 검은 글자.
    const page = filledPage(200, 160, () => [0, 0, 0]);
    page.rgba.fill(0);
    for (let y = 40; y < 120; y += 1) {
      for (let x = 40; x < 160; x += 1) page.rgba.set([255, 255, 255, 150], (y * 200 + x) * 4);
    }
    paint(page, box(75, 65, 125, 85), [0, 0, 0]);
    const surface = memorySurface(page);
    const block = eraseBlock({ colors: { background: { r: 255, g: 255, b: 255 }, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 0 } });

    await createStudioComicOcrRuntime(eraseDeps(pageImage(page, surface))).eraseBlocks("data:x", [block]);

    for (const [x, y] of [[75, 65], [100, 75], [124, 84]]) {
      expect(pixelAt(surface.pixels, 200, x, y)).toEqual([255, 255, 255, 150]);
    }
    expect(pixelAt(surface.pixels, 200, 10, 10)).toEqual([0, 0, 0, 0]);
  });

  it("지울 픽셀이 없으면 캔버스를 열지 않고 원래 src를 돌려준다", async () => {
    const page = eraseScene();
    const image = pageImage(page);
    const runtime = createStudioComicOcrRuntime(eraseDeps(image));
    await expect(runtime.eraseBlocks("data:original", [])).resolves.toEqual({ src: "data:original", width: 200, height: 160 });
    expect(image.openEraseSurface).not.toHaveBeenCalled();
  });

  it("자연 픽셀이 4096²를 넘으면 캔버스를 열기 전에 tooLargeErase { pixels, limit }으로 거절한다", async () => {
    const image = { ...pageImage(eraseScene()), width: 4097, height: 4097 };
    const failure = await failureOf(createStudioComicOcrRuntime(eraseDeps(image)).eraseBlocks("data:x", [eraseBlock()]));
    expect(isStudioComicOcrError(failure) && [failure.code, failure.detail]).toEqual([
      "tooLargeErase",
      { pixels: 4097 * 4097, limit: STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels },
    ]);
    expect(image.openEraseSurface).not.toHaveBeenCalled();
  });

  it("덩어리 사이에서 취소하면 AbortError로 끝나고 인코딩하지 않은 캔버스를 놓는다", async () => {
    const controller = new AbortController();
    const page = eraseScene();
    const surface = memorySurface(page);
    const runtime = createStudioComicOcrRuntime(eraseDeps(pageImage(page, surface), {
      yieldControl: async () => controller.abort(),
    }));
    const second = eraseBlock({ id: "b2", order: 1 });

    const failure = await failureOf(runtime.eraseBlocks("data:x", [eraseBlock(), second], { signal: controller.signal }));

    expect(failure).toMatchObject({ name: "AbortError" });
    expect(surface.write).toHaveBeenCalledTimes(1);
    expect(surface.encodePng).not.toHaveBeenCalled();
    expect(surface.release).toHaveBeenCalledTimes(1);
  });

  it("오염된 캔버스로 PNG를 만들지 못하면 unreadable로 끝나고 캔버스를 놓는다", async () => {
    const page = eraseScene();
    const surface = memorySurface(page);
    surface.encodePng.mockRejectedValueOnce(new DOMException("tainted", "SecurityError"));
    const failure = await failureOf(createStudioComicOcrRuntime(eraseDeps(pageImage(page, surface))).eraseBlocks("data:x", [eraseBlock()]));
    expect(isStudioComicOcrError(failure) && failure.code).toBe("unreadable");
    expect(surface.release).toHaveBeenCalledTimes(1);
  });
});

describe("글자 인식 런타임: 캔버스 그리기", () => {
  function recordingContext(pixels: Uint8ClampedArray, readFailure?: Error) {
    const calls: unknown[][] = [];
    const context: StudioComicOcrDrawingContext<string> = {
      fillStyle: "#000000",
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
      fillRect(x, y, width, height) {
        calls.push(["fillRect", context.fillStyle, x, y, width, height]);
      },
      drawImage(source, ...rest: number[]) {
        calls.push(["drawImage", source, context.imageSmoothingEnabled, context.imageSmoothingQuality, ...rest]);
      },
      getImageData(sx, sy, sw, sh) {
        calls.push(["getImageData", sx, sy, sw, sh]);
        if (readFailure) throw readFailure;
        return { data: pixels };
      },
    };
    return { context, calls };
  }

  it("불투명 흰 바탕을 먼저 칠한 뒤 고품질 보간으로 영역을 목표 크기에 그려 읽는다", () => {
    const pixels = new Uint8ClampedArray(640 * 640 * 4);
    const { context, calls } = recordingContext(pixels);

    const read = drawStudioComicOcrRegion(context, "image", box(10, 20, 110, 70), 640, 640);

    expect(read).toBe(pixels);
    expect(calls).toEqual([
      ["fillRect", "#ffffff", 0, 0, 640, 640],
      ["drawImage", "image", true, "high", 10, 20, 100, 50, 0, 0, 640, 640],
      ["getImageData", 0, 0, 640, 640],
    ]);
  });

  it("다른 출처 그림으로 오염된 캔버스는 원인을 붙인 unreadable 오류다", () => {
    const tainted = new DOMException("The canvas has been tainted by cross-origin data.", "SecurityError");
    const { context } = recordingContext(new Uint8ClampedArray(4), tainted);
    let failure: unknown = null;
    try {
      drawStudioComicOcrRegion(context, "image", box(0, 0, 1, 1), 1, 1);
    } catch (cause) {
      failure = cause;
    }
    expect(isStudioComicOcrError(failure) && failure.code).toBe("unreadable");
    expect(failure instanceof Error && Reflect.get(failure, "cause")).toBe(tainted);
  });

  it("브라우저 기본 런타임은 디코드할 수 없는 그림을 unreadable로 알린다", async () => {
    // 노드에는 Image가 없어 디코드가 실패한다. 모델·사전은 받지 않는다.
    const fetchMock = vi.fn(async () => new Response(new Uint8Array(0)));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const failure = await failureOf(readStudioComicOcrImage("data:image/png;base64,AAAA"));
      expect(isStudioComicOcrError(failure) && failure.code).toBe("unreadable");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
