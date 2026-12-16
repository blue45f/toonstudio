/**
 * Production-preview browser gate for Studio's PPT/Figma-style group selection contract.
 *
 * The verifier creates a real mixed fixture through the shipped UI (draw + text + PNG image),
 * groups it, and then proves the user-facing contract through canvas gestures, DOM selection
 * state, debounced autosave coordinates, one-step Undo, and screenshots.
 *
 * Run after `pnpm build`:
 *   pnpm verify:studio-groups
 *
 * Reuse an already running production preview:
 *   TOONSPECTRUM_VERIFY_ORIGIN=http://127.0.0.1:4173 pnpm verify:studio-groups
 *
 * Artifacts:
 *   TOONSPECTRUM_GROUP_VERIFY_DIR=/tmp/studio-groups pnpm verify:studio-groups
 */
import { type ChildProcess, spawn } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type BrowserContext, type Browser, chromium } from "playwright";

import { STUDIO_DRAFT_CANVAS_PATHNAME } from "../apps/web/src/domains/creator/project/workspace-route";

import { seedDurableStudioAutosaveDocument } from "./lib/studio-verify-durable-autosave.mjs";
import { cleanScratchDir, findFreePort, waitForServer, stopChildProcess } from "./lib/studio-verify-preview-harness.mjs";
import { runDesktopGroupAudit } from "./verify-studio-groups-desktop.mts";
import { type DesktopAuditResult, AUTOSAVE_KEY, type MobileEvidence, STUDIO_UI_LOCALE, collectBrowserErrors, SCRATCH, prepareSeededMobilePage, invariant, reportBrowserErrors, LOG_PATH, RESULT_PATH, log } from "./verify-studio-groups-fixture.mts";
import { findFixtureColorBounds, waitForWholeGroupSelection, waitForNoWholeGroupSelection } from "./verify-studio-groups-geometry.mts";
import { waitForGroupResizeHandle } from "./verify-studio-groups-konva.mts";

/**
 * Transplant the desktop fixture into the mobile BrowserContext's durable authority.
 *
 * `storageState` restores the localStorage flags only; the grouped document lives in OPFS,
 * which every BrowserContext partitions separately. The transplant runs on a throwaway
 * same-origin page that never mounts Studio — the editor holds the document's writer lease
 * for as long as it is open — and is released before the audited page navigates.
 */
async function seedMobileDurableAutosave(
  context: BrowserContext,
  origin: string,
  desktop: DesktopAuditResult,
): Promise<void> {
  const seedPage = await context.newPage();
  try {
    await seedPage.goto(origin, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await seedDurableStudioAutosaveDocument(
      seedPage,
      AUTOSAVE_KEY,
      desktop.durableAutosaveRaw,
      desktop.durableAutosaveModuleUrl,
    );
  } finally {
    await seedPage.close();
  }
}

async function runMobileGroupAudit(
  browser: Browser,
  origin: string,
  studioUrl: string,
  desktop: DesktopAuditResult,
): Promise<MobileEvidence> {
  const viewport = { width: 390, height: 844 };
  const context = await browser.newContext({
    storageState: desktop.storageState,
    viewport,
    hasTouch: true,
    isMobile: true,
    locale: STUDIO_UI_LOCALE,
  });
  await seedMobileDurableAutosave(context, origin, desktop);
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, "mobile-groups", studioUrl);
  const screenshot = join(SCRATCH, "studio-group-mobile-double-tap.png");

  try {
    await prepareSeededMobilePage(page, studioUrl);
    await page.keyboard.press("v");
    const stage = page.locator(".konvajs-content").first();
    let imageBounds = await findFixtureColorBounds(page, stage, 9_000);

    // Keep the first tap outside Konva's double-tap window, then perform the real two-tap enter.
    await page.touchscreen.tap(imageBounds.center.x, imageBounds.center.y);
    await waitForWholeGroupSelection(page, 3);
    const tapSelectedWholeGroup = true;
    const mobileResizeHandle = await waitForGroupResizeHandle(page, true);
    invariant(
      mobileResizeHandle.point
        && mobileResizeHandle.point.x >= 0
        && mobileResizeHandle.point.x <= viewport.width
        && mobileResizeHandle.point.y >= 0
        && mobileResizeHandle.point.y <= viewport.height,
      `the coarse-pointer group resize corner is clipped: ${JSON.stringify(mobileResizeHandle)}`,
    );
    const groupResizeHandleVisible = true;
    await page.waitForTimeout(520);
    imageBounds = await findFixtureColorBounds(page, stage);
    await page.touchscreen.tap(imageBounds.center.x, imageBounds.center.y);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(imageBounds.center.x, imageBounds.center.y);

    await waitForNoWholeGroupSelection(page, 3);
    const doubleTapEnteredGroup = true;
    await page.keyboard.press("Escape");
    await waitForWholeGroupSelection(page, 3);
    const escapeRestoredWholeGroup = true;
    await waitForGroupResizeHandle(page, true);
    const escapeRestoredResizeHandle = true;

    await page.screenshot({ path: screenshot, animations: "disabled" });
    reportBrowserErrors(errors);
    const errorCount = errors.messages.length + errors.failedResponses.length;
    invariant(errorCount === 0, `mobile group audit recorded ${errorCount} browser errors`);
    return {
      viewport,
      tapSelectedWholeGroup,
      groupResizeHandleVisible,
      doubleTapEnteredGroup,
      escapeRestoredWholeGroup,
      escapeRestoredResizeHandle,
      screenshot,
      errorCount,
    };
  } finally {
    await context.close();
  }
}

async function main(): Promise<void> {
  cleanScratchDir({
    directory: SCRATCH,
    filePrefix: "studio-group-",
    extensions: [".png", ".log", ".json"],
  });
  const externalOrigin = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  const port = externalOrigin ? null : await findFreePort();
  const origin = externalOrigin
    ? `${externalOrigin.replace(/\/+$/, "")}/`
    : `http://127.0.0.1:${port}/`;
  const studioUrl = new URL(STUDIO_DRAFT_CANVAS_PATHNAME, origin).href;
  const server: ChildProcess | null = externalOrigin
    ? null
    : spawn(
        process.execPath,
        [
          join(process.cwd(), "node_modules", "vite", "bin", "vite.js"),
          "preview", "--config", "apps/web/vite.config.ts",
          "--port",
          String(port),
          "--strictPort",
          "--host",
          "127.0.0.1",
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
  server?.stdout?.on("data", (chunk) => appendFileSync(LOG_PATH, String(chunk)));
  server?.stderr?.on("data", (chunk) => appendFileSync(LOG_PATH, String(chunk)));

  let browser: Browser | null = null;
  try {
    await waitForServer(origin);
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const desktop = await runDesktopGroupAudit(browser, studioUrl);
    const mobile = await runMobileGroupAudit(browser, origin, studioUrl, desktop);
    const result = {
      scratch: SCRATCH,
      desktop: desktop.evidence,
      mobile,
    };
    writeFileSync(RESULT_PATH, `${JSON.stringify(result, null, 2)}\n`);
    log("ALL DESKTOP AND MOBILE GROUP BROWSER GATES OK");
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    browser = null;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (server) await stopChildProcess(server).catch(() => undefined);
  }
}

void main().then(
  () => process.exit(0),
  (error: unknown) => {
    log(`FATAL: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    process.exit(1);
  },
);
