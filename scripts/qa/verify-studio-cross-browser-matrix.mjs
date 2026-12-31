#!/usr/bin/env node

/**
 * Cross-browser Studio route audit for the long soak workflow.
 * Expects `dist/` to exist. It launches one Vite preview server and sweeps Chromium, Firefox and
 * WebKit across desktop, tablet and embedded-mobile viewport contracts.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import { preview as startVitePreview } from "vite";

import { isOptionalStudioPreviewApiError } from "../lib/studio-verify-preview-errors.mts";
import { createStudioOfflinePreviewServerFixture, installStudioOfflinePreviewFixture } from "../lib/studio-offline-preview-fixture.mjs";

const OUTPUT_DIR = resolve(process.env.TOONSPECTRUM_VERIFY_DIR ?? "artifacts/studio-cross-browser");
const LOCALE = process.env.TOONSPECTRUM_VERIFY_LOCALE ?? "ko-KR";
const COLOR_SCHEME = process.env.TOONSPECTRUM_VERIFY_COLOR_SCHEME === "dark" ? "dark" : "light";
const REDUCED_MOTION = process.env.TOONSPECTRUM_VERIFY_REDUCED_MOTION === "reduce" ? "reduce" : "no-preference";
const MIN_TAP = 43.5;

export const ENGINES = Object.freeze([
  { id: "chromium", type: chromium },
  { id: "firefox", type: firefox },
  { id: "webkit", type: webkit },
]);

export const PROFILES = Object.freeze([
  {
    id: "desktop-1440",
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    hasTouch: false,
    isMobile: false,
    userAgent: undefined,
  },
  {
    id: "tablet-768",
    width: 768,
    height: 1024,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 " +
      "(KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  },
  {
    id: "kakaotalk-android-360",
    width: 360,
    height: 592,
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 KAKAOTALK 10.4.3",
  },
  {
    id: "instagram-ios-390",
    width: 390,
    height: 664,
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 " +
      "(KHTML, like Gecko) Mobile/21E236 Instagram 320.0.0.0.0 (iPhone15,3; iOS 17_4; ko_KR)",
  },
]);

export const ROUTES = Object.freeze([
  { id: "home", path: "/studio" },
  { id: "editor", path: "/studio/canvas" },
  { id: "comic", path: "/studio/comic" },
  { id: "animation", path: "/studio/animation" },
  { id: "brushes", path: "/studio/brushes" },
  { id: "lift3d", path: "/studio/lift3d" },
  { id: "publish", path: "/studio/publish" },
]);

const IGNORED_CONSOLE = [
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "cdn.jsdelivr.net",
];

function log(message) {
  console.log(`[verify-soak-cross-browser] ${message}`);
}

async function findFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolvePort(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      if (response.status >= 200 && response.status < 500) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 300));
  }
  throw new Error(`Preview server did not become ready: ${lastError ?? url}`);
}

export async function installGuestBoundary(page) {
  await page.route("**/api/auth/session", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({ authenticated: false, user: null }),
    });
  });
}

