import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { buffer } from "node:stream/consumers";

import { expect, test, type Locator, type Page, type Request, type TestInfo } from "@playwright/test";

import { STUDIO_BETA_NOTICE_REVISION, STUDIO_BETA_NOTICE_STORAGE_KEY } from "../apps/web/src/domains/creator/workspace/beta-notice-storage";
import { studioOfflinePreviewCapabilities } from "../scripts/lib/studio-offline-preview-fixture.mjs";
import { openStudioLayerNavigator, selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";
import { readDurableStudioAutosaveDocument } from "../scripts/lib/studio-verify-durable-autosave.mts";

import { activateDrawingControl, closeDrawingInspector, drawingBackup, drawingHistory, importDrawingImage, type DrawingBackup } from "./helpers/studio-ai-drawing-layer-ui";

type Point = { x: number; y: number };
type SqliteModule = typeof import("../apps/web/src/domains/creator/storage/autosave-sqlite-store");
type OpfsModule = typeof import("../apps/web/src/domains/creator/storage/autosave-opfs-session");
type ScopeModule = typeof import("../apps/web/src/domains/creator/project/document-persistence-scope");
type RouteModule = typeof import("../apps/web/src/domains/creator/project/workspace-route");
type LocalDocumentModule = typeof import("../apps/web/src/domains/creator/studio-local-document-source");
type AutosaveModule = typeof import("../apps/web/src/domains/creator/studio-autosave");
type AuthModule = typeof import("../apps/web/src/domains/creator/ai/studio-comic-auth-scope");
type TraceRun = import("../apps/web/src/domains/creator/workspace/image-trace-worker-protocol").StudioImageTraceWorkerRunMessage;
type TraceResponse = import("../apps/web/src/domains/creator/workspace/image-trace-worker-protocol").StudioImageTraceWorkerResponseMessage;
interface TraceWorkerReceipt {
  id: number;
  runs: { version: number; width: number; height: number; pixelBytes: number; transferCount: number; inputTransferred: boolean; inputDetached: boolean; posted: boolean }[];
  responses: { type: string; version: number; width?: number; height?: number; layers?: number }[];
  failures: string[];
}
type ObservedWindow = Window & { __studioLineartWorkerEvidence?: TraceWorkerReceipt[] };
const OWNER = "123e4567-e89b-42d3-a456-000000000061";
const MODULES = {
  sqlite: "/src/domains/creator/storage/autosave-sqlite-store.ts",
  opfs: "/src/domains/creator/storage/autosave-opfs-session.ts",
  autosave: "/src/domains/creator/studio-autosave.ts",
  scope: "/src/domains/creator/project/document-persistence-scope.ts",
  route: "/src/domains/creator/project/workspace-route.ts",
  localDocument: "/src/domains/creator/studio-local-document-source.ts",
  auth: "/src/domains/creator/ai/studio-comic-auth-scope.ts",
};
const LOCAL_DATABASE_WORKER_SOURCE = "/src/domains/creator/workspace/local-database.worker.ts";
const HOST = '[data-studio-creative-lineart-handoff="true"]';
const OFFLINE_POST_PATHS = ["/api/me/merge", "/api/creator/studio-live/auth-ticket"];
const OFFLINE_LIBRARY_PATH = "/api/studio-project-library";
const I18N_RECOVERY_PATHS = ["/i18n/studio/mainMenu/ko.json", "/i18n/studio/canvas/ko.json"];
const API_FIXTURES = ["GET /api/auth/session", "GET /api/health/capabilities", "GET /api/studio-ai/status",
  "GET /api/creator/role-workspaces/{global,current-project} → empty UI preferences",
  "GET " + OFFLINE_LIBRARY_PATH + " → 503 Service Unavailable",
  ...OFFLINE_POST_PATHS.map((path) => "POST " + path + " → 503 Service Unavailable")];
const FIXTURE_RECEIPT_HEADER = "x-toonstudio-lineart-fixture";
const OFFLINE_CONSOLE_ERROR = "Failed to load resource: the server responded with a status of 503 (Service Unavailable)";
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") return "{" + Object.entries(value).filter(([, item]) => item !== undefined).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
  return JSON.stringify(value) ?? "null";
}
function geometryHash(elements: readonly unknown[]): string { return digest(canonical(elements)); }
function sourceReceipt(specFile: string) {
  const cwd = dirname(specFile);
  const revision = (ref: string) => execFileSync("git", ["rev-parse", "--verify", ref], { cwd, encoding: "utf8" }).trim();
  return { sourceHead: revision("HEAD"), sourceTree: revision("HEAD^{tree}"), specSha256: digest(readFileSync(specFile)) };
}

/** 원래 Worker와 전송 인수를 유지하며 동일 인스턴스의 run/success 및 실제 buffer detach를 관찰한다. */
async function observeNativeTraceWorker(page: Page) {
  await page.addInitScript(() => {
    const receipts: TraceWorkerReceipt[] = [];
    (window as ObservedWindow).__studioLineartWorkerEvidence = receipts;
    const NativeWorker = window.Worker;
    const observed = new WeakMap<Worker, TraceWorkerReceipt>();
    NativeWorker.prototype.postMessage = new Proxy(NativeWorker.prototype.postMessage, {
      apply(target, receiver, args) {
        const message = args[0] as Partial<TraceRun> | null;
        if (!(receiver instanceof NativeWorker) || message?.type !== "studio-image-trace/run" || !message.request) return Reflect.apply(target, receiver, args);
        let receipt = observed.get(receiver);
        if (!receipt) {
          receipt = { id: receipts.length + 1, runs: [], responses: [], failures: [] };
          receipts.push(receipt); observed.set(receiver, receipt);
          const instance = receipt;
          receiver.addEventListener("message", (event: MessageEvent<TraceResponse>) => {
            const response = event.data;
            instance.responses.push(response.type === "studio-image-trace/success"
              ? { type: response.type, version: response.version, width: response.grid.width, height: response.grid.height, layers: response.layers.length }
              : { type: response.type, version: response.version });
            if (response.type === "studio-image-trace/failure") instance.failures.push("protocol-failure");
          });
          receiver.addEventListener("error", () => instance.failures.push("worker-error"));
          receiver.addEventListener("messageerror", () => instance.failures.push("message-error"));
        }
        const input = message.request.data.buffer;
        const options: unknown = args[1];
        const transfers: unknown[] = Array.isArray(options) ? options
          : options !== null && typeof options === "object" && "transfer" in options && Array.isArray(options.transfer) ? options.transfer : [];
        const run = { version: message.version ?? -1, width: message.request.width, height: message.request.height,
          pixelBytes: message.request.data.byteLength, transferCount: transfers.length, inputTransferred: transfers.includes(input), inputDetached: false, posted: false };
        receipt.runs.push(run);
        // 원래 인수를 그대로 전달한다. 관찰자는 픽셀을 복제하거나 전송·실행을 반복하지 않는다.
        const result: unknown = Reflect.apply(target, receiver, args);
        run.posted = true; run.inputDetached = input.byteLength === 0;
        return result;
      },
    });
  });
}

function i18nBodyReceipt(bytes: Buffer) {
  const source = bytes.toString("utf8");
  if (source.length === 0 || source.length > 512_000 || !Buffer.from(source, "utf8").equals(bytes)) throw new Error("번역 파일의 UTF-8 본문 크기 또는 인코딩이 잘못되었습니다.");
  const parsed: unknown = JSON.parse(source);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("번역 응답이 JSON 사전이 아닙니다.");
  const entries = Object.entries(parsed);
  if (entries.length === 0 || entries.length > 2_000 || entries.some(([key, value]) => !key.startsWith("studio.")
    || typeof value !== "string" || value.length === 0 || value.length > 4_000)) throw new Error("번역 사전의 실제 항목을 확인하지 못했습니다.");
  return { sha256: digest(bytes), bytes: bytes.length, entries: entries.length };
}

/** 합성 인증·읽기 상태와 보조 API의 명시적 503만 고정한다. DB·원고·성공 ticket·AI 결과는 주입하지 않는다. */
async function installBoundary(page: Page, origin: string, specFile: string) {
  type RequestReceipt = { requestId: number; method: string; url: string; path: string; documentEpoch: number; startedOrder: number; finishedOrder?: number };
  type FixturePlan = { requestId: number; method: string; url: string; path: string; status: number; phase: string; fulfilled: boolean; fulfillError?: string };
  const requests = new WeakMap<Request, RequestReceipt>(), fixturePlans = new WeakMap<Request, FixturePlan>();
  const planned: FixturePlan[] = [];
  const observed: { requestId: number; method: string; url: string; path: string; status: number; expectedStatus: number; fixtureMatched: boolean;
    documentEpoch: number; startedOrder: number; responseOrder: number }[] = [];
  const unexpected: { method: string; origin: string; path: string }[] = [];
  const pageErrors: string[] = [], consoleErrors: string[] = [];
  const consoleErrorDetails: { consoleId: number; text: string; url: string }[] = [];
  const failedResponses: { requestId: number; method: string; url: string; path: string; status: number; expectedOffline503: boolean }[] = [];
  const failedRequests: { requestId: number; method: string; url: string; path: string; error: string | null; phase: string; documentEpoch: number; startedOrder: number; failedOrder: number;
    expectedNavigationAbort: boolean; plannedOffline503: boolean; plannedCapabilities: boolean; navigation?: string }[] = [];
  const inFlight = new Map<Request, number>(), navigationAborts = new Map<Request, string>();
  const capabilitiesUrl = new URL("/api/health/capabilities", origin).href;
  const capabilitiesSha256 = new Map<number, string>();
  const completedCapabilities: { requestId: number; documentEpoch: number; startedOrder: number; finishedOrder: number; sha256: string; bytes: number }[] = [];
  const capabilitiesValidationErrors: { requestId: number; path: string; message: string }[] = [];
  function isReloadAbort(failure: (typeof failedRequests)[number]) {
    return failure.phase === "reload" && !failure.expectedNavigationAbort && failure.method === "GET"
      && failure.url === capabilitiesUrl && failure.error === "net::ERR_ABORTED" && failure.plannedCapabilities;
  }
  function isLaterCapabilitiesRequest(receipt: RequestReceipt) {
    return receipt.method === "GET" && receipt.url === capabilitiesUrl && failedRequests.some((failure) =>
      isReloadAbort(failure) && failure.documentEpoch === receipt.documentEpoch && receipt.startedOrder > failure.failedOrder);
  }
  const i18nSources = new Map(I18N_RECOVERY_PATHS.map((path) => [new URL(path, origin).href,
    { path, ...i18nBodyReceipt(readFileSync(resolve(dirname(specFile), "../apps/web/public" + path))) }]));
  const completedI18n: { requestId: number; url: string; path: string; documentEpoch: number; startedOrder: number; finishedOrder: number; status: number; sha256: string; sourceSha256: string; bytes: number; entries: number }[] = [];
  const i18nValidationErrors: { requestId: number; path: string; message: string }[] = [];
  const pendingReads = new Set<Promise<void>>();
  let nextRequestId = 0, eventOrder = 0, documentEpoch = 0;
  const workers: { path: string; phase: string }[] = [];
  let phase = "boot";
  function requestReceipt(request: Request) {
    let receipt = requests.get(request);
    if (!receipt) {
      receipt = { requestId: ++nextRequestId, method: request.method(), url: request.url(), path: new URL(request.url()).pathname, documentEpoch, startedOrder: ++eventOrder };
      requests.set(request, receipt);
    }
    return receipt;
  }
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    consoleErrors.push(message.text());
    consoleErrorDetails.push({ consoleId: consoleErrors.length, text: message.text(), url: message.location().url });
  });
  page.on("response", (response) => {
    const request = response.request(), receipt = requestReceipt(request), plan = fixturePlans.get(request), status = response.status();
    const fixtureMatched = plan !== undefined && plan.url === response.url() && plan.status === status
      && response.headers()[FIXTURE_RECEIPT_HEADER] === String(receipt.requestId);
    if (plan) observed.push({ requestId: receipt.requestId, method: receipt.method, url: response.url(), path: receipt.path, status, expectedStatus: plan.status, fixtureMatched,
      documentEpoch: receipt.documentEpoch, startedOrder: receipt.startedOrder, responseOrder: ++eventOrder });
    if (status >= 400) failedResponses.push({ requestId: receipt.requestId, method: receipt.method, url: response.url(), path: receipt.path,
      status, expectedOffline503: fixtureMatched && plan?.status === 503 });
  });
  const pendingModules = new Set<Request>();
  let lastModuleActivity = 0;
  const finishModule = (request: Request) => {
    if (pendingModules.delete(request)) lastModuleActivity = performance.now();
  };
  page.on("request", (request) => {
    const receipt = requestReceipt(request);
    inFlight.set(request, receipt.requestId);
    if (receipt.method === "GET" && new URL(receipt.url).origin === origin
      && (request.resourceType() === "script" || request.resourceType() === "stylesheet" || /\.(?:[cm]?[jt]sx?|css)$/u.test(receipt.path))) {
      pendingModules.add(request);
      lastModuleActivity = performance.now();
    }
  });
  page.on("requestfinished", finishModule);
  page.on("requestfailed", finishModule);
  page.on("requestfinished", (request) => {
    const receipt = requestReceipt(request); receipt.finishedOrder = ++eventOrder;
    inFlight.delete(request); navigationAborts.delete(request);
    const source = i18nSources.get(receipt.url);
    if (receipt.method !== "GET" || (!source && !isLaterCapabilitiesRequest(receipt))) return;
    const finishedOrder = receipt.finishedOrder;
    const task = (async () => {
      const response = await request.response();
      if (!source) {
        if (!response || response.status() !== 200 || response.url() !== capabilitiesUrl
          || response.headers()[FIXTURE_RECEIPT_HEADER] !== String(receipt.requestId) || await response.finished()) {
          throw new Error("재조회한 기능 상태의 응답 번호·주소·완료 상태를 확인하지 못했습니다.");
        }
        const bytes = await response.body(), sha256 = digest(bytes);
        if (!bytes.length || sha256 !== capabilitiesSha256.get(receipt.requestId)) throw new Error("기능 상태 응답 본문이 해당 요청에 지정한 JSON과 다릅니다.");
        completedCapabilities.push({ requestId: receipt.requestId, documentEpoch: receipt.documentEpoch,
          startedOrder: receipt.startedOrder, finishedOrder, sha256, bytes: bytes.length });
        return;
      }
      if (!response || response.status() !== 200) return;
      if (await response.finished()) throw new Error("번역 파일의 실제 200 응답이 끝까지 완료되지 않았습니다.");
      const body = i18nBodyReceipt(await response.body());
      if (body.sha256 !== source.sha256 || body.bytes !== source.bytes) throw new Error("번역 응답 본문이 현재 checkout의 실제 JSON 파일과 다릅니다.");
      completedI18n.push({ requestId: receipt.requestId, url: receipt.url, path: receipt.path, documentEpoch: receipt.documentEpoch, startedOrder: receipt.startedOrder,
        finishedOrder, status: 200, ...body, sourceSha256: source.sha256 });
    })().catch((error: unknown) => {
      const errors = source ? i18nValidationErrors : capabilitiesValidationErrors;
      errors.push({ requestId: receipt.requestId, path: receipt.path, message: error instanceof Error ? error.message : String(error) });
    });
    pendingReads.add(task); void task.finally(() => pendingReads.delete(task));
  });
  page.on("requestfailed", (request) => {
    const receipt = requestReceipt(request), error = request.failure()?.errorText ?? null, navigation = navigationAborts.get(request);
    failedRequests.push({ requestId: receipt.requestId, method: receipt.method, url: receipt.url, path: receipt.path, error, phase,
      documentEpoch: receipt.documentEpoch, startedOrder: receipt.startedOrder, failedOrder: ++eventOrder, plannedOffline503: fixturePlans.get(request)?.status === 503,
      plannedCapabilities: capabilitiesSha256.has(receipt.requestId),
      expectedNavigationAbort: navigation !== undefined && error === "net::ERR_ABORTED", ...(navigation ? { navigation } : {}) });
    inFlight.delete(request); navigationAborts.delete(request);
  });
  page.on("worker", (worker) => workers.push({ path: new URL(worker.url()).pathname, phase }));
  await page.route("**/*", async (route) => {
    const request = route.request(); const url = new URL(request.url()); const method = request.method();
    if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) {
      unexpected.push({ method, origin: url.origin, path: url.pathname }); await route.abort("blockedbyclient"); return;
    }
    if (!url.pathname.startsWith("/api/")) { await route.fallback(); return; }
    const path = url.pathname; let body: unknown; let status = 200;
    if (url.search) { unexpected.push({ method, origin: url.origin, path }); await route.abort("blockedbyclient"); return; }
    const project = /^\/studio\/p\/([a-z0-9_-]+)\/d\//iu.exec(new URL(page.url()).pathname)?.[1];
    const roleKey = path === "/api/creator/role-workspaces/global" ? "global"
      : project && path === "/api/creator/role-workspaces/" + encodeURIComponent("project:" + project) ? "project:" + project : null;
    if (method === "GET" && path === "/api/auth/session") body = { authenticated: true,
      user: { id: OWNER, name: "선화 저장 검증 작가", email: "lineart-durable@example.test", image: null, role: "creator" } };
    // 작업 역할의 화면 설정만 비어 있다. 원고·작품 목록과 PUT 요청은 이 경로에서 처리하지 않는다.
    else if (method === "GET" && roleKey) body = { projectKey: roleKey, revision: 0, document: {}, updatedAt: null };
    else if (method === "GET" && path === "/api/health/capabilities") body = studioOfflinePreviewCapabilities();
    else if (method === "GET" && path === "/api/studio-ai/status") body = { configured: false, provider: "none", model: "", providers: [], capabilities: [], requiresAuth: true,
      images: { configured: false, model: "", width: 1024, height: 1024, userDailyLimit: 0, references: { configured: false, model: "", maxReferences: 1, maxEdge: 512 } } };
    // 원격 목록을 합성하면 실제 로컬 원고가 사라져도 통과할 수 있다. 조회 실패만 재현하고 PUT은 차단한다.
    else if ((method === "POST" && OFFLINE_POST_PATHS.includes(path)) || (method === "GET" && path === OFFLINE_LIBRARY_PATH)) {
      status = 503; body = { statusCode: 503, message: "Service Unavailable", fixture: "explicit-offline-auxiliary-api" };
    }
    else { unexpected.push({ method, origin: url.origin, path }); await route.abort("blockedbyclient"); return; }
    const plan: FixturePlan = { requestId: requestReceipt(request).requestId, method, url: url.href, path, status, phase, fulfilled: false };
    // fulfill 전에 실제 Request identity를 등록한다. 같은 URL의 다른 요청에는 영수증을 재사용하지 않는다.
    fixturePlans.set(request, plan); planned.push(plan);
    const payload = JSON.stringify(body);
    const capabilities = method === "GET" && url.href === capabilitiesUrl && status === 200;
    if (capabilities) capabilitiesSha256.set(plan.requestId, digest(payload));
    const fulfillment = route.fulfill({ status, contentType: "application/json; charset=utf-8",
      headers: { "Cache-Control": "no-store", [FIXTURE_RECEIPT_HEADER]: String(plan.requestId) }, body: payload })
      .then(() => { plan.fulfilled = true; }, (error: unknown) => {
        // 취소 여부는 requestfailed의 동일 identity로 최종 검사한다. 다른 fulfill 오류는 실패로 남긴다.
        plan.fulfillError = error instanceof Error ? error.message : String(error);
      });
    if (capabilities) pendingReads.add(fulfillment);
    try { await fulfillment; } finally { if (capabilities) pendingReads.delete(fulfillment); }
  });
  await page.addInitScript("globalThis.__name ??= (target) => target;");
  await observeNativeTraceWorker(page);
  await page.addInitScript(({ betaKey, betaRevision }) => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    localStorage.setItem(betaKey, betaRevision); sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    localStorage.setItem("toonstudio.canvas-start-dock.v1", "collapsed");
    localStorage.setItem("toonstudio-studio-quick-start-dismissed", "1");
    localStorage.setItem("toonstudio-studio-mobile-hint-dismissed", "1");
  }, { betaKey: STUDIO_BETA_NOTICE_STORAGE_KEY, betaRevision: STUDIO_BETA_NOTICE_REVISION });
  await page.addLocatorHandler(page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }), async () => {
    await activateDrawingControl(page.getByRole("button", { name: "나중에 설정", exact: true }));
  });
  return { planned, observed, unexpected, pageErrors, consoleErrors, consoleErrorDetails, failedResponses, failedRequests, workers,
    async audit(waitForRecovery = false) {
      if (waitForRecovery) {
        // 이미 시작한 같은 문서의 후속 요청만 관찰한다. 새 fetch나 자동 재시도는 만들지 않는다.
        const recovering = [...inFlight.keys()].filter((request) => {
          const receipt = requestReceipt(request);
          if (isLaterCapabilitiesRequest(receipt)) return true;
          return receipt.method === "GET" && i18nSources.has(receipt.url) && failedRequests.some((failure) =>
            failure.error === "net::ERR_ABORTED" && !failure.expectedNavigationAbort && failure.url === receipt.url
            && failure.documentEpoch === receipt.documentEpoch && receipt.startedOrder > failure.startedOrder);
        });
        if (recovering.length > 0) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([Promise.all(recovering.map(async (request) => {
              try { const response = await request.response(); if (response) await response.finished(); }
              catch (error) {
                const receipt = requestReceipt(request);
                const errors = receipt.url === capabilitiesUrl ? capabilitiesValidationErrors : i18nValidationErrors;
                errors.push({ requestId: receipt.requestId, path: receipt.path, message: error instanceof Error ? error.message : String(error) });
              }
            })), new Promise<void>((done) => { timer = setTimeout(done, 10_000); })]);
          } finally { if (timer) clearTimeout(timer); }
        }
      }
      while (pendingReads.size > 0) await Promise.all([...pendingReads]);
      const actualOffline503 = observed.filter((response) => response.fixtureMatched && response.status === 503 && response.expectedStatus === 503);
      const unexpectedResponses = failedResponses.filter((response) => !response.expectedOffline503);
      // console은 Request identity를 제공하지 않는다. 실제 503 수만큼만 URL별로 소비하고 원본은 보존한다.
      const available503 = [...actualOffline503];
      const expectedConsole503 = consoleErrorDetails.flatMap((error) => {
        if (error.text !== OFFLINE_CONSOLE_ERROR || unexpectedResponses.some((response) => response.url === error.url)) return [];
        const index = available503.findIndex((response) => response.url === error.url);
        if (index < 0) return [];
        const [response] = available503.splice(index, 1);
        return response ? [{ ...error, actual503RequestIds: [response.requestId] }] : [];
      });
      const expectedConsoleIds = new Set(expectedConsole503.map((error) => error.consoleId));
      const planned503Aborts = failedRequests.filter((failure) => failure.plannedOffline503 && failure.error === "net::ERR_ABORTED");
      const planned503AbortIds = new Set(planned503Aborts.map((failure) => failure.requestId));
      // 라우팅 이전의 계정 병합 취소는 같은 문서의 별도 요청에서 확인된 503에 한 번씩만 연결한다.
      const merge503 = actualOffline503.filter((record) => record.method === "POST" && record.path === "/api/me/merge");
      const earlyMergeAborts = failedRequests.flatMap((failure) => {
        if (failure.plannedOffline503 || failure.expectedNavigationAbort || failure.method !== "POST" || failure.error !== "net::ERR_ABORTED"
          || failure.url !== origin + "/api/me/merge" || planned.some((plan) => plan.requestId === failure.requestId)) return [];
        const index = merge503.findIndex((record) => record.url === failure.url && record.documentEpoch === failure.documentEpoch
          && record.startedOrder > failure.startedOrder && record.responseOrder > failure.failedOrder);
        if (index < 0) return [];
        return [{ failedRequestId: failure.requestId, recovery: merge503.splice(index, 1)[0] }];
      });
      const recoveredI18n = failedRequests.flatMap((failure) => {
        if (failure.method !== "GET" || failure.error !== "net::ERR_ABORTED" || !i18nSources.has(failure.url)) return [];
        const recovery = completedI18n.find((response) => response.url === failure.url && response.documentEpoch === failure.documentEpoch && response.requestId !== failure.requestId
          && response.startedOrder > failure.startedOrder && response.finishedOrder > failure.failedOrder);
        return recovery ? [{ failedRequestId: failure.requestId, documentEpoch: failure.documentEpoch, failedOrder: failure.failedOrder, error: failure.error, recovery }] : [];
      });
      const recoveredRequestIds = new Set(recoveredI18n.map((receipt) => receipt.failedRequestId));
      // 새로고침 중 취소된 기능 조회 한 건마다 같은 문서에서 취소 뒤 새로 시작해 끝난 응답 한 건만 사용한다.
      const fulfilled = new Set(planned.filter((plan) => plan.fulfilled && !plan.fulfillError && capabilitiesSha256.has(plan.requestId)).map((plan) => plan.requestId));
      const available = completedCapabilities.filter((record) => fulfilled.has(record.requestId)
        && observed.some((response) => response.requestId === record.requestId && response.fixtureMatched && response.status === 200))
        .sort((left, right) => left.startedOrder - right.startedOrder);
      const recoveredCapabilities = failedRequests.flatMap((failure) => {
        if (!isReloadAbort(failure) || !fulfilled.has(failure.requestId)) return [];
        const index = available.findIndex((record) => record.documentEpoch === failure.documentEpoch && record.requestId !== failure.requestId
          && record.startedOrder > failure.failedOrder && record.finishedOrder > record.startedOrder);
        if (index < 0) return [];
        recoveredRequestIds.add(failure.requestId);
        return [{ failedRequestId: failure.requestId, failedOrder: failure.failedOrder, recovery: available.splice(index, 1)[0] }];
      });
      return { actualOffline503, expectedConsole503, planned503Aborts, earlyMergeAborts, recoveredI18n, completedI18n,
        recoveredCapabilities, completedCapabilities, capabilitiesValidationErrors,
        console503Claim: "Exact console message and URL are paired within actual 503 response counts; console events expose no Request identity.",
        i18nRecoveryClaim: "Only subsequent-request 200 completion and source-JSON hash equality are proved; AbortSignal/StrictMode causation is not established.",
        i18nValidationErrors, unexpectedResponses,
        unexpectedFixtureResponses: observed.filter((response) => !response.fixtureMatched),
        unexpectedFixtureFulfillErrors: planned.filter((plan) => plan.fulfillError !== undefined && !planned503AbortIds.has(plan.requestId)),
        unexpectedConsoleErrors: consoleErrorDetails.filter((error) => !expectedConsoleIds.has(error.consoleId)),
        unexpectedFailedRequests: failedRequests.filter((failure) => !failure.expectedNavigationAbort
          && !earlyMergeAborts.some((entry) => entry.failedRequestId === failure.requestId)
          && !planned503AbortIds.has(failure.requestId) && !recoveredRequestIds.has(failure.requestId)) };
    },
    setPhase(next: string) { phase = next; },
    async beginNavigation(next: string) {
      // 저장 직후에도 지연 import가 이어진다. 이전 문서의 모듈이 끝나고 후속 요청이
      // 잦아든 뒤에만 이동한다. 실패한 요청은 기존 네트워크 검사에 그대로 남긴다.
      await expect.poll(() => pendingModules.size === 0 && performance.now() - lastModuleActivity >= 750, {
        timeout: 60_000, intervals: [100, 250, 500],
        message: `${next} 전 편집기 모듈 로딩이 완료되어야 합니다.`,
      }).toBe(true);
      phase = next; documentEpoch += 1;
      // 지금 진행 중인 이전 문서 요청만 기록한다. 탐색 이후 새 요청 실패는 면제하지 않는다.
      for (const request of inFlight.keys()) navigationAborts.set(request, next);
    } };
}

