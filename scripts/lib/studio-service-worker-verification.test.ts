import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { prepareStudioOfflineResources } from "../../apps/web/src/app/service-worker/studio-service-worker-offline";

import {
  isCompleteStudioOfflinePreparation,
  requestStudioServiceWorkerMessage,
  studioServiceWorkerAssetContentType,
  waitForStudioServiceWorkerWarmUp,
  type StudioServiceWorkerMessageResult,
} from "./studio-service-worker-verification.mjs";

const FONT = "/fonts/pretendard/v1.3.9/PretendardVariable.subset.81.woff2";
const NativeMessageChannel = globalThis.MessageChannel;
const portClosures: MockInstance<() => void>[] = [];
const workerPorts: MessagePort[] = [];

beforeEach(() => {
  vi.stubGlobal("MessageChannel", class extends NativeMessageChannel {
    constructor() {
      super();
      portClosures.push(vi.spyOn(this.port1, "close"), vi.spyOn(this.port2, "close"));
    }
  });
  vi.stubGlobal("navigator", { serviceWorker: { controller: null } });
});

afterEach(() => {
  for (const port of workerPorts.splice(0)) port.close();
  portClosures.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function installWorker(reply: (message: unknown, port: MessagePort) => void) {
  const postMessage = vi.fn((message: unknown, ports: MessagePort[]) => {
    const port = ports[0];
    if (!port) throw new Error("응답 포트가 필요합니다.");
    // 브라우저처럼 소유권을 옮겨 송신 측 정리가 수신 측 포트를 닫지 않게 한다.
    const transferred = structuredClone(port, { transfer: [port] });
    workerPorts.push(transferred);
    reply(message, transferred);
  });
  vi.stubGlobal("navigator", { serviceWorker: { controller: { postMessage } } });
  return postMessage;
}

function inspection(warmUpStarted: boolean, data: number): StudioServiceWorkerMessageResult {
  return { status: "reply", elapsedMs: 1, payload: { buildId: "test-build", warmUpStarted, entries: { data, immutable: 5 } } };
}

describe("서비스 워커 검사 서버의 글꼴 MIME", () => {
  async function prepareFont(mime: string) {
    const cache = new Map<string, Response>();
    return prepareStudioOfflineResources({
      origin: "https://studio.test", buildId: "font-check", urls: [], shellUrls: [], criticalUrls: [], warmUrls: [], drawingUrls: [FONT],
      read: async (url) => cache.get(url)?.clone(),
      write: async (url, response) => { cache.set(url, response.clone()); },
      fetcher: async () => new Response("font fixture", { headers: { "content-type": mime } }),
    });
  }

  it("검사 서버의 실제 MIME으로 필수 WOFF2를 오프라인 팩에 준비한다", async () => {
    const result = await prepareFont(studioServiceWorkerAssetContentType(FONT));
    expect(result).toMatchObject({ checked: 1, cached: 1, complete: true, missing: [] });
  });

  it("종전 application/octet-stream 응답은 계속 실패하며 누락 글꼴을 보고한다", async () => {
    const result = await prepareFont("application/octet-stream");
    expect(result).toMatchObject({ checked: 1, cached: 0, complete: false, missing: [FONT] });
  });
});

describe("서비스 워커 준비 응답과 포트 수명", () => {
  const message = { type: "toonstudio-sw:prepare-offline", urls: [] };

  it("실제 tsx 변환 후 page.evaluate처럼 직렬화해도 외부 도우미 없이 실행된다", () => {
    const helper = new URL("./studio-service-worker-verification.mts", import.meta.url).href;
    const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
      import { runInNewContext } from "node:vm";
      import { requestStudioServiceWorkerMessage } from ${JSON.stringify(helper)};
      const isolated = runInNewContext("(" + requestStudioServiceWorkerMessage.toString() + ")", {
        Date, Promise, MessageChannel, setTimeout, clearTimeout,
        navigator: { serviceWorker: { controller: { postMessage(message, ports) {
          const reply = structuredClone(ports[0], { transfer: [ports[0]] });
          reply.postMessage({ complete: true });
          reply.close();
        } } } },
      });
      const result = await isolated({ message: { type: "toonstudio-sw:inspect" }, timeoutMs: 1000 });
      if (result.status !== "reply" || result.payload.complete !== true) throw new Error("응답 직렬화 실패");
      console.log("serialized callback: PASS");
    `], { cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8", timeout: 15_000 });
    expect(output.trim()).toBe("serialized callback: PASS");
  });

  it.each([true, false])("실제 MessageChannel 응답의 완료·누락·바이트 정보를 그대로 보존한다 · %s", async (complete) => {
    const payload = { schema: 1, buildId: "test-build", checked: 4, cached: complete ? 4 : 3,
      downloadedBytes: 4096, missing: complete ? [] : [FONT], complete };
    const post = installWorker((_message, port) => port.postMessage(payload));
    const result = await requestStudioServiceWorkerMessage({ message, timeoutMs: 1_000 });
    expect(result).toMatchObject({ status: "reply", payload });
    expect(post.mock.calls[0]?.[0]).toEqual(message);
    expect(isCompleteStudioOfflinePreparation(result)).toBe(complete);
    expect(portClosures).toHaveLength(2);
    for (const close of portClosures) expect(close).toHaveBeenCalledTimes(1);
  });

  it("워커 오류 응답을 timeout이나 누락 없는 완료로 바꾸지 않는다", async () => {
    const payload = { ok: false, error: "offline-preparation-failed" };
    installWorker((_message, port) => port.postMessage(payload));
    const result = await requestStudioServiceWorkerMessage({ message, timeoutMs: 1_000 });
    expect(result).toMatchObject({ status: "reply", payload });
    expect(isCompleteStudioOfflinePreparation(result)).toBe(false);
  });

  it("응답 제한 시간이 지나면 포트를 닫고 timeout을 명시한다", async () => {
    vi.useFakeTimers();
    installWorker(() => undefined);
    const pending = requestStudioServiceWorkerMessage({ message, timeoutMs: 45 });
    await vi.advanceTimersByTimeAsync(45);
    const result = await pending;
    expect(result).toEqual({ status: "timeout", elapsedMs: 45 });
    expect(isCompleteStudioOfflinePreparation(result)).toBe(false);
    for (const close of portClosures) expect(close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("제어하는 워커가 없으면 포트를 만들지 않고 원인을 보고한다", async () => {
    const result = await requestStudioServiceWorkerMessage({ message, timeoutMs: 45 });
    expect(result.status).toBe("no-controller");
    expect(portClosures).toHaveLength(0);
    expect(isCompleteStudioOfflinePreparation(result)).toBe(false);
  });

  it("메시지 전송 예외도 포트를 정리하고 오류 원문을 보존한다", async () => {
    installWorker(() => { throw new Error("전송 실패"); });
    const result = await requestStudioServiceWorkerMessage({ message, timeoutMs: 1_000 });
    expect(result).toMatchObject({ status: "error", error: "Error: 전송 실패" });
    for (const close of portClosures) expect(close).toHaveBeenCalledTimes(1);
  });

  it.each([
    { schema: 1, buildId: "test-build", checked: 4, cached: 3, downloadedBytes: 10, missing: [], complete: true },
    { schema: 1, buildId: "test-build", checked: 4, cached: 4, downloadedBytes: 10, missing: [FONT], complete: true },
    { complete: true },
  ])("complete 필드만 참인 잘못된 응답을 성공으로 인정하지 않는다", (payload) => {
    expect(isCompleteStudioOfflinePreparation({ status: "reply", elapsedMs: 1, payload })).toBe(false);
  });
});

describe("서비스 워커 예열 완료 대기", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("load 직후의 46개 표본을 통과시키지 않고 완료된 후 통과한다", async () => {
    const inspect = vi.fn()
      .mockResolvedValueOnce(inspection(false, 46))
      .mockResolvedValueOnce(inspection(false, 53))
      .mockResolvedValue(inspection(true, 54));
    const pending = waitForStudioServiceWorkerWarmUp(inspect, { timeoutMs: 1_000, intervalMs: 100 });
    await vi.advanceTimersByTimeAsync(200);
    expect(await pending).toMatchObject({ status: "ready", elapsedMs: 200, attempts: 3,
      state: { warmUpStarted: true, entries: { data: 54 } } });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([[false, 46], [true, 0]] as const)("미완료·비어 있는 예열은 제한 시간이 지나면 실패한다 · %s/%s", async (started, data) => {
    const inspect = vi.fn(async () => inspection(started, data));
    const pending = waitForStudioServiceWorkerWarmUp(inspect, { timeoutMs: 250, intervalMs: 100 });
    await vi.advanceTimersByTimeAsync(250);
    expect(await pending).toMatchObject({ status: "timeout", elapsedMs: 250, attempts: 3,
      state: { warmUpStarted: started, entries: { data } } });
    expect(inspect).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("브라우저 상태 조회가 멈춰도 전체 제한 시간 안에 실패한다", async () => {
    const pending = waitForStudioServiceWorkerWarmUp(() => new Promise(() => undefined), { timeoutMs: 250 });
    await vi.advanceTimersByTimeAsync(250);
    expect(await pending).toMatchObject({ status: "timeout", elapsedMs: 250, attempts: 1, request: { status: "timeout" } });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("상태 조회 예외를 예열 진행 중으로 숨기거나 재시도하지 않는다", async () => {
    const inspect = vi.fn(async () => { throw new Error("브라우저 연결 종료"); });
    const result = await waitForStudioServiceWorkerWarmUp(inspect, { timeoutMs: 250 });
    expect(result).toMatchObject({ status: "error", attempts: 1, request: { status: "error", error: "Error: 브라우저 연결 종료" } });
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("형식이 다른 워커 응답을 완료로 인정하지 않는다", async () => {
    const result = await waitForStudioServiceWorkerWarmUp(async () => ({ status: "reply", elapsedMs: 1, payload: { complete: true } }));
    expect(result.status).toBe("error");
    expect(result.request?.payload).toEqual({ complete: true });
    expect(vi.getTimerCount()).toBe(0);
  });
});
