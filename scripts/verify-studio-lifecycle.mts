/**
 * Studio 문서 수명주기: 실제 pointer 획 → 확정 픽셀 → Undo → Redo → 로컬 저장
 * → reload/복구 → 현재 출고 패널의 동일 PNG를 검사한다. API·DB 저장은 별도 통합검사다.
 * 실행: pnpm exec tsx scripts/verify-studio-lifecycle.mts (프로덕션 dist 필요)
 * 기존 preview 재사용: TOONSPECTRUM_VERIFY_ORIGIN=http://127.0.0.1:4173
 * 픽셀·파일 무결성·복구 기준은 studio-lifecycle-verifier-policy를 따른다.
 */
import { type ChildProcess } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

import {
  chromium,
  type Browser,
} from "playwright";

import { STUDIO_CANVAS_WIDTH } from "../apps/web/src/domains/creator/canvas/studio-canvas-constants";
import { DEFAULT_CANVAS_H } from "../apps/web/src/domains/creator/workspace/pages";

import { DIST_DIR } from "./lib/repo-paths.mjs";
import {
  activatePen,
  captureDownload,
  collectBrowserErrors,
  countBrowserCompatibilityAutosaveKeys,
  decodedPngStats,
  dismissQuickStart,
  enabledHistoryButton,
  installCleanStudioState,
  invariant,
  prepareStudio,
  recordStageSurfaces,
  sha256,
  type LifecycleResult,
  type PixelCrop,
} from "./lib/studio-lifecycle-browser-helpers";
import { planStudioLifecyclePhysicalCapture } from "./lib/studio-lifecycle-capture-policy.mjs";
import { captureStableLifecycleArtwork, comparePngPixels } from "./lib/studio-lifecycle-capture.mjs";
import { prepareOfflineLifecycle } from "./lib/studio-verify-offline-readiness";
import {
  cleanScratchDir,
  findFreePort,
  spawnVitePreview,
  stopChildProcess,
  waitForServer,
} from "./lib/studio-verify-preview-harness.mjs";
import { completeStudioRecovery, observeStudioRecovery } from "./lib/studio-verify-recovery";
import {
  inspectPngIntegrity,
  studioLifecycleVisualViolations,
} from "./studio-lifecycle-verifier-policy";

const SCRATCH =
  process.env.TOONSPECTRUM_LIFECYCLE_VERIFY_DIR
  ?? process.env.TOONSPECTRUM_VERIFY_DIR
  ?? join(tmpdir(), "toonstudio-studio-lifecycle");
const LOG_PATH = join(SCRATCH, "studio-lifecycle-preview.log");
const REPORT_PATH = join(SCRATCH, "studio-lifecycle-report.json");
const DURABLE_AUTOSAVE_SETTLE_MS = 2_500;
// 관리형 클라우드가 제공한 Chromium도 같은 정책으로 실행할 수 있게 경로만 선택한다.
const chromiumExecutablePath = process.env.TOONSPECTRUM_CHROMIUM_PATH?.trim();

function log(message: string): void {
  const line = `[verify-studio-lifecycle] ${message}`;
  console.log(line);
  appendFileSync(LOG_PATH, `${line}\n`);
}

function cleanScratch(): void {
  cleanScratchDir({
    directory: SCRATCH,
    filePrefix: "studio-lifecycle-",
    extensions: [".png", ".json", ".log"],
  });
}

const VERIFY_OFFLINE_DRAWING = process.env.TOONSPECTRUM_VERIFY_OFFLINE_DRAWING === "1";

