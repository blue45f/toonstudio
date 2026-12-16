import { expect, type Page, type TestInfo } from "@playwright/test";

import { openStudioBg3dEnginePanel, openStudioBg3dProfessionalMode, prepareStudioBg3dViewportCapture, selectStudioBg3dTaskTab } from "../scripts/lib/studio-bg3d-ui-interactions";
import { pinStudioRailToolInCatalog } from "../scripts/lib/studio-rail-tool-catalog-pin";
import { showStudioProjectWindowTools, visibleStudioControl } from "../scripts/lib/studio-shell-interactions";
import {
  BG3D_FRAME_ALIGNMENT_OFFSETS_PX,
  BG3D_FRAME_CROP_INSET,
  BG3D_FRAME_MAX_ALIGNMENT_PX,
  compareBg3dOriginalFrames,
  resolveBg3dAlignedComparison,
} from "../scripts/studio-bg3d-runtime-frame-comparison";

import { readStudioBg3dRotationRing } from "./helpers/studio-bg3d-rotation-ring";
import { createBg3dCompositorSampler } from "./studio-bg3d-compositor-sampler";
import { test } from "./studio-bg3d-runtime-diagnostics";

/** Strict production counterpart of the general 3D visual suite. No unavailable/timeout skip. */
const DIALOG = '[data-testid="studio-bg3d-dialog"]';
const VIEWPORT = '[data-testid="studio-bg3d-viewport"]';
const CANVAS = `${VIEWPORT} canvas`;
const READINESS_TIMEOUT_MS = 120_000;
const SETTLE_TIMEOUT_MS = 15_000;

interface Frame {
  readonly width: number;
  readonly height: number;
  readonly tiles: readonly number[];
  readonly distinctColors: number;
  readonly dominantShare: number;
}
/**
 * Measure the rendered scene, not the editor chrome drawn over it. The capture rectangle is the
 * viewport canvas, and the rails, toasts and turntable bar sit on top of it as DOM: they never move
 * with the camera, so leaving them in both dilutes the metric and makes a rigid alignment invalid.
 * Each shift slides the cropped window by that many capture pixels, so a caller can weigh several
 * framings; they are decoded together because one PNG upload and one bitmap decode cost the
 * SwiftShader runner roughly 300ms, and the alignment needs seventeen of them.
 */
async function decodeFrames(
  page: Page, png: Buffer, readbackOptimized: boolean, shifts: readonly number[],
  inset = BG3D_FRAME_CROP_INSET,
): Promise<Frame[]> {
  if (shifts.length === 0) throw new Error("No BG3D frame shifts requested");
  return page.evaluate(async ({ base64, readbackOptimized, shifts, inset }) => {
    const response = await fetch(`data:image/png;base64,${base64}`);
    const bitmap = await createImageBitmap(await response.blob());
    try {
      const sourceX = Math.round(bitmap.width * inset);
      const sourceY = Math.round(bitmap.height * inset);
      const sourceWidth = bitmap.width - sourceX * 2;
      const sourceHeight = bitmap.height - sourceY * 2;
      if (sourceWidth <= 0 || sourceHeight <= 0) throw new Error("Empty BG3D analysis crop");
      const width = Math.min(sourceWidth, 320);
      const height = Math.min(sourceHeight, 240);
      // This is an analysis-only copy of a PNG, not the editor's canvas. Prefer CPU backing for
      // readback so measuring the GPU does not enqueue another GPU upload/draw/download cycle.
      const ctx = new OffscreenCanvas(width, height).getContext("2d", {
        willReadFrequently: readbackOptimized,
      });
      if (!ctx) throw new Error("Cannot decode composited WebGPU frame");
      return shifts.map((shiftY) => {
        // Refuse to read outside the capture rather than sampling an implicitly clamped edge.
        const offsetY = Math.max(-sourceY, Math.min(sourceY, Math.trunc(shiftY)));
        ctx.drawImage(
          bitmap, sourceX, sourceY + offsetY, sourceWidth, sourceHeight, 0, 0, width, height,
        );
        const { data } = ctx.getImageData(0, 0, width, height);
        const sums = new Float64Array(16 * 12);
        const counts = new Float64Array(16 * 12);
        const histogram = new Map<string, number>();
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const offset = (y * width + x) * 4;
            const luminance = (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
            const tile = Math.min(11, Math.floor(y / height * 12)) * 16
              + Math.min(15, Math.floor(x / width * 16));
            sums[tile] += luminance;
            counts[tile] += 1;
            const color = `${data[offset] >> 3},${data[offset + 1] >> 3},${data[offset + 2] >> 3}`;
            histogram.set(color, (histogram.get(color) ?? 0) + 1);
          }
        }
        return {
          width: bitmap.width,
          height: bitmap.height,
          tiles: Array.from(sums, (sum, index) => sum / Math.max(1, counts[index])),
          distinctColors: histogram.size,
          dominantShare: Math.max(...histogram.values()) / (width * height),
        };
      });
    } finally {
      bitmap.close();
    }
  }, { base64: png.toString("base64"), readbackOptimized, shifts, inset });
}

