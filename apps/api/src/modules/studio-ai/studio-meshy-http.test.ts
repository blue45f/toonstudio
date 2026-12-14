import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type Studio3dGenerationJobIdentity,
  type Studio3dGenerationRequest,
} from "./studio-3d-generation-provider";
import { createMeshy3dProvider, type Meshy3dFetch } from "./studio-meshy-provider";

const apiKey = "fixture-meshy-response-credential";
const assetUrl = "https://assets.meshy.ai/models/response-test.glb";
const request: Studio3dGenerationRequest = {
  schemaVersion: 1,
  requestId: "response-request",
  mode: "text-to-3d",
  prompt: "original ceramic teapot",
};
const job: Studio3dGenerationJobIdentity = {
  providerId: "meshy-3d",
  requestId: request.requestId,
  taskUuid: "response-task",
  subscriptionKey: "/openapi/v2/text-to-3d",
  jobUuids: ["response-task"],
};

function taskResponse(): Response {
  return Response.json({
    id: job.taskUuid,
    status: "SUCCEEDED",
    output: { model_urls: { glb: assetUrl } },
  });
}

function validGlb(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(28);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.byteLength, true);
  view.setUint32(12, 8, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(new TextEncoder().encode('{"a":1} '), 20);
  return bytes;
}

afterEach(() => { vi.useRealTimers(); });

describe("Meshy 응답 수신 제한", () => {
  it("공식 800자 프롬프트를 보존하고 초과 입력은 생성 전에 거부한다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async () =>
      Response.json({ id: job.taskUuid, status: "PENDING", output: null }, { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await provider.submit({ ...request, prompt: "가".repeat(800) }, new AbortController().signal);
    const body = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)) as { prompt: string };
    expect(body.prompt).toHaveLength(800);
    await expect(provider.submit({ ...request, prompt: "가".repeat(801) }, new AbortController().signal))
      .rejects.toMatchObject({ code: "invalid-request" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["json", "glb"] as const)("%s 헤더를 받은 뒤 본문이 멈춰도 제한 시간에 종료한다", async (kind) => {
    vi.useFakeTimers();
    const cancelled = vi.fn();
    const waiting = new Response(new ReadableStream<Uint8Array>({ cancel: cancelled }));
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async (url) =>
      kind === "glb" && String(url) !== assetUrl ? taskResponse() : waiting,
    );
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher, timeoutMs: 1_000 });
    const signal = new AbortController().signal;
    const pending = kind === "json" ? provider.submit(request, signal) : provider.download(job, signal);
    const rejected = expect(pending).rejects.toMatchObject({ code: "timeout", retryable: true });
    await vi.advanceTimersByTimeAsync(1_000);
    await rejected;
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(kind === "json" ? 1 : 2);
    expect(vi.getTimerCount()).toBe(0);
    expect(waiting.body?.locked).toBe(false);
  });

  it.each(["json", "glb"] as const)("%s 본문 수신 중 사용자 취소를 전달하고 유료 작업을 재제출하지 않는다", async (kind) => {
    const controller = new AbortController();
    const cancelled = vi.fn();
    let bodyStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => { bodyStarted = resolve; });
    const waiting = new Response(new ReadableStream<Uint8Array>({
      pull() { bodyStarted?.(); },
      cancel: cancelled,
    }, { highWaterMark: 0 }));
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async (url) =>
      kind === "glb" && String(url) !== assetUrl ? taskResponse() : waiting,
    );
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    const pending = kind === "json"
      ? provider.submit(request, controller.signal)
      : provider.download(job, controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ code: "cancelled", retryable: false });
    await started;
    controller.abort();
    await rejected;
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(kind === "json" ? 1 : 2);
    expect(waiting.body?.locked).toBe(false);
  });

  it("허용 크기보다 큰 JSON 헤더는 본문을 읽기 전에 중단한다", async () => {
    const pull = vi.fn();
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 }), {
      headers: { "Content-Length": String(4 * 1024 * 1024 + 1) },
    });
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(response);
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request, new AbortController().signal)).rejects.toMatchObject({ code: "invalid-response" });
    expect(pull).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, "1"])("GLB 크기 헤더가 %s여도 수신 중 초과 즉시 끊는다", async (contentLength) => {
    let chunksRead = 0;
    const cancel = vi.fn();
    const binary = new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksRead += 1;
        controller.enqueue(new Uint8Array(16));
      },
      cancel,
    }, { highWaterMark: 0 }), {
      headers: contentLength ? { "Content-Length": contentLength } : {},
    });
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async (url) =>
      String(url) === assetUrl ? binary : taskResponse(),
    );
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher, maxArtifactBytes: 28 });
    await expect(provider.download(job, new AbortController().signal)).rejects.toMatchObject({ code: "invalid-response" });
    expect(chunksRead).toBe(2);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(binary.body?.locked).toBe(false);
  });

  it("경계 크기의 분할 GLB를 그대로 보존하고 인증 정보를 자산 호스트로 보내지 않는다", async () => {
    vi.useFakeTimers();
    const bytes = validGlb();
    const binary = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 5));
        controller.enqueue(new Uint8Array());
        controller.enqueue(bytes.slice(5));
        controller.close();
      },
    }));
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async (url) =>
      String(url) === assetUrl ? binary : taskResponse(),
    );
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher, maxArtifactBytes: bytes.byteLength });
    const artifact = await provider.download(job, new AbortController().signal);
    expect(artifact.bytes).toEqual(bytes);
    expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).has("authorization")).toBe(false);
    expect(binary.body?.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("본문 수신 오류에 포함된 키와 다운로드 URL을 노출하지 않는다", async () => {
    const binary = new Response(new ReadableStream<Uint8Array>({
      pull(controller) { controller.error(new Error(`${apiKey} ${assetUrl}?signature=private`)); },
    }));
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async (url) =>
      String(url) === assetUrl ? binary : taskResponse(),
    );
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.download(job, new AbortController().signal)).rejects.toMatchObject({
      code: "provider-unavailable",
      message: expect.not.stringMatching(/fixture-meshy|signature=|assets\.meshy/),
    });
  });

  it("리다이렉트 본문을 정리하고 유료 POST를 반복하지 않는다", async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }), {
      status: 307,
      headers: { Location: "https://api.meshy.ai/openapi/v2/text-to-3d" },
    });
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(response);
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request, new AbortController().signal)).rejects.toMatchObject({ code: "invalid-response" });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
