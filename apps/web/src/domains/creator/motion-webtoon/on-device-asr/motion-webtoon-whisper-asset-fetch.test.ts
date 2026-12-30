import { describe, expect, it, vi } from "vitest";

import { createSha256Portable, sha256HexPortable } from "../../studio-sha256";

import {
  createMotionWebtoonWhisperAssetFetch,
  MOTION_WEBTOON_WHISPER_ASSET_STALL_MS,
  type MotionWebtoonWhisperAssetFetchOptions,
  type MotionWebtoonWhisperAssetTimers,
} from "./motion-webtoon-whisper-asset-fetch";
import {
  motionWebtoonWhisperRequestPath,
  type MotionWebtoonWhisperFileId,
  type MotionWebtoonWhisperFileSpec,
} from "./motion-webtoon-whisper-model";

// 실제 모델(77MB) 대신 작은 가짜 바이트와 사양을 쓴다. 실제 사양은 model 시험이 상수로 확인한다.
const ORIGIN = "https://studio.test";
const ENCODER = Uint8Array.from({ length: 64 }, (_, index) => index);
const DECODER = Uint8Array.from({ length: 96 }, (_, index) => 255 - index);
const CONFIG = new TextEncoder().encode('{"model_type":"whisper"}');

function spec(
  id: MotionWebtoonWhisperFileId,
  hubPath: string,
  bytes: Uint8Array,
  contentType: MotionWebtoonWhisperFileSpec["contentType"],
): MotionWebtoonWhisperFileSpec {
  return { id, hubPath, bytes: bytes.byteLength, sha256: sha256HexPortable(bytes), contentType, keepInMemory: contentType === "application/json" };
}

const SPECS: readonly MotionWebtoonWhisperFileSpec[] = [
  spec("encoder", "onnx/encoder_model_quantized.onnx", ENCODER, "application/octet-stream"),
  spec("decoder", "onnx/decoder_model_merged_quantized.onnx", DECODER, "application/octet-stream"),
  spec("config", "config.json", CONFIG, "application/json"),
];
const TOTAL = ENCODER.byteLength + DECODER.byteLength + CONFIG.byteLength;

const URLS: Readonly<Record<MotionWebtoonWhisperFileId, string>> = {
  encoder: "/assets/whisper-base-encoder-q8-A1.onnx",
  decoder: "/assets/whisper-base-decoder-merged-q8-B2.onnx",
  config: "/assets/whisper-base-config-C3.json",
  generationConfig: "/assets/whisper-base-generation-config-D4.json",
  preprocessorConfig: "/assets/whisper-base-preprocessor-config-E5.json",
  tokenizer: "/assets/whisper-base-tokenizer-F6.json",
  tokenizerConfig: "/assets/whisper-base-tokenizer-config-G7.json",
};

const PATH = {
  encoder: motionWebtoonWhisperRequestPath(SPECS[0]!),
  decoder: motionWebtoonWhisperRequestPath(SPECS[1]!),
  config: motionWebtoonWhisperRequestPath(SPECS[2]!),
};

/** 바이트를 조각 여러 개로 흘려보내는 본문. */
function chunked(bytes: Uint8Array, parts = 3): ReadableStream<Uint8Array> {
  const size = Math.ceil(bytes.byteLength / parts);
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + size));
      offset += size;
    },
  });
}

/** 바이트를 보내지 않다가 abort되면 오류로 끝나는 본문(실제 fetch의 본문처럼). */
function hanging(signal: AbortSignal | null | undefined): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")), { once: true });
    },
  });
}

