import { describe, expect, it } from "vitest";

import {
  isStudioDepthError,
  isStudioDepthWorkerResponse,
  isStudioDepthWorkerRunMessage,
  STUDIO_DEPTH_WORKER_PROTOCOL_VERSION,
  StudioDepthError,
  studioDepthResultTransfers,
  studioDepthRunTransfers,
  type StudioDepthWorkerResponse,
  type StudioDepthWorkerRunMessage,
} from "./studio-depth-worker-protocol";

const P = STUDIO_DEPTH_WORKER_PROTOCOL_VERSION;

function run(size: 392 | 518 = 392): StudioDepthWorkerRunMessage {
  return { type: "run", protocol: P, id: 3, size, rgba: new Uint8ClampedArray(size * size * 4) };
}

describe("깊이 워커 메시지 형식", () => {
  it("실행 요청은 버전·id·크기·픽셀 길이가 맞을 때만 받는다", () => {
    expect(isStudioDepthWorkerRunMessage(run())).toBe(true);
    expect(isStudioDepthWorkerRunMessage({ ...run(), protocol: 2 })).toBe(false);
    expect(isStudioDepthWorkerRunMessage({ ...run(), id: -1 })).toBe(false);
    expect(isStudioDepthWorkerRunMessage({ ...run(), size: 512, rgba: new Uint8ClampedArray(512 * 512 * 4) })).toBe(false);
    expect(isStudioDepthWorkerRunMessage({ ...run(), rgba: new Uint8ClampedArray(10) })).toBe(false);
    expect(isStudioDepthWorkerRunMessage({ ...run(), rgba: new Uint8Array(392 * 392 * 4) })).toBe(false);
    expect(isStudioDepthWorkerRunMessage(null)).toBe(false);
  });

  it("응답은 종류별 필드를 검사하고 결과 깊이 길이는 size²여야 한다", () => {
    const result: StudioDepthWorkerResponse = {
      type: "result", protocol: P, id: 1, size: 392, depth: new Float32Array(392 * 392),
      timings: { downloadMs: 10, sessionMs: 20, inferenceMs: 30 }, threads: 4,
    };
    expect(isStudioDepthWorkerResponse({ type: "ready", protocol: P })).toBe(true);
    expect(isStudioDepthWorkerResponse({ type: "progress", protocol: P, id: 1, stage: "download", loaded: 5, total: 10 })).toBe(true);
    expect(isStudioDepthWorkerResponse({ type: "progress", protocol: P, id: 1, stage: "warmup" })).toBe(false);
    expect(isStudioDepthWorkerResponse(result)).toBe(true);
    expect(isStudioDepthWorkerResponse({ ...result, depth: new Float32Array(10) })).toBe(false);
    expect(isStudioDepthWorkerResponse({ ...result, timings: { downloadMs: -1, sessionMs: 0, inferenceMs: 0 } })).toBe(false);
    expect(isStudioDepthWorkerResponse({ type: "error", protocol: P, id: 1, code: "memory" })).toBe(true);
    expect(isStudioDepthWorkerResponse({ type: "error", protocol: P, id: 1, code: "modelLoad", status: 404 })).toBe(true);
    expect(isStudioDepthWorkerResponse({ type: "error", protocol: P, id: 1, code: "timeout" })).toBe(false);
    expect(isStudioDepthWorkerResponse({ type: "ready", protocol: 0 })).toBe(false);
  });

  it("전달 목록은 버퍼를 통째로 쓰는 뷰만 넘긴다", () => {
    const message = run();
    expect(studioDepthRunTransfers(message)).toEqual([message.rgba.buffer]);
    const shared = new Uint8ClampedArray(392 * 392 * 4 + 8).subarray(8);
    expect(studioDepthRunTransfers({ ...message, rgba: shared })).toEqual([]);
    const depth = new Float32Array(392 * 392);
    const result: StudioDepthWorkerResponse = {
      type: "result", protocol: P, id: 1, size: 392, depth, timings: { downloadMs: 0, sessionMs: 0, inferenceMs: 0 }, threads: 1,
    };
    expect(studioDepthResultTransfers(result)).toEqual([depth.buffer]);
    expect(studioDepthResultTransfers({ type: "ready", protocol: P })).toEqual([]);
  });

  it("오류는 코드와 HTTP 상태를 싣고 구조로 알아본다", () => {
    const error = new StudioDepthError("modelLoad", 503);
    expect([error.name, error.code, error.status, error.message]).toEqual(["StudioDepthError", "modelLoad", 503, "studio-depth:modelLoad"]);
    expect(isStudioDepthError(error)).toBe(true);
    expect(isStudioDepthError(new Error("x"))).toBe(false);
    expect(new StudioDepthError("timeout").status).toBeUndefined();
  });
});