async function decodeFrame(page: Page, png: Buffer, readbackOptimized = true): Promise<Frame> {
  const [frame] = await decodeFrames(page, png, readbackOptimized, [0], 0);
  if (!frame) throw new Error("Cannot decode composited WebGPU frame");
  return frame;
}

function peakDelta(left: Frame, right: Frame): number {
  if (left.tiles.length !== right.tiles.length) throw new Error("Different frame tile counts");
  return Math.max(...left.tiles.map((value, index) => Math.abs(value - right.tiles[index])));
}

async function stableFrame(page: Page, info: TestInfo, label: string) {
  const started = Date.now();
  const sampler = await createBg3dCompositorSampler(page, CANVAS);
  const timings: { captureMs: number; decodeMs: number }[] = [];
  const sample = async () => {
    const shot = await sampler.capture();
    const decodeStarted = Date.now();
    const frame = await decodeFrame(page, shot.png);
    timings.push({ captureMs: shot.captureMs, decodeMs: Date.now() - decodeStarted });
    return { ...shot, frame };
  };
  try {
    const first = await sample();
    let previous = first;
    let current = first;
    let internalDelta = Number.POSITIVE_INFINITY;
    let stableIntervals = 0;
    while (Date.now() - started < SETTLE_TIMEOUT_MS) {
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      current = await sample();
      internalDelta = peakDelta(previous.frame, current.frame);
      const sameSurface = current.frame.width === previous.frame.width
        && current.frame.height === previous.frame.height
        && current.surface.bufferWidth === previous.surface.bufferWidth
        && current.surface.bufferHeight === previous.surface.bufferHeight;
      stableIntervals = sameSurface && internalDelta < 2 ? stableIntervals + 1 : 0;
      if (stableIntervals >= 2) break;
      previous = current;
    }
    const settleMs = Date.now() - started;
    const metrics = {
      settleMs, timeoutMs: SETTLE_TIMEOUT_MS, samples: timings.length, internalDelta,
      firstToFinalDelta: peakDelta(first.frame, current.frame),
      firstSurface: first.surface, surface: current.surface, timings,
      timedOut: stableIntervals < 2 || settleMs > SETTLE_TIMEOUT_MS,
    };
    await info.attach(`${label}-first.png`, { body: first.png, contentType: "image/png" });
    await info.attach(`${label}-stable.png`, { body: current.png, contentType: "image/png" });
    await info.attach(`${label}-settle.json`, {
      body: Buffer.from(JSON.stringify(metrics, null, 2)), contentType: "application/json",
    });
    expect(metrics.timedOut, `${label}: ${JSON.stringify(metrics)}`).toBe(false);
    expect(current.frame.distinctColors, "A blank framebuffer cannot prove rotation fidelity")
      .toBeGreaterThan(4);
    expect(current.frame.dominantShare).toBeLessThan(0.99);
    // Retain both parts of the original oracle: locator screenshot AND default-backed decoding.
    // Only the convergence sampler uses readback optimization. Re-decode BOTH original PNGs
    // with the default backing before comparing, so resampling differences are not scene drift.
    const referencePng = await page.locator(CANVAS).screenshot();
    await sampler.assertUnchanged();
    await info.attach(`${label}-locator-reference.png`, { body: referencePng, contentType: "image/png" });
    const { reference, peakDelta: referenceDelta } = await compareBg3dOriginalFrames(
      current.png, referencePng, (png, optimized) => decodeFrame(page, png, optimized),
    );
    expect([current.frame.width, current.frame.height]).toEqual([reference.width, reference.height]);
    expect(referenceDelta, "Direct compositor sampling must agree with the original screenshot")
      .toBeLessThan(2);
    expect(reference.distinctColors).toBeGreaterThan(4);
    expect(reference.dominantShare).toBeLessThan(0.99);
    return { frame: reference, referencePng, ...metrics, referenceDelta };
  } finally {
    await sampler.dispose();
  }
}