async function ready(page: Page) {
  await expect(page.locator("[data-studio-canvas-viewport]:visible").first()).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 120_000 });
  await expectSignedInOwner(page);
}
async function expectSignedInOwner(page: Page) {
  await expect.poll(() => page.evaluate(async ({ path }) => {
    const auth: AuthModule = await import(path); return auth.captureStudioComicAuthScope().userId;
  }, { path: MODULES.auth }), { timeout: 30_000 }).toBe(OWNER);
}
async function downloadBytes(page: Page, button: Locator): Promise<Buffer> {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), activateDrawingControl(button)]);
  expect(await download.failure()).toBeNull(); const stream = await download.createReadStream();
  if (!stream) throw new Error("실제 다운로드 스트림이 없습니다.");
  return buffer(stream);
}
async function sourcePng(page: Page): Promise<Buffer> {
  const data = await page.evaluate(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 192; canvas.height = 144;
    const context = canvas.getContext("2d"); if (!context) throw new Error("합성 PNG의 실제 Canvas를 만들지 못했습니다.");
    context.fillStyle = "#fff"; context.fillRect(0, 0, 192, 144);
    context.fillStyle = "#000"; context.fillRect(24, 24, 48, 88); context.fillRect(104, 40, 56, 72);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("PNG 인코딩 실패")), "image/png"));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  return Buffer.from(data);
}
async function pngDimensions(page: Page, bytes: Buffer) {
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(data)], { type: "image/png" }));
    try { return { width: image.width, height: image.height }; } finally { image.close(); }
  }, [...bytes]);
}

