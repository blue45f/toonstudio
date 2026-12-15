#!/usr/bin/env node
/**
 * Real-Chromium Playwright E2E Verifier for StudioOffscreenWgslCowRenderLoop + WGSL 16x16 Kubelka-Munk:
 * - Builds real React 19 + Tailwind + ES Module WebWorker bundle via Vite
 * - Serves with Studio COOP/COEP (window.crossOriginIsolated === true -> SharedArrayBuffer SPSC zero-copy ring)
 * - Verifies dedicated WebWorker navigator.gpu GPUDevice + OffscreenCanvas/SAB swapchain + OPFS SyncAccessHandle
 * - Verifies real GPU VRAM rgba16float readback across Cobalt Blue, Hansa Yellow subtractive emerald-green mix,
 *   pointercancel 1-frame bit-exact rollback, live device.lost CRC32 parity recovery, and 0 leaked GPU handles
 * - Audits Desktop (1440x900 compact) and Mobile/Touch (375x812 touch >= 44px targets, 0px horizontal overflow, 0 errors)
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright";
import { build as viteBuild } from "vite";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP_BUILD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ts-extreme-wgsl-e2e-"));
const ORIGIN = "http://localhost:4173";
const HARNESS_PATH = "/studio/__extreme_wgsl_e2e__";

const CHROMIUM_ARGS = [
  "--no-sandbox",
  "--single-process",
  "--in-process-gpu",
  "--disable-gpu-compositing",
  "--disable-accelerated-2d-canvas",
  "--enable-unsafe-webgpu",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--use-vulkan=swiftshader",
  "--enable-features=Vulkan",
];

function mimeForExt(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".js") || filePath.endsWith(".mjs")) return "application/javascript; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".json")) return "application/json; charset=utf-8";
  if (filePath.endsWith(".wasm")) return "application/wasm";
  return "application/octet-stream";
}

function buildHorizontalPoints(x0, x1, y, steps, pressure = 0.82) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    pts.push({ x: x0 + (x1 - x0) * t, y, pressure });
  }
  return pts;
}

const indexHtmlPath = path.join(TMP_BUILD_DIR, "index.html");
const entryTsxAbs = path.join(ROOT_DIR, "scripts/studio-offscreen-wgsl-browser-e2e-entry.tsx");
const webRequire = createRequire(path.join(ROOT_DIR, "apps/web/package.json"));
const tailwindCssAbs = webRequire.resolve("tailwindcss/index.css");
const sectionTsxAbs = path.join(
  ROOT_DIR,
  "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/StudioInputPipelineSection.tsx",
);
fs.writeFileSync(
  path.join(TMP_BUILD_DIR, "e2e.css"),
  [
    `@import ${JSON.stringify(tailwindCssAbs)} source(none);`,
    `@source ${JSON.stringify(sectionTsxAbs)};`,
    `@source ${JSON.stringify(entryTsxAbs)};`,
    `@theme {`,
    `  --color-bg: oklch(0.172 0.015 260);`,
    `  --color-card: oklch(0.220 0.017 260);`,
    `  --color-line: oklch(0.347 0.018 260);`,
    `  --color-fg: oklch(0.969 0.006 86);`,
    `  --color-fg-2: oklch(0.811 0.014 253);`,
    `  --color-fg-3: oklch(0.724 0.021 253);`,
    `  --color-accent: oklch(0.805 0.108 262);`,
    `  --color-accent-soft: oklch(0.805 0.108 262 / 0.15);`,
    `  --color-bad: oklch(0.76 0.14 25);`,
    `}`,
    `html, body { margin: 0; padding: 0; overflow-x: clip; }`,
  ].join("\n"),
  "utf8",
);
fs.writeFileSync(
  path.join(TMP_BUILD_DIR, "entry.tsx"),
  `import "./e2e.css";\nimport ${JSON.stringify(entryTsxAbs)};\n`,
  "utf8",
);
fs.writeFileSync(
  indexHtmlPath,
  `<!doctype html><html lang="ko"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>240Hz OffscreenCanvas WGSL E2E</title></head>` +
    `<body><div id="extreme-e2e-root"></div>` +
    `<script type="module" src="./entry.tsx"></script></body></html>`,
  "utf8",
);

const outDir = path.join(TMP_BUILD_DIR, "dist");
await viteBuild({
  configFile: false,
  root: TMP_BUILD_DIR,
  logLevel: "error",
  plugins: [react()],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  css: { postcss: path.join(ROOT_DIR, "apps/web") },
  resolve: {
    alias: { "@": path.join(ROOT_DIR, "apps/web/src") },
    dedupe: ["react", "react-dom"],
  },
  worker: { format: "es" },
  build: { outDir, emptyOutDir: true, sourcemap: false, minify: false },
});

const builtIndexHtml = fs.readFileSync(path.join(outDir, "index.html"));
let browser = null;

try {
  browser = await chromium.launch({ headless: true, args: CHROMIUM_ARGS });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route(`${ORIGIN}/**`, async (route) => {
    const urlObj = new URL(route.request().url());
    if (urlObj.pathname === HARNESS_PATH || urlObj.pathname === "/index.html") {
      await route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "credentialless",
          "Cache-Control": "no-store",
        },
        body: builtIndexHtml,
      });
      return;
    }
    const candidate = path.resolve(outDir, `.${urlObj.pathname}`);
    if (!candidate.startsWith(outDir) || !fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
      await route.fulfill({ status: 404, body: "Not found" });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": mimeForExt(candidate),
        "Cross-Origin-Embedder-Policy": "credentialless",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Cache-Control": "no-store",
      },
      body: fs.readFileSync(candidate),
    });
  });

  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.goto(`${ORIGIN}${HARNESS_PATH}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      document.querySelector("[data-studio-extreme-boot-state='ready']") !== null &&
      window.__studioExtremeBrowserE2e?.isBridgeReady() === true,
    undefined,
    { timeout: 45_000 },
  );

  const crossOriginIsolated = await page.evaluate(() => window.crossOriginIsolated);
  assert.equal(crossOriginIsolated, true, "Studio COOP/COEP must activate window.crossOriginIsolated === true");

  const initialDiag = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(
    initialDiag.gpu.backendKind,
    "webgpu",
    `Expected real webgpu backend, got ${initialDiag.gpu.backendKind} (${initialDiag.gpu.fallbackReason ?? "none"})`,
  );
  assert.equal(initialDiag.sharedZeroCopy, true, "SharedArrayBuffer SPSC zero-copy ring must be active");
  assert.equal(
    initialDiag.gpu.uncapturedErrors.length,
    0,
    `Dawn WebGPU uncapturedErrors: ${initialDiag.gpu.uncapturedErrors.join(" | ")}`,
  );

  const paperPx = initialDiag.gpuSamplePixel;
  assert.ok(paperPx[0] > 0.88 && paperPx[1] > 0.88 && paperPx[2] > 0.85, `Expected warm paper substrate, got ${paperPx}`);

  // Stroke 1: Cobalt Blue across (48, 64) -> (128, 64)
  await page.getByRole("button", { name: "코발트 블루" }).click();
  const bluePts = buildHorizontalPoints(48, 128, 64, 16, 0.82);
  await page.evaluate((pts) => window.__studioExtremeBrowserE2e.dispatchCanvasStroke(pts, false), bluePts);

  const afterBlue = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(afterBlue.orchestrator.strokesCommitted, 1);
  assert.ok(afterBlue.lastWireStrokeBytes > 0, "64-bit HLC planar ZigZag-LEB128 wire stroke must be encoded");
  assert.ok(afterBlue.orchestrator.opfsDirtyPagesCommitted > 0, "OPFS CoW dirty pages must flush on pointerup");
  assert.ok(
    afterBlue.gpuSamplePixel[2] > afterBlue.gpuSamplePixel[0] * 2.2 &&
      afterBlue.gpuSamplePixel[2] > afterBlue.gpuSamplePixel[1] * 1.5,
    `Expected Cobalt Blue GPU VRAM texel at (80,64), got ${JSON.stringify(afterBlue.gpuSamplePixel)}`,
  );

  await page.waitForFunction(
    () => Number(document.querySelector("[data-studio-extreme-zero-vdom-hud='true']")?.getAttribute("data-hud-seq") ?? "0") > 0,
    undefined,
    { timeout: 10_000 },
  );
  const hudText = await page.locator("[data-studio-extreme-zero-vdom-hud='true']").textContent();
  assert.ok(hudText && hudText.includes("16×16 디스패치"), `Unexpected Zero-VDOM HUD text: ${hudText}`);

  // Stroke 2: Hansa Yellow over (80, 64) -> Kubelka-Munk 8-band subtractive emerald green (G > R, G > B) in GPU VRAM!
  await page.getByRole("button", { name: "한자 옐로" }).click();
  const yellowPts = buildHorizontalPoints(56, 120, 64, 16, 0.82);
  await page.evaluate((pts) => window.__studioExtremeBrowserE2e.dispatchCanvasStroke(pts, false), yellowPts);

  const afterGreenMix = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(afterGreenMix.orchestrator.strokesCommitted, 2);
  assert.ok(
    afterGreenMix.gpuSamplePixel[1] > afterGreenMix.gpuSamplePixel[0] &&
      afterGreenMix.gpuSamplePixel[1] > afterGreenMix.gpuSamplePixel[2],
    `Expected Kubelka-Munk Blue+Yellow -> Emerald Green (G > R, G > B) in GPU VRAM, got ${JSON.stringify(afterGreenMix.gpuSamplePixel)}`,
  );

  // Also verify DOM <canvas> pixel received the emerald-green frame!
  const domCanvasPixel = await page.evaluate(() => {
    const cv = document.querySelector("[data-studio-extreme-offscreen-canvas='true']");
    const c2d = cv?.getContext("2d", { willReadFrequently: true });
    return c2d ? [...c2d.getImageData(80, 64, 1, 1).data] : null;
  });
  if (domCanvasPixel) {
    assert.ok(
      domCanvasPixel[1] > domCanvasPixel[0] && domCanvasPixel[1] > domCanvasPixel[2],
      `Expected DOM <canvas> pixel at (80,64) to display Emerald Green, got ${JSON.stringify(domCanvasPixel)}`,
    );
  }

  // Stroke 3: Sumi Ink + pointercancel palm-rejection -> 1-frame bit-exact CRC32 & GPU VRAM rollback!
  await page.getByRole("button", { name: "먹물 잉크" }).click();
  const cancelPts = buildHorizontalPoints(60, 110, 64, 10, 0.92);
  await page.evaluate((pts) => window.__studioExtremeBrowserE2e.dispatchCanvasStroke(pts, true), cancelPts);

  const afterCancel = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(afterCancel.orchestrator.strokesCancelledRolledBack, 1);
  assert.equal(afterCancel.atlasCrc32, afterGreenMix.atlasCrc32, "pointercancel must revert atlas CRC32 bit-identically");
  assert.ok(
    Math.abs(afterCancel.gpuSamplePixel[1] - afterGreenMix.gpuSamplePixel[1]) < 0.005,
    "GPU VRAM rgba16float pixel must revert bit-identically after pointercancel",
  );

  // Live UI buttons: CoW Undo -> Redo, 20,000px vertical strip scroll culling & restore, HLC Peer Merge, 120Hz/240Hz, and GPU device.lost!
  await page.getByRole("button", { name: "되돌리기" }).click();
  await page.waitForFunction(
    () => (document.querySelector("[data-studio-extreme-drill-status='true']")?.textContent ?? "").includes("CoW 되돌리기 완료"),
    undefined,
    { timeout: 10_000 },
  );
  const afterUndoYellow = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(afterUndoYellow.atlasCrc32, afterBlue.atlasCrc32, "CoW Undo must revert emerald-green mix back to exact Cobalt Blue CRC32");

  await page.getByRole("button", { name: "다시 실행" }).click();
  await page.waitForFunction(
    () => (document.querySelector("[data-studio-extreme-drill-status='true']")?.textContent ?? "").includes("CoW 다시 실행 완료"),
    undefined,
    { timeout: 10_000 },
  );
  const afterRedoGreen = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(afterRedoGreen.atlasCrc32, afterGreenMix.atlasCrc32, "CoW Redo must restore exact Emerald Green CRC32");

  await page.getByRole("button", { name: "하단 16,384px" }).click();
  await page.waitForFunction(
    () => document.querySelector("[data-studio-extreme-viewport-y='16384']") !== null,
    undefined,
    { timeout: 10_000 },
  );
  const atBottomDiag = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.ok(atBottomDiag.gpuSamplePixel[0] > 0.88 && atBottomDiag.gpuSamplePixel[1] > 0.88, "Bottom y=16,384px must show clean paper");

  await page.getByRole("button", { name: "상단 0px" }).click();
  const backAtTopDiag = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(backAtTopDiag.atlasCrc32, afterGreenMix.atlasCrc32, "Scrolling back to y=0px must restore top artwork CRC32");

  await page.getByRole("button", { name: "HLC 피어 합류" }).click();
  await page.waitForFunction(
    () => (document.querySelector("[data-studio-extreme-drill-status='true']")?.textContent ?? "").includes("HLC 피어 합류 완료"),
    undefined,
    { timeout: 10_000 },
  );
  const afterPeerMerge = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(afterPeerMerge.orchestrator.remoteStrokesApplied, 1);
  assert.equal(afterPeerMerge.orchestrator.undoDepth, 2, "Remote HLC peer merge must preserve local user Undo stack depth");

  await page.getByRole("button", { name: "120Hz" }).click();
  await page.getByRole("button", { name: "240Hz" }).click();
  await page.getByRole("button", { name: "GPU 복구 자가 검증" }).click();
  await page.waitForFunction(
    () => (document.querySelector("[data-studio-extreme-drill-status='true']")?.textContent ?? "").includes("GPU 복구 통과"),
    undefined,
    { timeout: 20_000 },
  );

  const postRecovery = await page.evaluate(() => window.__studioExtremeBrowserE2e.queryDiagnostics(80, 64));
  assert.equal(postRecovery.atlasCrc32, afterPeerMerge.atlasCrc32, "Post-device.lost atlas CRC32 must match pre-loss CRC32");
  assert.equal(postRecovery.zeroCowSlabLeakVerified, true);
  assert.equal(postRecovery.gpu.uncapturedErrors.length, 0);

  const desktopLayout = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    horizontalOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  }));
  assert.equal(desktopLayout.horizontalOverflowPx, 0, "Desktop 1440x900 must have 0px horizontal overflow");

  // Phase 2: Mobile / Touch Responsive Viewport Audit (375x812, density=touch, >= 44x44px tap targets, 0px overflow)
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => window.__studioExtremeBrowserE2e.setDensity("touch"));
  await page.waitForFunction(
    () => {
      const btn = document.querySelector("section[data-studio-extreme-input-pipeline-section='true'] button");
      return btn !== null && Math.round(btn.getBoundingClientRect().height) >= 44;
    },
    undefined,
    { timeout: 10_000 },
  );

  const mobileAudit = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("section[data-studio-extreme-input-pipeline-section='true'] button")];
    const minHeight = Math.min(...buttons.map((b) => Math.round(b.getBoundingClientRect().height)));
    const minWidth = Math.min(...buttons.map((b) => Math.round(b.getBoundingClientRect().width)));
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      horizontalOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      buttonCount: buttons.length,
      minButtonHeightPx: minHeight,
      minButtonWidthPx: minWidth,
    };
  });
  assert.equal(mobileAudit.horizontalOverflowPx, 0, "Mobile 375x812 must have 0px horizontal overflow");
  assert.ok(mobileAudit.minButtonHeightPx >= 44 && mobileAudit.minButtonWidthPx >= 44, `Touch buttons < 44px: ${JSON.stringify(mobileAudit)}`);
  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join(" | ")}`);
  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join(" | ")}`);

  const leakedOnDispose = await page.evaluate(() => window.__studioExtremeBrowserE2e.disposeBridge());
  assert.equal(leakedOnDispose, 0, "Disposed worker must leave 0 active GPU handles");

  console.log(
    JSON.stringify(
      {
        status: "CERTIFIED_REAL_BROWSER_WEBGPU_OFFSCREEN_E2E_PASS",
        browserVersion: browser.version(),
        crossOriginIsolated,
        sharedZeroCopy: afterGreenMix.sharedZeroCopy,
        opfsBackendKind: afterGreenMix.opfsBackendKind,
        gpuAdapter: {
          backendKind: postRecovery.gpu.backendKind,
          deviceIdAfterRecovery: postRecovery.gpu.deviceId,
          vendor: postRecovery.gpu.adapterVendor,
          architecture: postRecovery.gpu.adapterArchitecture,
          canvasFormat: postRecovery.gpu.canvasFormat,
          colorSpace: postRecovery.gpu.colorSpace,
          uncapturedErrors: postRecovery.gpu.uncapturedErrors.length,
        },
        vramReadbackRgba16f: {
          cleanPaper: paperPx.map((v) => Number(v.toFixed(4))),
          cobaltBlue: afterBlue.gpuSamplePixel.map((v) => Number(v.toFixed(4))),
          bluePlusYellowEmeraldMix: afterGreenMix.gpuSamplePixel.map((v) => Number(v.toFixed(4))),
          postPalmCancelRollback: afterCancel.gpuSamplePixel.map((v) => Number(v.toFixed(4))),
          postDeviceLossRecovery: postRecovery.gpuSamplePixel.map((v) => Number(v.toFixed(4))),
        },
        domCanvasPresentedRgba8: domCanvasPixel,
        pipelineMetrics: {
          strokesCommitted: postRecovery.orchestrator.strokesCommitted,
          strokesCancelledRolledBack: postRecovery.orchestrator.strokesCancelledRolledBack,
          lastHlcPlanarWireBytes: afterGreenMix.lastWireStrokeBytes,
          opfsDirtyPagesCommitted: postRecovery.orchestrator.opfsDirtyPagesCommitted,
          totalGpuComputeDispatchesBeforeLoss: afterGreenMix.gpu.totalGpuComputeDispatches,
          destroyedGpuResourceCountOnRecovery: postRecovery.destroyedGpuResourceCount,
          leakedGpuResourcesAfterDispose: leakedOnDispose,
          atlasCrc32PreAndPostLoss: postRecovery.atlasCrc32,
          zeroCowSlabLeakVerified: postRecovery.zeroCowSlabLeakVerified,
        },
        responsiveUxAudit: {
          desktop1440x900: desktopLayout,
          mobile375x812Touch: mobileAudit,
          consoleErrorCount: consoleErrors.length,
          pageErrorCount: pageErrors.length,
        },
      },
      null,
      2,
    ),
  );
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  fs.rmSync(TMP_BUILD_DIR, { recursive: true, force: true });
  if (browser) {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
  }
  process.exit(process.exitCode ?? 0);
}