async function runLifecycle(browser: Browser, origin: string): Promise<LifecycleResult> {
  // /studio is the project home; draw/undo/reload/export exercise the explicit canvas route.
  const studioUrl = `${origin}studio/canvas`;
  const contextOptions = { viewport: { width: 1440, height: 1000 }, acceptDownloads: true };
  const profile = VERIFY_OFFLINE_DRAWING ? mkdtempSync(join(tmpdir(), "toonstudio-offline-profile-")) : null;
  let context = profile
    ? await chromium.launchPersistentContext(profile, { ...contextOptions, ...(chromiumExecutablePath ? { executablePath: chromiumExecutablePath } : {}), headless: true, args: ["--no-sandbox"] })
    : await browser.newContext(contextOptions);
  await observeStudioRecovery(context);
  let page = await context.newPage();
  const browserErrors = collectBrowserErrors(page, studioUrl, { verifyOfflineDrawing: VERIFY_OFFLINE_DRAWING, log });
  await installCleanStudioState(page);

  const baselinePath = join(SCRATCH, "studio-lifecycle-baseline.png");
  const committedPath = join(SCRATCH, "studio-lifecycle-committed.png");
  const undonePath = join(SCRATCH, "studio-lifecycle-undone.png");
  const redonePath = join(SCRATCH, "studio-lifecycle-redone.png");
  const reloadedPath = join(SCRATCH, "studio-lifecycle-reloaded.png");
  const beforeExportPath = join(SCRATCH, "studio-lifecycle-export-before-reload.png");
  const afterExportPath = join(SCRATCH, "studio-lifecycle-export-after-reload.png");

  try {
    await prepareStudio(page, studioUrl);
    await activatePen(page);
    await dismissQuickStart(page);
    const stage = page.locator(".konvajs-content").first();
    await stage.waitFor({ state: "visible" });
    await page.mouse.move(1, (page.viewportSize()?.height ?? 1000) - 1);
    // Focus can leave a tool hint over the canvas after the pointer moves away.
    // Dismiss it through the shipped keyboard action before capturing the blank artwork.
    await page.keyboard.press("Escape");
    await page.locator('[data-studio-tool-hint="true"]:visible').waitFor({ state: "hidden" });
    if (VERIFY_OFFLINE_DRAWING) {
      await prepareOfflineLifecycle(page);
      await context.setOffline(true);
      log("OFFLINE: real pen/undo/redo and durable autosave run with the network disabled");
      await page.mouse.move(1, (page.viewportSize()?.height ?? 1000) - 1);
      await page.keyboard.press("Escape");
    }
    const stageBox = await stage.boundingBox();
    const viewport = page.viewportSize();
    invariant(stageBox && viewport, "could not measure the Studio canvas");
    const safeLeft = Math.max(stageBox.x + 70, viewport.width * 0.34);
    const safeRight = Math.min(stageBox.x + stageBox.width - 70, viewport.width * 0.66);
    const safeTop = Math.max(stageBox.y + 80, viewport.height * 0.25);
    const safeBottom = Math.min(stageBox.y + stageBox.height - 80, viewport.height * 0.58);
    invariant(safeRight - safeLeft >= 180, "visible Studio canvas is too narrow for lifecycle stroke");
    invariant(safeBottom - safeTop >= 120, "visible Studio canvas is too short for lifecycle stroke");

    const start = { x: safeLeft + 10, y: safeTop + (safeBottom - safeTop) * 0.35 };
    const artworkCrop: PixelCrop = {
      leftRatio: Math.max(0, (start.x - stageBox.x - 70) / stageBox.width),
      topRatio: Math.max(0, (start.y - stageBox.y - 70) / stageBox.height),
      rightRatio: Math.min(1, (safeRight - stageBox.x + 70) / stageBox.width),
      bottomRatio: Math.min(1, (start.y - stageBox.y + 150) / stageBox.height),
    };
    log(`artwork crop: ${JSON.stringify({ stageBox, viewport, artworkCrop })}`);
    const capturePlan = planStudioLifecyclePhysicalCapture({ stage: stageBox, viewport, artworkCrop,
      deviceScaleFactor: await page.evaluate(() => devicePixelRatio) });
    writeFileSync(join(SCRATCH, "studio-lifecycle-capture-region.json"), JSON.stringify(capturePlan, null, 2));
    const baseline = await captureStableLifecycleArtwork(page, stage, artworkCrop);
    writeFileSync(baselinePath, baseline);
    const surfaceDiagnostics = [await recordStageSurfaces(stage, "baseline", SCRATCH, log)];

    const hitCanvas = await page.evaluate(({ x, y }) => {
      const target = document.elementFromPoint(x, y);
      return Boolean(target?.closest(".konvajs-content"));
    }, start);
    invariant(hitCanvas, "lifecycle pointer route is covered by Studio chrome");

    const gestureStartedAt = performance.now();
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let step = 1; step <= 24; step += 1) {
      const progress = step / 24;
      await page.mouse.move(
        start.x + (safeRight - safeLeft - 20) * progress,
        start.y + Math.sin(progress * Math.PI * 2) * 34 + progress * 44,
      );
    }
    await page.mouse.up();
    const pointerReleasedAt = performance.now();
    const pointerGestureMs = performance.now() - gestureStartedAt;
    const undo = await enabledHistoryButton(page, "실행취소");
    const historyReadyAfterPointerUpMs = performance.now() - pointerReleasedAt;
    // Remove the live brush cursor from visual evidence; it is UI feedback, not committed ink.
    await page.mouse.move(1, (page.viewportSize()?.height ?? 1000) - 1);
    const initialPreview = await captureStableLifecycleArtwork(page, stage, artworkCrop);
    const initialPreviewPath = join(SCRATCH, "studio-lifecycle-initial-preview.png");
    writeFileSync(initialPreviewPath, initialPreview);
    const committed = await captureStableLifecycleArtwork(page, stage, artworkCrop, true);
    const initialPreviewToCommitted = await comparePngPixels(page, initialPreview, committed, 2);
    log(`초기 프리뷰 전환(문서 이력과 별도 진단): ${JSON.stringify(initialPreviewToCommitted)}`);
    writeFileSync(committedPath, committed);
    surfaceDiagnostics.push(await recordStageSurfaces(stage, "committed", SCRATCH, log));

    await undo.click();
    const redo = await enabledHistoryButton(page, "다시실행");
    await page.mouse.move(1, (page.viewportSize()?.height ?? 1000) - 1);
    const undone = await captureStableLifecycleArtwork(page, stage, artworkCrop);
    writeFileSync(undonePath, undone);
    surfaceDiagnostics.push(await recordStageSurfaces(stage, "undone", SCRATCH, log));

    await redo.click();
    const redoCompletedAt = performance.now();
    await enabledHistoryButton(page, "실행취소");
    const redone = await captureStableLifecycleArtwork(page, stage, artworkCrop, true);
    writeFileSync(redonePath, redone);

    // V12 writes the authoritative snapshot to OPFS/SQLite and deliberately deletes the old
    // localStorage JSON compatibility slot. Give the shipped debounce one bounded settle window;
    // the reload/recovery UI and pixel-identical export below are the persistence receipt.
    await page.waitForTimeout(DURABLE_AUTOSAVE_SETTLE_MS);
    const autosaveSettleBeforeReloadMs = performance.now() - redoCompletedAt;
    const browserCompatibilityKeysBeforeReload = await countBrowserCompatibilityAutosaveKeys(page);
    invariant(
      browserCompatibilityKeysBeforeReload === 0,
      "durable autosave left a browser compatibility record before reload",
    );

    // The explicit preparation pack must include first-use PNG/backup resources.
    // Do not reconnect or warm the export UI online to make this test pass.
    const beforeDownload = await captureDownload(page, beforeExportPath);
    const beforePng = inspectPngIntegrity(beforeDownload.bytes);
    const beforeStats = await decodedPngStats(page, beforeDownload.bytes);
    invariant(
      beforeStats.backgroundDifferentPixels >= 8,
      "PNG export contains no visible stroke pixels",
    );
    const expectedWidth = Math.round(STUDIO_CANVAS_WIDTH * beforeDownload.scale);
    const expectedHeight = Math.round(DEFAULT_CANVAS_H * beforeDownload.scale);
    invariant(
      beforePng.width === expectedWidth && beforePng.height === expectedHeight,
      `PNG dimensions are ${beforePng.width}x${beforePng.height}, expected ${expectedWidth}x${expectedHeight}`,
    );

    const reloadStartedAt = performance.now();
    if (profile) {
      const reopenUrl = page.url();
      await context.close();
      context = await chromium.launchPersistentContext(profile, {
        ...contextOptions, headless: true, args: ["--no-sandbox"], offline: true,
      });
      await observeStudioRecovery(context);
      page = await context.newPage();
      collectBrowserErrors(page, studioUrl, { verifyOfflineDrawing: VERIFY_OFFLINE_DRAWING, log }, browserErrors);
      // Reuse only persisted browser storage, not storageState or injected artwork.
      await page.goto(reopenUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
      log("OFFLINE RESTART: fresh Chromium process, same profile, no network and no injected recovery data");
    } else {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20_000 });
    }
    await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 12_000 });
    await dismissQuickStart(page);
    // Playwright preserves the physical pointer across navigation. The pre-reload download leaves
    // it over the menubar, which can legitimately reopen a rich tool hint above the recovery rail.
    await page.mouse.move(1, (page.viewportSize()?.height ?? 1000) - 1);
    await page.keyboard.press("Escape");
    const recoveryReceipt = await completeStudioRecovery(page, profile ? 30_000 : 8_000);
    log(`RECOVERY: observed the shipped notice, mode=${recoveryReceipt.recoveryMode}; checking restored pixels and exports`);
    const recoveryReadyAfterReloadMs = performance.now() - reloadStartedAt;
    const browserCompatibilityKeysAtRecovery = await countBrowserCompatibilityAutosaveKeys(page);
    invariant(
      browserCompatibilityKeysAtRecovery === 0,
      "reload recovery was backed by a browser compatibility record instead of OPFS/SQLite",
    );


    const restoredStage = page.locator(".konvajs-content").first();
    await restoredStage.waitFor({ state: "visible" });
    await page.mouse.move(1, (page.viewportSize()?.height ?? 1000) - 1);
    let reloaded = await captureStableLifecycleArtwork(page, restoredStage, artworkCrop, true);
    let redoneToReloaded = await comparePngPixels(page, redone, reloaded, 2);
    for (let attempt = 0; attempt < 8 && redoneToReloaded.changedPixels > 192; attempt += 1) {
      await page.waitForTimeout(120);
      reloaded = await captureStableLifecycleArtwork(page, restoredStage, artworkCrop, true);
      redoneToReloaded = await comparePngPixels(page, redone, reloaded, 2);
    }
    writeFileSync(reloadedPath, reloaded);

    const afterDownload = await captureDownload(page, afterExportPath);
    const afterPng = inspectPngIntegrity(afterDownload.bytes);
    const afterStats = await decodedPngStats(page, afterDownload.bytes);
    invariant(
      afterPng.width === expectedWidth && afterPng.height === expectedHeight,
      `reloaded PNG dimensions are ${afterPng.width}x${afterPng.height}, expected ${expectedWidth}x${expectedHeight}`,
    );
    invariant(
      afterStats.backgroundDifferentPixels >= 8,
      "reloaded PNG export contains no visible stroke pixels",
    );

    const visual = {
      blankToCommitted: await comparePngPixels(page, baseline, committed, 2),
      blankToUndone: await comparePngPixels(page, baseline, undone, 2),
      committedToRedone: await comparePngPixels(page, committed, redone, 2),
      redoneToReloaded,
      beforeToAfterReloadExport: await comparePngPixels(
        page,
        beforeDownload.bytes,
        afterDownload.bytes,
        0,
      ),
    };
    const visualViolations = studioLifecycleVisualViolations(visual);
    log(`visual evidence: ${JSON.stringify(visual)}`);
    invariant(
      visualViolations.length === 0,
      `lifecycle visual policy failed: ${visualViolations.join("; ")}`,
    );
    invariant(
      browserErrors.messages.length === 0,
      `unexpected browser errors: ${browserErrors.messages.slice(0, 5).join(" | ")}`,
    );
    invariant(
      browserErrors.failedResponses.length === 0,
      `unexpected 5xx responses: ${browserErrors.failedResponses.slice(0, 5).join(" | ")}`,
    );

    const result: LifecycleResult = {
      ok: true,
      origin,
      externalPreview: Boolean(process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim()),
      autosave: {
        authority: "durable-reload-recovery",
        ...recoveryReceipt,
        browserCompatibilityKeysBeforeReload,
        browserCompatibilityKeysAtRecovery,
      },
      timings: {
        pointerGestureMs,
        historyReadyAfterPointerUpMs,
        autosaveSettleBeforeReloadMs,
        recoveryReadyAfterReloadMs,
      },
      presentation: { initialPreviewToCommitted },
      visual,
      export: {
        beforeReload: {
          ...beforePng,
          ...beforeStats,
          sha256: sha256(beforeDownload.bytes),
          bytes: beforeDownload.bytes.byteLength,
          path: beforeExportPath,
        },
        afterReload: {
          ...afterPng,
          ...afterStats,
          sha256: sha256(afterDownload.bytes),
          bytes: afterDownload.bytes.byteLength,
          path: afterExportPath,
        },
        expectedWidth,
        expectedHeight,
      },
      artifacts: {
        directory: SCRATCH,
        initialPreview: initialPreviewPath,
        baseline: baselinePath,
        committed: committedPath,
        undone: undonePath,
        redone: redonePath,
        reloaded: reloadedPath,
        surfaceDiagnostics,
        report: REPORT_PATH,
      },
      browserErrors,
      limitations: [
        VERIFY_OFFLINE_DRAWING
          ? "Network disabled continuously for pen/undo/redo/autosave, first-use PNG export, full Chromium process restart, recovery and pixel-identical PNG export. This is not an every-tool test."
          : "Network remains online in this baseline lifecycle run.",
        "Persistence coverage is the shipped OPFS/SQLite autosave and reload/recovery UI path, not authenticated server/database save.",
        "historyReadyAfterPointerUpMs includes Playwright transport and DOM polling overhead; it is diagnostic, not input-latency p95.",
        "The gate covers Chromium production preview and one default opaque pen stroke, not every brush/backend/browser.",
        "artwork PNG는 원래 물리 ROI를 그대로 비교하며, 초기 프리뷰 정합성은 문서 이력 검사와 별도로 보고합니다.",
      "baseline/committed/Undo 이미지 뒤에 전체 표면을 진단합니다. GPU를 포함한 canvas readback과 관측은 후속 시점에 영향을 줄 수 있으며, 사각형 교차만으로 가림을 증명하지는 않습니다.",
      ],
    };
    writeFileSync(REPORT_PATH, `${JSON.stringify(result, null, 2)}\n`);
    return result;
  } catch (error) {
    // Preserve diagnostics without changing the gate's failure result.
    const liveDiagnostics = await page.evaluate(() => {
      const root = document.querySelector("[data-studio-editor]");
      if (!root) return null;
      const key = Object.keys(root).find((name) => name.startsWith("__reactFiber"));
      let fiber = key ? (root as unknown as Record<string, unknown>)[key] as { return?: unknown; memoizedProps?: { value?: { sync?: unknown; syncSnapshot?: unknown; error?: unknown; availability?: unknown } } } : null;
      const observations = [];
      for (let i = 0; fiber && i < 100; i++) {
        const value = fiber.memoizedProps?.value;
        const props = fiber.memoizedProps as Record<string, unknown> | undefined;
        if (typeof props?.checkpointError === "string") observations.push({ checkpointError: props.checkpointError });
        if (props && "sourceHydrationPending" in props) observations.push({ sourceHydrationPending: props.sourceHydrationPending, collaborationDocumentUnavailable: props.collaborationDocumentUnavailable, workHydrated: props.workHydrated });
        if (value && value.availability !== undefined) observations.push({ error: value.error, availability: value.availability, sync: value.sync ?? value.syncSnapshot });
        fiber = fiber.return as typeof fiber;
      }
      return observations;
    }).catch(() => null);
    writeFileSync(join(SCRATCH, "studio-lifecycle-live-diagnostic.json"), JSON.stringify(liveDiagnostics, null, 2));
    const riskDetails = page.getByRole("button", { name: /저장 보호 필요/u });
    if (await riskDetails.count() === 1) await riskDetails.click({ timeout: 1000 }).catch(() => undefined);
    await page.screenshot({ path: join(SCRATCH, "studio-lifecycle-failure.png"), timeout: 5_000 }).catch(() => undefined);
    await page.locator("body").innerText({ timeout: 5_000 }).then((text) =>
      writeFileSync(join(SCRATCH, "studio-lifecycle-failure.txt"), text), () => undefined);
    writeFileSync(join(SCRATCH, "studio-lifecycle-failure-errors.json"), JSON.stringify(browserErrors, null, 2));
    throw error;
  } finally {
    await context.close();
    if (profile) rmSync(profile, { recursive: true, force: true });
  }
}

