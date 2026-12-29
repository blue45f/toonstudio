/**
 * Browser check for the Service Worker: registration under cross-origin
 * isolation, precache population, offline Studio boot, the parked-update
 * contract, and the kill switch. Also reports cold vs warm transfer bytes.
 *
 * Run: pnpm exec tsx scripts/verify-studio-service-worker.mts
 * Expects a production build in dist/ (`pnpm exec vite build --config apps/web/vite.config.ts`).
 *
 * Why this serves `dist/` itself instead of `vite preview`: the production
 * header contract lives in `config/http-response-headers.json`, which applies
 * COOP/COEP/CORP by *path*, while the preview middleware only attaches CORP to
 * worker-shaped requests. Replaying the provider-neutral rules here means the
 * check exercises the headers that actually ship — and fails if they regress. It also
 * lets the update flow be tested by swapping `sw.js` mid-session, which is the
 * only honest way to simulate a deploy landing under a live editor.
 *
 * Exit: 0 all gates passed · 1 failure.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, expect, type Browser, type Locator, type Page } from "@playwright/test";

import { resolveInkMeshDrawingUrls } from "../apps/web/src/app/service-worker/studio-service-worker-drawing-plan";
import {
  collectStudioBootstrapUrls,
  resolveStudioServiceWorkerStaticCriticalUrls,
  type StudioViteManifest,
} from "../apps/web/src/app/service-worker/studio-service-worker-precache-plan";
import { openGuestEditor } from "../e2e/helpers/studio-editor-a11y";

import { isPathInsideDirectory } from "./lib/path-containment.mjs";
import {
  isCompleteStudioOfflinePreparation,
  requestStudioServiceWorkerMessage,
  studioServiceWorkerAssetContentType,
  studioServiceWorkerReplyRecord,
  waitForStudioServiceWorkerWarmUp,
} from "./lib/studio-service-worker-verification.mjs";
import { findFreePort } from "./lib/studio-verify-preview-harness.mjs";

const REPOSITORY_ROOT = fileURLToPath(new URL("../", import.meta.url));
const DIST = join(REPOSITORY_ROOT, "dist");
const RESPONSE_HEADER_POLICY = join(REPOSITORY_ROOT, "config/http-response-headers.json");
const RESET_QUERY = "__toonspectrumSwReset";
const EVIDENCE_DIR = process.env.TOONSPECTRUM_VERIFY_DIR ?? join(tmpdir(), "toonstudio-service-worker");

interface StaticHeaderRule {
  readonly source: string;
  readonly headers: ReadonlyArray<{ readonly key: string; readonly value: string }>;
}

function loadHeaderRules(): Array<{ pattern: RegExp; rule: StaticHeaderRule }> {
  const policy = JSON.parse(readFileSync(RESPONSE_HEADER_POLICY, "utf8")) as {
    headers?: StaticHeaderRule[];
  };
  return (policy.headers ?? []).map((rule) => ({
    // The provider-neutral `source` patterns are plain prefixes plus `(.*)`
    // groups, which map directly onto the local verification RegExp.
    pattern: new RegExp(`^${rule.source.replace(/\/$/u, "")}$`, "u"),
    rule,
  }));
}

/** Serves dist/ with the production header policy and SPA rewrite. */
function startStaticServer(
  port: number,
  swOverride: () => string | null,
  navigationOverride: () => number | "timeout" | null = () => null,
): Server {
  const rules = loadHeaderRules();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname);

    for (const { pattern, rule } of rules) {
      if (!pattern.test(pathname)) continue;
      for (const header of rule.headers) response.setHeader(header.key, header.value);
    }

    const navigationFailure = pathname === "/studio" ? navigationOverride() : null;
    if (navigationFailure !== null) {
      response.setHeader("Content-Type", "text/plain; charset=utf-8");
      if (navigationFailure === "timeout") {
        const timer = setTimeout(() => {
          if (!response.destroyed) response.end("delayed origin");
        }, 15_000);
        timer.unref();
        response.once("close", () => clearTimeout(timer));
      } else {
        response.statusCode = navigationFailure;
        response.end(`simulated origin ${navigationFailure}`);
      }
      return;
    }

    if (pathname === "/sw.js") {
      const override = swOverride();
      if (override !== null) {
        response.setHeader("Content-Type", studioServiceWorkerAssetContentType("sw.js"));
        response.statusCode = 200;
        response.end(override);
        return;
      }
    }

    const candidate = join(DIST, normalize(pathname).replace(/^(\.\.[/\\])+/u, ""));
    // 파일을 읽어 응답하므로 dist 바깥을 가리키는 심볼릭 링크까지 바깥으로 본다(resolveSymlinks).
    const isFile = isPathInsideDirectory(DIST, candidate, { resolveSymlinks: true }) && existsSync(candidate)
      && statSync(candidate).isFile();
    // Mirrors the production Static Assets SPA fallback to /index.html.
    const file = isFile ? candidate : join(DIST, "index.html");

    response.setHeader("Content-Type", studioServiceWorkerAssetContentType(file));
    response.statusCode = 200;
    response.end(readFileSync(file));
  });
  server.listen(port, "127.0.0.1");
  return server;
}

