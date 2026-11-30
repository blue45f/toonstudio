import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { findStudioOnnxModelDescriptor, validateStudioOnnxModelDescriptor } from "../studio-onnx-model-registry";
import { sha256HexPortable } from "../studio-sha256";
import {
  createStudioComicOcrModelRegistry,
  STUDIO_COMIC_OCR_CLASS_COUNT,
  STUDIO_COMIC_OCR_CTC_STEPS,
  STUDIO_COMIC_OCR_DETECTOR_BYTE_LENGTH,
  STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR,
  STUDIO_COMIC_OCR_DETECTOR_MODEL_ID,
  STUDIO_COMIC_OCR_DETECTOR_SHA256,
  STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH,
  STUDIO_COMIC_OCR_DICTIONARY_ENTRIES,
  STUDIO_COMIC_OCR_DICTIONARY_SHA256,
  STUDIO_COMIC_OCR_EXECUTION_PROVIDERS,
  STUDIO_COMIC_OCR_MODEL_VERSION,
  STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH,
  STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR,
  STUDIO_COMIC_OCR_RECOGNIZER_MODEL_ID,
  STUDIO_COMIC_OCR_RECOGNIZER_SHA256,
} from "./studio-comic-ocr-models";
import { isStudioComicOcrError, STUDIO_COMIC_OCR_ERROR_CODES, StudioComicOcrError } from "./studio-comic-ocr-types";

const DETECTOR_PATH = new URL("../assets/comic-text-bubble-detector-v4s-int8.onnx", import.meta.url);
const RECOGNIZER_PATH = new URL("../assets/korean-ppocrv5-mobile-rec.onnx", import.meta.url);
const DICTIONARY_PATH = new URL("../assets/korean-ppocrv5-mobile-rec-dict.json", import.meta.url);

function shapeOf(schemas: readonly { readonly name: string; readonly elementType: string; readonly shape: readonly number[] }[]) {
  return schemas.map((schema) => [schema.name, schema.elementType, [...schema.shape]]);
}

function parseDictionary(bytes: Uint8Array): string[] {
  const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!Array.isArray(parsed)) throw new TypeError("사전 JSON이 배열이 아닙니다.");
  return parsed.filter((entry): entry is string => typeof entry === "string");
}

