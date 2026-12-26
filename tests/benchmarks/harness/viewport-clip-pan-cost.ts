/**
 * What a viewport-clipped Konva Stage would cost the pan gesture.
 *
 * `docs/perf/canvas-findings.md` §B establishes that the zoom-settle freeze is entirely the
 * reallocation of three document-sized scene canvases, and that the only structural fix is to make
 * the Stage viewport-sized. §B-2 then warns that the fix may *undo* the §A pan win: today a pan is
 * free because the browser scrolls a canvas that is already rasterized, while a viewport-clipped
 * Stage has to redraw the scene on every pan frame.
 *
 * That warning is the product decision — trade a 6.9s zoom freeze for a slower pan — and it cannot
 * be settled by reasoning. This harness measures it *before* the structural change is written, by
 * building the clipped Stage imperatively from the outside:
 *
 *   - the shipped production bundle is served and driven exactly as the sibling harnesses do;
 *   - the live `Konva.Stage` is resized to the visible box and positioned by scroll offset;
 *   - a scroll listener keeps that box tracking the viewport and redraws the scene each frame.
 *
 * That is the same geometry a real implementation would install (the editor already ships the
 * identical pattern for its WebGPU overlays in `studio-webgpu-viewport.ts`), so the frame pacing it
 * produces is the frame pacing the change would produce.
 *
 * Honesty rules (same as the sibling harnesses):
 *   - Real production build, real browser, real trusted input. No simulation of the cost itself.
 *   - Every leg is validated before it is believed: the clip is confirmed to have actually shrunk
 *     the backing store, and each pan is confirmed to have actually scrolled the view.
 *   - This is a *prototype* of the Stage geometry, not the product change. It deliberately does not
 *     touch the CSS zoom-preview transform, the scroll store's deferred React commit, the Pixi
 *     overlay host, or the export choke points — so it answers "what does a clipped pan frame
 *     cost", and nothing else. Any number here is a floor for the real change, never a ceiling.
 *
 * Run after `pnpm exec vite build`:
 *   pnpm exec tsx tests/benchmarks/harness/viewport-clip-pan-cost.ts
 *
 * Env:
 *   TOONSPECTRUM_VERIFY_ORIGIN  reuse an already-running preview origin
 *   VIEWPORT_CLIP_OUTPUT        result filename inside tests/benchmarks/results
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { arch, cpus, platform, totalmem } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

import { chromium, type Browser, type Page } from "playwright";

import {
  PAGE_INSTRUMENTATION_SOURCE,
  STORAGE_PRIMING_SOURCE,
  type ClipDiagnostics,
} from "./viewport-clip-pan-instrumentation";

const REPO_ROOT = new URL("../../..", import.meta.url).pathname;
const RESULTS_DIR = join(REPO_ROOT, "tests", "benchmarks", "results");
const RESULTS_FILE = process.env.VIEWPORT_CLIP_OUTPUT?.trim() || "viewport-clip-pan-cost.json";

const VIEWPORT = { width: 1440, height: 1100 } as const;
const FRAME_BUDGET_MS = 16.667;
/** Wheel notches from the fit view. §B measured its 6,883ms freeze over this same dose. */
const ZOOM_NOTCHES = 20;
const PAN_MOVES = 40;

interface FrameStats {
  readonly count: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly maxMs: number;
  readonly meanMs: number;
  readonly droppedFrames: number;
  readonly intervalsMs: number[];
}

interface PanResult {
  readonly label: string;
  readonly status: "ok" | "failed";
  readonly error?: string;
  readonly maxScrollExcursionPx?: number;
  readonly frames?: FrameStats;
  readonly reactCommits?: number;
  readonly longestLongTaskMs?: number;
  readonly diagnostics?: ClipDiagnostics;
  readonly scrollRedrawsDuringPan?: number;
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] ?? Number.NaN;
}

function round(value: number, digits = 2): number {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : value;
}

function summarizeFrames(intervalsMs: readonly number[]): FrameStats {
  const sorted = [...intervalsMs].sort((a, b) => a - b);
  const dropped = intervalsMs.reduce(
    (sum, interval) => sum + Math.max(0, Math.round(interval / FRAME_BUDGET_MS) - 1),
    0,
  );
  const mean = intervalsMs.length === 0
    ? Number.NaN
    : intervalsMs.reduce((a, b) => a + b, 0) / intervalsMs.length;
  return {
    count: intervalsMs.length,
    p50Ms: round(percentile(sorted, 0.5)),
    p95Ms: round(percentile(sorted, 0.95)),
    p99Ms: round(percentile(sorted, 0.99)),
    maxMs: round(sorted.at(-1) ?? Number.NaN),
    meanMs: round(mean),
    droppedFrames: dropped,
    intervalsMs: intervalsMs.map((interval) => round(interval)),
  };
}

