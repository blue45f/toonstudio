import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { chromium, type Locator, type Page } from "playwright";

import { STUDIO_ALL_BRUSH_CATALOG_ITEMS } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";

import {
  openStudioBrushCatalogThroughUi,
  selectStudioBrushCatalogItemThroughUi,
  waitForStudioSelectedBrushThroughUi,
} from "./lib/studio-brush-catalog-interactions";
import { waitForStudioDrawingReady } from "./lib/studio-drawing-readiness";
import {
  findFreePort,
  stopChildProcess,
  waitForServer,
} from "./lib/studio-verify-preview-harness.mjs";

interface Point {
  readonly x: number;
  readonly y: number;
}

interface MediaGroupSummary {
  readonly brushId: string;
  readonly mediaKind: "fluid" | "oil" | "crayon-pencil";
  readonly circleCount: number;
  readonly cornerAndCrossCount: number;
  readonly inkPixelsBefore: number;
  readonly inkPixelsAfter: number;
  readonly inkDeltaPixels: number;
  readonly frameCount: number;
  readonly frameP50Ms: number;
  readonly frameP95Ms: number;
  readonly frameMaxMs: number;
  readonly droppedFramesOver50Ms: number;
  readonly longTasksOver50Ms: number;
  readonly maxLongTaskMs: number;
}

const OUTPUT_DIR =
  process.env.TOONSPECTRUM_DRAWING_STRESS_DIR
  ?? "/tmp/toonstudio-drawing-stress";
const REPORT_PATH = join(OUTPUT_DIR, "stress-report.json");
const VIEWPORT = { width: 1440, height: 960 } as const;

function log(message: string): void {
  process.stdout.write(`[verify-studio-drawing-stress] ${message}\n`);
}

function percentile(values: readonly number[], ratio: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * ratio)));
  return sorted[index] ?? 0;
}

function buildCircleRoute(cx: number, cy: number, radius: number, pointsCount = 20, phaseRad = 0): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= pointsCount; i += 1) {
    const theta = phaseRad + (i / pointsCount) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(theta) * radius,
      y: cy + Math.sin(theta) * radius,
    });
  }
  return pts;
}

function buildSharpLzCornerRoute(origin: Point, span: number, variant: number): Point[] {
  const sx = variant % 2 === 0 ? 1 : -1;
  const sy = variant % 3 === 0 ? -1 : 1;
  if (variant % 2 === 0) {
    // 90° L 꺾임 + 급격한 Z 지그재그
    return [
      { x: origin.x - span * 0.6 * sx, y: origin.y - span * 0.4 * sy },
      { x: origin.x - span * 0.1 * sx, y: origin.y - span * 0.4 * sy },
      { x: origin.x + span * 0.35 * sx, y: origin.y - span * 0.4 * sy },
      { x: origin.x + span * 0.35 * sx, y: origin.y + span * 0.15 * sy },
      { x: origin.x - span * 0.25 * sx, y: origin.y + span * 0.15 * sy },
      { x: origin.x + span * 0.45 * sx, y: origin.y + span * 0.55 * sy },
    ];
  }
  // 예각 Z 코너 교차
  return [
    { x: origin.x - span * 0.55 * sx, y: origin.y + span * 0.45 * sy },
    { x: origin.x + span * 0.45 * sx, y: origin.y + span * 0.45 * sy },
    { x: origin.x - span * 0.35 * sx, y: origin.y - span * 0.1 * sy },
    { x: origin.x + span * 0.5 * sx, y: origin.y - span * 0.1 * sy },
    { x: origin.x - span * 0.4 * sx, y: origin.y - span * 0.5 * sy },
  ];
}

async function dismissOpenCatalogIfAny(page: Page, catalog: Locator): Promise<void> {
  if ((await catalog.count()) > 0 && (await catalog.isVisible())) {
    const closeBtn = catalog.getByRole("button", { name: /닫기$/u }).first();
    if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible())) {
      await closeBtn.click();
    } else {
      await page.keyboard.press("Escape");
    }
    await catalog.waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
  }
}