async function localAutosaveKey(page: Page) {
  return page.evaluate(async ({ modules, owner }) => {
    const routes: RouteModule = await import(modules.route); const scopes: ScopeModule = await import(modules.scope);
    const autosave: AutosaveModule = await import(modules.autosave), local: LocalDocumentModule = await import(modules.localDocument);
    const parsed = routes.parseStudioWorkspaceRoute({ pathname: location.pathname, search: location.search });
    if (!parsed.valid) throw new Error("유효한 project/document 주소가 아닙니다.");
    const resolved = local.resolveStudioLocalDocumentSource(parsed, localStorage, location.search), route = resolved.route;
    if (!route.projectId || !route.documentId || route.workId !== null || resolved.redirectHref) throw new Error("제품 메타데이터로 확인한 실제 로컬 project/document 주소가 아닙니다.");
    const persistenceWorkId = scopes.studioDocumentPersistenceWorkId({ projectId: route.projectId, documentId: route.documentId, workId: route.workId, remixId: route.remixSourceWorkId });
    if (persistenceWorkId !== route.documentId) throw new Error("로컬 문서 저장 범위가 documentId와 다릅니다.");
    return autosave.studioAutosaveKey({ userId: owner, workId: persistenceWorkId });
  }, { modules: MODULES, owner: OWNER });
}
async function readAuthorities(page: Page, key: string) {
  return page.evaluate(async ({ key, modules }) => {
    const sqlite: SqliteModule = await import(modules.sqlite); const opfs: OpfsModule = await import(modules.opfs);
    // factory/DB를 주입하지 않고 제품의 기존 DedicatedWorker·OPFS 경로를 읽는다.
    const store = await sqlite.acquireStudioAutosaveSqliteStore();
    const journal = await opfs.createStudioAutosaveOpfsSession(key, undefined, { readOnly: true });
    if (!journal) throw new Error("실제 OPFS readOnly 세션을 열 수 없습니다.");
    try {
      const [database, recovery] = await Promise.all([store.read(key), journal.readLatest()]);
      const facts = (value: typeof database) => value?.state === "snapshot" ? {
        savedAt: value.savedAt, currentPageId: value.payload.currentPageId,
        elements: value.payload.pagesList.find((page) => page.id === value.payload.currentPageId)?.elements ?? null,
      } : null;
      return { sqlite: facts(database), opfs: facts(recovery) };
    } finally { await journal.dispose(); } // 이 읽기 세션만 해제한다. 공유 DB와 원고 writer는 닫지 않는다.
  }, { key, modules: MODULES });
}
async function expectDurable(page: Page, key: string, expected: DrawingBackup) {
  await expect.poll(async () => {
    const snapshot = await readAuthorities(page, key);
    if (!snapshot.sqlite || !snapshot.opfs) return false;
    return snapshot.sqlite.currentPageId === expected.page.id && snapshot.opfs.currentPageId === expected.page.id
      && geometryHash(snapshot.sqlite.elements ?? []) === geometryHash(expected.elements)
      && geometryHash(snapshot.opfs.elements ?? []) === geometryHash(expected.elements);
  }, { timeout: 60_000, intervals: [250, 500, 1_000], message: "실제 SQLite와 OPFS가 편집한 동일 원고를 각각 보존해야 합니다." }).toBe(true);
  const snapshot = await readAuthorities(page, key);
  expect(snapshot.sqlite?.elements).toEqual(expected.elements); expect(snapshot.opfs?.elements).toEqual(expected.elements);
  const newest = await readDurableStudioAutosaveDocument(page, key, { moduleUrl: MODULES.opfs, sqliteModuleUrl: MODULES.sqlite });
  expect(newest?.pagesList.find((value) => value.id === expected.page.id)?.elements).toEqual(expected.elements);
  return { sqliteSavedAt: snapshot.sqlite?.savedAt, opfsSavedAt: snapshot.opfs?.savedAt,
    sqliteGeometrySha256: geometryHash(snapshot.sqlite?.elements ?? []), opfsGeometrySha256: geometryHash(snapshot.opfs?.elements ?? []) };
}

