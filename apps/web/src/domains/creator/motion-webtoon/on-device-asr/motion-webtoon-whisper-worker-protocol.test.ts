import { describe, expect, it } from "vitest";

import {
  isMotionWebtoonWhisperError,
  isMotionWebtoonWhisperMemoryFailure,
  isMotionWebtoonWhisperRunRequest,
  isMotionWebtoonWhisperWorkerResponse,
  MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION,
  MotionWebtoonWhisperError,
  MotionWebtoonWhisperLoadError,
  parseMotionWebtoonWhisperOutput,
} from "./motion-webtoon-whisper-worker-protocol";

const P = MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION;

function runRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { type: "run", protocol: P, id: 3, language: "ko", sampleRate: 16_000, samples: new Float32Array(16_000), ...overrides };
}

function result(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "result",
    protocol: P,
    id: 3,
    text: " 안녕하세요.",
    chunks: [{ start: 0, end: 2.4, text: " 안녕하세요." }],
    timings: { downloadMs: 10, sessionMs: 20, transcribeMs: 30 },
    threads: 1,
    ...overrides,
  };
}

describe("모션 웹툰 음성 인식 워커 프로토콜", () => {
  it("정상 요청은 통과하고 형식이 다른 요청은 거절한다", () => {
    expect(MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION).toBe(1);
    expect(isMotionWebtoonWhisperRunRequest(runRequest())).toBe(true);
    expect(isMotionWebtoonWhisperRunRequest(runRequest({ language: "en", id: 0, samples: new Float32Array(9_600_000) }))).toBe(true);
    const rejected: readonly Record<string, unknown>[] = [
      { id: Number.NaN },
      { id: -1 },
      { id: 1.5 },
      { protocol: 2 },
      { type: "result" },
      { language: "ja" },
      { language: undefined },
      { sampleRate: 48_000 },
      { samples: new Float64Array(16) },
      { samples: Array.from({ length: 16 }, () => 0) },
      { samples: new Float32Array(0) },
      { samples: new Float32Array(9_600_001) },
    ];
    for (const overrides of rejected) expect(isMotionWebtoonWhisperRunRequest(runRequest(overrides)), JSON.stringify(Object.keys(overrides))).toBe(false);
    expect(isMotionWebtoonWhisperRunRequest(null)).toBe(false);
    expect(isMotionWebtoonWhisperRunRequest("run")).toBe(false);
  });

  it("정상 응답은 통과하고 숫자·길이·상태가 어긋난 응답은 거절한다", () => {
    const accepted: readonly unknown[] = [
      { type: "ready", protocol: P },
      { type: "progress", protocol: P, id: 1, stage: "download", loaded: 0, total: 79_664_191 },
      { type: "progress", protocol: P, id: 1, stage: "session" },
      { type: "progress", protocol: P, id: 1, stage: "transcribe", done: 2, total: 3 },
      result(),
      result({ chunks: [{ start: null, end: null, text: "" }] }),
      { type: "error", protocol: P, id: 1, code: "modelLoad", status: 404 },
      { type: "error", protocol: P, id: 1, code: "memory" },
    ];
    for (const message of accepted) expect(isMotionWebtoonWhisperWorkerResponse(message), JSON.stringify(message)).toBe(true);

    const rejected: readonly unknown[] = [
      { type: "ready", protocol: 2 },
      { type: "hello", protocol: P },
      { type: "progress", protocol: P, id: 1, stage: "download", loaded: -1, total: 10 },
      { type: "progress", protocol: P, id: 1, stage: "download", loaded: 1.5, total: 10 },
      { type: "progress", protocol: P, id: 1.5, stage: "session" },
      { type: "progress", protocol: P, id: 1, stage: "transcribe", done: Number.NaN, total: 3 },
      { type: "progress", protocol: P, id: 1, stage: "infer" },
      result({ id: -1 }),
      result({ text: "가".repeat(200_001) }),
      result({ chunks: Array.from({ length: 10_001 }, () => ({ start: 0, end: 1, text: "a" })) }),
      result({ chunks: [{ start: 0, end: 1, text: "a".repeat(2_001) }] }),
      result({ chunks: [{ start: -1, end: 1, text: "a" }] }),
      result({ chunks: [{ start: 0, end: Number.POSITIVE_INFINITY, text: "a" }] }),
      result({ timings: { downloadMs: Number.NaN, sessionMs: 0, transcribeMs: 0 } }),
      result({ threads: 1.5 }),
      { type: "error", protocol: P, id: 1, code: "boom" },
      { type: "error", protocol: P, id: 1, code: "timeout" },
      { type: "error", protocol: P, id: 1, code: "modelLoad", status: 99 },
      { type: "error", protocol: P, id: 1, code: "modelLoad", status: 600 },
      null,
    ];
    for (const message of rejected) expect(isMotionWebtoonWhisperWorkerResponse(message)).toBe(false);
  });

  it("오류는 영문 코드를 메시지로 쓰고, 다른 청크의 사본도 구조로 알아본다", () => {
    const error = new MotionWebtoonWhisperError("modelLoad", 503);
    expect(error.message).toBe("modelLoad");
    expect(error.name).toBe("MotionWebtoonWhisperError");
    expect(error.status).toBe(503);
    expect(isMotionWebtoonWhisperError(error)).toBe(true);
    expect(isMotionWebtoonWhisperError(new MotionWebtoonWhisperError("busy"))).toBe(true);
    const copy = Object.assign(new Error("timeout"), { name: "MotionWebtoonWhisperError", code: "timeout" });
    expect(isMotionWebtoonWhisperError(copy)).toBe(true);
    expect(isMotionWebtoonWhisperError(Object.assign(new Error("x"), { name: "MotionWebtoonWhisperError", code: "nope" }))).toBe(false);
    expect(isMotionWebtoonWhisperError({ name: "MotionWebtoonWhisperError", code: "worker" })).toBe(false);
    expect(isMotionWebtoonWhisperError(new DOMException("Aborted", "AbortError"))).toBe(false);

    const cause = new Error("inner");
    const load = new MotionWebtoonWhisperLoadError("modelLoad", 404, { cause });
    expect(load.message).toBe("motion-webtoon-whisper-load:modelLoad");
    expect([load.code, load.status, load.cause]).toEqual(["modelLoad", 404, cause]);
    expect(new MotionWebtoonWhisperLoadError("session").status).toBeUndefined();
  });

  it("메모리 부족은 RangeError와 알려진 문구 여섯 가지로 알아본다", () => {
    expect(isMotionWebtoonWhisperMemoryFailure(new RangeError("Array buffer allocation failed"))).toBe(true);
    for (const message of [
      "Out of memory",
      "RuntimeError: memory access out of bounds",
      "could not allocate memory",
      "std::bad_alloc",
      "WebAssembly.Memory(): allocation failed",
      "OOM while creating session",
    ]) expect(isMotionWebtoonWhisperMemoryFailure(new Error(message)), message).toBe(true);
    expect(isMotionWebtoonWhisperMemoryFailure("memory access out of bounds")).toBe(true);
    expect(isMotionWebtoonWhisperMemoryFailure(new Error("Unsupported device"))).toBe(false);
    expect(isMotionWebtoonWhisperMemoryFailure(undefined)).toBe(false);
  });

  it("파이프라인 출력을 구간 목록으로 바꾸고 형식이 다르면 null이다", () => {
    expect(parseMotionWebtoonWhisperOutput({
      text: " 안녕하세요. 반가워요.",
      chunks: [
        { timestamp: [0, 2.5], text: " 안녕하세요." },
        { timestamp: [2.5, null], text: " 반가워요." },
      ],
    })).toEqual({
      text: " 안녕하세요. 반가워요.",
      chunks: [
        { start: 0, end: 2.5, text: " 안녕하세요." },
        { start: 2.5, end: null, text: " 반가워요." },
      ],
    });
    // chunks가 없으면 글 전체를 0초에서 시작하는 구간 하나로 본다(빈 글이면 빈 목록).
    expect(parseMotionWebtoonWhisperOutput({ text: "hello" })).toEqual({ text: "hello", chunks: [{ start: 0, end: null, text: "hello" }] });
    expect(parseMotionWebtoonWhisperOutput({ text: "  " })).toEqual({ text: "  ", chunks: [] });
    expect(parseMotionWebtoonWhisperOutput({ text: "", chunks: [] })).toEqual({ text: "", chunks: [] });

    const broken: readonly unknown[] = [
      null,
      "text",
      { text: 1 },
      { text: "a", chunks: "a" },
      { text: "a", chunks: [{ timestamp: [0], text: "a" }] },
      { text: "a", chunks: [{ timestamp: [0, 1, 2], text: "a" }] },
      { text: "a", chunks: [{ timestamp: [-1, 1], text: "a" }] },
      { text: "a", chunks: [{ timestamp: [0, Number.NaN], text: "a" }] },
      { text: "a", chunks: [{ timestamp: [0, undefined], text: "a" }] },
      { text: "a", chunks: [{ timestamp: [0, 1], text: 1 }] },
      { text: "a", chunks: [{ text: "a" }] },
      { text: "a".repeat(200_001) },
      { text: "a", chunks: [{ timestamp: [0, 1], text: "a".repeat(2_001) }] },
      { text: "a", chunks: Array.from({ length: 10_001 }, () => ({ timestamp: [0, 1], text: "a" })) },
    ];
    for (const output of broken) expect(parseMotionWebtoonWhisperOutput(output)).toBeNull();
  });
});