async function selectBrushAndColor(
  page: Page,
  brushId: string,
  colorHex: string,
): Promise<void> {
  const brush = STUDIO_ALL_BRUSH_CATALOG_ITEMS.find((item) => item.id === brushId);
  if (!brush) {
    throw new Error(`브러시를 카탈로그에서 찾을 수 없어요: ${brushId}`);
  }
  const toolbar = page.getByRole("toolbar", { name: /그리기 옵션/u }).filter({ visible: true }).first();
  const trigger = toolbar.getByRole("button", { name: /브러시 선택 열기$/u }).first();
  const catalog = await openStudioBrushCatalogThroughUi(page, trigger);
  await catalog.waitFor({ state: "visible" });
  await selectStudioBrushCatalogItemThroughUi(catalog, brush, brush.operation === "erase" ? "erase" : "paint");
  await waitForStudioSelectedBrushThroughUi(toolbar, brush, false);
  await dismissOpenCatalogIfAny(page, catalog);

  const colorInput = page.locator('input[type="color"][aria-label="주 색 선택"]').filter({ visible: true }).first();
  if ((await colorInput.count()) > 0) {
    await colorInput.fill(colorHex).catch(() => undefined);
  }
  await page.waitForTimeout(40);
}

async function installTelemetry(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = {
      active: false,
      frameDeltas: [] as number[],
      longTasks: [] as number[],
      lastFrameTs: 0,
      observerInstalled: false,
    };
    const tick = (now: number) => {
      if (state.active && state.lastFrameTs > 0) {
        state.frameDeltas.push(now - state.lastFrameTs);
      }
      state.lastFrameTs = now;
      globalThis.requestAnimationFrame(tick);
    };
    globalThis.requestAnimationFrame(tick);

    if (typeof PerformanceObserver === "function") {
      try {
        const observer = new PerformanceObserver((list) => {
          if (!state.active) return;
          for (const entry of list.getEntries()) {
            state.longTasks.push(entry.duration);
          }
        });
        observer.observe({ type: "longtask", buffered: false });
        state.observerInstalled = true;
      } catch {
        state.observerInstalled = false;
      }
    }

    (window as unknown as { __studioStressTelemetry?: typeof state }).__studioStressTelemetry = state;
  });
}

async function beginTelemetryWindow(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = (window as unknown as {
      __studioStressTelemetry?: {
        active: boolean;
        frameDeltas: number[];
        longTasks: number[];
        lastFrameTs: number;
      };
    }).__studioStressTelemetry;
    if (!state) return;
    state.frameDeltas.length = 0;
    state.longTasks.length = 0;
    state.lastFrameTs = performance.now();
    state.active = true;
  });
}

async function finishTelemetryWindow(page: Page): Promise<{
  frameDeltas: number[];
  longTasks: number[];
}> {
  return page.evaluate(() => {
    const state = (window as unknown as {
      __studioStressTelemetry?: {
        active: boolean;
        frameDeltas: number[];
        longTasks: number[];
      };
    }).__studioStressTelemetry;
    if (!state) return { frameDeltas: [], longTasks: [] };
    state.active = false;
    return {
      frameDeltas: [...state.frameDeltas],
      longTasks: [...state.longTasks],
    };
  });
}