/** Real production UI with a scoped network fixture; authentication/database coverage is separate. */
async function verifySourceHydration(browser: Browser, origin: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const workId = "83000000-0000-4000-8000-000000000001";
  const sourceTitle = "Source hydration regression";
  let sourceRequests = 0;
  try {
    await page.route("**/api/auth/session", (route) => route.fulfill({ json: {
      authenticated: true,
      user: { id: "source-owner", name: "Source owner", email: "source@example.test", image: null, role: "creator" },
    } }));
    await page.route(`**/api/creator/works/${workId}/team/document`, (route) => {
      sourceRequests += 1;
      return route.fulfill({ json: {
        workId,
        role: "owner",
        status: "active",
        capabilities: { view: true, edit: true },
        revision: 1,
        crdtServerSequence: "0",
        updatedAt: "2026-09-07T00:00:00.000Z",
        document: {
          titleId: null, title: sourceTitle, description: "", cover: "", tags: [],
          format: "cuttoon", pages: [], status: "draft", seriesId: null,
          episodeNo: null, challengeId: null, remixFromId: null,
          doc: { width: 720, pagesList: [{
            id: "source-page", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080,
          }], currentPageId: "source-page" },
        },
      } });
    });
    await page.goto(`${origin}studio?id=${workId}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: sourceTitle, exact: true }).waitFor({ timeout: 20_000 });
    // This fixture covers source loading only. Editing still requires the real CRDT server,
    // which is exercised separately by the authenticated API/browser journey.
    await page.keyboard.press("b");
    await page.keyboard.press("v");
    await page.waitForTimeout(2_000);
    invariant(sourceRequests === 1, `source hydration repeated ${sourceRequests} requests`);
    invariant(await page.getByRole("heading", { name: sourceTitle, exact: true }).isVisible(),
      "a subsequent editor render discarded the hydrated source");
    await page.screenshot({ path: join(SCRATCH, "studio-lifecycle-source-hydrated.png") });
    log("SOURCE HYDRATION FIXTURE OK: one request, source retained after subsequent renders");
  } catch (error) {
    await page.screenshot({ path: join(SCRATCH, "studio-lifecycle-source-failed.png") });
    writeFileSync(join(SCRATCH, "studio-lifecycle-source-failed.txt"), await page.locator("body").innerText());
    log(`source hydration fixture requests: ${sourceRequests}`);
    throw error;
  } finally {
    await context.close();
  }
}

async function main(): Promise<void> {
  cleanScratch();
  const externalOrigin = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  if (!externalOrigin) {
    invariant(
      existsSync(join(DIST_DIR, "index.html")),
      "dist/index.html is missing; run `pnpm build` before the lifecycle verifier",
    );
  }
  const port = externalOrigin ? null : await findFreePort();
  const origin = externalOrigin
    ? `${externalOrigin.replace(/\/+$/u, "")}/`
    : `http://127.0.0.1:${port}/`;
  const server: ChildProcess | null = port === null
    ? null
    : spawnVitePreview({ port, runner: "node-vite-bin", logPath: LOG_PATH });

  let browser: Browser | null = null;
  try {
    await waitForServer(origin);
    browser = await chromium.launch({ ...(chromiumExecutablePath ? { executablePath: chromiumExecutablePath } : {}), headless: true, args: ["--no-sandbox"] });
    await verifySourceHydration(browser, origin);
    const result = await runLifecycle(browser, origin);
    await browser.close();
    browser = null;
    log("POINTER → UNDO/REDO → AUTOSAVE/RELOAD → PNG EXPORT GATE OK");
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (server) await stopChildProcess(server).catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    log(`FATAL: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