/** 현재 그려진 Konva 핸들을 관찰한다. 상태·좌표·문서·history를 직접 수정하지 않는다. */
async function nodeHandle(page: Page, points: readonly number[]) {
  return page.evaluate((values) => {
    interface Node {
      getAttr(name: string): unknown; isVisible(): boolean;
      getAbsoluteTransform(): { point(point: Point): Point };
    }
    interface Stage { container(): HTMLElement; find(selector: string): Node[] }
    const runtime = (window as typeof window & { Konva?: { stages?: Stage[] } }).Konva;
    for (const stage of runtime?.stages ?? []) {
      const content = stage.container().querySelector<HTMLElement>(".konvajs-content"); const rect = content?.getBoundingClientRect();
      if (!content?.isConnected || !rect || rect.width <= 0 || rect.height <= 0) continue;
      for (const node of stage.find("Circle")) {
        if (!node.isVisible() || node.getAttr("stroke") !== "#18181b" || node.getAttr("fill") !== "#ffffff") continue;
        const x = node.getAttr("x"), y = node.getAttr("y");
        const index = values.findIndex((value, index) => index % 2 === 0 && value === x && values[index + 1] === y);
        if (index < 0) continue;
        const local = node.getAbsoluteTransform().point({ x: 0, y: 0 }); const screen = { x: rect.left + local.x, y: rect.top + local.y };
        const end = { x: screen.x + 18, y: screen.y + 12 };
        if ([screen, end].some((point) => point.x < 8 || point.y < 8 || point.x >= innerWidth - 8 || point.y >= innerHeight - 8
          || !document.elementFromPoint(point.x, point.y)?.closest(".konvajs-content"))) continue;
        return { index: index / 2, screen, end };
      }
    }
    return null;
  }, [...points]);
}
async function moveNodeThroughPointer(page: Page, id: string, points: readonly number[], mobile: boolean) {
  await openStudioLayerNavigator(page, 30_000); await selectStudioLayerThroughNavigator(page, id);
  const properties = page.locator('[data-studio-inspector-primary-tab="properties"]').filter({ visible: true });
  if (await properties.count()) await activateDrawingControl(properties.first());
  const style = page.locator('[data-inspector-control-id="section.element.shape-style"]').filter({ visible: true });
  await expect(style).toHaveCount(1);
  if (await style.getAttribute("aria-expanded") === "false") await activateDrawingControl(style);
  await expect(style).toHaveAttribute("aria-expanded", "true");
  const start = page.getByRole("button", { name: "노드 편집 시작", exact: true });
  await activateDrawingControl(start);
  await expect(page.getByRole("button", { name: "노드 편집 중", exact: true })).toHaveAttribute("aria-pressed", "true");
  await closeDrawingInspector(page);
  await expect.poll(async () => Boolean(await nodeHandle(page, points)), { timeout: 30_000, message: "실제 보이는 노드 핸들이 캔버스에서 입력을 받을 수 있어야 합니다." }).toBe(true);
  const handle = await nodeHandle(page, points); if (!handle) throw new Error("렌더된 노드 핸들을 찾지 못했습니다.");
  const observer = await page.evaluateHandle(() => {
    const events: { type: string; pointerType: string; trusted: boolean }[] = [];
    const collect = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".konvajs-content")) events.push({ type: event.type, pointerType: event.pointerType, trusted: event.isTrusted });
    };
    const names = ["pointerdown", "pointermove", "pointerup"] as const;
    for (const name of names) document.addEventListener(name, collect, true);
    return { events, stop: () => { for (const name of names) document.removeEventListener(name, collect, true); } };
  });
  try {
    if (mobile) {
      const cdp = await page.context().newCDPSession(page);
      try {
        const touch = (point: Point) => [{ ...point, radiusX: 1, radiusY: 1, force: 0.6, id: 1 }];
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touch(handle.screen) });
        for (let step = 1; step <= 5; step += 1) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: touch({
          x: handle.screen.x + (handle.end.x - handle.screen.x) * step / 5, y: handle.screen.y + (handle.end.y - handle.screen.y) * step / 5,
        }) });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } finally { await cdp.detach(); }
    } else {
      await page.mouse.move(handle.screen.x, handle.screen.y); await page.mouse.down();
      await page.mouse.move(handle.end.x, handle.end.y, { steps: 5 }); await page.mouse.up();
    }
    const events = await observer.evaluate((value) => value.events);
    for (const type of ["pointerdown", "pointermove", "pointerup"]) expect(events.some((event) => event.type === type && event.trusted && event.pointerType === (mobile ? "touch" : "mouse"))).toBe(true);
    return { ...handle, input: mobile ? "trusted-touch" : "trusted-mouse", events };
  } finally { await observer.evaluate((value) => value.stop()); await observer.dispose(); }
}