function log(message: string): void {
  console.log(`[viewport-clip-pan-cost] ${message}`);
}

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

declare global {
  var __clipProbe: {
    reactCommits: () => number;
    reactRenderersInjected: () => number;
    markStart: () => { commits: number; longTaskIndex: number };
    measure: (mark: { commits: number; longTaskIndex: number }) => {
      reactCommits: number;
      longestLongTaskMs: number;
    };
    startFrames: () => void;
    stopFrames: () => number[];
    zoomLabel: () => string | null;
    scrollOffset: () => { left: number; top: number } | null;
    hasKonva: () => boolean;
    scrollRedraws: () => number;
    resetScrollRedraws: () => void;
    diagnostics: () => ClipDiagnostics;
    scrollExtent: () => Record<string, unknown>;
    installViewportClip: () => string;
    removeViewportClip: () => string;
    visibleSignature: () => number[] | null;
  } | undefined;
}

async function prepareStudio(page: Page, studioUrl: string): Promise<void> {
  page.setDefaultTimeout(15_000);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.evaluate("globalThis.__name ??= (target) => target");
  await page.locator(".konvajs-content").first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(400);
}

async function stageBoxOf(page: Page) {
  const box = await page.locator(".konvajs-content").first().boundingBox();
  invariant(box, "could not measure the Konva stage");
  return box;
}

/**
 * Put real ink on the page before measuring.
 *
 * An empty document is not a fair scene: with nothing to redraw, a clipped pan frame costs almost
 * nothing and the reading would flatter the change. §B's numbers were taken after the stroke
 * scenarios had already committed strokes, so this reproduces those conditions.
 */
async function drawStrokes(page: Page, count: number): Promise<number> {
  await page.keyboard.press("b");
  const toolbar = page.getByRole("toolbar", { name: /그리기 옵션/u });
  await toolbar.waitFor({ state: "visible", timeout: 20_000 });
  const pen = toolbar.getByRole("button", { name: "펜", exact: true });
  if ((await pen.getAttribute("aria-pressed")) !== "true") await pen.click();
  await page.waitForTimeout(150);

  const stage = await stageBoxOf(page);
  const left = Math.max(stage.x + 60, 40);
  const right = Math.min(stage.x + stage.width - 60, VIEWPORT.width - 40);
  invariant(right - left > 200, "canvas too narrow to seed strokes");

  let drawn = 0;
  for (let index = 0; index < count; index += 1) {
    const y = Math.min(stage.y + 120 + index * 34, VIEWPORT.height - 120);
    await page.mouse.move(left, y);
    await page.mouse.down();
    for (let step = 1; step <= 10; step += 1) {
      const t = step / 10;
      await page.mouse.move(left + (right - left) * t, y + Math.sin(t * Math.PI * 2) * 24);
    }
    await page.mouse.up();
    await page.waitForTimeout(60);
    drawn += 1;
  }
  return drawn;
}

/**
 * Wheel-zoom by `notches` and report the worst frame gap across the *whole* gesture plus settle.
 *
 * The window deliberately opens before the first wheel tick. The zoom commit is deferred to gesture
 * settle (170ms of quiet), and 20 awaited CDP wheel dispatches take longer than that, so the freeze
 * lands mid-burst — a window opened after the last tick misses it entirely.
 */
async function measureZoom(
  page: Page,
  notches: number,
  deltaY: number,
): Promise<{ before: string | null; after: string | null; frames: FrameStats }> {
  const stage = await stageBoxOf(page);
  await page.mouse.move(
    Math.min(Math.max(stage.x + stage.width / 2, 40), VIEWPORT.width - 40),
    Math.min(Math.max(stage.y + stage.height / 2, 40), VIEWPORT.height - 40),
  );
  await page.waitForTimeout(150);
  const before = await page.evaluate(() => globalThis.__clipProbe!.zoomLabel());
  await page.evaluate(() => globalThis.__clipProbe!.startFrames());
  for (let step = 0; step < notches; step += 1) {
    await page.mouse.wheel(0, deltaY);
  }
  await page.waitForTimeout(5_000);
  const intervals = await page.evaluate(() => globalThis.__clipProbe!.stopFrames());
  const after = await page.evaluate(() => globalThis.__clipProbe!.zoomLabel());
  return { before, after, frames: summarizeFrames(intervals) };
}