async function openReadyWebGpu(page: Page, info: TestInfo, label: string): Promise<void> {
  await (await visibleStudioControl(page.locator('[data-studio-rail-tool-id="bg3d"]'), "3D 배경 레일")).click();
  await expect(page.locator(DIALOG)).toBeVisible({ timeout: READINESS_TIMEOUT_MS });
  await openStudioBg3dProfessionalMode(page.locator(DIALOG), READINESS_TIMEOUT_MS);
  await expect(page.locator(VIEWPORT)).toBeVisible({ timeout: READINESS_TIMEOUT_MS });
  await openStudioBg3dEnginePanel(page.locator(DIALOG));
  const preference = page.getByTestId("studio-bg3d-engine-preference-webgpu").first();
  const backend = page.getByTestId("studio-bg3d-engine-active-backend").first();
  await expect(preference).toBeVisible();
  if (await preference.getAttribute("aria-pressed") !== "true") {
    await expect(preference).toBeEnabled({ timeout: READINESS_TIMEOUT_MS });
    await preference.click();
  }
  await expect(preference).toHaveAttribute("aria-pressed", "true");
  try {
    // A UI response deadline is not proof of missing hardware. Demand positive capability and
    // renderer evidence. A real initialization failure ends the wait immediately, never a skip.
    await expect(backend).toHaveText(/WebGPU 사용 중/u, { timeout: READINESS_TIMEOUT_MS });
    const readiness = await page.waitForFunction((selector) => {
      const active = document.querySelector('[data-testid="studio-bg3d-engine-active-backend"]');
      if (active?.textContent?.includes("실행 실패")) return "failed";
      const canvas = document.querySelector<HTMLCanvasElement>(selector);
      return canvas && canvas.width > 300 && canvas.height > 150 ? "ready" : false;
    }, CANVAS, { timeout: READINESS_TIMEOUT_MS });
    expect(await readiness.jsonValue(), "Renderer must initialize and resize without device failure")
      .toBe("ready");
    await expect(page.getByTestId("studio-bg3d-engine-unavailable")).toHaveCount(0);
    await expect(page.locator(CANVAS)).toHaveCount(1);
    await expect(page.locator(CANVAS).first()).toBeVisible();
  } finally {
    await info.attach(`${label}-engine-readiness.json`, {
      body: Buffer.from(JSON.stringify({
        backend: await backend.textContent().catch(() => null),
        unavailable: await page.getByTestId("studio-bg3d-engine-unavailable").allTextContents(),
        canvasCount: await page.locator(CANVAS).count(),
      }, null, 2)),
      contentType: "application/json",
    });
  }
  await selectStudioBg3dTaskTab(page.locator(DIALOG), "shapes");
  await page.locator('[aria-label="상자 추가"]').first().click();
  await expect(page.getByRole("spinbutton", { name: "회전 Y", exact: true }).first())
    .toBeVisible({ timeout: READINESS_TIMEOUT_MS });
  await page.getByRole("button", { name: "회전", exact: true }).first().click();
  // Reopening a viewport is not a camera reset: controls can retain a different settled
  // presentation. Establish the same real user-selected camera before both pixel oracles.
  await page.locator(DIALOG).getByRole("button", { name: "시점 초기화", exact: true }).click();
  await prepareStudioBg3dViewportCapture(page.locator(DIALOG));
  // Keep viewport tool hints and hovered gizmos out of both baseline captures.
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => document.querySelectorAll('[role="tooltip"]').length === 0).catch(() => undefined);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let frames = 8;
        const tick = () => (--frames <= 0 ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
  );
}