// 모바일 메뉴를 반복해서 여는 동안 매 조작의 전체 DOM을 복사하지 않는다.
// 실패 기록·스크린샷과 실제 원고 JSON, 각 저장소의 읽기 증거는 그대로 남긴다.
test.use({ trace: { mode: "retain-on-failure", snapshots: false, screenshots: true, sources: false } });

for (const profile of [{ name: "desktop", width: 1440, height: 900, mobile: false }, { name: "mobile", width: 375, height: 812, mobile: true }]) {
  test.describe(profile.name + " 실제 선화 원고 저장", () => {
    test.use({ viewport: { width: profile.width, height: profile.height }, isMobile: profile.mobile, hasTouch: profile.mobile,
      deviceScaleFactor: 1, serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });
    test("로컬 resize→선화 전달→노드 편집→undo/redo→SQLite/OPFS reload", async ({ page, browser, baseURL }, info: TestInfo) => {
      test.setTimeout(profile.mobile ? 720_000 : 480_000);
      expect(process.env.TOONSTUDIO_E2E_PREVIEW, "이 검증은 제품 reader를 읽는 Vite 개발 앱에서 실행합니다.").not.toBe("1");
      const origin = new URL(baseURL ?? ""); expect(["127.0.0.1", "localhost"]).toContain(origin.hostname);
      const network = await installBoundary(page, origin.origin, info.file);
      const evidence: Record<string, unknown> = { evidenceKind: "actual-local-manuscript-lineart-ui-worker-history-sqlite-opfs-reload", profile, ...sourceReceipt(info.file), browserVersion: browser.version(),
        authentication: "synthetic-auth-session-only", configuredApiFixtures: API_FIXTURES, aiRequestsExecuted: 0,
        storageFixtureInjected: false, documentMutationInjected: false, source: "canvas-generated-two-black-rectangles" };
      try {
        const title = "선화 실제 저장 검증 " + profile.name;
        await page.goto("/studio/new?lane=blank&width=800&height=600", { waitUntil: "domcontentloaded" });
        // 최초 Vite 모듈 준비와 실제 원고 입력은 별도 단계다. 준비 후의 필드 값은 즉시 대조한다.
        await expect(page.locator('[data-studio-mode-create="true"]')).toBeVisible({ timeout: 120_000 });
        await expect(page.locator("#studio-mode-canvas-width")).toHaveValue("800");
        await expect(page.locator("#studio-mode-canvas-height")).toHaveValue("600");
        await page.getByRole("textbox", { name: /프로젝트 이름/u }).fill(title);
        await activateDrawingControl(page.getByRole("button", { name: "다음: 시작 확인", exact: true }));
        await activateDrawingControl(page.locator("#studio-create-primary-action"));
        await expect(page).toHaveURL(/\/studio\/p\/[^/]+\/d\/[^/?]+/u, { timeout: 120_000 }); await ready(page);
        const manuscriptPath = new URL(page.url()).pathname;
        const empty = await drawingBackup(page, info, "01-empty-manuscript.json"); expect(empty.elements).toEqual([]);
        // 원고 좌표는 고정 논리 폭 720에 맞춰 800×600 입력 비율을 보존한다.
        expect(empty.page.canvasH).toBe(540);
        const key = await localAutosaveKey(page);
        // 프로젝트 이름만 정한 빈 원고에는 아직 저장할 편집이 없다. 기존 레이어를 먼저 UI로 넣는다.
        const input = await sourcePng(page);
        network.setPhase("baseline-import");
        await importDrawingImage(page, "data:image/png;base64," + input.toString("base64"), "original-layer.png", 1);
        const baseline = await drawingBackup(page, info, "01b-original-layer.json");
        expect(baseline.page.id).toBe(empty.page.id);
        expect(baseline.elements).toEqual([expect.objectContaining({ type: "image", id: expect.any(String) })]);
        network.setPhase("baseline-readback");
        evidence.baselineDurable = await expectDurable(page, key, baseline);
        await network.beginNavigation("to-tools");
        await page.goto("/studio/generate?view=tools", { waitUntil: "domcontentloaded" });
        const workbench = page.getByTestId("creative-media-workbench"); await expect(workbench).toBeVisible({ timeout: 120_000 });
        await expectSignedInOwner(page);
        network.setPhase("local-resize");
        await activateDrawingControl(workbench.locator('[data-creative-tool="image-resize"]'));
        await workbench.getByLabel(/참조 파일/u).setInputFiles({ name: "explicit-lineart-fixture.png", mimeType: "image/png", buffer: input });
        await expect(workbench.getByLabel("가로", { exact: true })).toHaveValue("192");
        await workbench.getByLabel("가로", { exact: true }).fill("96"); await workbench.getByLabel("세로", { exact: true }).fill("72");
        await activateDrawingControl(workbench.getByRole("button", { name: "크기 바꾸기", exact: true }));
        const output = workbench.getByRole("region", { name: "기기에서 만든 결과", exact: true })
          .getByRole("listitem").filter({ has: page.getByRole("img", { name: "explicit-lineart-fixture-resized.png", exact: true }) });
        await expect(output).toBeVisible();
        const resized = await downloadBytes(page, output.getByRole("button", { name: "다운로드", exact: true }));
        const dimensions = await pngDimensions(page, resized); expect(dimensions).toEqual({ width: 96, height: 72 });
        await info.attach("lineart-source-192x144", { body: input, contentType: "image/png" });
        await info.attach("lineart-resized-96x72", { body: resized, contentType: "image/png" });
        const timeOrigin = await page.evaluate(() => performance.timeOrigin);
        await activateDrawingControl(output.getByRole("button", { name: "편집 가능한 선화로 보내기", exact: true }));
        await activateDrawingControl(workbench.getByRole("link", { name: "원고 고르기", exact: true }));
        const card = page.locator('[data-studio-recent-work-bar="true"], [data-studio-project-grid="active"] [data-studio-project-card="true"]')
          .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
        await expect(card).toHaveCount(1);
        await activateDrawingControl(card.getByRole("link", { name: "이어서 작업: " + title, exact: true }));
        await ready(page); expect(new URL(page.url()).pathname).toBe(manuscriptPath);
        expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
        network.setPhase("lineart-append");
        const host = page.locator(HOST); await expect(host).toBeVisible();
        await activateDrawingControl(host.getByRole("button", { name: "이 페이지에 추가", exact: true }));
        await expect(host.getByRole("status")).toContainText("페이지에 추가했어요", { timeout: 120_000 });
        expect(network.workers.filter((worker) => worker.path.includes("studio-image-trace.worker"))).toHaveLength(1);
        const traceWorkers = await page.evaluate(() => (window as ObservedWindow).__studioLineartWorkerEvidence ?? []);
        evidence.traceWorkers = traceWorkers;
        expect(traceWorkers).toHaveLength(1);
        expect(traceWorkers[0]?.runs).toEqual([{ version: 1, width: 96, height: 72, pixelBytes: 96 * 72 * 4,
          transferCount: 1, inputTransferred: true, inputDetached: true, posted: true }]);
        expect(traceWorkers[0]?.failures).toEqual([]);
        const successes = traceWorkers[0]?.responses.filter((response) => response.type === "studio-image-trace/success") ?? [];
        expect(successes).toHaveLength(1); expect(successes[0]).toMatchObject({ version: 1, width: 96, height: 72 });
        expect(successes[0]?.layers).toBeGreaterThan(0);
        const original = await downloadBytes(page, host.getByRole("button", { name: "원본 다운로드", exact: true }));
        expect(digest(original)).toBe(digest(resized));
        await activateDrawingControl(host.getByRole("button", { name: "전달 닫기", exact: true }));
        const appended = await drawingBackup(page, info, "02-appended-lineart.json");
        expect(appended.page.id).toBe(baseline.page.id);
        expect(appended.elements.filter((element) => element.id === baseline.elements[0]?.id)).toEqual(baseline.elements);
        const added = appended.elements.filter((element) => element.id !== baseline.elements[0]?.id);
        expect(added.length).toBeGreaterThan(0);
        for (const element of added) {
          expect(element.type).toBe("draw"); expect(element.kind).toBe("freehand");
          expect(Array.isArray(element.points)).toBe(true); expect(element.id).toMatch(/^creative-lineart-/u);
        }
        const first = added[0]; if (!first || typeof first.id !== "string" || !Array.isArray(first.points) || !first.points.every((value): value is number => typeof value === "number" && Number.isFinite(value))) throw new Error("편집 가능한 실제 선화 점이 없습니다.");
        network.setPhase("node-pointer");
        const pointer = await moveNodeThroughPointer(page, first.id, first.points, profile.mobile);
        const edited = await drawingBackup(page, info, "03-pointer-edited.json"); const modified = edited.elements.find((element) => element.id === first.id);
        expect(edited.elements.map((element) => element.id)).toEqual(appended.elements.map((element) => element.id));
        expect(modified?.points).not.toEqual(first.points); expect(Array.isArray(modified?.points)).toBe(true);
        if (!modified || !Array.isArray(modified.points)) throw new Error("노드 제스처의 실제 편집 결과가 없습니다.");
        expect(modified.points).toHaveLength(first.points.length); expect(modified.points.every((value) => typeof value === "number" && Number.isFinite(value))).toBe(true);
        expect(modified.points[pointer.index * 2]).not.toBe(first.points[pointer.index * 2]);
        expect(edited.elements.filter((element) => element.id !== first.id)).toEqual(appended.elements.filter((element) => element.id !== first.id));
        await drawingHistory(page, "undo"); expect((await drawingBackup(page, info, "04-node-undo.json")).elements).toEqual(appended.elements);
        await drawingHistory(page, "undo"); expect((await drawingBackup(page, info, "05-append-undo.json")).elements).toEqual(baseline.elements);
        await drawingHistory(page, "redo"); expect((await drawingBackup(page, info, "06-append-redo.json")).elements).toEqual(appended.elements);
        await drawingHistory(page, "redo"); expect((await drawingBackup(page, info, "07-node-redo.json")).elements).toEqual(edited.elements);
        network.setPhase("durable-readback"); const beforeReload = await expectDurable(page, key, edited);
        await info.attach("lineart-before-reload", { body: await page.screenshot(), contentType: "image/png" });
        await network.beginNavigation("reload");
        let reloadDialogs = 0;
        const acceptReload = async (dialog: import("@playwright/test").Dialog) => { expect(dialog.type()).toBe("beforeunload"); reloadDialogs += 1; await dialog.accept(); };
        page.on("dialog", acceptReload);
        try { await page.reload({ waitUntil: "domcontentloaded" }); } finally { page.off("dialog", acceptReload); }
        await ready(page); network.setPhase("after-reload"); expect(await page.evaluate(() => performance.timeOrigin)).not.toBe(timeOrigin);
        expect(await localAutosaveKey(page)).toBe(key); await expect(page.locator(HOST)).toHaveCount(0);
        const restored = await drawingBackup(page, info, "08-reloaded-manuscript.json"); expect(restored.elements).toEqual(edited.elements); expect(restored.page.id).toBe(edited.page.id); expect(restored.page.canvasH).toBe(baseline.page.canvasH);
        const afterReload = await expectDurable(page, key, restored);
        expect(network.workers, "원고를 다시 열 때 로컬 SQLite Worker가 새로 시작해야 합니다.").toContainEqual({
          phase: "reload",
          path: LOCAL_DATABASE_WORKER_SOURCE,
        });
        await info.attach("lineart-after-reload", { body: await page.screenshot(), contentType: "image/png" });
        Object.assign(evidence, { sourceSha256: digest(input), resizedOriginalSha256: digest(resized), resizedDimensions: dimensions, originalRetained: true,
          autosaveKeySha256: digest(key), appendedGeometrySha256: geometryHash(appended.elements), editedGeometrySha256: geometryHash(edited.elements),
          restoredGeometrySha256: geometryHash(restored.elements), drawElements: added.length, existingLayerPreserved: true, pointer,
          appendUndoRedoVerified: true, nodeUndoRedoVerified: true, pendingSurvivedSpaNavigation: true, reloadDialogs, beforeReload, afterReload,
          timeOrigins: [timeOrigin, await page.evaluate(() => performance.timeOrigin)], manuscriptAppendTested: true, manuscriptReloadTested: true });
        const boundary = await network.audit(true);
        expect(network.unexpected).toEqual([]); expect(network.pageErrors).toEqual([]);
        expect(boundary.unexpectedResponses).toEqual([]); expect(boundary.unexpectedFixtureResponses).toEqual([]);
        expect(boundary.unexpectedFixtureFulfillErrors).toEqual([]); expect(boundary.unexpectedConsoleErrors).toEqual([]);
        expect(boundary.unexpectedFailedRequests).toEqual([]); expect(boundary.i18nValidationErrors).toEqual([]);
        expect(boundary.capabilitiesValidationErrors).toEqual([]);
        expect(boundary.actualOffline503.some((record) => record.method === "GET" && record.path === OFFLINE_LIBRARY_PATH)).toBe(true);
        for (const path of OFFLINE_POST_PATHS) {
          expect(boundary.actualOffline503.filter((response) => response.method === "POST" && response.path === path).length,
            "명시한 보조 API마다 실제 503 응답을 최소 한 번 확인해야 합니다: " + path).toBeGreaterThan(0);
        }
        evidence.passed = true;
      } finally {
        const networkBoundary = await network.audit();
        await info.attach("lineart-real-document-evidence", { body: JSON.stringify({ ...evidence,
          plannedApiFixtures: network.planned, observedApiFixtures: network.observed, unexpectedRequests: network.unexpected, workers: network.workers,
          pageErrors: network.pageErrors, consoleErrors: network.consoleErrors, failedResponses: network.failedResponses, failedRequests: network.failedRequests,
          consoleErrorDetails: network.consoleErrorDetails, networkBoundary,
        }, null, 2), contentType: "application/json" });
      }
    });
  });
}