describe("만화 글자 인식 모델 등록", () => {
  it("검출기·인식기 디스크립터가 레지스트리 검증을 통과하고 텐서 계약을 고정한다", () => {
    expect(() => validateStudioOnnxModelDescriptor(STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR)).not.toThrow();
    expect(() => validateStudioOnnxModelDescriptor(STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR)).not.toThrow();
    expect(STUDIO_COMIC_OCR_MODEL_VERSION).toBe("1");
    expect(STUDIO_COMIC_OCR_DETECTOR_MODEL_ID).toBe("comic-text-bubble-detector-v4s");
    expect(STUDIO_COMIC_OCR_RECOGNIZER_MODEL_ID).toBe("korean-ppocrv5-mobile-rec");

    expect(shapeOf(STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR.inputs)).toEqual([
      ["images", "float32", [1, 3, 640, 640]],
      ["orig_target_sizes", "int32", [1, 2]],
    ]);
    // 실행 틀이 int64를 받지 않으므로 파생본의 labels는 int32로 나온다.
    expect(shapeOf(STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR.outputs)).toEqual([
      ["labels", "int32", [1, 300]],
      ["boxes", "float32", [1, 300, 4]],
      ["scores", "float32", [1, 300]],
    ]);
    expect(shapeOf(STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR.inputs)).toEqual([["x", "float32", [1, 3, 48, 640]]]);
    expect(shapeOf(STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR.outputs)).toEqual([
      ["fetch_name_0", "float32", [1, STUDIO_COMIC_OCR_CTC_STEPS, STUDIO_COMIC_OCR_CLASS_COUNT]],
    ]);
    expect([STUDIO_COMIC_OCR_CTC_STEPS, STUDIO_COMIC_OCR_CLASS_COUNT]).toEqual([80, 11_947]);
  });

  it("레지스트리에 두 모델을 함께 올리고 실행 경로는 둘 다 WASM이다", () => {
    const registry = createStudioComicOcrModelRegistry();
    expect(registry.models).toHaveLength(2);
    expect(findStudioOnnxModelDescriptor(registry, STUDIO_COMIC_OCR_DETECTOR_MODEL_ID, STUDIO_COMIC_OCR_MODEL_VERSION))
      .toEqual(STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR);
    expect(findStudioOnnxModelDescriptor(registry, STUDIO_COMIC_OCR_RECOGNIZER_MODEL_ID, STUDIO_COMIC_OCR_MODEL_VERSION))
      .toEqual(STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR);
    expect(STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR.byteBudget).toBe(STUDIO_COMIC_OCR_DETECTOR_BYTE_LENGTH);
    expect(STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR.byteBudget).toBe(STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH);
    expect(STUDIO_COMIC_OCR_EXECUTION_PROVIDERS).toEqual({ detector: ["wasm"], recognizer: ["wasm"] });
    expect(Object.isFrozen(STUDIO_COMIC_OCR_EXECUTION_PROVIDERS.detector)).toBe(true);
  });

  it("번들한 자산 세 개의 바이트 길이와 SHA-256이 등록 정보와 같다", () => {
    const detector = readFileSync(DETECTOR_PATH);
    const recognizer = readFileSync(RECOGNIZER_PATH);
    const dictionary = readFileSync(DICTIONARY_PATH);
    expect(detector.byteLength).toBe(STUDIO_COMIC_OCR_DETECTOR_BYTE_LENGTH);
    expect(recognizer.byteLength).toBe(STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH);
    expect(dictionary.byteLength).toBe(STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH);
    expect(`sha256:${sha256HexPortable(detector)}`).toBe(STUDIO_COMIC_OCR_DETECTOR_SHA256);
    expect(`sha256:${sha256HexPortable(recognizer)}`).toBe(STUDIO_COMIC_OCR_RECOGNIZER_SHA256);
    expect(`sha256:${sha256HexPortable(dictionary)}`).toBe(STUDIO_COMIC_OCR_DICTIONARY_SHA256);
  });

  it("사전은 코드포인트 하나짜리 고유 항목 11,945개이고 blank·공백을 더한 클래스 번호가 모델과 맞는다", () => {
    const dictionary = parseDictionary(readFileSync(DICTIONARY_PATH));
    expect(dictionary).toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_ENTRIES);
    expect(new Set(dictionary).size).toBe(STUDIO_COMIC_OCR_DICTIONARY_ENTRIES);
    expect(dictionary.every((entry) => [...entry].length === 1)).toBe(true);
    // 공백은 사전에 없고 런타임이 마지막 클래스로 더한다.
    expect(dictionary.includes(" ")).toBe(false);
    const classes = ["", ...dictionary, " "];
    expect(classes).toHaveLength(STUDIO_COMIC_OCR_CLASS_COUNT);
    expect(classes.indexOf("가")).toBe(333);
    expect(classes.indexOf("?")).toBe(11_535);
    expect(classes.indexOf("A")).toBe(11_536);
    expect(classes.lastIndexOf(" ")).toBe(11_946);
  });
});

describe("만화 글자 인식 오류 계약", () => {
  it("사유 목록이 모든 오류 코드 23개를 담고, 다른 모듈 사본의 오류도 구조로 알아본다", () => {
    expect(STUDIO_COMIC_OCR_ERROR_CODES).toHaveLength(23);
    expect(new Set(STUDIO_COMIC_OCR_ERROR_CODES).size).toBe(23);
    // 팀 에셋·연결된 3D 원본 거절, 메모리 부족, 지운 그림 인코딩 실패를 따로 알린다(유니언 순서 그대로 끝에 붙는다).
    expect(STUDIO_COMIC_OCR_ERROR_CODES.slice(-4)).toEqual(["teamAsset", "linked3d", "memory", "encode"]);
    for (const code of ["teamAsset", "linked3d", "memory", "encode"] as const) {
      expect(isStudioComicOcrError(new StudioComicOcrError(code))).toBe(true);
    }
    const error = new StudioComicOcrError("tooLargeRead", { pixels: 40_000_000, limit: 33_554_432 });
    expect(error).toBeInstanceOf(Error);
    expect([error.name, error.message, error.code, error.detail]).toEqual([
      "StudioComicOcrError",
      "comic-ocr:tooLargeRead",
      "tooLargeRead",
      { pixels: 40_000_000, limit: 33_554_432 },
    ]);
    expect(new StudioComicOcrError("noText").detail).toEqual({});
    expect(isStudioComicOcrError(error)).toBe(true);

    const foreign = Object.assign(new Error("comic-ocr:modelLoad"), { name: "StudioComicOcrError", code: "modelLoad", detail: {} });
    expect(isStudioComicOcrError(foreign)).toBe(true);
    const unknownCode = Object.assign(new Error("x"), { name: "StudioComicOcrError", code: "nope", detail: {} });
    expect(isStudioComicOcrError(unknownCode)).toBe(false);
    expect(isStudioComicOcrError(Object.assign(new Error("x"), { code: "modelLoad", detail: {} }))).toBe(false);
    expect(isStudioComicOcrError({ name: "StudioComicOcrError", code: "modelLoad", detail: {} })).toBe(false);
    expect(isStudioComicOcrError(null)).toBe(false);
  });
});