function manualTimers() {
  const pending = new Map<number, () => void>();
  let next = 1;
  const timers: MotionWebtoonWhisperAssetTimers = {
    set(callback) {
      const handle = next;
      next += 1;
      pending.set(handle, callback);
      return handle;
    },
    clear(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    armed: () => pending.size,
    fireAll() {
      for (const [handle, callback] of [...pending]) {
        pending.delete(handle);
        callback();
      }
    },
  };
}

const BODIES = new Map<string, Uint8Array>([
  [URLS.encoder, ENCODER],
  [URLS.decoder, DECODER],
  [URLS.config, CONFIG],
]);

function setup(overrides: Partial<MotionWebtoonWhisperAssetFetchOptions> = {}) {
  const fetchImpl = vi.fn(async (url: string, _init: RequestInit): Promise<Response> => {
    const body = BODIES.get(url);
    return body ? new Response(chunked(body)) : new Response(null, { status: 404 });
  });
  const onProgress = vi.fn();
  const onModelFilesVerified = vi.fn();
  const clock = manualTimers();
  const assetFetch = createMotionWebtoonWhisperAssetFetch({
    files: SPECS,
    urls: URLS,
    origin: ORIGIN,
    fetchImpl,
    createSha256: createSha256Portable,
    timers: clock.timers,
    onProgress,
    onModelFilesVerified,
    ...overrides,
  });
  return { assetFetch, fetchImpl, onProgress, onModelFilesVerified, clock };
}

/** 매크로태스크 하나를 기다려 본문 읽기와 fetch 시작이 진행되게 한다. */
function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function readBytes(response: Response): Promise<Uint8Array> {
  return new Uint8Array(await response.arrayBuffer());
}

describe("모션 웹툰 음성 인식 가상 경로 매퍼", () => {
  it("등록하지 않은 경로는 네트워크 없이 404다", async () => {
    const { assetFetch, fetchImpl } = setup();
    const response = await assetFetch.fetch("/__toonstudio-whisper__/whisper-base/onnx/encoder_model.onnx");
    expect(response.status).toBe(404);
    expect((await assetFetch.fetch("https://huggingface.co/onnx-community/whisper-base/resolve/main/config.json")).status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(assetFetch.failure()).toBeNull();
    expect(assetFetch.requestedPaths()).toContain("/__toonstudio-whisper__/whisper-base/onnx/encoder_model.onnx");
  });

  it("등록한 경로는 헤더를 곧바로 주고, 본문을 읽기 전에는 받지 않는다", async () => {
    const { assetFetch, fetchImpl, onProgress } = setup();
    const response = await assetFetch.fetch(PATH.encoder);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe(String(ENCODER.byteLength));
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    await tick();
    expect(fetchImpl).not.toHaveBeenCalled();

    expect(await readBytes(response)).toEqual(ENCODER);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(URLS.encoder);
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ credentials: "same-origin" });
    expect(fetchImpl.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal);
    const loaded = onProgress.mock.calls.map(([value]) => value as number);
    expect(loaded.length).toBeGreaterThan(1);
    expect(loaded).toEqual([...loaded].sort((left, right) => left - right));
    expect(onProgress.mock.calls.at(-1)).toEqual([ENCODER.byteLength, TOTAL]);
    expect(assetFetch.failure()).toBeNull();
  });

  it("진행률은 파일을 넘어 누적되고 전체 바이트를 넘지 않는다", async () => {
    const { assetFetch, onProgress } = setup();
    await readBytes(await assetFetch.fetch(PATH.encoder));
    await readBytes(await assetFetch.fetch(PATH.decoder));
    await readBytes(await assetFetch.fetch(PATH.config));
    expect(onProgress.mock.calls.at(-1)).toEqual([TOTAL, TOTAL]);
    for (const [loaded, total] of onProgress.mock.calls as [number, number][]) {
      expect(total).toBe(TOTAL);
      expect(loaded).toBeLessThanOrEqual(TOTAL);
    }
  });

  it.each([
    ["짧은 응답", ENCODER.slice(0, 60)],
    ["긴 응답", Uint8Array.from([...ENCODER, 7])],
    ["해시 불일치", ENCODER.map((value, index) => (index === 10 ? value ^ 1 : value))],
  ])("%s는 본문 읽기를 거절하고 modelIntegrity로 기록한다", async (_label, body) => {
    const { assetFetch, onModelFilesVerified } = setup({
      fetchImpl: async () => new Response(chunked(body)),
    });
    const response = await assetFetch.fetch(PATH.encoder);
    await expect(response.arrayBuffer()).rejects.toThrow("motion-webtoon-whisper-asset:modelIntegrity");
    expect(assetFetch.failure()).toEqual({ code: "modelIntegrity" });
    expect(onModelFilesVerified).not.toHaveBeenCalled();
  });

  it.each([404, 500])("HTTP %i는 상태와 함께 modelLoad로 기록한다", async (status) => {
    const { assetFetch } = setup({ fetchImpl: async () => new Response(null, { status }) });
    await expect((await assetFetch.fetch(PATH.decoder)).arrayBuffer()).rejects.toThrow("motion-webtoon-whisper-asset:modelLoad");
    expect(assetFetch.failure()).toEqual({ code: "modelLoad", status });
  });

  it("fetch가 TypeError로 거절되면 상태 없는 modelLoad다", async () => {
    const { assetFetch } = setup({ fetchImpl: async () => Promise.reject(new TypeError("Failed to fetch")) });
    await expect((await assetFetch.fetch(PATH.encoder)).arrayBuffer()).rejects.toThrow();
    expect(assetFetch.failure()).toEqual({ code: "modelLoad" });
  });

  it("30초 동안 바이트가 오지 않으면 끊고 modelLoad로 기록한다", async () => {
    let signal: AbortSignal | null | undefined;
    const { assetFetch, clock } = setup({
      fetchImpl: async (_url, init) => {
        signal = init.signal;
        return new Response(hanging(init.signal));
      },
    });
    expect(MOTION_WEBTOON_WHISPER_ASSET_STALL_MS).toBe(30_000);
    const reading = (await assetFetch.fetch(PATH.encoder)).arrayBuffer();
    await tick();
    expect(clock.armed()).toBe(1);
    clock.fireAll();
    await expect(reading).rejects.toThrow("motion-webtoon-whisper-asset:modelLoad");
    expect(signal?.aborted).toBe(true);
    expect(assetFetch.failure()).toEqual({ code: "modelLoad" });
    expect(clock.armed()).toBe(0);
  });

  it("응답 자체가 30초 동안 오지 않아도 끊는다", async () => {
    const { assetFetch, clock } = setup({
      fetchImpl: (_url, init) => new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    });
    const reading = (await assetFetch.fetch(PATH.decoder)).arrayBuffer();
    await tick();
    expect(clock.armed()).toBe(1);
    clock.fireAll();
    await expect(reading).rejects.toThrow("motion-webtoon-whisper-asset:modelLoad");
    expect(assetFetch.failure()).toEqual({ code: "modelLoad" });
  });

  it("JSON은 검증한 바이트를 다시 쓰고, ONNX는 요청마다 받는다", async () => {
    const { assetFetch, fetchImpl } = setup();
    expect(await readBytes(await assetFetch.fetch(PATH.config))).toEqual(CONFIG);
    const again = await assetFetch.fetch(PATH.config);
    expect(again.headers.get("content-type")).toBe("application/json");
    expect(await readBytes(again)).toEqual(CONFIG);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await readBytes(await assetFetch.fetch(PATH.encoder));
    await readBytes(await assetFetch.fetch(PATH.encoder));
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("처음 실패 하나만 기록한다", async () => {
    const { assetFetch } = setup({
      fetchImpl: async (url) => (url === URLS.encoder ? new Response(null, { status: 503 }) : new Response(chunked(Uint8Array.from([1, 2, 3])))),
    });
    await expect((await assetFetch.fetch(PATH.encoder)).arrayBuffer()).rejects.toThrow();
    await expect((await assetFetch.fetch(PATH.config)).arrayBuffer()).rejects.toThrow();
    expect(assetFetch.failure()).toEqual({ code: "modelLoad", status: 503 });
  });

  it("인코더와 디코더를 모두 검증하면 한 번만 알린다", async () => {
    const { assetFetch, onModelFilesVerified } = setup();
    await readBytes(await assetFetch.fetch(PATH.config));
    await readBytes(await assetFetch.fetch(PATH.encoder));
    expect(onModelFilesVerified).not.toHaveBeenCalled();
    await readBytes(await assetFetch.fetch(PATH.decoder));
    expect(onModelFilesVerified).toHaveBeenCalledTimes(1);
    await readBytes(await assetFetch.fetch(PATH.encoder));
    expect(onModelFilesVerified).toHaveBeenCalledTimes(1);
  });

  it("abortAll은 진행 중인 내려받기를 끊는다", async () => {
    const { assetFetch } = setup({ fetchImpl: async (_url, init) => new Response(hanging(init.signal)) });
    const reading = (await assetFetch.fetch(PATH.decoder)).arrayBuffer();
    await tick();
    assetFetch.abortAll();
    await expect(reading).rejects.toThrow();
    expect(assetFetch.failure()).toEqual({ code: "modelLoad" });
  });

  it("URL·Request·절대 주소 문자열도 경로로 맞춘다", async () => {
    const { assetFetch, fetchImpl } = setup();
    const absolute = `${ORIGIN}${PATH.config}`;
    expect(await readBytes(await assetFetch.fetch(new URL(absolute)))).toEqual(CONFIG);
    expect(await readBytes(await assetFetch.fetch(new Request(absolute)))).toEqual(CONFIG);
    expect(await readBytes(await assetFetch.fetch(absolute))).toEqual(CONFIG);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(assetFetch.requestedPaths()).toEqual([PATH.config, PATH.config, PATH.config]);
  });

  it("releaseMemory는 보관한 JSON 바이트를 즉시 비우고 여러 번 호출해도 안전하다", async () => {
    const { assetFetch, fetchImpl } = setup();
    expect(await readBytes(await assetFetch.fetch(PATH.config))).toEqual(CONFIG);
    expect(await readBytes(await assetFetch.fetch(PATH.config))).toEqual(CONFIG);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    assetFetch.releaseMemory();
    assetFetch.releaseMemory();
    expect(await readBytes(await assetFetch.fetch(PATH.config))).toEqual(CONFIG);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