async function measurePan(page: Page, label: string): Promise<PanResult> {
  try {
    const hand = page.locator('[data-studio-rail-tool-id="hand"]').first();
    await hand.waitFor({ state: "visible" });
    // Clicking an already-armed tool toggles it back off, which would silently turn the next leg
    // into a no-op pan reading zero cost. Arm it only when it is not already armed.
    if ((await hand.getAttribute("aria-pressed")) !== "true") {
      await hand.click();
      await page.waitForTimeout(200);
    }
    const handActive = await hand.getAttribute("aria-pressed");
    invariant(handActive === "true", "hand tool did not activate; pan reading would be invalid");

    const startX = VIEWPORT.width * 0.55;
    const startY = VIEWPORT.height * 0.5;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    const scrollBefore = await page.evaluate(() => globalThis.__clipProbe!.scrollOffset());
    await page.evaluate(() => globalThis.__clipProbe!.resetScrollRedraws());
    await page.evaluate(() => globalThis.__clipProbe!.startFrames());
    const mark = await page.evaluate(() => globalThis.__clipProbe!.markStart());

    let maxScrollExcursionPx = 0;
    for (let index = 1; index <= PAN_MOVES; index += 1) {
      const t = index / PAN_MOVES;
      await page.mouse.move(
        startX + Math.sin(t * Math.PI * 2) * 160,
        startY + Math.cos(t * Math.PI * 2) * 90,
      );
      if (index % 5 === 0 && scrollBefore) {
        const sample = await page.evaluate(() => globalThis.__clipProbe!.scrollOffset());
        if (sample) {
          maxScrollExcursionPx = Math.max(
            maxScrollExcursionPx,
            Math.abs(sample.left - scrollBefore.left),
            Math.abs(sample.top - scrollBefore.top),
          );
        }
      }
    }
    const instrumentation = await page.evaluate((m) => globalThis.__clipProbe!.measure(m), mark);
    const intervals = await page.evaluate(() => globalThis.__clipProbe!.stopFrames());
    const scrollRedraws = await page.evaluate(() => globalThis.__clipProbe!.scrollRedraws());
    await page.mouse.up();
    await page.waitForTimeout(200);
    const diagnostics = await page.evaluate(() => globalThis.__clipProbe!.diagnostics());

    invariant(
      maxScrollExcursionPx > 8,
      `pan never scrolled the view (max excursion ${maxScrollExcursionPx}px); reading would be invalid`,
    );

    return {
      label,
      status: "ok",
      maxScrollExcursionPx: round(maxScrollExcursionPx),
      frames: summarizeFrames(intervals),
      reactCommits: instrumentation.reactCommits,
      longestLongTaskMs: round(instrumentation.longestLongTaskMs),
      diagnostics,
      scrollRedrawsDuringPan: scrollRedraws,
    };
  } catch (error) {
    return { label, status: "failed", error: error instanceof Error ? error.message : String(error) };
  }
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      invariant(address && typeof address === "object", "could not reserve a preview port");
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

async function waitForServer(origin: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      const response = await fetch(origin, { redirect: "manual" });
      if (response.status < 500) return;
    } catch { /* still booting */ }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(`vite preview did not become ready at ${origin}`);
}

async function stopChild(child: ChildProcess): Promise<void> {
  const waitExit = (ms: number) =>
    Promise.race([
      new Promise<void>((resolve) => child.once("exit", () => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, ms)),
    ]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
    await waitExit(1_500);
  }
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await waitExit(1_500);
  }
}

