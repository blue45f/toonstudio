/**
 * Production-preview E2E for the real multi-window Studio companion.
 *
 * This deliberately does not mock BroadcastChannel or render multiple React roots in one
 * document. It opens the shipped Studio, expands the advanced View tools into an actual popup,
 * verifies bidirectional tool commands across two top-level pages, opens a dedicated Navigator
 * window, and proves close/reopen recovery.
 *
 * Run after `pnpm run build`:
 *   pnpm run verify:studio-companion
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  chromium,
  type BrowserContext,
  type ConsoleMessage,
  type Page,
} from "playwright";
import { preview, type PreviewServer } from "vite";

import { createCompanionPreviewApiDiagnostics } from "./lib/studio-companion-preview-diagnostics";
import { observeCompanionRequestTimeline, type CompanionRequestTimeline } from "./lib/studio-companion-request-timeline";
import { companionStaticPreviewOptions } from "./lib/studio-companion-static-preview.mjs";
import { observeStudioPreviewNavigationRequests, type StudioNavigationSettlementReceipt } from "./lib/studio-preview-navigation-settlement";
import { openStudioMainMenu } from "./lib/studio-shell-interactions";
import { findFreePort, waitForServer } from "./lib/studio-verify-preview-harness.mjs";

const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
const UI_DENSITY_KEY = "toonstudio-studio-ui-density:v1";
const LANGUAGE_KEY = "toonstudio-lang";
const SCRATCH =
  process.env.TOONSPECTRUM_COMPANION_VERIFY_DIR
  ?? process.env.TOONSPECTRUM_VERIFY_DIR
  ?? join(tmpdir(), "toonstudio-studio-companion");

type PageDiagnostics = {
  navigationSettlements: readonly StudioNavigationSettlementReceipt[];
  requestTimeline: CompanionRequestTimeline;
  consoleErrors: string[];
  failedResponses: string[];
  pageErrors: string[];
  staticPreviewApiUnavailable: string[];
};

type VerificationResult = {
  companionConnected: boolean;
  commandRoundTrip: boolean;
  navigatorConnected: boolean;
  navigatorPreviewReady: boolean;
  navigatorReconnected: boolean;
  workspaceReconnected: boolean;
  sessionPreserved: boolean;
  diagnostics: Record<string, PageDiagnostics>;
  screenshots: string[];
};

type PopupObserver = (page: Page) => void;

function log(message: string): void {
  console.log(`[verify-companion] ${message}`);
}

function staticPreviewUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:"
      && parsed.hostname === "127.0.0.1"
      && parsed.port.length > 0
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function isExpectedStaticPreviewSocketIoHandshakeClose(
  message: string,
  previewBaseUrl: string,
): boolean {
  const preview = staticPreviewUrl(previewBaseUrl);
  if (!preview) return false;
  return message === [
    "WebSocket connection to ",
    `'ws://127.0.0.1:${preview.port}/socket.io/?EIO=4&transport=websocket' failed: `,
    "Connection closed before receiving a handshake response",
  ].join("");
}

function isExpectedStaticPreviewConsoleError(
  message: ConsoleMessage,
  previewBaseUrl: string,
): boolean {
  const text = message.text();
  const location = message.location().url;
  if (!isExpectedStaticPreviewSocketIoHandshakeClose(text, previewBaseUrl)) return false;
  if (!location) return true;
  const preview = staticPreviewUrl(previewBaseUrl);
  try {
    const source = new URL(location);
    return preview !== null
      && source.origin === preview.origin
      && /^\/assets\/[A-Za-z0-9._-]+\.js$/u.test(source.pathname)
      && source.search === ""
      && source.hash === "";
  } catch {
    return false;
  }
}

function messageWithLocation(message: ConsoleMessage): string {
  const location = message.location().url;
  return location ? `${message.text()} @ ${location}` : message.text();
}

function observePage(
  page: Page,
  label: string,
  previewBaseUrl: string,
  navigationSettlements: readonly StudioNavigationSettlementReceipt[],
  requestTimeline: CompanionRequestTimeline,
): PageDiagnostics {
  const diagnostics: PageDiagnostics = {
    navigationSettlements,
    requestTimeline,
    consoleErrors: [],
    failedResponses: [],
    pageErrors: [],
    staticPreviewApiUnavailable: [],
  };
  const apiDiagnostics = createCompanionPreviewApiDiagnostics(previewBaseUrl);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const value = messageWithLocation(message);
    if (apiDiagnostics.consoleUnavailable(value)) diagnostics.staticPreviewApiUnavailable.push(value);
    else if (!isExpectedStaticPreviewConsoleError(message, previewBaseUrl)) {
      diagnostics.consoleErrors.push(value);
    }
  });
  page.on("pageerror", (error) => {
    diagnostics.pageErrors.push(String(error));
  });
  page.on("response", (response) => {
    if (response.status() < 400) return;
    const value = `${response.status()} ${response.url()}`;
    if (apiDiagnostics.observeResponse(response.request(), response.status(), response.url())) {
      diagnostics.staticPreviewApiUnavailable.push(value);
    } else {
      diagnostics.failedResponses.push(value);
    }
  });
  page.on("requestfailed", (request) => {
    const value = `${request.failure()?.errorText ?? "request failed"} ${request.url()}`;
    if (apiDiagnostics.observedUnavailableAbort(request)) diagnostics.staticPreviewApiUnavailable.push(value);
    else diagnostics.failedResponses.push(value);
  });
  page.on("close", () => {
    log(`${label} window closed`);
  });
  return diagnostics;
}

async function waitForCompanionConnection(
  page: Page,
  surface: "workspace" | "navigator",
): Promise<void> {
  await page.waitForURL((url) => {
    const views = url.searchParams.getAll("view");
    if (views.length > 1) return false;
    const view = views[0] ?? null;
    if (url.pathname === `/studio/companion/${surface}`) return view === null || view === surface;
    if (url.pathname !== "/studio/tools-companion") return false;
    return surface === "workspace" ? view === null : view === surface;
  }, { timeout: 20_000 });
  await page.locator(
    `[data-testid="studio-tools-companion-root"][data-companion-surface="${surface}"]`,
  ).waitFor({ state: "visible", timeout: 20_000 });
  await page.getByRole("status").filter({ hasText: "연결됨" }).waitFor({
    state: "visible",
    timeout: 20_000,
  });
}

async function waitForNavigatorPreview(page: Page): Promise<boolean> {
  const navigatorImage = page.getByRole("img", {
    name: "현재 페이지 전체 캔버스",
    exact: true,
  });
  await navigatorImage.waitFor({ state: "visible", timeout: 20_000 });
  return navigatorImage.evaluate(async (image) => {
    try {
      await (image as HTMLImageElement).decode();
    } catch {
      return false;
    }
    return (image as HTMLImageElement).complete
      && (image as HTMLImageElement).naturalWidth > 0
      && (image as HTMLImageElement).naturalHeight > 0;
  }).catch(() => false);
}

async function openWindowMenu(page: Page): Promise<ReturnType<Page["locator"]>> {
  return openStudioMainMenu(page, "window");
}

async function openWorkspaceCompanion(
  primary: Page,
  observePopup: PopupObserver,
): Promise<Page> {
  const menu = await openWindowMenu(primary);
  const launcher = menu.getByRole("menuitem", {
    name: "멀티 디스플레이 작업공간…",
    exact: true,
  });
  if (!await launcher.isVisible()) {
    await menu.getByRole("menuitem", { name: /^고급 도구 펼치기/u }).click();
  }
  await launcher.waitFor({ state: "visible", timeout: 5_000 });
  const popupPromise = primary.waitForEvent("popup", { timeout: 15_000 });
  await launcher.click();
  const popup = await popupPromise;
  // Attach diagnostics before any additional await. A fast production preview can emit a boot
  // error between the popup event and its first visible DOM.
  observePopup(popup);
  await popup.setViewportSize({ width: 520, height: 820 });
  return popup;
}

async function openNavigatorCompanion(
  workspace: Page,
  observePopup: PopupObserver,
): Promise<Page> {
  const launcher = workspace.getByRole("button", {
    name: "Navigator 전용 창 열기 또는 앞으로 가져오기",
    exact: true,
  });
  await launcher.waitFor({ state: "visible", timeout: 10_000 });
  const popupPromise = workspace.waitForEvent("popup", { timeout: 15_000 });
  await launcher.click();
  const popup = await popupPromise;
  observePopup(popup);
  await popup.setViewportSize({ width: 420, height: 760 });
  return popup;
}

function sessionId(page: Page): string | null {
  try {
    return new URL(page.url()).searchParams.get("session");
  } catch {
    return null;
  }
}

async function verifyToolRoundTrip(primary: Page, workspace: Page): Promise<boolean> {
  const palette = workspace.getByRole("region", { name: "도구 팔레트" });
  // Companion → primary command path.
  await palette.getByRole("button", { name: "지우개", exact: true }).click();
  const eraser = primary.locator(
    '[data-studio-rail-tool-id="eraser"][aria-pressed="true"]',
  );
  await eraser.waitFor({ state: "visible", timeout: 10_000 });

  // Primary → companion state publication path. Clicking the primary avoids falsely calling two
  // same-direction commands a round-trip.
  const pen = primary.locator('[data-studio-rail-tool-id="pen"]');
  await pen.click();
  await palette.locator('button[aria-pressed="true"]', { hasText: /^펜$/u })
    .waitFor({ state: "visible", timeout: 10_000 });
  return true;
}

async function installStudioPreferences(context: BrowserContext): Promise<void> {
  await context.addInitScript(({ quickStartKey, densityKey, languageKey }) => {
    try {
      globalThis.localStorage.setItem(quickStartKey, "1");
      globalThis.localStorage.setItem(densityKey, JSON.stringify({ mode: "full" }));
      globalThis.localStorage.setItem(
        languageKey,
        JSON.stringify({ state: { lang: "ko" }, version: 0 }),
      );
    } catch {
      // Hardened storage must not stop the browser contract itself.
    }
  }, {
    quickStartKey: QUICKSTART_KEY,
    densityKey: UI_DENSITY_KEY,
    languageKey: LANGUAGE_KEY,
  });
}

function diagnosticsAreClean(diagnostics: Record<string, PageDiagnostics>): boolean {
  return Object.values(diagnostics).every((entry) =>
    entry.consoleErrors.length === 0
    && entry.failedResponses.length === 0
    && entry.pageErrors.length === 0
  );
}

async function verify(baseUrl: string): Promise<VerificationResult> {
  mkdirSync(SCRATCH, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  await installStudioPreferences(context);

  const diagnostics: Record<string, PageDiagnostics> = {};
  const requestsByPage = new Map<Page, ReturnType<typeof observeStudioPreviewNavigationRequests>>();
  const timelinesByPage = new Map<Page, ReturnType<typeof observeCompanionRequestTimeline>>();
  let phase = "setup";
  const markPhase = (next: string) => {
    phase = next;
    for (const [page, observer] of timelinesByPage) if (!page.isClosed()) observer.markPhase(phase);
  };
  const observe = (page: Page, label: string) => {
    const requests = observeStudioPreviewNavigationRequests(page, baseUrl);
    const timeline = observeCompanionRequestTimeline(page, phase);
    requestsByPage.set(page, requests);
    timelinesByPage.set(page, timeline);
    return observePage(page, label, baseUrl, requests.receipts, timeline.timeline);
  };
  const settleBeforeClose = async (page: Page, phase: string) => {
    const requests = requestsByPage.get(page);
    if (!requests) throw new Error(`${phase}: 관측되지 않은 창은 종료 준비를 확인할 수 없습니다.`);
    markPhase(phase);
    await requests.settle(phase);
    markPhase(`${phase}:ready`);
  };
  const screenshots: string[] = [];
  let companionConnected: boolean;
  let commandRoundTrip: boolean;
  let navigatorConnected: boolean;
  let navigatorPreviewReady: boolean;
  let navigatorReconnected: boolean;
  let workspaceReconnected: boolean;
  let sessionPreserved: boolean;

  try {
    const primary = await context.newPage();
    diagnostics.primary = observe(primary, "primary");
    markPhase("primary-goto");
    await primary.goto(`${baseUrl}/studio/canvas`, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    markPhase("primary-shell-ready");
    await primary.locator('[data-studio-canvas-viewport][data-studio-canvas-input-state="ready"]').first().waitFor({
      state: "visible",
      timeout: 30_000,
    });

    markPhase("workspace-open");
    let workspace = await openWorkspaceCompanion(primary, (popup) => {
      diagnostics.workspace = observe(popup, "workspace");
    });
    await waitForCompanionConnection(workspace, "workspace");
    companionConnected = true;
    const originalSessionId = sessionId(workspace);
    if (!originalSessionId) throw new Error("workspace companion has no valid session");

    markPhase("first-command-round-trip");
    commandRoundTrip = await verifyToolRoundTrip(primary, workspace);

    markPhase("navigator-open");
    let navigator = await openNavigatorCompanion(workspace, (popup) => {
      diagnostics.navigator = observe(popup, "navigator");
    });
    await waitForCompanionConnection(navigator, "navigator");
    navigatorConnected = sessionId(navigator) === originalSessionId;
    navigatorPreviewReady = await waitForNavigatorPreview(navigator);

    markPhase("initial-screenshots");
    const primaryShot = join(SCRATCH, "studio-companion-primary.png");
    const workspaceShot = join(SCRATCH, "studio-companion-workspace.png");
    const navigatorShot = join(SCRATCH, "studio-companion-navigator.png");
    await primary.screenshot({ path: primaryShot, fullPage: false });
    await workspace.screenshot({ path: workspaceShot, fullPage: true });
    await navigator.screenshot({ path: navigatorShot, fullPage: true });
    screenshots.push(primaryShot, workspaceShot, navigatorShot);

    await settleBeforeClose(navigator, "navigator-reconnect-before-close");
    markPhase("navigator-close");
    await navigator.close();
    markPhase("navigator-reopen");
    navigator = await openNavigatorCompanion(workspace, (popup) => {
      diagnostics.navigatorReopened = observe(popup, "navigator-reopened");
    });
    await waitForCompanionConnection(navigator, "navigator");
    navigatorReconnected = sessionId(navigator) === originalSessionId
      && await waitForNavigatorPreview(navigator);

    await settleBeforeClose(workspace, "workspace-reconnect-before-close");
    markPhase("workspace-close");
    await workspace.close();
    markPhase("workspace-reopen");
    workspace = await openWorkspaceCompanion(primary, (popup) => {
      diagnostics.workspaceReopened = observe(popup, "workspace-reopened");
    });
    await waitForCompanionConnection(workspace, "workspace");
    workspaceReconnected = true;
    sessionPreserved = sessionId(workspace) === originalSessionId;
    markPhase("second-command-round-trip");
    commandRoundTrip = commandRoundTrip && await verifyToolRoundTrip(primary, workspace);

    markPhase("reopened-screenshot");
    const reopenedShot = join(SCRATCH, "studio-companion-reconnected.png");
    await workspace.screenshot({ path: reopenedShot, fullPage: true });
    screenshots.push(reopenedShot);
    await Promise.all(context.pages().map(page => settleBeforeClose(page, "complete-before-close")));
  } finally {
    markPhase("close-context");
    await context.close();
    await browser.close();
    for (const observer of timelinesByPage.values()) observer.dispose();
    writeFileSync(join(SCRATCH, "studio-companion-diagnostics.json"), `${JSON.stringify(diagnostics, null, 2)}\n`);
  }

  return {
    companionConnected,
    commandRoundTrip,
    navigatorConnected,
    navigatorPreviewReady,
    navigatorReconnected,
    workspaceReconnected,
    sessionPreserved,
    diagnostics,
    screenshots,
  };
}

async function main(): Promise<void> {
  const port = await findFreePort({ unavailableMessage: "could not allocate preview port" });
  const baseUrl = `http://127.0.0.1:${port}`;
  let previewServer: PreviewServer | null = null;

  try {
    previewServer = await preview(companionStaticPreviewOptions(port));
    await waitForServer(baseUrl, {
      notReadyMessage: `preview did not become ready: ${baseUrl}`,
    });
    log(`production preview ready @ ${baseUrl}`);

    const result = await verify(baseUrl);
    const ok =
      result.companionConnected
      && result.commandRoundTrip
      && result.navigatorConnected
      && result.navigatorPreviewReady
      && result.navigatorReconnected
      && result.workspaceReconnected
      && result.sessionPreserved
      && diagnosticsAreClean(result.diagnostics);
    const report = JSON.stringify(result, null, 2);
    writeFileSync(join(SCRATCH, "studio-companion-report.json"), `${report}\n`);
    log(report);
    if (!ok) throw new Error("multi-window companion verification failed");
    log(`PASS · real popup transport, command round-trip, preview, and reconnect (${SCRATCH})`);
  } finally {
    await previewServer?.close();
  }
}

void main().catch((error: unknown) => {
  console.error("[verify-companion] fatal:", error);
  process.exitCode = 1;
});
