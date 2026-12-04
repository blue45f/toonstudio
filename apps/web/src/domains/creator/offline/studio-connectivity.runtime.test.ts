// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requests = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/platform/api", () => ({
  api: { get: requests.get },
}));

const availableCapabilities = {
  publicCatalog: "available",
  authSession: "available",
  communityRead: "available",
  communityWrite: "available",
  marketplaceRead: "available",
  studioLocalEditing: "available",
  studioProjectRead: "available",
  studioCloudSave: "available",
  realtimeCollaboration: "available",
  publishing: "available",
  serverAi: "available",
} as const;

function reportPayload(
  studioAvailable: boolean,
  checkedAt = new Date().toISOString(),
) {
  return {
    status: studioAvailable ? "available" : "degraded",
    incidentId: studioAvailable ? null : "inc_studio",
    retryAfterSeconds: studioAvailable ? null : 30,
    checkedAt,
    capabilities: studioAvailable
      ? availableCapabilities
      : {
          ...availableCapabilities,
          studioProjectRead: "unavailable",
          studioCloudSave: "unavailable",
        },
  };
}

const cleanups: Array<() => void> = [];

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  vi.useFakeTimers();
  requests.get.mockReset();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});

afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Studio 연결 상태 런타임 — 전역 service-capability-state 단일 폴링 통합", () => {
  it("앱 전역 런타임과 Studio 런타임을 함께 켜도 /health/capabilities 폴링은 1회만 수행한다", async () => {
    requests.get.mockResolvedValueOnce(reportPayload(true));
    const cap = await import("@/platform/service-capability-state");
    const runtime = await import("./studio-connectivity");

    cleanups.push(cap.startServiceCapabilityRuntime());
    cleanups.push(runtime.startStudioConnectivityRuntime());
    await flush();

    expect(requests.get).toHaveBeenCalledTimes(1);
    expect(requests.get).toHaveBeenCalledWith(
      "/health/capabilities",
      expect.objectContaining({ retry: 0 }),
    );
    expect(runtime.getStudioConnectivitySnapshot()).toMatchObject({
      mode: "online",
      serverAvailable: true,
      checking: false,
    });
  });

  it("마지막 화면이 닫힌 뒤 늦게 도착한 응답은 상태를 덮지 않는다", async () => {
    const pending = deferred<unknown>();
    requests.get.mockReturnValueOnce(pending.promise);
    const runtime = await import("./studio-connectivity");

    const stop = runtime.startStudioConnectivityRuntime();
    await flush();
    stop();
    const before = runtime.getStudioConnectivitySnapshot();

    pending.resolve(reportPayload(false));
    await flush();
    expect(runtime.getStudioConnectivitySnapshot()).toBe(before);
  });

  it.each([true, false])("실제 저장·요청 결과를 이미 진행 중이던 상태 검사가 덮어쓰지 않는다: %s", async (succeeded) => {
    const pending = deferred<unknown>();
    requests.get.mockReturnValueOnce(pending.promise);
    const runtime = await import("./studio-connectivity");

    cleanups.push(runtime.startStudioConnectivityRuntime());
    await flush();

    if (succeeded) runtime.reportStudioServerRequestSuccess();
    else runtime.reportStudioServerRequestFailure(new TypeError("Failed to fetch"));
    expect(runtime.getStudioConnectivitySnapshot().serverAvailable).toBe(succeeded);

    pending.resolve(reportPayload(!succeeded));
    await flush();
    expect(runtime.getStudioConnectivitySnapshot().serverAvailable).toBe(succeeded);

    // 명시적 재확인("연결 다시 확인")으로 새 프로브를 시작하면 다시 서버 상태를 반영한다.
    requests.get.mockResolvedValueOnce(reportPayload(!succeeded));
    runtime.requestStudioConnectivityRecheck();
    await flush();
    expect(runtime.getStudioConnectivitySnapshot().serverAvailable).toBe(!succeeded);
  });

  it("프로브 실패 시 serverAvailable=false, checking=false로 전환한다", async () => {
    requests.get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const runtime = await import("./studio-connectivity");

    cleanups.push(runtime.startStudioConnectivityRuntime());
    await flush();

    expect(runtime.getStudioConnectivitySnapshot()).toMatchObject({
      mode: "server-unavailable",
      serverAvailable: false,
      checking: false,
    });
  });
});
