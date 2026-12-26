import { afterEach, describe, expect, it, vi } from "vitest";

import { DesktopLoopbackBridgeTransport, probeDesktopLoopbackBridge } from "./desktop-loopback-bridge-transport";

afterEach(() => { vi.useRealTimers(); });

function delayedBodyFetch() {
  let finishBody: (() => void) | undefined;
  let requestSignal: AbortSignal | null | undefined;
  const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
    requestSignal = init?.signal;
    let closed = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        finishBody = () => {
          if (closed) return;
          closed = true;
          controller.close();
        };
        requestSignal?.addEventListener("abort", () => {
          if (closed) return;
          closed = true;
          controller.error(new DOMException("Response body cancelled", "AbortError"));
        }, { once: true });
      },
    });
    return new Response(body);
  });
  return { fetchImpl, finish: () => finishBody?.(), signal: () => requestSignal };
}

describe("데스크톱 루프백 전체 응답 시간 제한", () => {
  it.each(["health", "frame", "probe"] as const)("%s: HTTP 헤더 이후 본문 지연도 기한 내 취소·종료한다", async (method) => {
    vi.useFakeTimers();
    const delayed = delayedBodyFetch();
    const transport = new DesktopLoopbackBridgeTransport({ fetchImpl: delayed.fetchImpl });
    const result = method === "health" ? transport.fetchHealth(25)
      : method === "frame" ? transport.sendFrame(new Uint8Array([1, 2]), 25)
      : transport.fetchHardwareProbe(25);
    const outcome = vi.fn();
    const settled = result.then(
      value => outcome({ value }),
      error => outcome({ error }),
    );
    try {
      await vi.advanceTimersByTimeAsync(25);
      expect(delayed.signal()?.aborted).toBe(true);
      expect(outcome).toHaveBeenCalledOnce();
      expect(outcome).toHaveBeenCalledWith(method === "probe"
        ? { value: null }
        : { error: expect.objectContaining({ name: "LoopbackBridgeTransportError", code: "timeout" }) });
    } finally {
      delayed.finish();
      await settled;
    }
  });

  it("헤더 대기와 본문 대기가 하나의 기한을 공유하고 새 요청은 정상 복구된다", async () => {
    vi.useFakeTimers();
    const delayed = delayedBodyFetch();
    const fetchImpl = vi.fn<typeof fetch>()
      .mockImplementationOnce(async (input, init) => {
        await new Promise<void>(resolve => setTimeout(resolve, 15));
        return delayed.fetchImpl(input, init);
      })
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "ok" })));
    const transport = new DesktopLoopbackBridgeTransport({ fetchImpl });
    const outcome = vi.fn();
    const settled = transport.fetchHealth(25).then(value => outcome({ value }), error => outcome({ error }));
    try {
      await vi.advanceTimersByTimeAsync(24);
      expect(outcome).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(outcome).toHaveBeenCalledWith({ error: expect.objectContaining({ code: "timeout" }) });
      expect(delayed.signal()?.aborted).toBe(true);
      await expect(transport.fetchHealth(25)).resolves.toMatchObject({ status: "ok" });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      delayed.finish();
      await settled;
    }
  });

  it("건강 응답 완료 뒤 진단 본문만 늦어져도 엔진 연결 확인은 끝난다", async () => {
    vi.useFakeTimers();
    const delayed = delayedBodyFetch();
    const health = new Response(JSON.stringify({ status: "ok", vendor: "apple" }));
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(health).mockImplementation(delayed.fetchImpl);
    const outcome = vi.fn();
    const settled = probeDesktopLoopbackBridge({ fetchImpl, timeoutMs: 50 }).then(outcome);
    try {
      await vi.advanceTimersByTimeAsync(50);
      expect(outcome).toHaveBeenCalledOnce();
      expect(outcome).toHaveBeenCalledWith(expect.objectContaining({ connected: true, probe: null }));
      expect(delayed.signal()?.aborted).toBe(true);
    } finally {
      delayed.finish();
      await settled;
    }
  });

  it("정상 JSON·바이너리를 보존하고 잘못된 JSON은 시간 초과와 구분한다", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "ok", vendor: "apple" })))
      .mockResolvedValueOnce(new Response(new Uint8Array([17, 29])))
      .mockResolvedValueOnce(new Response("not-json"));
    const transport = new DesktopLoopbackBridgeTransport({ fetchImpl });
    await expect(transport.fetchHealth()).resolves.toMatchObject({ status: "ok", vendor: "apple" });
    await expect(transport.sendFrame(new Uint8Array([1]))).resolves.toEqual(new Uint8Array([17, 29]));
    await expect(transport.fetchHealth()).rejects.toMatchObject({ code: "invalid-response" });
  });
});
