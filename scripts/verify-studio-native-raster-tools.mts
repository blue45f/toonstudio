/**
 * Production-preview browser gate for Studio's native-vector -> editable-raster tool boundary.
 *
 * Every scenario creates its own closed outline and internal line through trusted Chromium pointer
 * input. No file input, generated PNG fixture, data URL injection, document-state injection, or
 * private React setter is used. The verifier then exercises shipped rail/menu/inspector UI and
 * records pixel, history, layer-preservation, activation, and browser-error evidence.
 *
 * Run against the existing production build:
 *   pnpm exec tsx scripts/verify-studio-native-raster-tools.mts --quick
 *   pnpm exec tsx scripts/verify-studio-native-raster-tools.mts --deep
 *
 * Reuse an existing preview or focus one scenario while iterating:
 *   TOONSPECTRUM_VERIFY_ORIGIN=http://127.0.0.1:4173 \
 *     pnpm exec tsx scripts/verify-studio-native-raster-tools.mts --scenario=smudge
 *
 * Exercise the same shipped workflow on a taller document (integer 360..6000):
 *   TOONSPECTRUM_NATIVE_RASTER_CANVAS_HEIGHT=6000 \
 *     pnpm exec tsx scripts/verify-studio-native-raster-tools.mts --scenario=smudge
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

import { type Browser, chromium } from "playwright";

import { findFreePort, waitForServer, stopChildProcess } from "./lib/studio-verify-preview-harness.mjs";
import { STUDIO_NATIVE_RASTER_REQUIRED_SCENARIOS, type StudioNativeRasterScenarioEvidence, studioNativeRasterMatrixViolations, studioNativeRasterPerformanceWarnings } from "./studio-native-raster-tools-policy";
import { runRasterPreparationCancellationScenario } from "./verify-studio-native-raster-tools-operations.mts";
import { runScenario } from "./verify-studio-native-raster-tools-scenario.mts";
import { SCRATCH, LOG_PATH, configuredCanvasHeightFromEnvironment, invariant, cancellationRaceActions, focusedScenario, SCENARIOS, log, REPORT_PATH, tier, type MatrixReport } from "./verify-studio-native-raster-tools-session.mts";

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]!, index);
    }
  }));
  return results;
}

async function main(): Promise<void> {
  mkdirSync(SCRATCH, { recursive: true });
  writeFileSync(LOG_PATH, "");
  const startedAtDate = new Date();
  const startedAt = performance.now();
  const configuredCanvasHeight = configuredCanvasHeightFromEnvironment();
  invariant(
    cancellationRaceActions === null || cancellationRaceActions.length > 0,
    "--cancellation-race must be escape, tool-switch, or all",
  );
  invariant(
    !(focusedScenario && cancellationRaceActions),
    "--scenario and --cancellation-race cannot be combined",
  );
  const definitions = focusedScenario
    ? SCENARIOS.filter((definition) => definition.id === focusedScenario)
    : [...SCENARIOS];
  invariant(
    definitions.length > 0,
    `unknown --scenario=${String(focusedScenario)}; expected ${SCENARIOS.map(({ id }) => id).join(", ")}`,
  );
  const configuredConcurrency = Number(
    process.env.TOONSPECTRUM_NATIVE_RASTER_CONCURRENCY ?? 1,
  );
  const concurrency = Math.max(1, Math.min(4, Math.trunc(configuredConcurrency) || 1));
  const externalOrigin = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  const port = externalOrigin
    ? null
    : await findFreePort({ unavailableMessage: "could not allocate a production-preview port" });
  const origin = externalOrigin
    ? `${externalOrigin.replace(/\/+$/u, "")}/`
    : `http://127.0.0.1:${port}/`;
  // /studio is the project home; pixel tools require the actual draft editor.
  const studioUrl = `${origin}studio/canvas`;
  const preview: ChildProcess | null = externalOrigin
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
  preview?.stdout?.on("data", (chunk) => appendFileSync(LOG_PATH, String(chunk)));
  preview?.stderr?.on("data", (chunk) => appendFileSync(LOG_PATH, String(chunk)));

  let browser: Browser | null = null;
  try {
    await waitForServer(origin, {
      timeoutMs: 25_000,
      pollIntervalMs: 200,
      notReadyMessage: `production preview did not become ready: ${origin}`,
    });
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    if (cancellationRaceActions) {
      log(
        `running ${cancellationRaceActions.length} raster-preparation cancellation scenario(s) `
        + `against ${studioUrl}`,
      );
      const cancellationScenarios = await runWithConcurrency(
        cancellationRaceActions,
        1,
        (action) => runRasterPreparationCancellationScenario(
          browser!,
          studioUrl,
          action,
          configuredCanvasHeight,
        ),
      );
      const cancellationReport = {
        ok: cancellationScenarios.every(({ status }) => status === "passed"),
        kind: "studio-raster-preparation-cancellation",
        origin,
        externalPreview: Boolean(externalOrigin),
        configuredCanvasHeight,
        startedAt: startedAtDate.toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: performance.now() - startedAt,
        scenarios: cancellationScenarios,
        artifacts: { directory: SCRATCH, report: REPORT_PATH, log: LOG_PATH },
      };
      writeFileSync(REPORT_PATH, `${JSON.stringify(cancellationReport, null, 2)}\n`);
      log(
        cancellationReport.ok
          ? `PASS ${cancellationScenarios.length}/${cancellationScenarios.length}; report=${REPORT_PATH}`
          : `FAIL cancellation scenario; report=${REPORT_PATH}`,
      );
      console.log(JSON.stringify(cancellationReport, null, 2));
      if (!cancellationReport.ok) process.exitCode = 1;
      return;
    }
    log(
      `running ${definitions.length} ${tier} scenario(s) with concurrency=${concurrency} `
      + `against ${studioUrl}`
      + (configuredCanvasHeight === null
        ? ""
        : ` with UI-configured canvas height=${configuredCanvasHeight}px`),
    );
    const scenarios = await runWithConcurrency(
      definitions,
      concurrency,
      (definition) => runScenario(
        browser!,
        studioUrl,
        definition,
        configuredCanvasHeight,
      ),
    );
    const violations = focusedScenario
      ? scenarios.flatMap(({ evidence }) => {
          const complete = STUDIO_NATIVE_RASTER_REQUIRED_SCENARIOS.map((id) =>
            id === evidence.id ? evidence : null
          ).filter((entry): entry is StudioNativeRasterScenarioEvidence => entry !== null);
          return studioNativeRasterMatrixViolations(complete)
            .filter((issue) => !issue.startsWith("matrix: missing required scenario"));
      })
      : studioNativeRasterMatrixViolations(scenarios.map(({ evidence }) => evidence));
    const performanceWarnings = scenarios.flatMap(({ evidence }) =>
      studioNativeRasterPerformanceWarnings(evidence)
    );
    const report: MatrixReport = {
      ok: violations.length === 0,
      tier,
      origin,
      externalPreview: Boolean(externalOrigin),
      concurrency,
      configuredCanvasHeight,
      startedAt: startedAtDate.toISOString(),
      completedAt: new Date().toISOString(),
      durationMs: performance.now() - startedAt,
      scenarios,
      violations,
      performanceWarnings,
      artifacts: { directory: SCRATCH, report: REPORT_PATH, log: LOG_PATH },
      limitations: [
        "Chromium production preview is covered; Firefox, WebKit, stylus pressure and touch remain separate gates.",
        "Pixel diffs are clipped to the native fixture ROI and intentionally exclude unrelated editor chrome.",
        "The gate uses shipped local autosave state to census layers; authenticated server persistence is out of scope.",
        "Raster performance budgets are report-only. Operation-settled wall time, long tasks and render counters end when the tool busy control is enabled; the later autosave signature is reported as a separate persistence observation.",
        "Smudge, wet-mix, dodge/burn and liquify cold scope starts on the native-vector page before tool activation, so it includes editable-raster preparation and first-gesture replay.",
        "Heal cold scope starts only after rectangle-driven raster preparation and Alt source selection; its cold number is not directly comparable to the other four tools' preparation-inclusive cold number.",
        "Warm timing is the second trusted-pointer stroke after a busy-settled, durably autosaved cold effect; its functional diff and one-step Undo are measured against that completed cold stroke.",
        "Production preview uses Studio's armed editor/canvas render counters when development React Profiler samples are unavailable.",
        "Deep currently increases settling/time budgets; alternate dodge/burn and liquify modes are reported by focused unit/runtime suites.",
      ],
    };
    writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
    for (const warning of performanceWarnings) log(`WARN ${warning}`);
    log(
      report.ok
        ? `PASS ${scenarios.length}/${scenarios.length}; report=${REPORT_PATH}`
        : `FAIL ${violations.length} violation(s); report=${REPORT_PATH}`,
    );
    console.log(JSON.stringify({
      ok: report.ok,
      tier,
      configuredCanvasHeight,
      scratch: SCRATCH,
      report: REPORT_PATH,
      scenarios: scenarios.map(({ evidence, durationMs }) => ({
        id: evidence.id,
        status: evidence.status,
        failurePhase: evidence.failurePhase ?? null,
        changedPixels: evidence.operationDiff?.changedPixels ?? null,
        undoAttempted: evidence.undo.attempted,
        undoRestored: evidence.undo.attempted ? evidence.undo.restored : null,
        firstGestureReplayed: evidence.firstGesture.replayed,
        browserErrors: evidence.browserErrors.length,
        performance: evidence.performance
          ? {
              coldScope: evidence.performance.cold.measurement,
              coldOperationSettledMs: evidence.performance.wall.activationToOperationSettledMs,
              coldPersistenceSignatureMs:
                evidence.performance.cold.activationToEditableImageSignatureMs,
              pointerUpToSettledMs: evidence.performance.wall.pointerUpToOperationSettledMs,
              dragRafP95Ms: evidence.performance.drag.frameIntervals.p95Ms,
              dragLongTasks: evidence.performance.drag.longTasks.count,
              operationLongTasks: evidence.performance.operationLongTasks.count,
              operationLongTaskMaxMs: evidence.performance.operationLongTasks.maxDurationMs,
              dragReactCommits: evidence.performance.drag.reactProfiler.commitCount,
              imagePixels: [
                evidence.performance.editableImage.pixelWidth,
                evidence.performance.editableImage.pixelHeight,
              ],
              pointSteps: evidence.performance.drag.expectedPointerMoveCount,
              warm: {
                pointerDownToUpMs:
                  evidence.performance.warm.wall.pointerDownToPointerUpMs,
                pointerUpToSignatureMs:
                  evidence.performance.warm.wall.pointerUpToEditableImageSignatureMs,
                pointerUpToBusySettledMs:
                  evidence.performance.warm.wall.pointerUpToBusySettledMs,
                pointerUpToSettledMs:
                  evidence.performance.warm.wall.pointerUpToOperationSettledMs,
                dragRafP95Ms: evidence.performance.warm.drag.frameIntervals.p95Ms,
                dragLongTasks: evidence.performance.warm.drag.longTasks.count,
                operationLongTasks: evidence.performance.warm.operationLongTasks.count,
                operationLongTaskMaxMs:
                  evidence.performance.warm.operationLongTasks.maxDurationMs,
                dragReactCommits:
                  evidence.performance.warm.drag.reactProfiler.commitCount,
                signatureChanged: evidence.performance.warm.completion.signatureChanged,
                busySettled: evidence.performance.warm.completion.busySettled,
                busyTransitionObserved:
                  evidence.performance.warm.completion.busyTransitionObserved,
                undoRestoredColdBaseline:
                  evidence.performance.warm.completion.undoRestoredColdBaseline,
                pointSteps: evidence.performance.warm.drag.expectedPointerMoveCount,
              },
            }
          : null,
        durationMs: Math.round(durationMs),
        failure: evidence.failure ?? null,
      })),
      violations,
      performanceWarnings,
    }, null, 2));
    if (!report.ok) process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (preview) await stopChildProcess(preview).catch(() => undefined);
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  mkdirSync(SCRATCH, { recursive: true });
  appendFileSync(LOG_PATH, `[verify-studio-native-raster-tools] FATAL ${message}\n`);
  console.error(message);
  process.exitCode = 1;
});
export { NATIVE_OUTLINE_DOCUMENT_POINTS, NATIVE_INTERNAL_LINE_DOCUMENT_POINTS } from "./verify-studio-native-raster-tools-session.mts";