async function sampleCompositeInkStats(page: Page): Promise<{
  nonBackgroundPixels: number;
  sumLuminanceDelta: number;
  digest: string;
}> {
  return page.evaluate(() => {
    const stageRoot = document.querySelector<HTMLElement>(".konvajs-content");
    if (!stageRoot) {
      throw new Error("스테이지 캔버스를 찾을 수 없어요.");
    }
    const compositorRoot = stageRoot.parentElement?.closest<HTMLElement>(".relative") ?? stageRoot;
    const sampleW = 360;
    const sampleH = 240;
    const canvas = document.createElement("canvas");
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("2D 샘플링 컨텍스트를 열지 못했어요.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sampleW, sampleH);

    const stageRect = stageRoot.getBoundingClientRect();
    for (const layer of compositorRoot.querySelectorAll<HTMLCanvasElement>("canvas")) {
      const rect = layer.getBoundingClientRect();
      if (layer.width <= 0 || layer.height <= 0 || rect.width <= 0 || rect.height <= 0) continue;
      if (getComputedStyle(layer).visibility === "hidden" || Number(getComputedStyle(layer).opacity) === 0) continue;
      const dx = ((rect.left - stageRect.left) / stageRect.width) * sampleW;
      const dy = ((rect.top - stageRect.top) / stageRect.height) * sampleH;
      const dw = (rect.width / stageRect.width) * sampleW;
      const dh = (rect.height / stageRect.height) * sampleH;
      ctx.drawImage(layer, 0, 0, layer.width, layer.height, dx, dy, dw, dh);
    }
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    let nonBackgroundPixels = 0;
    let sumLuminanceDelta = 0;
    let hash = 2166136261 >>> 0;
    for (let i = 0; i < data.length; i += 4) {
      const dr = 255 - data[i]!;
      const dg = 255 - data[i + 1]!;
      const db = 255 - data[i + 2]!;
      const delta = dr + dg + db;
      if (delta >= 18) {
        nonBackgroundPixels += 1;
        sumLuminanceDelta += delta;
      }
      if ((i & 63) === 0) {
        hash = Math.imul(hash ^ ((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!), 16777619) >>> 0;
      }
    }
    return {
      nonBackgroundPixels,
      sumLuminanceDelta,
      digest: hash.toString(16).padStart(8, "0"),
    };
  });
}

async function drawRoute(page: Page, route: readonly Point[]): Promise<void> {
  if (route.length < 2) return;
  const first = route[0]!;
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (let i = 1; i < route.length; i += 1) {
    const pt = route[i]!;
    await page.mouse.move(pt.x, pt.y);
  }
  await page.mouse.up();
}

async function waitForSettle(page: Page, waitMs = 240): Promise<void> {
  await page.waitForTimeout(waitMs);
  await page.evaluate(
    () => new Promise<void>((resolve) => {
      globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => resolve()));
    }),
  );
}