interface LoadMeasurement {
  readonly requests: number;
  readonly transferBytes: number;
  readonly decodedBytes: number;
  readonly serviceWorkerServed: number;
  readonly domContentLoadedMs: number;
}

async function measureLoad(page: Page): Promise<LoadMeasurement> {
  return page.evaluate(() => {
    const entries = performance.getEntriesByType(
      "resource",
    ) as PerformanceResourceTiming[];
    const navigation = performance.getEntriesByType(
      "navigation",
    )[0] as PerformanceNavigationTiming | undefined;
    return {
      requests: entries.length,
      // transferSize 0 with a non-zero body means it never touched the network.
      transferBytes: entries.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
      decodedBytes: entries.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
      serviceWorkerServed: entries.filter((entry) => entry.workerStart > 0).length,
      domContentLoadedMs: Math.round(navigation?.domContentLoadedEventEnd ?? 0),
    };
  });
}

async function waitForController(page: Page, timeoutMs = 60_000): Promise<void> {
  await page.waitForFunction(
    () => Boolean(navigator.serviceWorker.controller),
    undefined,
    { timeout: timeoutMs },
  );
}

async function expectUpdateActionsInView(prompt: Locator): Promise<void> {
  // tap()은 대상을 자동으로 스크롤하므로 터치하기 전에 두 버튼의 전체 영역을 검사한다.
  await expect(prompt).toHaveJSProperty("scrollTop", 0);
  for (const name of ["지금 업데이트", "나중에"]) {
    const button = prompt.getByRole("button", { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    const reachable = await button.evaluate((element) => {
      const root = element.getRootNode();
      const rect = element.getBoundingClientRect();
      return root instanceof ShadowRoot && rect.width >= 44 && rect.height >= 44
        && element.contains(root.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    expect(reachable, `${name} 버튼의 터치 영역이 가려지거나 너무 작습니다.`).toBe(true);
  }
}

async function verifyMobileUpdatePrompt(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  const prompt = page.locator("#toonstudio-sw-update .card");
  await expect(prompt).toBeVisible({ timeout: 30_000 });
  await expectUpdateActionsInView(prompt);
  const expectPromptAbove = async (target: Locator, label: string) => {
    await expectUpdateActionsInView(prompt);
    const [notice, control] = await Promise.all([prompt.boundingBox(), target.boundingBox()]);
    if (!notice || !control || notice.y + notice.height > control.y) {
      throw new Error(`업데이트 안내와 ${label} 영역이 겹치거나 보이지 않습니다.`);
    }
  };

  await page.getByRole("button", { name: "레이어 열기", exact: true }).tap();
  const panel = page.getByRole("dialog", { name: "작업 패널" });
  await panel.getByRole("tab", { name: "선택 항목", exact: true }).tap();
  const swatch = panel.getByRole("button", { name: "#71717a 색상 선택", exact: true });
  await expectPromptAbove(panel, "작업 패널");
  // 가로 화면에서도 패널의 고정 탭 아래에 색상칩이 오도록 패널 안에서만 이동한다.
  await swatch.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await swatch.tap();
  await expect(swatch).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByLabel("사용자 정의 색상 선택")).toHaveValue("#71717a");

  const close = panel.getByRole("button", { name: "설정 닫기", exact: true });
  await panel.evaluate((element) => element.scrollTo(0, 0));
  await panel.locator('[data-studio-sheet-kind="props"]').tap();
  await expect(panel).toHaveAttribute("data-studio-sheet-snap", "full");
  await close.tap({ trial: true });
  await expectPromptAbove(panel, "펼친 작업 패널");

  await close.tap();
  const focus = page.locator('[data-studio-canvas-focus-toggle="enter-focus-mobile"]');
  await expect(focus).toBeVisible();
  await expectPromptAbove(focus, "집중 캔버스 버튼");
  await focus.tap();
  await expect(page.locator("html")).toHaveAttribute("data-studio-canvas-focus-mode", "focus");
  await expectUpdateActionsInView(prompt);
  await page.locator('[data-studio-canvas-focus-toggle="show-all-tools"]').tap();
  await expect(page.locator("html")).toHaveAttribute("data-studio-canvas-focus-mode", "full-tools");
  await expectUpdateActionsInView(prompt);

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("모바일 화면 크기를 확인할 수 없습니다.");
  if (viewport.width > viewport.height) {
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await page.keyboard.down("Control");
    try {
      for (let step = 0; step < 6; step++) await page.mouse.wheel(0, -200);
    } finally {
      await page.keyboard.up("Control");
    }
    const fit = page.getByRole("button", { name: /원고 전체 보기/ });
    await expect(fit).toBeVisible();
    await expectPromptAbove(fit, "원고 전체 보기 버튼");
    await fit.tap();
    await expect(fit).toBeHidden();

    // Android Chrome에서 가로 숫자 키보드가 열린 뒤 남은 레이아웃 높이를 재현한다.
    const draw = page.locator('[data-studio-mobile-editing-dock="true"] [data-studio-primary-action="draw"]');
    await draw.tap();
    const width = page.getByRole("spinbutton", { name: "브러시 굵기 숫자" });
    await width.tap();
    await page.setViewportSize({ width: viewport.width, height: 116 });
    try {
      await expect(width).toBeFocused();
      await expect(width).toBeInViewport({ ratio: 1 });
      await expectPromptAbove(width, "브러시 굵기 입력칸");
    } finally {
      await page.setViewportSize(viewport);
    }
    await expect(draw).toBeVisible();
    await page.getByRole("button", { name: "브러시 설정 닫기", exact: true }).tap();
  }

  await page.locator('[data-studio-clarity-more-trigger="true"]:visible').tap();
  await page.getByText("모든 원고 도구", { exact: true }).tap();
  await page.getByRole("button", { name: "원고 관리", exact: true }).tap();
  await page.getByRole("button", { name: "페이지 보기", exact: true }).tap();
  const pages = page.getByRole("dialog", { name: "페이지 목록" });
  const handle = pages.locator('[data-studio-sheet-kind="pages"]');
  await handle.tap();
  await expect(pages).toHaveAttribute("data-studio-sheet-snap", "full");
  await handle.tap({ trial: true });
  await expectPromptAbove(pages, "펼친 페이지 목록");
  if (viewport.width > viewport.height) {
    const search = pages.getByRole("searchbox", { name: "페이지 검색", exact: true });
    await search.tap();
    await page.setViewportSize({ width: viewport.width, height: 123 });
    try {
      await expect(search).toBeFocused();
      await expect(search).toBeInViewport({ ratio: 1 });
      await expectPromptAbove(search, "페이지 검색칸");
      await search.fill("원고");
      await expect(search).toHaveValue("원고");
    } finally {
      await page.setViewportSize(viewport);
    }
  }
  await handle.tap();
  await expect(pages).toHaveAttribute("data-studio-sheet-snap", "compact");
  await expectUpdateActionsInView(prompt);
}

/**
 * `data-studio-cross-origin-isolation` is published by the Studio isolation
 * gate, which is a dynamic import — so it appears a beat after `load`. Poll for
 * it rather than sampling once.
 */
async function readIsolationDiagnostic(page: Page): Promise<string | null> {
  return page
    .waitForFunction(
      () => {
        const value = document.documentElement.getAttribute(
          "data-studio-cross-origin-isolation",
        );
        return value ? value : null;
      },
      undefined,
      { timeout: 20_000 },
    )
    .then((handle) => handle.jsonValue() as Promise<string>)
    .catch(() => null);
}

async function inspectWorker(page: Page): Promise<Record<string, unknown> | null> {
  return studioServiceWorkerReplyRecord(await page.evaluate(requestStudioServiceWorkerMessage, {
    message: { type: "toonstudio-sw:inspect" }, timeoutMs: 5_000,
  }));
}

async function main(): Promise<void> {
  if (!existsSync(join(DIST, "sw.js"))) {
    throw new Error("dist/sw.js missing — run `pnpm exec vite build --config apps/web/vite.config.ts` first");
  }

  const notes: string[] = [];
  const failures: string[] = [];
  let phase = "setup";
  const report: Record<string, unknown> = {};
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const checkpoint = (): void => {
    Object.assign(report, { phase, notes, failures, ok: false });
    writeFileSync(join(EVIDENCE_DIR, "service-worker-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  };
  const enterPhase = (next: string): void => { phase = next; checkpoint(); };
  const check = (label: string, ok: boolean, detail = ""): void => {
    notes.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures.push(label);
    checkpoint();
  };

  const realSw = readFileSync(join(DIST, "sw.js"), "utf8");
  // Simulate a deploy with the same behavior and cache schema but byte-different
  // script content so the browser installs a new worker and parks the update.
  const nextSw = realSw + `\n// deploy:${createHash("sha256").update(String(Date.now())).digest("hex").slice(0, 8)}\n`;
  let serveNextSw = false;

  const port = await findFreePort({ unavailableMessage: "sw verify port" });
  const origin = `http://127.0.0.1:${port}`;
  let navigationFailure: number | "timeout" | null = null;
  const server = startStaticServer(port, () => (serveNextSw ? nextSw : null), () => navigationFailure);

  let browser: Browser | null = null;
  let diagnosticPage: Page | null = null;
  const pageErrors: string[] = [];
  const pendingRequests = new Map<string, { url: string; resourceType: string; startedAt: number }>();
  const navigationEvents: { url: string; at: number }[] = [];
  report.origin = origin;

  try {
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext();
    const page = await context.newPage();
    diagnosticPage = page;
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    page.on("request", (request) => pendingRequests.set(`${request.method()} ${request.url()}`, {
      url: request.url(), resourceType: request.resourceType(), startedAt: Date.now(),
    }));
    page.on("requestfinished", (request) => pendingRequests.delete(`${request.method()} ${request.url()}`));
    page.on("requestfailed", (request) => pendingRequests.delete(`${request.method()} ${request.url()}`));
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame()) return;
      navigationEvents.push({ url: frame.url(), at: Date.now() });
      if (navigationEvents.length > 100) navigationEvents.shift();
    });

    // ---- 1. Cold load -----------------------------------------------------
    enterPhase("1-cold-load");
    await page.goto(`${origin}/studio`, { waitUntil: "load", timeout: 120_000 });
    const cold = await measureLoad(page);
    report.cold = cold;

    const isolated = await page.evaluate(() => globalThis.crossOriginIsolated);
    const onlineDiagnostic = await readIsolationDiagnostic(page);
    report.onlineIsolationDiagnostic = onlineDiagnostic;
    check(
      "studio document is cross-origin isolated",
      isolated === true && onlineDiagnostic === "enabled",
      `crossOriginIsolated=${String(isolated)} diagnostic=${String(onlineDiagnostic)}`,
    );

    // ---- 2. Registration + control ---------------------------------------
    enterPhase("2-registration-control");
    await waitForController(page);
    const controlled = await page.evaluate(
      () => navigator.serviceWorker.controller?.scriptURL ?? null,
    );
    check(
      "service worker controls the isolated studio client",
      controlled?.endsWith("/sw.js") === true,
      String(controlled),
    );

    // ---- 3. Precache populated -------------------------------------------
    enterPhase("3-precache");
    const state = await inspectWorker(page);
    report.workerState = state;
    const entries = (state?.entries ?? {}) as Record<string, number>;
    check(
      "precache bucket populated",
      (entries.precache ?? 0) >= 10,
      `precache entries=${entries.precache ?? 0}, buildId=${String(state?.buildId)}`,
    );

    // ---- 4. Warm load -----------------------------------------------------
    enterPhase("4-warm-load");
    await page.reload({ waitUntil: "load", timeout: 120_000 });
    await waitForController(page);
    const warm = await measureLoad(page);
    report.warm = warm;
    check(
      "warm load transfers fewer bytes than cold",
      warm.transferBytes < cold.transferBytes,
      `cold=${cold.transferBytes}B warm=${warm.transferBytes}B (${(
        (1 - warm.transferBytes / Math.max(1, cold.transferBytes)) * 100
      ).toFixed(1)}% saved)`,
    );
    check(
      "warm load is served through the service worker",
      warm.serviceWorkerServed > 0,
      `${warm.serviceWorkerServed}/${warm.requests} requests via SW`,
    );

    const warmUp = await waitForStudioServiceWorkerWarmUp((timeoutMs) => page.evaluate(requestStudioServiceWorkerMessage, {
      message: { type: "toonstudio-sw:inspect" }, timeoutMs,
    }));
    report.warmUp = warmUp;
    const warmState = warmUp.state;
    report.workerStateAfterWarm = warmState;
    const warmEntries = (warmState?.entries ?? {}) as Record<string, number>;
    // Runtime caches are intentionally demand-filled, so the cold controlled
    // load may still report zero entries. The first warm navigation is the
    // earliest deterministic point where immutable assets must be present.
    check(
      "runtime immutable bucket populated",
      (warmEntries.immutable ?? 0) > 0,
      `immutable entries=${warmEntries.immutable ?? 0}`,
    );
    check(
      "studio navigation triggers the deferred i18n warm-up",
      warmUp.status === "ready",
      `status=${warmUp.status} elapsedMs=${warmUp.elapsedMs} attempts=${warmUp.attempts} warmUpStarted=${String(warmState?.warmUpStarted)} data entries=${warmEntries.data ?? 0}`,
    );

    // Product runtime prepares the full editor automatically in idle time. The verifier sends the
    // same bounded request directly so readiness is deterministic before the network is disabled.
    // An unprepared client still uses the independent rescue path tested in local-first-browser.
    const prepared = await page.evaluate(requestStudioServiceWorkerMessage, {
      message: { type: "toonstudio-sw:prepare-offline", urls: [] }, timeoutMs: 45_000,
    });
    report.offlinePreparation = prepared;
    const preparation = studioServiceWorkerReplyRecord(prepared);
    check("complete editor pack is prepared before checking full Studio offline boot", isCompleteStudioOfflinePreparation(prepared),
      `status=${prepared.status} elapsedMs=${prepared.elapsedMs} checked=${String(preparation?.checked)} cached=${String(preparation?.cached)} missing=${JSON.stringify(preparation?.missing)} error=${String(prepared.error ?? preparation?.error ?? "")}`);

    // ---- 5. Offline -------------------------------------------------------
    enterPhase("5-offline");
    await context.setOffline(true);
    await page.reload({ waitUntil: "load", timeout: 120_000 });
    const offlineIsolated = await page.evaluate(() => globalThis.crossOriginIsolated);
    const offlineDiagnostic = await readIsolationDiagnostic(page);
    const offlineMounted = await page.evaluate(
      () => (document.getElementById("root")?.childElementCount ?? 0) > 0,
    );
    const offline = await measureLoad(page);
    report.offline = offline;
    const inkMeshUrls = resolveInkMeshDrawingUrls(JSON.parse(readFileSync(join(DIST, ".vite/manifest.json"), "utf8")) as StudioViteManifest);
    const offlineStaticCritical = await page.evaluate(async (urls) =>
      Promise.all(urls.map(async (url) => {
        try {
          const response = await fetch(url);
          return { url, status: response.status, ok: response.ok };
        } catch (error) {
          return { url, status: 0, ok: false, error: String(error) };
        }
      })),
    [
      ...resolveStudioServiceWorkerStaticCriticalUrls(collectStudioBootstrapUrls(readFileSync(join(DIST, "index.html"), "utf8"))),
      ...inkMeshUrls,
    ]);
    report.offlineStaticCritical = offlineStaticCritical;
    const unavailableStaticCritical = offlineStaticCritical.filter((entry) => !entry.ok);
    check(
      "offline shell and recovery dependencies stay available",
      unavailableStaticCritical.length === 0,
      unavailableStaticCritical.map((entry) => `${entry.url}:${entry.status}`).join(", "),
    );
    // A lazy brush warmup can happen at different times. Force the actual shipped module
    // to instantiate its matching binary with the connection still disabled.
    const inkMeshPointStride = await page.evaluate(async ([moduleUrl, wasmUrl]) => {
      const { default: createInkMesh } = await import(new URL(moduleUrl, location.origin).href);
      const mesh = await createInkMesh({
        locateFile(path: string, scriptDirectory: string) {
          return path.endsWith(".wasm")
            ? new URL(wasmUrl, location.origin).href : new URL(path, scriptDirectory || location.origin).href;
        },
      });
      return mesh._imk_point_stride() as number;
    }, inkMeshUrls);
    report.offlineInkMeshPointStride = inkMeshPointStride;
    check("offline Ink mesh module and WASM instantiate together", inkMeshPointStride === 6, `point stride=${inkMeshPointStride}`);
    check("studio renders with the network down", offlineMounted, `#root children>0=${offlineMounted}`);
    check(
      "offline studio keeps cross-origin isolation",
      offlineIsolated === true && offlineDiagnostic === "enabled",
      `crossOriginIsolated=${String(offlineIsolated)} diagnostic=${String(offlineDiagnostic)}`,
    );
    check(
      "offline load makes no network transfer",
      offline.transferBytes === 0,
      `transferBytes=${offline.transferBytes}`,
    );
    await context.setOffline(false);

    // Real origin failures (not page.route mocks): navigation preload must pass
    // through the shipped worker, preserving both isolation and permission failures.
    for (const failure of [500, 503, "timeout", 403, 404] as const) {
      enterPhase(`5-origin-${failure}`);
      navigationFailure = failure;
      const started = Date.now();
      const response = await page.reload({ waitUntil: "load", timeout: 20_000 });
      const recovered = failure === "timeout" || failure >= 500;
      const status = response?.status();
      check(`origin ${failure} ${recovered ? "recovers cached shell" : "is not hidden"}`,
        status === (recovered ? 200 : failure), `status=${status}`);
      if (recovered) {
        check(`origin ${failure} reports cached-shell provenance`,
          /toonstudio-offline/u.test(response?.headers()["server-timing"] ?? ""));
        check(`origin ${failure} preserves isolation`, await page.evaluate(() => globalThis.crossOriginIsolated));
      }
      if (failure === "timeout") check("stalled origin recovery has a bounded deadline", Date.now() - started < 12_000);
      navigationFailure = null;
      await page.reload({ waitUntil: "load", timeout: 20_000 });
      await waitForController(page);
    }

    // ---- 6. Update flow: a new worker must park, not take over ------------
    enterPhase("6-update");
    serveNextSw = true;
    const controllerBefore = await page.evaluate(
      () => navigator.serviceWorker.controller?.scriptURL ?? null,
    );
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });
    const waiting = await page
      .waitForFunction(
        async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return Boolean(registration?.waiting);
        },
        undefined,
        { timeout: 30_000 },
      )
      .then(() => true)
      .catch(() => false);
    check("a new deploy installs and parks in `waiting`", waiting);

    const controllerAfter = await page.evaluate(
      () => navigator.serviceWorker.controller?.scriptURL ?? null,
    );
    const stillSameController = controllerBefore === controllerAfter;
    check(
      "waiting worker does NOT seize control of the live session",
      stillSameController,
      "no mid-session swap",
    );

    const promptShown = await page
      .waitForFunction(
        () => Boolean(document.getElementById("toonstudio-sw-update")),
        undefined,
        { timeout: 15_000 },
      )
      .then(() => true)
      .catch(() => false);
    check("artist is told an update is ready", promptShown);

    // Applying is explicit; it must then actually hand over.
    const applied = await page.evaluate(async () => {
      const api = (globalThis as unknown as {
        __toonspectrumServiceWorker?: { applyUpdate: () => Promise<void> };
      }).__toonspectrumServiceWorker;
      if (!api) return false;
      const changed = new Promise<boolean>((done) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => done(true), {
          once: true,
        });
        setTimeout(() => done(false), 10_000);
      });
      const registration = await navigator.serviceWorker.getRegistration();
      registration?.waiting?.postMessage({ type: "toonstudio-sw:apply-update" });
      return changed;
    });
    check("explicit apply hands control to the new worker", applied);

    // ---- 7. Kill switch ---------------------------------------------------
    enterPhase("7-reset");
    serveNextSw = false;
    await page.goto(`${origin}/studio?${RESET_QUERY}=1`, {
      waitUntil: "load",
      timeout: 120_000,
    });
    const recovered = await page
      .waitForFunction(
        async () => {
          const registrations = await navigator.serviceWorker.getRegistrations();
          const keys = await caches.keys();
          return (
            registrations.length === 0
            && keys.every((key) => !key.startsWith("toonstudio-sw-"))
          );
        },
        undefined,
        { timeout: 30_000 },
      )
      .then(() => true)
      .catch(() => false);
    check(
      "kill switch unregisters the worker and purges every owned cache",
      recovered,
    );

    for (const viewport of [{ width: 375, height: 812 }, { width: 640, height: 360 }]) {
      const size = `${viewport.width}×${viewport.height}`;
      enterPhase(`8-mobile-update-${size}`);
      serveNextSw = false;
      const mobile = await browser.newPage({
        baseURL: origin, viewport, isMobile: true, hasTouch: true, locale: "ko-KR",
      });
      diagnosticPage = mobile;
      mobile.setDefaultTimeout(30_000);
      mobile.on("pageerror", (error) => pageErrors.push(String(error)));
      await openGuestEditor(mobile, { dismissStartDock: true, keepCanvasFocusMode: true });
      await waitForController(mobile);
      serveNextSw = true;
      await verifyMobileUpdatePrompt(mobile);
      const stillWaiting = await mobile.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
      check(`${size}에서 색상칩 선택과 집중 캔버스 전환 뒤에도 업데이트가 대기 중이다`, stillWaiting);
    }

    report.pageErrors = pageErrors;
    check("no uncaught page errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
    phase = "complete";
  } catch (error) {
    report.fatalError = error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error);
    failures.push(`${phase}: ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  } finally {
    report.pageErrors = pageErrors;
    report.navigationEvents = navigationEvents;
    report.pendingRequests = [...pendingRequests.values()].slice(0, 100);
    if (diagnosticPage && !diagnosticPage.isClosed()) {
      report.lastUrl = diagnosticPage.url();
      report.workerAtExit = await Promise.race([
        diagnosticPage.evaluate(async () => ({
          href: location.href,
          readyState: document.readyState,
          controller: navigator.serviceWorker.controller?.scriptURL ?? null,
          registrations: (await navigator.serviceWorker.getRegistrations()).map((registration) => ({
            scope: registration.scope,
            active: registration.active?.state ?? null,
            waiting: registration.waiting?.state ?? null,
            installing: registration.installing?.state ?? null,
          })),
          cacheKeys: await caches.keys(),
        })).catch((error: unknown) => ({ diagnosticError: String(error) })),
        new Promise<{ diagnosticError: string }>((done) => {
          const timer = setTimeout(() => done({ diagnosticError: "종료 상태 조회 3초 제한 초과" }), 3_000);
          timer.unref();
        }),
      ]);
    }
    Object.assign(report, { phase, notes, failures, ok: phase === "complete" && failures.length === 0 });
    writeFileSync(join(EVIDENCE_DIR, "service-worker-report.json"), `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report, null, 2));
    await browser?.close().catch(() => undefined);
    await new Promise<void>((done) => server.close(() => done()));
  }

  if (failures.length > 0) process.exit(1);
}

void main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