export async function auditPage(page) {
  return page.evaluate((minimumTap) => { // NOSONAR javascript:S3776
    const viewportWidth = window.innerWidth;
    const selectors = "button, a[href], summary, [role='button'], input:not([type='hidden']), select, textarea";
    const candidates = Array.from(document.querySelectorAll(selectors));

    function isVisible(element) {
      if (element.closest("[hidden], [inert], [aria-hidden='true']")) return false;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      for (let details = element.closest("details:not([open])"); details; details = details.parentElement?.closest("details:not([open])")) {
        if (!details.querySelector(":scope > summary")?.contains(element)) return false;
      }
      // 비포커스 sr-only 링크는 페인트되지 않는다. 키보드 노출·이동은 아래에서 별도 검증한다.
      if (/^rect\(0px,?\s*0px,?\s*0px,?\s*0px\)$/u.test(style.clip) || style.clipPath === "inset(50%)") return false;
      const rect = element.getBoundingClientRect();
      return rect.width >= 2 && rect.height >= 2;
    }

    function scrollContainer(element) {
      let parent = element.parentElement;
      while (parent && parent !== document.body) {
        const style = getComputedStyle(parent);
        if (["auto", "scroll"].includes(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1) return parent;
        parent = parent.parentElement;
      }
      return null;
    }

    function label(element) {
      return (
        element.getAttribute("aria-label") ||
        element.getAttribute("title") ||
        element.textContent ||
        element.tagName
      ).trim().replace(/\s+/g, " ").slice(0, 80);
    }

    const offscreen = [];
    const smallTargets = [];
    const unnamed = [];
    const controls = [];
    for (const element of candidates) {
      if (!isVisible(element)) continue;
      const rect = element.getBoundingClientRect();
      const inScrollRow = Boolean(scrollContainer(element));
      controls.push({ label: label(element), tag: element.tagName.toLowerCase(), width: rect.width, height: rect.height, inScrollRow });
      const disabled = element.matches(":disabled") || element.getAttribute("aria-disabled") === "true";
      if (!inScrollRow && (rect.left < -0.5 || rect.right > viewportWidth + 0.5)) {
        offscreen.push(`${element.tagName.toLowerCase()}“${label(element)}” rect=[${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] vw=${viewportWidth}`);
      }
      if (
        !disabled &&
        !inScrollRow &&
        element.matches("button, a[href], [role='button']") &&
        (rect.width < minimumTap || rect.height < minimumTap)
      ) {
        smallTargets.push(`${element.tagName.toLowerCase()}“${label(element)}” ${rect.width.toFixed(1)}×${rect.height.toFixed(1)}`);
      }
      if (!disabled && !element.getAttribute("aria-label") && !element.getAttribute("aria-labelledby")) {
        if (element.matches("button, [role='button']") && !(element.textContent || "").trim()) {
          unnamed.push(`${element.tagName.toLowerCase()}.${String(element.className).replace(/\s+/g, ".").slice(0, 100)}`);
        }
        if (element.matches("input, select, textarea") && !element.labels?.length && !element.getAttribute("title")) {
          unnamed.push(`${element.tagName.toLowerCase()}[type=${element.getAttribute("type") || "text"}]`);
        }
      }
    }

    return {
      controls,
      documentOverflowX: Math.max(0, document.documentElement.scrollWidth - viewportWidth),
      offscreen: [...new Set(offscreen)],
      smallTargets: [...new Set(smallTargets)],
      unnamed: [...new Set(unnamed)],
    };
  }, MIN_TAP);
}

export async function auditSkipLinks(page) {
  const failures = [];
  const links = page.locator('a[data-studio-skip-link="true"][href^="#"]');
  for (let index = 0; index < await links.count(); index += 1) {
    const link = links.nth(index);
    if (await link.evaluate((node) => {
      if (node.closest('[hidden], [inert], [aria-hidden="true"]')) return true;
      for (let element = node; element; element = element.parentElement) {
        const style = getComputedStyle(element);
        // sr-only links remain focusable; a display:none ancestor is a genuinely absent entry.
        if (style.display === "none") return true;
      }
      return getComputedStyle(node).visibility === "hidden";
    })) continue;
    const href = await link.getAttribute("href");
    await link.focus();
    const shown = await link.evaluate((node) => {
      const rect = node.getBoundingClientRect(), style = getComputedStyle(node);
      return document.activeElement === node && rect.width >= 2 && rect.height >= 2
        && rect.left >= -0.5 && rect.right <= innerWidth + 0.5 && rect.top >= -0.5 && rect.bottom <= innerHeight + 0.5
        && style.clip === "auto" && style.clipPath === "none";
    });
    if (!shown) failures.push(`skip link is not visible on keyboard focus: ${href}`);
    await link.press("Enter");
    const moved = await page.evaluate((targetId) => {
      const target = document.getElementById(targetId);
      return Boolean(target && (target === document.activeElement || target.contains(document.activeElement)));
    }, decodeURIComponent((href ?? "").slice(1)));
    if (!moved) failures.push(`skip link did not focus its target: ${href}`);
  }
  return failures;
}

/** A stationary or infinite animation must not leave the entire route matrix waiting forever. */
export async function settleRouteAnimations(page, timeoutMs = 60_000) {
  await page.waitForFunction(() => document.getAnimations().every((animation) => {
    if (animation.playState !== "running" && !animation.pending) return true;
    return animation.effect?.getComputedTiming().iterations === Infinity;
  }), undefined, { timeout: timeoutMs, polling: "raf" });
}

/** Keep the initial route evidence, then enter the actual full editor to test its menu and skip links. */
export async function auditEditorRoute(page, routeId, dependencies, auditInitial, auditExpanded) {
  const canvas = page.locator('[data-studio-editor="true"] [data-studio-canvas-viewport="true"]');
  await canvas.filter({ visible: true }).first().waitFor({ state: "visible", timeout: 60_000 });
  const menubar = page.locator('[data-studio-app-menubar="true"]');
  const showAll = page.locator('[data-studio-canvas-focus-bar="true"] [data-studio-canvas-focus-toggle="show-all-tools"]');
  await menubar.filter({ visible: true }).or(showAll.filter({ visible: true })).first().waitFor({ state: "visible", timeout: 60_000 });
  const initial = await auditInitial();
  const closedRouteModal = await dependencies.closeStudioInAppRouteModal(page, routeId, 60_000);
  const expandedFocusCanvas = await dependencies.ensureStudioFullTools(page, 60_000);
  await menubar.filter({ visible: true }).first().waitFor({ state: "visible", timeout: 60_000 });
  await dependencies.waitForStudioShellHydration(page, 60_000);
  const expanded = await auditExpanded();
  return { initial, expanded, closedRouteModal, expandedFocusCanvas };
}

async function main() { // NOSONAR javascript:S3776
  // 이 모듈의 감사 함수는 Playwright도 불러온다. 편집기 준비 검사는 실제 CLI에서만 로드한다.
  const { tsImport } = await import("tsx/esm/api");
  const { waitForStudioShellHydration } = await tsImport("../lib/studio-shell-hydration.ts", import.meta.url);
  const { ensureStudioFullTools } = await tsImport("../lib/studio-drawing-readiness.ts", import.meta.url);
  const { closeStudioInAppRouteModal } = await tsImport("../lib/studio-inapp-route-modal.ts", import.meta.url);
  await mkdir(OUTPUT_DIR, { recursive: true });
  const externalBaseUrl = process.env.TOONSPECTRUM_VERIFY_BASE_URL;
  const port = externalBaseUrl ? 0 : await findFreePort();
  const baseUrl = externalBaseUrl ?? `http://127.0.0.1:${port}`;
  const serverFixture = externalBaseUrl ? null : createStudioOfflinePreviewServerFixture(baseUrl);
  const preview = serverFixture ? await startVitePreview({
    configFile: fileURLToPath(new URL("../../apps/web/vite.config.ts", import.meta.url)),
    preview: { host: "127.0.0.1", port, strictPort: true },
    plugins: [serverFixture.plugin],
  }) : null;
  preview?.printUrls();

  let hardFailures = 0;
  let warnings = 0;
  const results = [];
  const selected = (values, key) => {
    const filter = process.env[key]?.split(",");
    if (!filter) return values;
    const unknown = filter.filter((id) => !values.some((value) => value.id === id));
    if (unknown.length) throw new Error(`Unknown ${key}: ${unknown.join(", ")}`);
    return values.filter((value) => filter.includes(value.id));
  };
  try {
    await waitForServer(baseUrl);
    for (const engine of selected(ENGINES, "TOONSPECTRUM_VERIFY_ENGINES")) {
      const browser = await engine.type.launch({ headless: true });
      try {
        for (const profile of selected(PROFILES, "TOONSPECTRUM_VERIFY_PROFILES")) {
          const context = await browser.newContext({
            viewport: { width: profile.width, height: profile.height },
            deviceScaleFactor: profile.deviceScaleFactor,
            hasTouch: profile.hasTouch,
            isMobile: engine.id === "firefox" ? false : profile.isMobile,
            userAgent: profile.userAgent,
            locale: LOCALE,
            colorScheme: COLOR_SCHEME,
            reducedMotion: REDUCED_MOTION,
          });
          const previewFixture = await installStudioOfflinePreviewFixture(context, externalBaseUrl ? "" : baseUrl, serverFixture);
          try {
            for (const route of selected(ROUTES, "TOONSPECTRUM_VERIFY_ROUTES")) {
              const page = await context.newPage();
              const scope = `${engine.id}/${profile.id}/${route.id}`;
              const fixtureResponseStart = previewFixture.responses.length;
              const fixtureUnexpectedStart = previewFixture.unexpectedResponses.length;
              const fixtureEvidence = () => ({ mode: previewFixture.mode, responses: previewFixture.responses.slice(fixtureResponseStart),
                unexpectedResponses: previewFixture.unexpectedResponses.slice(fixtureUnexpectedStart) });
              const consoleErrors = [];
              const pageErrors = [];
              const failedResponses = [];
              const consoleDetails = [];
              const pendingRequests = new Map();
              page.on("request", (request) => pendingRequests.set(request.url(), request.resourceType()));
              page.on("requestfinished", (request) => pendingRequests.delete(request.url()));
              page.on("requestfailed", (request) => pendingRequests.delete(request.url()));
              page.on("response", (response) => {
                if (response.status() >= 400) failedResponses.push({ url: response.url(), method: response.request().method(), status: response.status() });
              });
              page.on("pageerror", (error) => pageErrors.push(error.message));
              page.on("console", (message) => {
                if (message.type() !== "error") return;
                const text = message.text();
                const location = message.location();
                const optionalPreviewApi = isOptionalStudioPreviewApiError(`${text} ${location.url}`, baseUrl);
                const expectedFixtureResponse = previewFixture.isExpectedConsole(text, location.url);
                consoleDetails.push({ text, location, optionalPreviewApi, expectedFixtureResponse });
                if (!expectedFixtureResponse && !optionalPreviewApi && !IGNORED_CONSOLE.some((ignored) => text.includes(ignored))) consoleErrors.push(text);
              });
              await installGuestBoundary(page);
              try {
                await page.goto(`${baseUrl}${route.path}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
                await page.locator("body").waitFor({ state: "visible", timeout: 20_000 });
                const auditSurface = async () => {
                  await page.waitForTimeout(route.path.startsWith("/studio") ? 2_500 : 1_000);
                  await settleRouteAnimations(page);
                  return { metrics: await auditPage(page), failures: await auditSkipLinks(page) };
                };
                const editorRoute = !["home", "lift3d", "publish"].includes(route.id);
                let editorEvidence = null;
                let metrics;
                let failures;
                if (editorRoute) {
                  editorEvidence = await auditEditorRoute(page, route.id, {
                    waitForStudioShellHydration, ensureStudioFullTools, closeStudioInAppRouteModal,
                  }, async () => {
                    const initial = await auditSurface();
                    const firstMetrics = initial.metrics;
                    if (initial.failures.length || firstMetrics.documentOverflowX > 1 || firstMetrics.offscreen.length
                      || (process.env.TOONSPECTRUM_VERIFY_STRICT_A11Y === "1" && (firstMetrics.smallTargets.length || firstMetrics.unnamed.length))
                      || process.env.TOONSPECTRUM_VERIFY_SCREENSHOTS === "1") {
                      await page.screenshot({ path: join(OUTPUT_DIR, `${scope.replaceAll("/", "--")}--initial.png`), fullPage: false });
                    }
                    return initial;
                  }, auditSurface);
                  metrics = editorEvidence.expanded.metrics;
                  failures = [...editorEvidence.initial.failures.map((item) => `initial: ${item}`), ...editorEvidence.expanded.failures];
                } else {
                  const selector = route.id === "lift3d" ? "#studio-lift3d-title" : route.id === "publish" ? "input" : "h1";
                  await page.locator(selector).filter({ visible: true }).first().waitFor({ state: "visible", timeout: 60_000 });
                  ({ metrics, failures } = await auditSurface());
                }
                const checkedSurfaces = editorEvidence
                  ? [["initial: ", editorEvidence.initial.metrics], ["", metrics]] : [["", metrics]];
                for (const [phase, surface] of checkedSurfaces) {
                  if (surface.documentOverflowX > 1) failures.push(`${phase}document horizontal overflow ${surface.documentOverflowX}px`);
                  for (const item of surface.offscreen) failures.push(`${phase}offscreen control: ${item}`);
                }
                for (const item of pageErrors.slice(0, 5)) failures.push(`page error: ${item}`);
                for (const item of consoleErrors.slice(0, 5)) failures.push(`console error: ${item}`);
                for (const item of previewFixture.unexpectedResponses.slice(fixtureUnexpectedStart)) {
                  failures.push(`unexpected API response: ${item.method} ${item.status} ${item.url}`);
                }

                if (process.env.TOONSPECTRUM_VERIFY_STRICT_A11Y === "1") {
                  for (const [phase, surface] of checkedSurfaces) {
                    failures.push(...surface.smallTargets.map((item) => `${phase}small tap target: ${item}`));
                    failures.push(...surface.unnamed.map((item) => `${phase}unnamed control: ${item}`));
                  }
                }
                const serviceWorker = await page.evaluate(() => ({
                  supported: "serviceWorker" in navigator,
                  controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
                  state: navigator.serviceWorker?.controller?.state ?? null,
                }));
                results.push({ scope, metrics, editorEvidence, previewFixture: fixtureEvidence(), serviceWorker, pageErrors, consoleErrors, consoleDetails, failedResponses, failures });
                for (const failure of failures) {
                  hardFailures += 1;
                  log(`${scope} FAIL: ${failure}`);
                }
                for (const [phase, surface] of checkedSurfaces) {
                  for (const item of surface.smallTargets) {
                    warnings += 1;
                    log(`${scope} warn: ${phase}small tap target: ${item}`);
                  }
                  for (const item of surface.unnamed) {
                    warnings += 1;
                    log(`${scope} warn: ${phase}unnamed control: ${item}`);
                  }
                }
                if (failures.length || process.env.TOONSPECTRUM_VERIFY_SCREENSHOTS === "1") {
                  await page.screenshot({
                    path: join(OUTPUT_DIR, `${scope.replaceAll("/", "--")}.png`),
                    fullPage: false,
                  });
                }
                log(`${scope}: overflowX=${metrics.documentOverflowX} offscreen=${metrics.offscreen.length} small=${metrics.smallTargets.length} unnamed=${metrics.unnamed.length} errors=${pageErrors.length + consoleErrors.length} ok=${failures.length === 0}`);
              } catch (error) {
                hardFailures += 1;
                results.push({ scope, navigationError: error?.message ?? String(error), previewFixture: fixtureEvidence(), url: page.url(),
                  pageErrors, consoleErrors, consoleDetails, failedResponses, pendingRequests: [...pendingRequests],
                  readiness: await page.evaluate(() => ({ readyState: document.readyState, rootText: document.getElementById("root")?.textContent?.slice(0, 1500),
                    editorCount: document.querySelectorAll('[data-studio-editor="true"]').length,
                    menubarCount: document.querySelectorAll('[data-studio-app-menubar="true"]').length })).catch(() => null) });
                log(`${scope} FAIL: navigation or audit error: ${error?.message ?? error}`);
              } finally {
                await page.close().catch(() => undefined);
              }
            }
          } finally {
            await context.close();
          }
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    try {
      await preview?.close();
    } finally {
      await writeFile(join(OUTPUT_DIR, "report.json"), JSON.stringify({
        baseUrl, locale: LOCALE, colorScheme: COLOR_SCHEME, reducedMotion: REDUCED_MOTION,
        hardFailures, warnings, results,
      }, null, 2));
    }
  }

  log(`RESULT: ${hardFailures ? "FAIL" : "PASS"} hardFailures=${hardFailures} warnings=${warnings} locale=${LOCALE} color=${COLOR_SCHEME} motion=${REDUCED_MOTION}`);
  if (hardFailures) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch((error) => {
  log(`FATAL: ${error?.stack ?? error}`);
  process.exitCode = 2;
});