async function run(): Promise<void> {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const externalOrigin = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  const port = externalOrigin ? 0 : await findFreePort();
  const origin = externalOrigin || `http://127.0.0.1:${port}/`;
  const server = externalOrigin
    ? null
    : spawn(
        process.execPath,
        [
          "./node_modules/vite/bin/vite.js",
          "preview",
          "--config",
          "apps/web/vite.config.ts",
          "--port",
          String(port),
          "--strictPort",
          "--host",
          "127.0.0.1",
        ],
        { stdio: "ignore" },
      );

  const browserErrors: string[] = [];
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    await waitForServer(origin);
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(45_000);
    page.on("pageerror", (err) => browserErrors.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        browserErrors.push(`console.error: ${msg.text()}`);
      }
    });
    await page.addInitScript(() => {
      window.localStorage.setItem("toonstudio-studio-quick-start-dismissed", "1");
      window.localStorage.setItem("toonstudio-studio-mobile-hint-dismissed", "1");
      window.localStorage.setItem("toonstudio-studio-beta-notice", "2026-07");
    });

    await page.goto(`${origin}studio/canvas`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible" });
    await page.locator(".konvajs-content canvas").first().waitFor({ state: "visible" });
    await waitForStudioDrawingReady(page, { dismissCollapsedWelcome: true, dismissToolHints: true });
    await installTelemetry(page);

    const hwTelemetry = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-studio-gpu-compositor="true"]');
      if (!el) return null;
      return {
        webgpu: el.dataset.studioHwWebgpu ?? null,
        wgslCompute: el.dataset.studioHwWgslCompute ?? null,
        wgslFsr: el.dataset.studioHwWgslFsr ?? null,
        wgslMediaCoverage: el.dataset.studioHwWgslMediaCoverage ?? null,
        webnn: el.dataset.studioHwWebnn ?? null,
        wasmSimd128: el.dataset.studioHwWasmSimd128 ?? null,
        wasm64Memory64: el.dataset.studioHwWasm64Memory64 ?? null,
        nativeCudaDlssTensorrt: el.dataset.studioHwNativeCudaDlssTensorrt ?? null,
      };
    });
    if (!hwTelemetry || hwTelemetry.nativeCudaDlssTensorrt !== "Desktop Native Bridge Required") {
      throw new Error(`하드웨어 텔레메트리 검증 실패: ${JSON.stringify(hwTelemetry)}`);
    }

    const stageLocator = page.locator(".konvajs-content").first();
    const box = await stageLocator.boundingBox();
    if (!box) throw new Error("캔버스 boundingBox를 읽지 못했어요.");

    // 4개 시각 영역 중심 (캔버스 여백 안쪽)
    const zoneFluid = { x: box.x + box.width * 0.27, y: box.y + box.height * 0.29 };
    const zoneOil = { x: box.x + box.width * 0.73, y: box.y + box.height * 0.29 };
    const zoneDry = { x: box.x + box.width * 0.27, y: box.y + box.height * 0.72 };
    const zoneHub = { x: box.x + box.width * 0.56, y: box.y + box.height * 0.58 };
    const baseRadius = Math.max(46, Math.min(box.width, box.height) * 0.14);

    interface BatchSpec {
      readonly brushId: string;
      readonly mediaKind: "fluid" | "oil" | "crayon-pencil";
      readonly colorHex: string;
      readonly zoneCenter: Point;
      readonly circles: number;
      readonly corners: number;
    }

    // 총 105개 대형 겹침 원 (36 유체 + 28 유화 + 30 크레용/연필 + 11 중앙 다매체 허브 = 105) + 26 코너/교차
    const batches: BatchSpec[] = [
      { brushId: "watercolor", mediaKind: "fluid", colorHex: "#1c5d99", zoneCenter: zoneFluid, circles: 12, corners: 2 },
      { brushId: "ink-wash--sumi-core", mediaKind: "fluid", colorHex: "#17202a", zoneCenter: zoneFluid, circles: 12, corners: 2 },
      { brushId: "watercolor--curtis-bake", mediaKind: "fluid", colorHex: "#0f766e", zoneCenter: zoneFluid, circles: 12, corners: 2 },
      { brushId: "oil", mediaKind: "oil", colorHex: "#b3392b", zoneCenter: zoneOil, circles: 14, corners: 3 },
      { brushId: "oil-filbert", mediaKind: "oil", colorHex: "#c97b1e", zoneCenter: zoneOil, circles: 14, corners: 3 },
      { brushId: "crayon", mediaKind: "crayon-pencil", colorHex: "#6d3b8e", zoneCenter: zoneDry, circles: 10, corners: 2 },
      { brushId: "pencil", mediaKind: "crayon-pencil", colorHex: "#1f2428", zoneCenter: zoneDry, circles: 10, corners: 2 },
      { brushId: "pencil-grain", mediaKind: "crayon-pencil", colorHex: "#36414a", zoneCenter: zoneDry, circles: 10, corners: 2 },
      // 중앙 허브 다매체 집중 교차 (11개 대형 원 + 8개 꺾임/교차선)
      { brushId: "ink-wash--sumi-core", mediaKind: "fluid", colorHex: "#16354d", zoneCenter: zoneHub, circles: 3, corners: 2 },
      { brushId: "watercolor", mediaKind: "fluid", colorHex: "#1d7a6c", zoneCenter: zoneHub, circles: 2, corners: 2 },
      { brushId: "oil-filbert", mediaKind: "oil", colorHex: "#c24d2c", zoneCenter: zoneHub, circles: 3, corners: 2 },
      { brushId: "crayon", mediaKind: "crayon-pencil", colorHex: "#30475e", zoneCenter: zoneHub, circles: 2, corners: 1 },
      { brushId: "pencil-grain", mediaKind: "crayon-pencil", colorHex: "#212529", zoneCenter: zoneHub, circles: 1, corners: 1 },
    ];

    const groupSummaries: MediaGroupSummary[] = [];
    let totalCirclesDrawn = 0;
    let totalCornersDrawn = 0;

    for (let bIndex = 0; bIndex < batches.length; bIndex += 1) {
      const spec = batches[bIndex]!;
      await selectBrushAndColor(page, spec.brushId, spec.colorHex);
      await waitForSettle(page, 60);
      const before = await sampleCompositeInkStats(page);

      await beginTelemetryWindow(page);
      for (let c = 0; c < spec.circles; c += 1) {
        const angle = ((bIndex * 7 + c) / Math.max(1, spec.circles)) * Math.PI * 2;
        const spread = 8 + (c % 4) * 11;
        const cx = spec.zoneCenter.x + Math.cos(angle) * spread;
        const cy = spec.zoneCenter.y + Math.sin(angle) * spread;
        const radius = baseRadius * (0.76 + (c % 5) * 0.11);
        const route = buildCircleRoute(cx, cy, radius, 20, angle * 0.5);
        await drawRoute(page, route);
        totalCirclesDrawn += 1;
      }
      for (let k = 0; k < spec.corners; k += 1) {
        const cornerOrigin = {
          x: spec.zoneCenter.x + ((k % 2 === 0 ? -1 : 1) * 12),
          y: spec.zoneCenter.y + ((k % 3 === 0 ? -1 : 1) * 10),
        };
        const cornerRoute = buildSharpLzCornerRoute(cornerOrigin, baseRadius * 1.45, bIndex + k);
        await drawRoute(page, cornerRoute);
        totalCornersDrawn += 1;
      }
      await waitForSettle(page, 180);
      const telemetry = await finishTelemetryWindow(page);
      const after = await sampleCompositeInkStats(page);
      const delta = after.nonBackgroundPixels - before.nonBackgroundPixels;
      const sumDelta = after.sumLuminanceDelta - before.sumLuminanceDelta;

      const summary: MediaGroupSummary = {
        brushId: spec.brushId,
        mediaKind: spec.mediaKind,
        circleCount: spec.circles,
        cornerAndCrossCount: spec.corners,
        inkPixelsBefore: before.nonBackgroundPixels,
        inkPixelsAfter: after.nonBackgroundPixels,
        inkDeltaPixels: Math.max(delta, sumDelta > 0 ? 1 : 0),
        frameCount: telemetry.frameDeltas.length,
        frameP50Ms: Number(percentile(telemetry.frameDeltas, 0.5).toFixed(2)),
        frameP95Ms: Number(percentile(telemetry.frameDeltas, 0.95).toFixed(2)),
        frameMaxMs: Number(Math.max(0, ...telemetry.frameDeltas).toFixed(2)),
        droppedFramesOver50Ms: telemetry.frameDeltas.filter((ms) => ms >= 50).length,
        longTasksOver50Ms: telemetry.longTasks.filter((ms) => ms >= 50).length,
        maxLongTaskMs: Number(Math.max(0, ...telemetry.longTasks).toFixed(2)),
      };
      groupSummaries.push(summary);
      log(
        `${spec.brushId} (${spec.mediaKind}): ${spec.circles} circles + ${spec.corners} L/Z corners | `
        + `inkDelta=${summary.inkDeltaPixels}px (sumDelta=${sumDelta}) | `
        + `frame p95=${summary.frameP95Ms}ms, maxLongTask=${summary.maxLongTaskMs}ms`,
      );
      if (delta <= 0 && sumDelta <= 0) {
        throw new Error(`${spec.brushId} 배치에서 캔버스 잉크 증가가 관측되지 않았습니다.`);
      }
    }

    await waitForSettle(page, 400);

    // 1) 전체 캔버스 PNG + 4개 꺾임·교차점 확대 크롭 PNG 저장
    const fullPath = join(OUTPUT_DIR, "full-canvas.png");
    await stageLocator.screenshot({ path: fullPath });

    const clampClip = (center: Point, width: number, height: number) => {
      const x = Math.max(box.x, Math.min(box.x + box.width - width, center.x - width / 2));
      const y = Math.max(box.y, Math.min(box.y + box.height - height, center.y - height / 2));
      return { x: Math.round(x), y: Math.round(y), width, height };
    };

    const cropPaths = {
      fluid: join(OUTPUT_DIR, "crop-01-fluid-corner-intersection.png"),
      oil: join(OUTPUT_DIR, "crop-02-oil-corner-intersection.png"),
      crayonPencil: join(OUTPUT_DIR, "crop-03-crayon-pencil-corner.png"),
      mixedHub: join(OUTPUT_DIR, "crop-04-mixed-dense-hub.png"),
    };
    await page.screenshot({ path: cropPaths.fluid, clip: clampClip(zoneFluid, 280, 280) });
    await page.screenshot({ path: cropPaths.oil, clip: clampClip(zoneOil, 280, 280) });
    await page.screenshot({ path: cropPaths.crayonPencil, clip: clampClip(zoneDry, 280, 280) });
    await page.screenshot({ path: cropPaths.mixedHub, clip: clampClip(zoneHub, 300, 300) });

    // 2) Undo / Redo 정합성 검증 (캔버스 클릭으로 여분의 점을 찍지 않도록 바로 단축키 호출)
    const settledBeforeUndo = await sampleCompositeInkStats(page);
    const undoKey = process.platform === "darwin" ? "Meta+z" : "Control+z";
    const redoKey = process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z";
    await page.keyboard.press(undoKey);
    await waitForSettle(page, 250);
    const afterUndo = await sampleCompositeInkStats(page);
    await page.keyboard.press(redoKey);
    await waitForSettle(page, 250);
    const afterRedo = await sampleCompositeInkStats(page);

    const undoChanged = afterUndo.digest !== settledBeforeUndo.digest
      || afterUndo.nonBackgroundPixels < settledBeforeUndo.nonBackgroundPixels;
    const redoRestoredRatio = settledBeforeUndo.nonBackgroundPixels > 0
      ? afterRedo.nonBackgroundPixels / settledBeforeUndo.nonBackgroundPixels
      : 0;

    const totalLongTasksOver50Ms = groupSummaries.reduce((acc, g) => acc + g.longTasksOver50Ms, 0);
    const maxLongTaskMs = Math.max(0, ...groupSummaries.map((g) => g.maxLongTaskMs));
    const maxFrameP95Ms = Math.max(0, ...groupSummaries.map((g) => g.frameP95Ms));

    const report = {
      ok:
        totalCirclesDrawn >= 105
        && browserErrors.length === 0
        && totalLongTasksOver50Ms === 0
        && undoChanged
        && redoRestoredRatio >= 0.98,
      totalCirclesDrawn,
      totalCornersAndIntersectionsDrawn: totalCornersDrawn,
      totalLongTasksOver50Ms,
      maxLongTaskMs,
      maxFrameP95Ms,
      undoChanged,
      redoRestoredRatio: Number(redoRestoredRatio.toFixed(4)),
      settledInkPixels: settledBeforeUndo.nonBackgroundPixels,
      afterUndoInkPixels: afterUndo.nonBackgroundPixels,
      afterRedoInkPixels: afterRedo.nonBackgroundPixels,
      hwTelemetry,
      browserErrors,
      outputs: {
        fullCanvasPng: fullPath,
        cropFluidPng: cropPaths.fluid,
        cropOilPng: cropPaths.oil,
        cropCrayonPencilPng: cropPaths.crayonPencil,
        cropMixedHubPng: cropPaths.mixedHub,
      },
      groups: groupSummaries,
    };

    writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
    log(`report written -> ${REPORT_PATH}`);
    log(
      `Summary: circles=${totalCirclesDrawn}, corners=${totalCornersDrawn}, `
      + `longTasks>=50ms=${totalLongTasksOver50Ms}, maxLongTask=${maxLongTaskMs}ms, `
      + `maxFrameP95=${maxFrameP95Ms}ms, undoChanged=${undoChanged}, redoRatio=${report.redoRestoredRatio}`,
    );

    if (!report.ok) {
      throw new Error(`105+ 대형 원/다매체 스트레스 게이트 실패: ${JSON.stringify(report, null, 2)}`);
    }
    log("ALL 105+ CIRCLE & MIXED MEDIA STRESS CHECKS PASSED");
  } finally {
    await browser.close().catch(() => undefined);
    if (server) {
      await stopChildProcess(server, { releaseStdio: false }).catch(() => undefined);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void run().then(
    () => process.exit(0),
    (error: unknown) => {
      log(`FATAL: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
      process.exit(1);
    },
  );
}
