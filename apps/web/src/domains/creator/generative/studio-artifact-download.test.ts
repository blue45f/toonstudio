import { afterEach, describe, expect, it, vi } from "vitest";
import { readStudioArtifactBytes, withStudioArtifactDeadline } from "./studio-artifact-download";

afterEach(() => vi.useRealTimers());

describe("원본 다운로드 본문 시간·취소 경계", () => {
  it("헤더 뒤 본문이 멈춰도 시간 제한에서 reader를 깨우고 취소한다", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const caller = new AbortController();
    const result = withStudioArtifactDeadline(caller.signal, 100,
      signal => readStudioArtifactBytes(body, signal, 1024, "too large")).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(100);
    await expect(result).resolves.toMatchObject({ name: "TimeoutError" });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
  });

  it("본문을 읽는 중 호출자가 취소하면 원본을 닫고 타이머를 해제한다", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const caller = new AbortController();
    const result = withStudioArtifactDeadline(caller.signal, 100,
      signal => readStudioArtifactBytes(body, signal, 1024, "too large")).catch((error: unknown) => error);
    caller.abort();
    await expect(result).resolves.toMatchObject({ name: "AbortError" });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("정상 바이트는 보존하고 실제 한도를 넘은 본문은 저장하지 않는다", async () => {
    const signal = new AbortController().signal;
    const good = new Response(new Uint8Array([1, 2, 3]));
    const result = await readStudioArtifactBytes(good.body!, signal, 3, "too large");
    expect(result.size).toBe(3);
    expect(result.chunks.flatMap(chunk => [...chunk])).toEqual([1, 2, 3]);
    const large = new Response(new Uint8Array([1, 2, 3, 4]));
    await expect(readStudioArtifactBytes(large.body!, signal, 3, "too large")).rejects.toThrow("too large");
  });
});