async function dragRing(page: Page, info: TestInfo, label: "continuous" | "direct", steps: 1 | 24, baseline: Buffer) {
  const ring = await readStudioBg3dRotationRing(page, page.locator(CANVAS), baseline);
  const { start, end } = ring;
  await info.attach(`${label}-y-ring-input.json`, {
    body: Buffer.from(JSON.stringify(ring, null, 2)), contentType: "application/json",
  });
  const readValues = () => Promise.all(["X", "Y", "Z"].map((axis) =>
    page.getByRole("spinbutton", { name: `회전 ${axis}`, exact: true }).first().inputValue()));
  const initial = await readValues();
  let values = initial;
  const waitFrames = (frames: number) =>
    page.evaluate(
      (count) =>
        new Promise<void>((resolve) => {
          let remaining = count;
          const tick = () => (--remaining <= 0 ? resolve() : requestAnimationFrame(tick));
          requestAnimationFrame(tick);
        }),
      frames,
    );
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.mouse.move(start.x, start.y);
    await waitFrames(4);
    await page.mouse.down();
    try {
      if (steps === 1) await waitFrames(4 * 23);
      for (let step = 1; step <= steps; step += 1) {
        await page.mouse.move(start.x + (end.x - start.x) * step / steps,
          start.y + (end.y - start.y) * step / steps);
        await waitFrames(4);
      }
      values = await readValues();
      await info.attach(`${label}-rotation-attempt-${attempt + 1}.json`, {
        body: Buffer.from(JSON.stringify({ initial, values, requestedAxis: ring.axis, steps }, null, 2)),
        contentType: "application/json",
      });
      if (values.every((value, index) => value === initial[index])) continue;
      expect(Math.abs(Number(values[1])), `${label}: 실제 Y 링 회전이 필요합니다.`).toBeGreaterThan(10);
      // The original PNG is an input to the aligned comparison, never published evidence: a Buffer
      // serialises to a quarter of a megabyte of JSON in the attached metrics.
      const { referencePng, ...capture } = await stableFrame(page, info, label);
      return { values, capture, referencePng, ring };
    } finally {
      await page.mouse.up();
    }
  }
  throw new Error(`${label}: rotation ring missed 3 times (${initial.join()} -> ${values.join()})`);
}