async function main(): Promise<void> {
  const started = performance.now();
  let preview: ChildProcess | null = null;
  let origin = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim() ?? "";

  if (!origin) {
    const port = await findFreePort();
    origin = `http://127.0.0.1:${port}`;
    preview = spawn(
      "npx",
      ["vite", "preview", "--config", "apps/web/vite.config.ts", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
      { cwd: REPO_ROOT, stdio: "ignore" },
    );
    await waitForServer(origin);
    log(`preview ready at ${origin}`);
  }

  let browser: Browser | null = null;
  const consoleErrors: string[] = [];
  try {
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext({ viewport: { ...VIEWPORT }, deviceScaleFactor: 1 });
    await context.addInitScript({ content: STORAGE_PRIMING_SOURCE });
    await context.addInitScript({ content: PAGE_INSTRUMENTATION_SOURCE });
    const page = await context.newPage();
    page.on("console", (entry) => {
      if (entry.type() === "error") consoleErrors.push(entry.text().slice(0, 300));
    });
    page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message.slice(0, 300)}`));

    await prepareStudio(page, `${origin}/studio`);
    const konvaReachable = await page.evaluate(() => globalThis.__clipProbe!.hasKonva());
    invariant(konvaReachable, "Konva stage not reachable from the page; the probe cannot run");

    const strokesDrawn = await drawStrokes(page, 12);
    log(`seeded ${strokesDrawn} strokes`);

    /*
     * Control leg. `docs/perf/canvas-findings.md` §A reports a fixed 16.67ms pan, measured after the
     * harness resets the view with Shift+0 — i.e. at 100%. Reproducing that number here is what
     * licenses the 500% readings below: without it, a slow pan could just be this harness.
     */
    const panFit = await measurePan(page, "pan:100%:document-sized-stage");
    log(
      panFit.status === "ok"
        ? `control pan @100%: p50 ${panFit.frames!.p50Ms} p95 ${panFit.frames!.p95Ms} ` +
            `max ${panFit.frames!.maxMs} drop ${panFit.frames!.droppedFrames}`
        : `control pan FAILED ${panFit.error}`,
    );

    const zoom = await measureZoom(page, ZOOM_NOTCHES, -120);
    log(`zoom ${zoom.before} -> ${zoom.after} · worst frame ${zoom.frames.maxMs}ms`);
    invariant(zoom.before !== zoom.after, "zoom did not change; pan would be measured at the wrong scale");

    const baselineDiagnostics = await page.evaluate(() => globalThis.__clipProbe!.diagnostics());
    const baselineSignature = await page.evaluate(() => globalThis.__clipProbe!.visibleSignature());
    const extentBeforeClip = await page.evaluate(() => globalThis.__clipProbe!.scrollExtent());
    log(`scroll extent before clip: ${JSON.stringify(extentBeforeClip)}`);
    log(
      `baseline stage ${baselineDiagnostics.stageWidth}x${baselineDiagnostics.stageHeight} · ` +
        `${baselineDiagnostics.sceneCanvasCount} scene canvases, ` +
        `${round(baselineDiagnostics.sceneBackingPixels / 1e6, 1)}Mpx`,
    );

    const panBaseline = await measurePan(page, "pan:500%:document-sized-stage");
    log(
      panBaseline.status === "ok"
        ? `baseline pan: p50 ${panBaseline.frames!.p50Ms} p95 ${panBaseline.frames!.p95Ms} ` +
            `max ${panBaseline.frames!.maxMs} drop ${panBaseline.frames!.droppedFrames} ` +
            `commits ${panBaseline.reactCommits}`
        : `baseline pan FAILED ${panBaseline.error}`,
    );

    const installResult = await page.evaluate(() => globalThis.__clipProbe!.installViewportClip());
    invariant(installResult === "installed", `viewport clip prototype failed: ${installResult}`);
    await page.waitForTimeout(400);
    const clippedDiagnostics = await page.evaluate(() => globalThis.__clipProbe!.diagnostics());
    const extentAfterClip = await page.evaluate(() => globalThis.__clipProbe!.scrollExtent());
    log(`scroll extent after clip: ${JSON.stringify(extentAfterClip)}`);
    const clippedSignature = await page.evaluate(() => globalThis.__clipProbe!.visibleSignature());
    log(
      `clipped stage ${clippedDiagnostics.stageWidth}x${clippedDiagnostics.stageHeight} · ` +
        `${clippedDiagnostics.sceneCanvasCount} scene canvases, ` +
        `${round(clippedDiagnostics.sceneBackingPixels / 1e6, 1)}Mpx`,
    );
    // A clip that did not actually shrink the backing store would make the pan reading meaningless.
    invariant(
      clippedDiagnostics.sceneBackingPixels < baselineDiagnostics.sceneBackingPixels * 0.5,
      `clip did not shrink the backing store (${clippedDiagnostics.sceneBackingPixels} vs ` +
        `${baselineDiagnostics.sceneBackingPixels}); the pan reading would be invalid`,
    );

    const panClipped = await measurePan(page, "pan:500%:viewport-clipped-stage");
    log(
      panClipped.status === "ok"
        ? `clipped pan: p50 ${panClipped.frames!.p50Ms} p95 ${panClipped.frames!.p95Ms} ` +
            `max ${panClipped.frames!.maxMs} drop ${panClipped.frames!.droppedFrames} ` +
            `commits ${panClipped.reactCommits} · scroll redraws ${panClipped.scrollRedrawsDuringPan}`
        : `clipped pan FAILED ${panClipped.error}`,
    );
    // A clipped pan that never redrew would be measuring the browser scrolling stale pixels.
    invariant(
      panClipped.status !== "ok" || (panClipped.scrollRedrawsDuringPan ?? 0) > 4,
      `clipped pan produced only ${panClipped.scrollRedrawsDuringPan} scene redraws; ` +
        "the reading would not represent a redraw-per-frame pan",
    );

    // The win side of the trade: the same 20-notch zoom that froze for seconds in §B, now with the
    // Stage held at viewport size. The watchdog re-applies the clip after each React commit.
    const zoomOutClipped = await measureZoom(page, ZOOM_NOTCHES, 120);
    const zoomInClipped = await measureZoom(page, ZOOM_NOTCHES, -120);
    const clipReapplyDiagnostics = await page.evaluate(() => globalThis.__clipProbe!.diagnostics());
    log(
      `clipped zoom-out ${zoomOutClipped.before} -> ${zoomOutClipped.after} worst ` +
        `${zoomOutClipped.frames.maxMs}ms · clipped zoom-in ${zoomInClipped.before} -> ` +
        `${zoomInClipped.after} worst ${zoomInClipped.frames.maxMs}ms · ` +
        `clip re-applied ${clipReapplyDiagnostics.clipReapplies}x`,
    );

    const report = {
      harness: "viewport-clip-pan-cost",
      generatedAt: new Date().toISOString(),
      what: "Cost of a viewport-clipped Konva Stage on the pan gesture, measured with an "
        + "imperative Stage-geometry prototype installed over the shipped production build.",
      caveats: [
        "The Stage geometry is prototyped from outside the app. The CSS zoom-preview transform, "
          + "the deferred scroll-store React commit, the Pixi overlay host and the export choke "
          + "points are untouched, so this is a floor for the real change, not a ceiling.",
        "The clipped pan redraws the scene from a scroll listener, which is what a real "
          + "implementation must also do; `scrollRedrawsDuringPan` proves it actually happened.",
        "Single host, single page, no CPU throttling. Compare shapes, not absolute milliseconds.",
      ],
      environment: {
        platform: platform(),
        arch: arch(),
        cpus: cpus().length,
        cpuModel: cpus()[0]?.model ?? "unknown",
        totalMemoryGb: round(totalmem() / 1024 ** 3, 1),
        viewport: VIEWPORT,
        deviceScaleFactor: 1,
        build: "production dist/ served by vite preview (pnpm exec vite build)",
      },
      strokesDrawn: strokesDrawn,
      zoomInDocumentSized: { notches: ZOOM_NOTCHES, ...zoom },
      stage: {
        documentSized: baselineDiagnostics,
        viewportClipped: clippedDiagnostics,
        backingPixelReduction: round(
          1 - clippedDiagnostics.sceneBackingPixels / Math.max(1, baselineDiagnostics.sceneBackingPixels),
          4,
        ),
        visibleSignatureBefore: baselineSignature,
        visibleSignatureAfter: clippedSignature,
      },
      pan: [panFit, panBaseline, panClipped],
      zoomWithClip: {
        notches: ZOOM_NOTCHES,
        out: zoomOutClipped,
        in: zoomInClipped,
        clipReapplies: clipReapplyDiagnostics.clipReapplies,
      },
      consoleErrorSample: consoleErrors.slice(0, 10),
      runtimeMs: round(performance.now() - started),
    };

    await mkdir(RESULTS_DIR, { recursive: true });
    await writeFile(join(RESULTS_DIR, RESULTS_FILE), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    log(`wrote tests/benchmarks/results/${RESULTS_FILE}`);
    await context.close();
  } finally {
    await browser?.close();
    if (preview) await stopChild(preview);
  }
}

await main();
