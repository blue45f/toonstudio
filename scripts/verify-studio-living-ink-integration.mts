/**
 * Production-preview vertical integration gate for Studio Living Ink.
 *
 * This verifier intentionally starts from a blank native Studio document and draws with trusted
 * browser pointer input. It does not upload an image and it does not import application modules in
 * the page. Worker messages, product-owned DOM receipts, the ordinary layer navigator, history,
 * and the persisted Studio document are the only authorities.
 * While physical mode is retired, the admission gate instead proves absent controls/workers and
 * independently editable watercolor strokes with Undo/Redo on desktop and mobile. Its distinct
 * report schema does not satisfy the historical physical-mode validator below.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { type Browser, type BrowserContext, chromium } from "playwright";

import { STUDIO_LIVING_INK_NEW_PHYSICAL_STROKES_ENABLED } from "../apps/web/src/domains/creator/brush/living-ink-brush-admission";

import { DIST_DIR } from "./lib/repo-paths.mjs";
import { findFreePort, waitForServer, stopChildProcess } from "./lib/studio-verify-preview-harness.mjs";
import { mutateAutosave, prepareStudio, restoreAutosave, activatePenAndWatercolor, openLayerNavigator, waitForLayerCount, readStoredDocument, readMonitor } from "./verify-studio-living-ink-integration-document.mts";
import { collectBrowserDiagnostics, installStudioMonitor, mergeDiagnostics } from "./verify-studio-living-ink-integration-monitor.mts";
import { runPositive } from "./verify-studio-living-ink-integration-positive.mts";
import { type StudioLivingInkFailClosedEvidence, type BrowserDiagnostics, SCRATCH, canonicalPair, invariant, pngDataUrlSha256, type StudioLivingInkMobileEvidence, LOG_PATH, log, REPORT_PATH, STUDIO_LIVING_INK_INTEGRATION_REPORT_SCHEMA_VERSION, type StudioLivingInkIntegrationResult, validateStudioLivingInkIntegrationResult } from "./verify-studio-living-ink-integration-receipts.mts";

async function runFailClosed(
  browser: Browser,
  studioUrl: string,
  seed: Readonly<{
    key: string;
    raw: string;
    canonicalPngSha256: string;
    canonicalPngDataSha256: string;
  }>,
  corruption: StudioLivingInkFailClosedEvidence["corruption"],
  aggregateDiagnostics: BrowserDiagnostics,
): Promise<StudioLivingInkFailClosedEvidence> {
  const context = await browser.newContext({ viewport: { width: 1_440, height: 1_000 } });
  const page = await context.newPage();
  const diagnostics = collectBrowserDiagnostics(page, corruption, studioUrl);
  const screenshot = join(SCRATCH, `fail-closed-${corruption}.png`);
  try {
    await installStudioMonitor(page, {
      key: seed.key,
      raw: mutateAutosave(seed.raw, corruption),
    });
    await prepareStudio(page, studioUrl);
    await restoreAutosave(page);
    // Recovery intentionally returns to selection mode. Re-enter the same shipped pen/brush UI
    // used by the positive route before asserting fail-closed state; otherwise the specialist
    // controls are correctly absent and this verifier only measures a hidden-panel timeout.
    await activatePenAndWatercolor(page, "failed");
    await openLayerNavigator(page);
    await waitForLayerCount(page, 2);
    const controls = page.locator('[data-studio-living-ink-controls="true"]');
    await controls.waitFor({ state: "visible", timeout: 12_000 });
    await page.waitForFunction(() => (
      document.querySelector('[data-studio-living-ink-controls="true"]')
        ?.getAttribute("data-studio-living-ink-state") === "failed"
    ), undefined, { timeout: 18_000 });
    const state = await controls.getAttribute("data-studio-living-ink-state") ?? "";
    const waterButton = controls.getByRole("button", { name: "수채 번짐 물", exact: true });
    const fixButton = controls.locator('[data-studio-living-ink-fix="true"]');
    const clearButton = controls.locator('[data-studio-living-ink-clear="true"]');
    const stored = await readStoredDocument(page, seed.key);
    const pair = canonicalPair(stored);
    invariant(pair, `${corruption}: flattened canonical pair disappeared`);
    await page.screenshot({ path: screenshot, animations: "disabled" });
    return {
      corruption,
      state,
      visibleCanonicalPngCount: stored.elements.filter((element) => (
        element.type === "image" && !element.hidden && element.src?.startsWith("data:image/png;base64,")
      )).length,
      hiddenSourceCount: pair.sources.filter(({ hidden }) => hidden).length,
      canonicalPngSha256Preserved: pair.receipt.canonicalPngSha256 === seed.canonicalPngSha256,
      canonicalPngBytesPreserved: pngDataUrlSha256(pair.image.src) === seed.canonicalPngDataSha256,
      waterDisabled: await waterButton.isDisabled(),
      fixDisabled: await fixButton.isDisabled(),
      clearDisabled: await clearButton.isDisabled(),
      screenshot,
    };
  } finally {
    mergeDiagnostics(aggregateDiagnostics, diagnostics);
    await context.close();
  }
}

async function runMobile(
  browser: Browser,
  studioUrl: string,
  aggregateDiagnostics: BrowserDiagnostics,
): Promise<StudioLivingInkMobileEvidence> {
  const context: BrowserContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const diagnostics = collectBrowserDiagnostics(page, "mobile", studioUrl);
  const screenshot = join(SCRATCH, "mobile-390x844.png");
  try {
    await installStudioMonitor(page);
    await prepareStudio(page, studioUrl);
    await activatePenAndWatercolor(page);
    const controls = page.locator('[data-studio-living-ink-controls="true"]');
    await controls.scrollIntoViewIfNeeded();
    const metrics = await controls.evaluate((root) => {
      const labels = [
        "수채 번짐 물리 모드",
        "수채 번짐 안료",
        "수채 번짐 물",
        "수채 번짐 정착",
        "수채 번짐 지우기",
      ];
      const viewport = { width: globalThis.innerWidth, height: globalThis.innerHeight };
      const nodes = labels.flatMap((label) => {
        const node = root.querySelector<HTMLElement>(`[aria-label="${label}"]`);
        return node ? [node] : [];
      });
      const boxes = nodes.map((node) => node.getBoundingClientRect());
      const rootBox = root.getBoundingClientRect();
      return {
        coarsePointer: globalThis.matchMedia("(pointer: coarse)").matches,
        visible: rootBox.width > 0 && rootBox.height > 0,
        withinViewport: rootBox.left >= 0
          && rootBox.top >= 0
          && rootBox.right <= viewport.width
          && rootBox.bottom <= viewport.height,
        minimumWidth: boxes.length > 0 ? Math.min(...boxes.map(({ width }) => width)) : 0,
        minimumHeight: boxes.length > 0 ? Math.min(...boxes.map(({ height }) => height)) : 0,
        state: root.dataset.studioLivingInkState ?? "",
      };
    });
    await page.screenshot({ path: screenshot, animations: "disabled" });
    return {
      viewport: "390x844",
      coarsePointer: metrics.coarsePointer,
      controlsVisible: metrics.visible,
      controlsWithinViewport: metrics.withinViewport,
      minimumControlWidth: metrics.minimumWidth,
      minimumControlHeight: metrics.minimumHeight,
      state: metrics.state,
      screenshot,
    };
  } finally {
    mergeDiagnostics(aggregateDiagnostics, diagnostics);
    await context.close();
  }
}

/** Retired admission has its own evidence schema; it never claims the old physical gate passed. */
async function runRetiredAdmission(browser: Browser, studioUrl: string) {
  const profiles = [];
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const mobile = viewport.width < 600;
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, locale: "ko-KR" });
    const page = await context.newPage();
    try {
      await installStudioMonitor(page);
      await prepareStudio(page, studioUrl);
      await activatePenAndWatercolor(page, "retired");
      // Close the mobile options sheet before exercising the actual document canvas.
      if (mobile) await page.keyboard.press("Escape");
      if (!mobile) {
        await openLayerNavigator(page);
        await waitForLayerCount(page, 0);
      }
      const box = await page.locator(".konvajs-content").first().boundingBox();
      invariant(box, "retired admission canvas is unavailable");
      const left = Math.max(box.x + 25, viewport.width * 0.34);
      const right = Math.min(box.x + box.width - 25, viewport.width * 0.7);
      const y = Math.max(box.y + 90, viewport.height * 0.46);
      const points = Array.from({ length: 41 }, (_, index) => ({
        x: left + (right - left) * index / 40,
        y: y + Math.sin(index / 40 * Math.PI * 2) * 18,
      }));
      invariant(right > left, "retired admission stroke has no drawable width");
      const unobstructed = await page.evaluate((route) => route.every((point) => (
        Boolean(document.elementFromPoint(point.x, point.y)?.closest(".konvajs-content"))
      )), points);
      invariant(unobstructed, "editor chrome covers the retired admission drawing route");
      await page.mouse.move(points[0]!.x, points[0]!.y);
      await page.mouse.down();
      for (const point of points.slice(1)) await page.mouse.move(point.x, point.y);
      await page.mouse.up();
      if (mobile) {
        await openLayerNavigator(page);
      }
      await waitForLayerCount(page, 1);
      // Modal panels correctly block document shortcuts. Return focus to the canvas for history.
      if (mobile) {
        await page.keyboard.press("Escape");
        await page.locator('[data-studio-sheet-id="props"]').waitFor({ state: "hidden" });
      }
      await page.keyboard.press("Meta+z");
      if (mobile) {
        await openLayerNavigator(page);
      }
      await waitForLayerCount(page, 0);
      if (mobile) {
        await page.keyboard.press("Escape");
        await page.locator('[data-studio-sheet-id="props"]').waitFor({ state: "hidden" });
      }
      await page.keyboard.press("Meta+Shift+z");
      if (mobile) {
        await openLayerNavigator(page);
      }
      await waitForLayerCount(page, 1);
      const monitor = await readMonitor(page);
      invariant(monitor.livingInkInitializes === 0 && monitor.requests.length === 0
        && monitor.presentations.length === 0 && monitor.canonicalHandoffs.length === 0,
      "retired Living Ink unexpectedly started a physical worker or full-page handoff");
      const screenshot = join(SCRATCH, `retired-${viewport.width}.png`);
      await page.screenshot({ path: screenshot, animations: "disabled" });
      profiles.push({ viewport, controls: "absent", physicalWorkerInitializes: 0,
        editableStrokeCount: 1, undoRedo: "passed", screenshot });
    } catch (cause) {
      await page.screenshot({ path: join(SCRATCH, `retired-${viewport.width}-failed.png`) });
      writeFileSync(join(SCRATCH, `retired-${viewport.width}-failed.json`),
        JSON.stringify({ stored: await readStoredDocument(page), monitor: await readMonitor(page) }, null, 2));
      throw cause;
    } finally {
      await context.close();
    }
  }
  return { status: "ok", schemaVersion: 1, execution: "retired-living-ink-admission",
    physicalMode: "retired", profiles, evidenceDirectory: SCRATCH } as const;
}