test("WebGPU 기즈모 연속 회전은 이전 실루엣을 누적하지 않는다", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  expect(process.env.STUDIO_BG3D_WEBGPU_GIZMO).toBe("1");
  const fatal: string[] = [];
  page.on("pageerror", (error) => fatal.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    const gpuError = /GPUValidationError|invalid command buffer|different.*GPUDevice|depth stencil attachment/iu.test(text);
    if (gpuError || (message.type() === "error"
      && !text.includes("Failed to load resource") && !text.includes("/api/"))) fatal.push(text);
  });
  await page.addInitScript((session) => {
    localStorage.setItem("toonstudio-auth-session-v1", JSON.stringify(session));
  }, {
    user: { id: "11111111-2222-4333-8444-555555555555", name: "테스트 크리에이터",
      email: "creator-test@toonstudio.dev", image: null, role: "creator" },
    expires: new Date(Date.now() + 86_400_000).toISOString(),
  });
  await page.setViewportSize({ width: 1_440, height: 1_000 });
  await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-studio-editor="true"]')).toBeVisible({ timeout: READINESS_TIMEOUT_MS });
  const toolbarSettings = page.locator('[data-studio-rail-all-tools="true"]')
    .or(page.locator('[data-studio-tool-rail-settings="true"]').getByRole("button", { name: "전체 도구", exact: true }))
    .filter({ visible: true });
  await expect(toolbarSettings).toBeVisible({ timeout: READINESS_TIMEOUT_MS });
  await toolbarSettings.click();
  const catalog = page.getByRole("dialog", { name: "전체 도구", exact: true });
  await expect(catalog).toBeVisible();
  await pinStudioRailToolInCatalog(catalog, "bg3d");
  await catalog.getByRole("button", { name: "전체 도구 닫기", exact: true }).click();
  await expect(catalog).toBeHidden();
  await showStudioProjectWindowTools(page);
  await visibleStudioControl(page.locator('[data-studio-rail-tool-id="bg3d"]'), "3D 배경 레일", READINESS_TIMEOUT_MS);
  try {
    await openReadyWebGpu(page, testInfo, "continuous");
    // Renderer readiness precedes the asynchronous camera/control presentation. Settle the
    // unrotated scene before either gesture and retain matching baseline evidence.
    const continuousBaseline = await stableFrame(page, testInfo, "continuous-baseline");
    const continuous = await dragRing(page, testInfo, "continuous", 24, continuousBaseline.referencePng);
    // Scope the accessible close action to the editor; the surrounding Studio has other dialogs.
    await page.locator(DIALOG).getByRole("button", { name: "닫기", exact: true }).click();
    await expect(page.locator(DIALOG)).toHaveCount(0);
    await openReadyWebGpu(page, testInfo, "direct");
    const directBaseline = await stableFrame(page, testInfo, "direct-baseline");
    expect(peakDelta(continuousBaseline.frame, directBaseline.frame),
      "Both gestures must start from the same settled scene and camera").toBeLessThan(2);
    const direct = await dragRing(page, testInfo, "direct", 1, directBaseline.referencePng);
    expect({ start: direct.ring.start, end: direct.ring.end, surface: direct.ring.surface },
      "두 trusted 드래그는 같은 표면의 같은 시작·끝 좌표를 사용해야 합니다.")
      .toEqual({ start: continuous.ring.start, end: continuous.ring.end, surface: continuous.ring.surface });
    // Keep the original full-frame metric as the release oracle. Cropped alignment is
    // diagnostic until independent image fixtures establish its coverage of edge defects.
    const rawContinuous = continuous.capture.frame;
    const rawDirect = direct.capture.frame;
    const rawFullFramePeakTileDelta = peakDelta(rawContinuous, rawDirect);
    const [croppedContinuous] = await decodeFrames(page, continuous.referencePng, false, [0]);
    if (!croppedContinuous) throw new Error("Missing cropped continuous frame");
    const shiftedDirectFrames = await decodeFrames(
      page, direct.referencePng, false, BG3D_FRAME_ALIGNMENT_OFFSETS_PX,
    );
    const aligned = resolveBg3dAlignedComparison(
      croppedContinuous,
      BG3D_FRAME_ALIGNMENT_OFFSETS_PX.map((shiftPx, index) => {
        const frame = shiftedDirectFrames[index];
        if (!frame) throw new Error("Missing BG3D alignment candidate");
        return { shiftPx, frame };
      }),
    );
    const finalAlignmentPx = aligned.alignmentPx;
    const finalPeakTileDelta = rawFullFramePeakTileDelta;
    const croppedDirect = shiftedDirectFrames[BG3D_FRAME_ALIGNMENT_OFFSETS_PX.indexOf(0)];
    if (!croppedDirect) throw new Error("Missing unaligned cropped direct frame");
    const unalignedPeakTileDelta = peakDelta(croppedContinuous, croppedDirect);
    const metrics = {
      threshold: 8, finalPeakTileDelta, unalignedPeakTileDelta, finalAlignmentPx,
      rawFullFramePeakTileDelta,
      croppedAlignedPeakTileDelta: aligned.peakDelta,
      alignmentWithinBand: Math.abs(finalAlignmentPx) < BG3D_FRAME_MAX_ALIGNMENT_PX,
      rawFullFrames: { continuous: rawContinuous, direct: rawDirect },
      cropInset: BG3D_FRAME_CROP_INSET,
      maxAlignmentPx: BG3D_FRAME_MAX_ALIGNMENT_PX,
      continuous: { values: continuous.values, capture: continuous.capture },
      direct: { values: direct.values, capture: direct.capture },
    };
    await testInfo.attach("bg3d-webgpu-rotation-metrics.json", {
      body: Buffer.from(JSON.stringify(metrics, null, 2)), contentType: "application/json",
    });
    console.info(`[bg3d-webgpu-rotation] ${JSON.stringify(metrics)}`);
    expect(continuous.values).toEqual(direct.values);
    expect(Math.abs(Number(continuous.values[1]))).toBeGreaterThan(10);
    expect(finalPeakTileDelta).toBeLessThan(8);
    expect(fatal).toEqual([]);
  } finally {
    await testInfo.attach("bg3d-browser-errors.json", {
      body: Buffer.from(JSON.stringify(fatal, null, 2)), contentType: "application/json",
    });
  }
});