describe("만화 글자 인식 자산 로더", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  function stubFetch(handler: (url: string) => Response | Promise<Response>) {
    const fetchMock = vi.fn(async (input: string | URL | Request) =>
      handler(typeof input === "string" ? input : input instanceof URL ? input.href : input.url));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  async function freshLoaders() {
    vi.resetModules();
    return import("../studio-onnx-runtime-assets");
  }

  it("사전을 ?url 자산으로 받아 길이와 SHA-256을 확인하고 한 번만 내려받는다", async () => {
    const dictionary = readFileSync(DICTIONARY_PATH);
    const fetchMock = stubFetch(() => new Response(new Uint8Array(dictionary)));
    const loaders = await freshLoaders();
    const first = await loaders.loadStudioComicOcrDictionaryBytes();
    const second = await loaders.loadStudioComicOcrDictionaryBytes();
    expect(first).toBe(second);
    expect(first.byteLength).toBe(STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/korean-ppocrv5-mobile-rec-dict\.json/u);
  });

  it("사전 바이트가 같은 길이라도 내용이 다르면 무결성 오류로 거절하고 다음 호출에서 다시 받는다", async () => {
    const dictionary = readFileSync(DICTIONARY_PATH);
    const tampered = new Uint8Array(dictionary);
    tampered[2] = tampered[2] === 0x41 ? 0x42 : 0x41;
    let calls = 0;
    const fetchMock = stubFetch(() => {
      calls += 1;
      return new Response(calls === 1 ? tampered : new Uint8Array(dictionary));
    });
    const loaders = await freshLoaders();
    const failure: unknown = await loaders.loadStudioComicOcrDictionaryBytes().catch((cause: unknown) => cause);
    expect(isStudioComicOcrError(failure) && failure.code).toBe("modelIntegrity");
    await expect(loaders.loadStudioComicOcrDictionaryBytes()).resolves.toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("모델은 HTTP 오류면 받기 실패로, 길이가 다르면 무결성 오류로 알린다", async () => {
    stubFetch((url) => (url.includes("comic-text-bubble-detector-v4s-int8")
      ? new Response("missing", { status: 404 })
      : new Response(new Uint8Array(16))));
    const loaders = await freshLoaders();
    const http: unknown = await loaders.loadStudioComicOcrDetectorBytes().catch((cause: unknown) => cause);
    expect(isStudioComicOcrError(http) && [http.code, http.detail]).toEqual(["modelLoad", { status: 404 }]);
    const short: unknown = await loaders.loadStudioComicOcrRecognizerBytes().catch((cause: unknown) => cause);
    expect(isStudioComicOcrError(short) && short.code).toBe("modelIntegrity");
  });

  it("모델 본문이 등록 길이보다 길면 끝까지 받지 않고 무결성 오류로 알린다", async () => {
    stubFetch(() => new Response(new Uint8Array(STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH + 1)));
    const loaders = await freshLoaders();
    const failure: unknown = await loaders.loadStudioComicOcrRecognizerBytes().catch((cause: unknown) => cause);
    expect(isStudioComicOcrError(failure) && failure.code).toBe("modelIntegrity");
  });

  it("네트워크 자체가 실패하면 원인을 붙인 받기 실패로 알린다", async () => {
    const cause = new TypeError("network down");
    stubFetch(() => Promise.reject(cause));
    const loaders = await freshLoaders();
    const failure: unknown = await loaders.loadStudioComicOcrRecognizerBytes().catch((error: unknown) => error);
    expect(isStudioComicOcrError(failure) && failure.code).toBe("modelLoad");
    expect(failure instanceof Error && Reflect.get(failure, "cause")).toBe(cause);
  });
});

describe("만화 글자 인식 자산 로더: 멈춘 내려받기(검토 재현)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  interface StalledFetch {
    readonly signals: Array<AbortSignal | undefined>;
    /** 아직 답하지 않은 요청에 dictionary 바이트로 답한다. */
    respond(): void;
  }

  /** 요청마다 답을 미루는 가짜 fetch. 요청이 끊기면(신호) AbortError로 끝난다. */
  function stalledFetch(): StalledFetch {
    const signals: Array<AbortSignal | undefined> = [];
    const pending: Array<(response: Response) => void> = [];
    vi.stubGlobal("fetch", vi.fn((_input: string | URL | Request, init?: RequestInit) => {
      const signal = init?.signal ?? undefined;
      signals.push(signal);
      return new Promise<Response>((resolve, reject) => {
        pending.push(resolve);
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
    }));
    return {
      signals,
      respond() {
        const bytes = readFileSync(DICTIONARY_PATH);
        for (const resolve of pending.splice(0)) resolve(new Response(new Uint8Array(bytes)));
      },
    };
  }

  async function freshLoaders() {
    vi.resetModules();
    return import("../studio-onnx-runtime-assets");
  }

  /** fetch가 count번 불릴 때까지 기다린다(가짜 타이머를 써도 돌도록 setImmediate로 양보한다). */
  async function untilRequests(network: StalledFetch, count: number): Promise<void> {
    for (let turn = 0; turn < 1000 && network.signals.length < count; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(network.signals).toHaveLength(count);
  }

  it("멈춘 내려받기를 기다리던 유일한 호출이 취소하면 요청을 끊고 잊어, 다음 호출은 새 요청을 보낸다", async () => {
    const network = stalledFetch();
    const loaders = await freshLoaders();
    const controller = new AbortController();
    const first = loaders.loadStudioComicOcrDictionaryBytes(controller.signal).catch((cause: unknown) => cause);
    await untilRequests(network, 1);
    controller.abort();
    expect(await first).toMatchObject({ name: "AbortError" });
    expect(network.signals[0]?.aborted).toBe(true);

    const retry = loaders.loadStudioComicOcrDictionaryBytes();
    await untilRequests(network, 2);
    network.respond();
    await expect(retry).resolves.toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH);
  });

  it("다른 호출이 아직 기다리면 하나가 취소해도 내려받기를 이어 가고 한 번만 받는다", async () => {
    const network = stalledFetch();
    const loaders = await freshLoaders();
    const leaving = new AbortController();
    const staying = new AbortController();
    const cancelled = loaders.loadStudioComicOcrDictionaryBytes(leaving.signal).catch((cause: unknown) => cause);
    const waiting = loaders.loadStudioComicOcrDictionaryBytes(staying.signal);
    await untilRequests(network, 1);
    leaving.abort();
    expect(await cancelled).toMatchObject({ name: "AbortError" });
    expect(network.signals[0]?.aborted).toBe(false);
    network.respond();
    await expect(waiting).resolves.toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH);
    expect(network.signals).toHaveLength(1);
  });

  it("신호 없이 기다리는 호출이 있으면 신호를 넘긴 호출이 모두 취소해도 끊지 않는다", async () => {
    const network = stalledFetch();
    const loaders = await freshLoaders();
    const pinned = loaders.loadStudioComicOcrDictionaryBytes();
    const controller = new AbortController();
    const cancelled = loaders.loadStudioComicOcrDictionaryBytes(controller.signal).catch((cause: unknown) => cause);
    await untilRequests(network, 1);
    controller.abort();
    expect(await cancelled).toMatchObject({ name: "AbortError" });
    expect(network.signals[0]?.aborted).toBe(false);
    network.respond();
    await expect(pinned).resolves.toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH);
  });

  it("응답이 30초 동안 오지 않으면 요청을 끊고 modelLoad로 끝내며, 다음 호출은 새로 받는다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const network = stalledFetch();
    const loaders = await freshLoaders();
    const stalled = loaders.loadStudioComicOcrDetectorBytes().catch((cause: unknown) => cause);
    await untilRequests(network, 1);
    vi.advanceTimersByTime(29_999);
    expect(network.signals[0]?.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    const failure = await stalled;
    expect(isStudioComicOcrError(failure) && failure.code).toBe("modelLoad");
    expect(network.signals[0]?.aborted).toBe(true);
    const retry = loaders.loadStudioComicOcrDetectorBytes().catch((cause: unknown) => cause);
    await untilRequests(network, 2);
    vi.advanceTimersByTime(30_000);
    const retryFailure = await retry;
    expect(isStudioComicOcrError(retryFailure) && retryFailure.code).toBe("modelLoad");
  });
});
