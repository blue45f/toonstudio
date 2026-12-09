import { expect, type Page, type TestInfo } from "@playwright/test";

import { installGuestOfflineEnvironment } from "./studio-editor-a11y";

export type DrawingRecord = Record<string, unknown>;
export interface DrawingRequest { readonly body: DrawingRecord; readonly operationId: string | undefined }
export function drawingRecord(value: unknown): DrawingRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("정본 객체 형식이 아닙니다.");
  return Object.fromEntries(Object.entries(value));
}

const MODEL = "fixture-drawing-response-model";
const fixtures = new WeakMap<Page, Awaited<ReturnType<typeof installDrawingNetwork>>>();

/** 인증과 공급자 응답만 fixture다. 문서·렌더·저장·history는 실제 제품을 사용한다. */
export async function installDrawingNetwork(page: Page) {
  await installGuestOfflineEnvironment(page, { dismissStartDock: true });
  await page.addLocatorHandler(page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }), async () => {
    await page.getByRole("button", { name: "나중에 설정", exact: true }).click({ timeout: 10_000 });
  });
  const requests: DrawingRequest[] = [], pageErrors: string[] = [], externalCalls: string[] = [], unexpectedAi: string[] = [], routeErrors: string[] = [];
  const consoleErrors: { text: string; url: string }[] = [], failedRequests: { url: string; error: string | null }[] = [];
  const offlineResponses = new Set<string>(), cancelled = new Set<string>(), settled = new Set<number>();
  const pending: Array<() => void> = [];
  let output = "", remaining = 19, holding = false;
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
  page.on("requestfailed", request => failedRequests.push({ url: request.url(), error: request.failure()?.errorText ?? null }));
  page.on("response", response => {
    if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) offlineResponses.add(response.url());
  });
  await page.route("**/api/**", async route => {
    const request = route.request(), pathname = new URL(request.url()).pathname;
    if (pathname.endsWith("/auth/session")) {
      await route.fulfill({ json: { authenticated: true, user: { id: "123e4567-e89b-42d3-a456-000000000061", name: "선화 그림자 검증 작가", email: "drawing@example.test", image: null, role: "creator" } } });
    } else if (pathname.endsWith("/studio-ai/status")) {
      await route.fulfill({ json: { configured: false, provider: "none", model: "", providers: [], capabilities: [], requiresAuth: true,
        images: { configured: true, model: "fixture-default", width: 1024, height: 1024, userDailyLimit: 20,
          references: { configured: true, model: "fixture-reference-alias", maxReferences: 1, maxEdge: 512 } } } });
    } else if (pathname.endsWith("/studio-ai/images") && request.method() === "POST") {
      const index = requests.length, operationId = request.headers()["idempotency-key"];
      requests.push({ body: drawingRecord(request.postDataJSON()), operationId });
      const capturedOutput = output, capturedRemaining = remaining;
      if (holding) await new Promise<void>(resolve => pending.push(resolve));
      try {
        if (!capturedOutput.startsWith("data:image/png;base64,")) throw new Error("생성 PNG fixture가 준비되지 않았습니다.");
        await route.fulfill({ json: { provider: "cloudflare", model: MODEL,
          image: { contentType: "image/png", base64: capturedOutput.slice("data:image/png;base64,".length), width: 256, height: 256 },
          quota: { userRemaining: capturedRemaining, userDailyLimit: 20 } } });
      } catch (cause) {
        const expectedAbort = operationId !== undefined && cancelled.has(operationId)
          && /Target closed|Target page|Request.*(intercept|handled)|Invalid InterceptionId|Route is already handled/iu.test(String(cause));
        if (!expectedAbort) routeErrors.push(String(cause));
      } finally { settled.add(index); }
    } else if (request.method() === "POST" && /\/(?:ai|studio-ai)(?:\/|$)|generate|colorize|relight|train/iu.test(pathname)) {
      unexpectedAi.push(pathname);
      await route.fulfill({ status: 503, json: { error: "Unexpected AI endpoint blocked by fixture" } });
    } else await route.fallback();
  });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === "POST" && !url.pathname.startsWith("/api/")
      && /generate|images|chat\/completions|responses|infer|train|\/(?:ai|inference)(?:\/|$)/iu.test(url.pathname)) {
      externalCalls.push(url.origin + url.pathname);
      await route.abort();
    } else await route.fallback();
  });
  const result = {
    requests, model: MODEL, pageErrors, externalCalls, unexpectedAi, routeErrors, consoleErrors, offlineResponses, failedRequests,
    get settledCount() { return settled.size; },
    setOutput(src: string, userRemaining = 19) { output = src; remaining = userRemaining; },
    hold() { holding = true; },
    allowCancelledLast() {
      const request = requests.at(-1);
      if (!request?.operationId) throw new Error("취소할 실제 요청 식별자가 없습니다.");
      cancelled.add(request.operationId);
    },
    release() { holding = false; for (const resolve of pending.splice(0)) resolve(); },
  };
  fixtures.set(page, result);
  return result;
}

export async function assertDrawingNetwork(page: Page, info: TestInfo): Promise<void> {
  const fixture = fixtures.get(page);
  if (!fixture) return;
  fixture.release();
  const unexpectedConsole = fixture.consoleErrors.filter(error => !(fixture.offlineResponses.has(error.url)
    && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
  await info.attach("drawing-network-evidence", { body: JSON.stringify({
    pageErrors: fixture.pageErrors, unexpectedConsole, externalCalls: fixture.externalCalls,
    unexpectedAi: fixture.unexpectedAi, routeErrors: fixture.routeErrors, failedRequests: fixture.failedRequests,
    requestCount: fixture.requests.length, settledCount: fixture.settledCount,
  }), contentType: "application/json" });
  expect(fixture.pageErrors).toEqual([]); expect(unexpectedConsole).toEqual([]);
  expect(fixture.externalCalls).toEqual([]); expect(fixture.unexpectedAi).toEqual([]); expect(fixture.routeErrors).toEqual([]);
}

/** 자체 제작 PNG의 입력 alpha와 공급자 fixture alpha를 서로 독립적으로 둔다. */
export async function createDrawingImages(page: Page) {
  return page.evaluate(() => {
    const png = (paint: (context: CanvasRenderingContext2D) => void, size = 240, height = 160) => {
      const canvas = document.createElement("canvas"); canvas.width = size; canvas.height = height;
      const context = canvas.getContext("2d"); if (!context) throw new Error("PNG fixture 표면 없음");
      paint(context);
      return canvas.toDataURL("image/png");
    };
    return {
      red: png(context => { context.fillStyle = "#f02020"; context.fillRect(0, 0, 60, 160); }),
      green: png(context => { context.fillStyle = "#20cc50"; context.globalAlpha = 0.5; context.fillRect(0, 0, 240, 160); }),
      blue: png(context => { context.fillStyle = "#254de4"; context.fillRect(0, 0, 240, 160); }),
      generated: png(context => {
        context.fillStyle = "#ffffff"; context.fillRect(0, 0, 256, 256);
        context.clearRect(32, 32, 192, 192); context.fillStyle = "#000000"; context.globalAlpha = 0.5;
        context.fillRect(32, 32, 192, 192);
      }, 256, 256),
      empty: png(context => { context.fillStyle = "#ffffff"; context.fillRect(0, 0, 256, 256); }, 256, 256),
    };
  });
}
