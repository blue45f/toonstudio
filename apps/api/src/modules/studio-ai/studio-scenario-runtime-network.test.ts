import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchScenarioRuntime, readScenarioRuntimeJson } from "./studio-scenario-runtime-network";

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.request }));
vi.mock("node:http", () => ({ request: mocks.request }));


function responseFixture(status = 200, headers: Record<string, string> = {}, body: string | Uint8Array = "{}") {
  mocks.request.mockImplementation((_url: URL, _options: unknown, callback: (response: PassThrough & { statusCode: number; headers: Record<string, string> }) => void) => {
    const request = new EventEmitter() as EventEmitter & { end(body: string): void };
    request.end = () => queueMicrotask(() => {
      const response = Object.assign(new PassThrough(), { statusCode: status, headers }); callback(response); response.end(body);
    });
    return request;
  });
}

describe("시나리오 runtime의 실제 전송 정책", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]); responseFixture(); });
  it("한 번 검증한 공개 IP를 TLS 연결에 고정하고 리다이렉트 자동 전송을 만들지 않는다", async () => {
    const response = await fetchScenarioRuntime("https://comfy.example.com/prompt", { method: "POST", body: "{}", headers: { Authorization: "Bearer synthetic-test-token" } });
    expect(await readScenarioRuntimeJson(response)).toEqual({});
    const options = mocks.request.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(options).toMatchObject({ agent: false, servername: "comfy.example.com", rejectUnauthorized: true, maxHeaderSize: 16_384 });
    const lookup = options.lookup as (...args: unknown[]) => void;
    mocks.lookup.mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    const result = await new Promise<unknown[]>((resolve) => lookup("comfy.example.com", { all: true }, (...args: unknown[]) => resolve(args)));
    expect(result).toEqual([null, [{ address: "93.184.216.34", family: 4 }]]);
    expect(mocks.lookup).toHaveBeenCalledTimes(1);
  });
  it.each([{ answers: [{ address: "10.0.0.1", family: 4 }] }, { answers: [{ address: "93.184.216.34", family: 4 }, { address: "127.0.0.1", family: 4 }] }, { answers: [{ address: "::ffff:127.0.0.1", family: 6 }] }])("DNS 응답에 사설 주소가 하나라도 있으면 연결하지 않는다", async ({ answers }) => {
    mocks.lookup.mockResolvedValue(answers);
    await expect(fetchScenarioRuntime("https://fd.example.com/models")).rejects.toThrow("destination-dns-not-public");
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("DNS 대기 중 취소와 늦은 응답은 외부 연결을 시작하지 않는다", async () => {
    let finish: (value: { address: string; family: number }[]) => void = () => { throw new Error("not waiting"); };
    mocks.lookup.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const abort = new AbortController(); const request = fetchScenarioRuntime("https://comfy.example.com/models", { signal: abort.signal });
    abort.abort(); await expect(request).rejects.toMatchObject({ name: "AbortError" });
    finish([{ address: "93.184.216.34", family: 4 }]); await Promise.resolve(); expect(mocks.request).not.toHaveBeenCalled();
  });
  it("redirect와 압축 응답을 거절하고 본문·헤더 상한을 지킨다", async () => {
    responseFixture(302, { location: "https://other.example.com" });
    await expect(fetchScenarioRuntime("https://comfy.example.com/models")).rejects.toThrow("http-rejected");
    responseFixture(200, { "content-encoding": "gzip" });
    await expect(fetchScenarioRuntime("https://comfy.example.com/models")).rejects.toThrow("encoding-rejected");
    responseFixture(200, { "content-length": "2097153" });
    await expect(fetchScenarioRuntime("https://comfy.example.com/models")).rejects.toThrow("response-too-large");
    responseFixture(200, {}, new Uint8Array(2_097_153));
    await expect(fetchScenarioRuntime("https://comfy.example.com/models")).rejects.toThrow("response-too-large");
  });
});