function prepareScratch(): void {
  mkdirSync(SCRATCH, { recursive: true });
  for (const name of readdirSync(SCRATCH)) {
    if (!/^(?:positive|fail-closed|mobile|studio-living-ink-integration).*(?:\.png|\.json|\.log)$/u.test(name)) {
      continue;
    }
    try {
      unlinkSync(join(SCRATCH, name));
    } catch {
      // Keep going; a new artifact write will still fail loudly if the file is locked.
    }
  }
}

async function main(): Promise<void> {
  prepareScratch();
  const externalOrigin = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  if (!externalOrigin) {
    invariant(
      existsSync(join(DIST_DIR, "index.html")),
      "dist/index.html is missing; build once before running the Living Ink production verifier",
    );
  }
  const port = externalOrigin
    ? null
    : await findFreePort({ unavailableMessage: "could not allocate a production-preview port" });
  const origin = externalOrigin
    ? `${externalOrigin.replace(/\/+$/u, "")}/`
    : `http://127.0.0.1:${port}/`;
  const studioUrl = `${origin}studio/canvas`;
  const preview: ChildProcess | null = externalOrigin
    ? null
    : spawn(
        process.execPath,
        [
          join(process.cwd(), "node_modules", "vite", "bin", "vite.js"),
          "preview", "--config", "apps/web/vite.config.ts",
          "--host",
          "127.0.0.1",
          "--port",
          String(port),
          "--strictPort",
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
  preview?.stdout?.on("data", (chunk) => appendFileSync(LOG_PATH, String(chunk)));
  preview?.stderr?.on("data", (chunk) => appendFileSync(LOG_PATH, String(chunk)));
  const diagnostics: BrowserDiagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requestFailures: [],
    fiveHundredResponses: [],
  };
  let browser: Browser | null = null;
  try {
    await waitForServer(origin, {
      notReadyMessage: `production preview did not become ready: ${origin}`,
    });
    log(`production preview ready @ ${studioUrl}`);
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    if (!STUDIO_LIVING_INK_NEW_PHYSICAL_STROKES_ENABLED) {
      const retired = await runRetiredAdmission(browser, studioUrl);
      writeFileSync(REPORT_PATH, `${JSON.stringify(retired, null, 2)}\n`);
      console.log(JSON.stringify(retired, null, 2));
      return;
    }
    const positive = await runPositive(browser, studioUrl, diagnostics);
    log("positive native-pointer, canonical handoff, history, and accepted replay observed");
    const corruptedReceipt = await runFailClosed(
      browser,
      studioUrl,
      {
        key: positive.autosaveKey,
        raw: positive.autosaveRaw,
        canonicalPngSha256: positive.canonicalPngSha256,
        canonicalPngDataSha256: positive.canonicalPngDataSha256,
      },
      "final-receipt-hash",
      diagnostics,
    );
    const corruptedJournal = await runFailClosed(
      browser,
      studioUrl,
      {
        key: positive.autosaveKey,
        raw: positive.autosaveRaw,
        canonicalPngSha256: positive.canonicalPngSha256,
        canonicalPngDataSha256: positive.canonicalPngDataSha256,
      },
      "journal-sequence",
      diagnostics,
    );
    const corruptedCanonicalPng = await runFailClosed(
      browser,
      studioUrl,
      {
        key: positive.autosaveKey,
        raw: positive.autosaveRaw,
        canonicalPngSha256: positive.canonicalPngSha256,
        canonicalPngDataSha256: positive.canonicalPngDataSha256,
      },
      "canonical-png-hash",
      diagnostics,
    );
    log("corrupted final receipt, journal, and canonical PNG hash preserved PNG pixels and failed closed");
    const mobile = await runMobile(browser, studioUrl, diagnostics);
    const candidate = {
      status: "ok",
      schemaVersion: STUDIO_LIVING_INK_INTEGRATION_REPORT_SCHEMA_VERSION,
      execution: "vite-production-preview-shipped-studio-native-pointer",
      positive: positive.evidence,
      corruptedReceipt,
      corruptedJournal,
      corruptedCanonicalPng,
      mobile,
      diagnostics,
      issues: [],
      evidenceDirectory: SCRATCH,
    } as const satisfies StudioLivingInkIntegrationResult;
    const issues = validateStudioLivingInkIntegrationResult(candidate);
    const result: StudioLivingInkIntegrationResult = {
      ...candidate,
      status: issues.length === 0 ? "ok" : "failed",
      issues,
    };
    writeFileSync(REPORT_PATH, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));
    if (issues.length > 0) process.exitCode = 1;
  } finally {
    await browser?.close().catch(() => undefined);
    if (preview) await stopChildProcess(preview).catch(() => undefined);
  }
}

const executedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : null;
if (executedPath === import.meta.url) {
  void main().catch((cause) => {
    const failure = {
      status: "error",
      message: cause instanceof Error ? cause.message : String(cause),
      stack: cause instanceof Error ? cause.stack ?? null : null,
      evidenceDirectory: SCRATCH,
    };
    mkdirSync(SCRATCH, { recursive: true });
    writeFileSync(REPORT_PATH, `${JSON.stringify(failure, null, 2)}\n`);
    console.error(JSON.stringify(failure, null, 2));
    process.exitCode = 1;
  });
}
export { STUDIO_LIVING_INK_INTEGRATION_REPORT_SCHEMA_VERSION, type StudioLivingInkPositiveEvidence, type StudioLivingInkFailClosedEvidence, type StudioLivingInkMobileEvidence, type StudioLivingInkIntegrationResult, validateStudioLivingInkIntegrationResult } from "./verify-studio-living-ink-integration-receipts.mts";

export { expectedStudioLivingInkVerifierDiagnostic } from "./verify-studio-living-ink-integration-monitor.mts";

export { readStoredDocument } from "./verify-studio-living-ink-integration-document.mts";
