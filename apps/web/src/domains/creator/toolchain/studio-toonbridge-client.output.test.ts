// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioToonBridgeClient } from "./studio-toonbridge-client";

const SETTINGS = { baseUrl: "http://127.0.0.1:49631", token: "test-double-token-without-real-secret-000000" };
function client() { return new StudioToonBridgeClient(SETTINGS); }
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("ToonBridge 출력 stream의 실제 byte 상한", () => {
  it.each([0, -1, 1.5, Number.NaN, 2 * 1024 * 1024 * 1024 + 1])("잘못된 상한 %s는 요청 전에 거부한다", async (limit) => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(client().downloadOutput("job_fixture", "result", undefined, limit)).rejects.toThrow(); expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Content-Length가 상한을 넘으면 body를 취소하고 Blob을 만들지 않는다", async () => {
    const cancel = vi.fn(); const body = new ReadableStream<Uint8Array>({ cancel });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { headers: { "content-length": "5", "content-type": "video/mp4" } })));
    await expect(client().downloadOutput("job_fixture", "result", undefined, 4)).rejects.toThrow(/용량/); expect(cancel).toHaveBeenCalledOnce();
  });

  it("길이 헤더가 없어도 누적 stream byte가 상한을 넘는 순간 취소한다", async () => {
    const cancel = vi.fn(); const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array([1, 2, 3])); controller.enqueue(new Uint8Array([4, 5])); }, cancel,
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { headers: { "content-type": "video/mp4" } })));
    await expect(client().downloadOutput("job_fixture", "result", undefined, 4)).rejects.toThrow(/용량/); expect(cancel).toHaveBeenCalledOnce();
  });

  it("정확히 상한인 여러 chunk를 합치며 작업·출력 ID를 경로로 인코딩한다", async () => {
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); controller.enqueue(new Uint8Array([3, 4])); controller.close(); } });
    const fetchMock = vi.fn(async () => new Response(body, { headers: { "content-type": "video/mp4" } })); vi.stubGlobal("fetch", fetchMock);
    const result = await client().downloadOutput("job_fixture/next", "result?secret", undefined, 4);
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4])); expect(result.type).toBe("video/mp4");
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:49631/v2/jobs/job_fixture%2Fnext/outputs/result%3Fsecret", expect.objectContaining({ credentials: "omit", redirect: "error", cache: "no-store" }));
  });

  it("취소를 무시하고 도착한 응답도 Blob으로 반환하지 않고 reader를 닫는다", async () => {
    const controller = new AbortController(); const cancel = vi.fn(); const body = new ReadableStream<Uint8Array>({ cancel });
    vi.stubGlobal("fetch", vi.fn(async () => { controller.abort(); return new Response(body); }));
    await expect(client().downloadOutput("job_fixture", "result", controller.signal, 4)).rejects.toMatchObject({ name: "AbortError" }); expect(cancel).toHaveBeenCalledOnce();
  });

  it("HTTP 오류를 정상 결과 파일로 저장하지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "출력 해시 불일치" }), { status: 409, headers: { "content-type": "application/json" } })));
    await expect(client().downloadOutput("job_fixture", "result", undefined, 4)).rejects.toThrow("출력 해시 불일치");
  });
});
