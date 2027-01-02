/**
 * Browser evidence for the Character Shaper surface.
 *
 * Drives /studio/character in headless Chromium, loads the bundled sample VRM,
 * commits slot cards, checks the viewport pixels actually change, exercises transparent PNG and
 * semantic PSD export, and records desktop + mobile screenshots.
 *
 * Reuse a running server:
 *   TOONSPECTRUM_VERIFY_ORIGIN=http://127.0.0.1:5173 pnpm exec tsx scripts/verify-studio-character-sculpt.mts
 * Otherwise it spawns `vite preview` after `pnpm build`.
 */
import { type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import { initializeCanvas, readPsd, type Layer } from "ag-psd";
import { chromium, type Browser, type Download, type Page } from "playwright";

import { compositeCharacterPsdLayers } from "./lib/character-psd-reference-compositor.mjs";
import { isCharacterPsdAssemblyWorkerUrl, requireSingleCharacterPsdAssemblyWorker } from "./lib/character-psd-worker-evidence.mjs";
import { CHARACTER_SHAPER_DIALOG as DIALOG, cameraChromeBounds, mobileChromeBounds } from "./lib/character-sculpt-camera-bounds";
import { collectStudioQaDiagnostics, installStudioQaDiagnostics } from "./lib/studio-qa-diagnostics.mjs";
import {
  findFreePort,
  spawnVitePreview,
  stopChildProcess,
  waitForServer,
} from "./lib/studio-verify-preview-harness.mjs";

const OUT_DIR =
  process.env.TOONSPECTRUM_CHARACTER_SHAPER_VERIFY_DIR
  ?? process.env.TOONSPECTRUM_VERIFY_DIR
  ?? join(process.cwd(), "docs", "screenshots", "character-shaper");
const RESULT_PATH = join(OUT_DIR, "character-shaper-evidence.json");
const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
// 개편된 데스크톱 화면은 상단 카테고리 탭(얼굴·헤어·의상·체형·포즈·소품)으로 고르고, 부위가 둘 이상인 카테고리는
// 그 아래 세부 부위 탭(의상 → 상의·하의·신발)이 따로 나온다. data-character-shaper-rail 은 모바일 가로 레일 전용이다.
const CATEGORY_RAIL = `${DIALOG} [data-character-category-rail="desktop"]`;
const SUBSLOT_TABS = `${DIALOG} [data-character-subslot-tabs]`;
const GRID = `${DIALOG} [data-character-shaper-grid] [data-character-slot-card]`;

const SWIFTSHADER_ARGS = [
  "--no-sandbox",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
];
const GPU_LANE = process.env.TOONSPECTRUM_CHARACTER_GPU_LANE
  ?? (process.platform === "darwin" ? "native" : "swiftshader");
if (GPU_LANE !== "native" && GPU_LANE !== "swiftshader") {
  throw new Error("TOONSPECTRUM_CHARACTER_GPU_LANE must be native or swiftshader");
}

/**
 * The image ships one Chromium build under PLAYWRIGHT_BROWSERS_PATH. When the installed
 * Playwright pins a newer revision than that build, launching by revision fails; point the
 * launcher at the shipped binary instead of downloading a second one.
 */
const CHROMIUM_PATH = process.env.TOONSPECTRUM_CHROMIUM_PATH ?? "/opt/pw-browsers/chromium";

function launchOptions(): Parameters<typeof chromium.launch>[0] {
  return {
    headless: true,
    args: GPU_LANE === "native" ? ["--no-sandbox"] : SWIFTSHADER_ARGS,
    executablePath: existsSync(CHROMIUM_PATH) ? CHROMIUM_PATH : chromium.executablePath(),
  };
}

interface PixelStats {
  readonly width: number;
  readonly height: number;
  readonly distinctColors: number;
  readonly dominantShare: number;
  readonly meanLuma: number;
  readonly tiles: readonly number[];
}

function invariant(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

/**
 * The WebGL canvas is created with `preserveDrawingBuffer: false`, so reading it in the page after
 * the frame has been composited yields an empty buffer. Screenshot the composited surface instead
 * and decode that PNG back inside the page, the same way `e2e/studio-3d-visual-verification.spec.ts`
 * does — this keeps image decoding out of Node.
 */
async function viewportStats(page: Page): Promise<PixelStats> {
  const shot = await page.locator(`${DIALOG} [data-character-shaper-viewport] canvas`).first().screenshot();
  return page.evaluate(async (encodedPng) => {
    const binary = atob(encodedPng);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const width = Math.min(bitmap.width, 320);
    const height = Math.min(bitmap.height, 240);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D context unavailable");
    context.drawImage(bitmap, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const histogram = new Map<number, number>();
    let lumaSum = 0;
    const tileCols = 16;
    const tileRows = 12;
    const tileSums = new Float64Array(tileCols * tileRows);
    const tileCounts = new Float64Array(tileCols * tileRows);
    for (let y = 0; y < height; y += 1) {
      const row = Math.min(tileRows - 1, Math.floor((y / height) * tileRows));
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const key = ((data[offset] >> 3) << 10) | ((data[offset + 1] >> 3) << 5) | (data[offset + 2] >> 3);
        histogram.set(key, (histogram.get(key) ?? 0) + 1);
        const luma = (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
        lumaSum += luma;
        const tile = row * tileCols + Math.min(tileCols - 1, Math.floor((x / width) * tileCols));
        tileSums[tile] += luma;
        tileCounts[tile] += 1;
      }
    }
    const total = width * height;
    return {
      width: bitmap.width,
      height: bitmap.height,
      distinctColors: histogram.size,
      dominantShare: Math.max(...histogram.values()) / total,
      meanLuma: lumaSum / total,
      tiles: Array.from(tileSums, (sum, index) => sum / Math.max(1, tileCounts[index])),
    };
  }, shot.toString("base64"));
}

/** Largest per-tile luminance change between two frames. Antialiasing noise stays under 1. */
function peakTileDelta(a: PixelStats, b: PixelStats): number {
  let peak = 0;
  for (let index = 0; index < Math.min(a.tiles.length, b.tiles.length); index += 1) {
    peak = Math.max(peak, Math.abs(a.tiles[index] - b.tiles[index]));
  }
  return peak;
}

async function accessibleNameGaps(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const root = document.querySelector(`[data-character-shaper="true"]`);
    if (!root) return ["dialog missing"];
    const gaps: string[] = [];
    root.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [role=button]").forEach((el) => {
      const labels = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
        ? Array.from(el.labels ?? [], (label) => label.textContent?.trim()).filter(Boolean).join(" ")
        : "";
      const name =
        el.getAttribute("aria-label")
        || el.getAttribute("aria-labelledby")?.split(/\s+/u).map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ")
        || labels
        || el.getAttribute("title")
        || (el as HTMLInputElement).placeholder
        || el.textContent?.trim();
      if (!name) gaps.push(`${el.tagName.toLowerCase()}${el.className ? "." + String(el.className).split(" ")[0] : ""}`);
    });
    return gaps;
  });
}

async function downloadedPngStats(page: Page, path: string) {
  return page.evaluate(async (encodedPng) => {
    const binary = atob(encodedPng);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D context unavailable");
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let transparent = 0;
    let opaque = 0;
    for (let offset = 3; offset < data.length; offset += 4) {
      if (data[offset] === 0) transparent += 1;
      else if (data[offset] > 250) opaque += 1;
    }
    const total = data.length / 4;
    const corner = (x: number, y: number) => data[(y * bitmap.width + x) * 4 + 3];
    const result = {
      width: bitmap.width, height: bitmap.height,
      transparentShare: transparent / total, opaqueShare: opaque / total,
      corners: [corner(0, 0), corner(bitmap.width - 1, 0), corner(0, bitmap.height - 1), corner(bitmap.width - 1, bitmap.height - 1)],
    };
    bitmap.close();
    return result;
  }, readFileSync(path).toString("base64"));
}

/** Compare real decoded export pixels, ignoring undefined straight RGB at alpha zero. */
async function comparePngWithPsdBeauty(page: Page, path: string, rgba: Uint8ClampedArray | Uint8Array, width: number, height: number) {
  return page.evaluate(async ({ encodedPng, encodedBeauty, width, height }) => {
    const binary = atob(encodedPng);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(width, height);
    try {
      if (bitmap.width !== width || bitmap.height !== height) throw new Error("PNG and PSD Beauty dimensions differ");
      const context = canvas.getContext("2d");
      if (!context) throw new Error("2D context unavailable");
      context.drawImage(bitmap, 0, 0);
      const pngRgba = context.getImageData(0, 0, width, height).data;
      const beautyBinary = atob(encodedBeauty);
      const beauty = Uint8Array.from(beautyBinary, (character) => character.charCodeAt(0));
      if (beauty.byteLength !== pngRgba.byteLength) throw new Error("PSD Beauty pixel storage does not cover the PNG frame");
      let alphaSum = 0;
      let maxAlpha = 0;
      let blackSum = 0;
      let whiteSum = 0;
      let maxBlack = 0;
      let maxWhite = 0;
      let blackOverFour = 0;
      let whiteOverFour = 0;
      for (let offset = 0; offset < beauty.length; offset += 4) {
        const beautyAlpha = beauty[offset + 3];
        const pngAlpha = pngRgba[offset + 3];
        const alphaDelta = Math.abs(beautyAlpha - pngAlpha);
        alphaSum += alphaDelta;
        maxAlpha = Math.max(maxAlpha, alphaDelta);
        for (let channel = 0; channel < 3; channel += 1) {
          const beautyPremultiplied = beauty[offset + channel] * beautyAlpha / 255;
          const pngPremultiplied = pngRgba[offset + channel] * pngAlpha / 255;
          const black = Math.abs(beautyPremultiplied - pngPremultiplied);
          const white = Math.abs((beautyPremultiplied + 255 - beautyAlpha) - (pngPremultiplied + 255 - pngAlpha));
          blackSum += black;
          whiteSum += white;
          maxBlack = Math.max(maxBlack, black);
          maxWhite = Math.max(maxWhite, white);
          if (black > 4) blackOverFour += 1;
          if (white > 4) whiteOverFour += 1;
        }
      }
      const pixels = width * height;
      return { width, height, pixels, meanAlpha: alphaSum / pixels, maxAlpha,
        black: { meanComposite: blackSum / (pixels * 3), maxComposite: maxBlack, overFourShare: blackOverFour / (pixels * 3) },
        white: { meanComposite: whiteSum / (pixels * 3), maxComposite: maxWhite, overFourShare: whiteOverFour / (pixels * 3) } };
    } finally {
      bitmap.close();
      canvas.width = 1;
      canvas.height = 1;
    }
  }, { encodedPng: readFileSync(path).toString("base64"),
    encodedBeauty: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength).toString("base64"), width, height });
}

/** 상단 카테고리 탭을 눌러 그 카테고리의 첫 부위 선반이 뜰 때까지 기다린다. */
async function selectCategory(page: Page, category: string, firstSlot: string): Promise<void> {
  await page.locator(`${CATEGORY_RAIL} [data-character-category="${category}"]`).click();
  await page.locator(`${DIALOG} [data-character-shaper-shelf="${firstSlot}"]`).waitFor({ timeout: 30_000 });
}

/** 세부 부위 탭(예: 의상 → 상의)을 눌러 그 부위 선반이 뜰 때까지 기다린다. */
async function selectSubslot(page: Page, slot: string): Promise<void> {
  await page.locator(`${SUBSLOT_TABS} [data-character-slot="${slot}"]`).click();
  await page.locator(`${DIALOG} [data-character-shaper-shelf="${slot}"]`).waitFor({ timeout: 30_000 });
}

/**
 * 파일 해상도·PNG/PSD 비율·구도 가이드는 도크의 '출력 설정' 시트 안에 접혀 있다(data-character-output-settings 토글,
 * aria-expanded 로 상태를 알린다). 시트는 바깥을 누르면 닫히므로 해상도를 읽거나 바꾸기 전마다 이 헬퍼로 펼친다.
 */
async function openOutputSettings(page: Page): Promise<void> {
  const trigger = page.locator(`${DIALOG} [data-character-output-settings="true"]`);
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
  await page.locator(`${DIALOG} [data-character-export-sheet]`).waitFor({ state: "visible", timeout: 30_000 });
}

async function openShaper(page: Page, origin: string): Promise<void> {
  await page.goto(`${origin}/studio/character`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.waitForSelector(DIALOG, { timeout: 300_000 });
  await page.waitForSelector(`${DIALOG} canvas`, { timeout: 120_000 });
  await page.waitForTimeout(12_000);
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  let preview: ChildProcess | null = null;
  let origin = process.env.TOONSPECTRUM_VERIFY_ORIGIN ?? "";
  if (!origin) {
    const port = await findFreePort();
    preview = spawnVitePreview({ port, runner: "pnpm-exec", logPath: join(OUT_DIR, "preview.log") });
    origin = `http://127.0.0.1:${port}`;
    await waitForServer(`${origin}/`, { timeoutMs: 60_000 });
  }
  const browser: Browser = await chromium.launch(launchOptions());
  const evidence: Record<string, unknown> = {
    status: "running",
    origin, capturedAt: new Date().toISOString(),
    browserVersion: browser.version(), browserLaunch: launchOptions(),
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", acceptDownloads: true });
    await ctx.addInitScript({ content: "globalThis.__name ??= (value) => value;" });
    await installStudioQaDiagnostics(ctx, "layout");
    await ctx.addInitScript(([q, m]) => {
      try { localStorage.setItem(q, "1"); localStorage.setItem(m, "1"); } catch { /* ignore */ }
    }, [QUICKSTART_KEY, MOBILE_HINT_KEY]);
    const page = await ctx.newPage();
    const psdWorkerUrls: string[] = [];
    evidence.psdWorkerUrls = psdWorkerUrls;
    page.on("worker", (worker) => {
      if (isCharacterPsdAssemblyWorkerUrl(worker.url())) psdWorkerUrls.push(worker.url());
    });
    const consoleErrors: string[] = [];
    evidence.consoleErrors = consoleErrors;
    page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
    await openShaper(page, origin);
    const rendererIdentity = await page.locator(`${DIALOG} canvas`).first().evaluate((canvas) => {
      const gl = (canvas as HTMLCanvasElement).getContext("webgl2");
      if (!gl) return { backend: "unknown" };
      const extension = gl.getExtension("WEBGL_debug_renderer_info");
      return { backend: "webgl2", renderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
    });
    evidence.renderer = { ...rendererIdentity, lane: GPU_LANE };
    const rendererName = String(rendererIdentity.renderer);
    const laneMatches = GPU_LANE === "swiftshader" ? /swiftshader/iu.test(rendererName)
      : /apple|nvidia|amd|intel/iu.test(rendererName) && !/swiftshader|llvmpipe|software/iu.test(rendererName);
    invariant(rendererIdentity.backend === "webgl2" && laneMatches,
      `character fixture requires the declared ${GPU_LANE} WebGL2 lane: ${JSON.stringify(rendererIdentity)}`);
    const desktopCameraBounds = await cameraChromeBounds(page, "desktop");
    evidence.desktopCameraBounds = desktopCameraBounds;
    invariant(desktopCameraBounds.violations.length === 0,
      `데스크톱 카메라 도구: ${desktopCameraBounds.violations.join("; ")}`);
    await page.screenshot({ path: join(OUT_DIR, "character-desktop.png") });

    const before = await viewportStats(page);
    invariant(
      before.distinctColors > 24 && before.dominantShare < 0.98,
      `viewport looks empty before edits (colors ${before.distinctColors}, dominant ${before.dominantShare.toFixed(3)})`,
    );
    evidence.beforeStats = { ...before, tiles: undefined };

    // 카테고리 탭 → 헤어 → first available card
    await selectCategory(page, "hair", "hair");
    await page.screenshot({ path: join(OUT_DIR, "character-desktop-hair.png") });
    const hairCard = page.locator(`${GRID}:not([aria-disabled="true"])`).nth(1);
    await hairCard.click();
    await page.waitForTimeout(2_500);
    const afterHair = await viewportStats(page);
    evidence.hairPeakTileDelta = peakTileDelta(before, afterHair);

    await selectCategory(page, "outfit", "top");
    await selectSubslot(page, "top");
    const topCard = page.locator(`${GRID}[data-character-slot-card="top:tshirt"]`);
    invariant(await topCard.count() === 0, "unreviewed procedural garments must not be offered by default");
    // 데스크톱 선반은 compact 배치라 검색 옆 '필터' 를 펼쳐야 '실험 의상 표시' 가 보인다(점진 공개).
    const filterToggle = page.locator(`${DIALOG} [data-character-shaper-shelf="top"]`).getByRole("button", { name: /^필터/u });
    if ((await filterToggle.getAttribute("aria-expanded")) !== "true") await filterToggle.click();
    await page.getByRole("button", { name: "실험 의상 표시", exact: true }).click();
    await topCard.click();
    evidence.experimentalGarmentOptIn = true;
    await page.waitForTimeout(4_000);
    await page.screenshot({ path: join(OUT_DIR, "character-desktop-top.png") });
    const afterTop = await viewportStats(page);
    evidence.topPeakTileDelta = peakTileDelta(afterHair, afterTop);
    const peak = Math.max(peakTileDelta(before, afterHair), peakTileDelta(afterHair, afterTop));
    invariant(peak > 2, `committing hair and top did not change the rendered frame (peak tile delta ${peak.toFixed(2)})`);

    // Preserve a real experimental garment artifact above, then explicitly restore the native
    // outfit/hair for publication output. Opt-in geometry is not a curated asset-quality receipt.
    await page.locator(`${GRID}[data-character-slot-card="top:original"]`).click();
    await selectCategory(page, "hair", "hair");
    await page.locator(`${GRID}[data-character-slot-card="hair:original"]`).click();
    await page.waitForTimeout(2_000);
    evidence.publicationAppearance = "native-model-outfit-and-hair";

    await selectCategory(page, "pose", "pose");
    await page.screenshot({ path: join(OUT_DIR, "character-desktop-pose.png") });

    // 접힌 음영 도구도 직접 열어 재질과 실제 화면 변화를 함께 확인한다.
    await selectCategory(page, "face", "face-shape");
    const dialog = page.locator(DIALOG);
    const precise = dialog.getByRole("tab", { name: "정밀 조절", exact: true });
    if (await precise.getAttribute("aria-selected") !== "true") await precise.click();
    const materials = dialog.getByTestId("shaper-inspector-material-section");
    if (!await materials.isVisible()) await dialog.getByText("웹툰 음영 · 외곽선 스타일", { exact: true }).click();
    const boundary = materials.getByRole("slider", { name: "그림자 경계 위치", exact: true });
    await boundary.scrollIntoViewIfNeeded();
    const savedBoundary = await boundary.inputValue();
    const beforeShade = await viewportStats(page);
    const target = savedBoundary === "0.88" ? "0.12" : "0.88";
    await boundary.fill(target);
    invariant(await boundary.inputValue() === target, "그림자 경계 위치가 바뀌지 않았습니다.");
    let difference = 0;
    for (let attempt = 0; attempt < 12 && difference <= 0.25; attempt++) {
      await page.waitForTimeout(250);
      difference = peakTileDelta(beforeShade, await viewportStats(page));
    }
    evidence.matcapSliderPeakTileDelta = difference;
    invariant(difference > 0.25, `그림자 경계 이동이 화면에 반영되지 않았습니다 (차이 ${difference.toFixed(3)})`);
    await materials.getByRole("button", { name: "음영과 선 초기화", exact: true }).click();
    invariant(await boundary.inputValue() === "0.5", "초기화 후 그림자 경계 위치가 기본값과 다릅니다.");

    const nameGaps = await accessibleNameGaps(page);
    evidence.accessibleNameGaps = nameGaps;
    invariant(nameGaps.length === 0, `character controls have no accessible name: ${nameGaps.join(", ")}`);

    // 투명 배경 PNG — 배경이 정말 비어 있는지는 알파로만 확인할 수 있다. "투명"이라 적어 놓고
    // 캔버스 색을 함께 구워 내보내는 것이 이 기능의 대표적인 실패 방식이다.
    const transparentSwitch = page.getByRole("switch", { name: /투명 배경/ }).first();
    if ((await transparentSwitch.getAttribute("aria-checked")) !== "true") {
      await transparentSwitch.click();
      await page.waitForTimeout(500);
    }
    const pngButton = page.getByRole("button", { name: "PNG 저장" }).first();
    const resolution = page.getByRole("combobox", { name: "파일 내보내기 해상도" });
    await openOutputSettings(page);
    invariant(await resolution.inputValue() === "2048", "character export must default to a 2048 px long edge");
    const pngDownloadPromise = page.waitForEvent("download", { timeout: 120_000 });
    await pngButton.click();
    const pngDownload: Download = await Promise.race([
      pngDownloadPromise,
      page.getByRole("status").filter({ hasText: "PNG를 저장하지 못했어요." }).waitFor({ state: "visible", timeout: 120_000 })
        .then(async () => { throw new Error(`PNG export failed: ${await page.locator(DIALOG).innerText()}`); }),
    ]);
    const pngPath = join(OUT_DIR, "character-export.png");
    await pngDownload.saveAs(pngPath);
    const pngAlpha = await downloadedPngStats(page, pngPath);
    evidence.transparentPng = pngAlpha;
    invariant(Math.max(pngAlpha.width, pngAlpha.height) === 2048, `PNG resolution regressed: ${pngAlpha.width}×${pngAlpha.height}`);
    invariant(
      pngAlpha.corners.every((alpha) => alpha === 0),
      `transparent PNG has an opaque corner: ${pngAlpha.corners.join(", ")}`,
    );
    invariant(
      pngAlpha.transparentShare > 0.1 && pngAlpha.opaqueShare > 0.01,
      `transparent PNG holds no character over a transparent ground `
        + `(transparent ${pngAlpha.transparentShare.toFixed(3)}, opaque ${pngAlpha.opaqueShare.toFixed(3)})`,
    );

    // Cancel through the real DOM handler after rendering has started and before the final tile.
    // A MutationObserver catches the actual progress paint without adding artificial GPU delays.
    await openOutputSettings(page);
    await resolution.selectOption("4096");
    const cancelledDownloads: string[] = [];
    const onCancelledDownload = (download: Download) => cancelledDownloads.push(download.suggestedFilename());
    page.on("download", onCancelledDownload);
    await page.evaluate(() => {
      const report = { progress: null as number | null, requested: false, expired: false };
      Object.assign(window, { __characterCaptureCancellation: report });
      const observer = new MutationObserver(() => {
        const status = [...document.querySelectorAll('[data-character-shaper="true"] [role="status"]')]
          .map((element) => element.textContent ?? "").join(" ");
        const match = /PNG 이미지 만드는 중 · (\d+)%/u.exec(status);
        const percentage = match ? Number(match[1]) : 0;
        if (percentage <= 0 || percentage >= 100) return;
        const cancel = [...document.querySelectorAll<HTMLButtonElement>('[data-character-shaper="true"] button')]
          .find((button) => button.textContent?.includes("취소") && !button.disabled);
        if (!cancel) return;
        report.progress = percentage;
        report.requested = true;
        observer.disconnect();
        clearTimeout(timeout);
        cancel.click();
      });
      const timeout = setTimeout(() => { observer.disconnect(); report.expired = true; }, 30_000);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await pngButton.click();
    try {
      await page.getByRole("status").filter({ hasText: "내보내기를 취소했어요." }).waitFor({ timeout: 35_000 });
      const cancellation = await page.evaluate(() => (window as unknown as {
        __characterCaptureCancellation: { progress: number | null; requested: boolean; expired: boolean };
      }).__characterCaptureCancellation);
      invariant(cancellation.requested && !cancellation.expired && cancellation.progress !== null
        && cancellation.progress > 0 && cancellation.progress < 100, "4K rendering did not expose a cancellable progress paint");
      invariant(cancelledDownloads.length === 0, "A cancelled raster capture downloaded a file");
      invariant(await pngButton.isEnabled(), "Raster cancellation did not release the editor capture lock");
      evidence.pngRenderingCancellation = { ...cancellation, downloads: cancelledDownloads.length, lockReleased: true };
    } finally {
      page.off("download", onCancelledDownload);
    }

    // A complete retry must still produce actual decoded 4096px pixels at the same aspect.
    const png4kDownloadPromise = page.waitForEvent("download", { timeout: 120_000 });
    await pngButton.click();
    const png4kDownload = await Promise.race([
      png4kDownloadPromise,
      page.getByRole("status").filter({ hasText: "PNG를 저장하지 못했어요." }).waitFor({ state: "visible", timeout: 120_000 })
        .then(async () => { throw new Error(`4K PNG export failed: ${await page.locator(DIALOG).innerText()}`); }),
    ]);
    const png4kPath = join(OUT_DIR, "character-export-4096.png");
    await png4kDownload.saveAs(png4kPath);
    const png4k = await downloadedPngStats(page, png4kPath);
    evidence.transparentPng4k = png4k;
    invariant(Math.max(png4k.width, png4k.height) === 4096, `4K PNG resolution regressed: ${png4k.width}×${png4k.height}`);
    invariant(Math.abs(png4k.width * pngAlpha.height - png4k.height * pngAlpha.width) <= 4096,
      "4K export changed the 2048px composition aspect beyond integer-pixel rounding");
    invariant(png4k.corners.every((alpha) => alpha === 0) && png4k.transparentShare > 0.1 && png4k.opaqueShare > 0.01,
      "4K PNG must contain the character over transparent ground");
    invariant(await pngButton.isEnabled(), "4K export did not release the editor capture lock");

    // PSD export uses the same 2048px request as the first PNG for direct composition comparison.
    await openOutputSettings(page);
    await resolution.selectOption("2048");
    const psdButton = page.getByRole("button", { name: /PSD/ }).first();
    const downloadPromise = page.waitForEvent("download", { timeout: 120_000 });
    await psdButton.click();
    const psdFailure = page.getByRole("status").filter({ hasText: "PSD를 내보내지 못했어요." });
    const download: Download = await Promise.race([
      downloadPromise,
      psdFailure.waitFor({ state: "visible", timeout: 120_000 }).then(async () => {
        const detail = await psdFailure.textContent();
        evidence.psdFailure = detail;
        throw new Error(`PSD export failed: ${detail}`);
      }),
    ]);
    const psdPath = join(OUT_DIR, "character-export.psd");
    await download.saveAs(psdPath);
    initializeCanvas(() => { throw new Error("PSD evidence must decode into raw pixels"); }, (width, height) => ({
      width, height, colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4),
    }));
    const psd = readPsd(readFileSync(psdPath), { useImageData: true, skipThumbnail: true });
    invariant(Boolean(psd.imageData), "PSD has no merged image for file previews");
    const composite = psd.imageData!;
    let visibleCompositePixels = 0;
    let transparentCompositePixels = 0;
    let coloredCompositePixels = 0;
    for (let offset = 0; offset < composite.data.length; offset += 4) {
      if (composite.data[offset + 3] === 0) transparentCompositePixels += 1;
      else {
        visibleCompositePixels += 1;
        if (Math.max(composite.data[offset], composite.data[offset + 1], composite.data[offset + 2]) > 20) coloredCompositePixels += 1;
      }
    }
    const compositePixelCount = psd.width * psd.height;
    evidence.psdComposite = { visiblePixels: visibleCompositePixels, transparentPixels: transparentCompositePixels,
      coloredPixels: coloredCompositePixels, pixelCount: compositePixelCount };
    invariant(visibleCompositePixels > compositePixelCount * 0.01 && transparentCompositePixels > compositePixelCount * 0.1
      && coloredCompositePixels > visibleCompositePixels * 0.1, "PSD merged preview is blank, black, or lost the transparent ground");
    const layerNames: string[] = [];
    const rasterLayers: { name: string; visiblePixels: number }[] = [];
    const beautyLayers: Layer[] = [];
    const walk = (children: typeof psd.children) => children?.forEach((c) => {
      layerNames.push(c.name ?? "?");
      if (c.name === "미리보기 (Beauty)") beautyLayers.push(c);
      if (c.imageData) {
        let visiblePixels = 0;
        for (let index = 3; index < c.imageData.data.length; index += 4) {
          if (c.imageData.data[index] > 0) visiblePixels += 1;
        }
        rasterLayers.push({ name: c.name ?? "?", visiblePixels });
      }
      walk(c.children);
    });
    walk(psd.children);
    evidence.psdLayers = layerNames;
    evidence.psdDimensions = { width: psd.width, height: psd.height };
    evidence.psdRasterLayers = rasterLayers;
    evidence.psdWorkerUrls = psdWorkerUrls;
    invariant(psd.width === pngAlpha.width && psd.height === pngAlpha.height, "PSD and PNG must preserve the same dimensions at 2048 px");
    invariant(beautyLayers.length === 1 && beautyLayers[0]!.hidden === true, "PSD must contain one hidden Beauty reference layer");
    const beautyLayer = beautyLayers[0]!;
    const beauty = beautyLayer.imageData;
    if (!beauty || !(beauty.data instanceof Uint8ClampedArray || beauty.data instanceof Uint8Array)) {
      throw new Error("PSD Beauty layer has no decoded RGBA8 pixels");
    }
    invariant(beauty.width === psd.width && beauty.height === psd.height
      && beautyLayer.left === 0 && beautyLayer.top === 0, "PSD Beauty layer changed its frame dimensions or offset");
    const composition = await comparePngWithPsdBeauty(page, pngPath, beauty.data, psd.width, psd.height);
    evidence.psdPngComposition = composition;
    invariant(composition.meanAlpha <= 0.1 && [composition.black, composition.white].every((background) =>
      background.meanComposite <= 0.25 && background.overFourShare <= 0.001),
    `PSD Beauty and 2048 PNG composition differ: ${JSON.stringify(composition)}`);
    // Recompose the downloaded, editable stack independently. The helper ignores merged Beauty.
    const recomposed = compositeCharacterPsdLayers(psd);
    const stackComposition = await comparePngWithPsdBeauty(page, pngPath, recomposed, psd.width, psd.height);
    evidence.psdEditableStackComposition = stackComposition;
    invariant(stackComposition.meanAlpha <= 0.1 && [stackComposition.black, stackComposition.white].every((background) =>
      background.meanComposite <= 0.5 && background.overFourShare <= 0.001),
    `PSD editable layers do not recompose to the PNG: ${JSON.stringify(stackComposition)}`);
    invariant(layerNames.length >= 8, `PSD has too few layers: ${layerNames.join(", ")}`);
    invariant(rasterLayers.length >= 5 && rasterLayers.every((layer) => layer.visiblePixels > 0), "PSD contains missing or empty raster layers");
    evidence.psdSurfacePaintPresent = layerNames.some((name) => /드로잉|surface-paint/iu.test(name));
    requireSingleCharacterPsdAssemblyWorker(psdWorkerUrls);
    invariant(await pngButton.isEnabled(), "export did not release the editor capture lock");

    // Esc 순서 — 서랍이 열려 있으면 Esc는 서랍만 닫는다. 첫 Esc에 작업 전체가 닫히면
    // 참고 이미지를 보다가 실수로 편집 화면을 잃는다.
    const drawerOpener = page.getByRole("button", { name: "참고 이미지 AI 추천" }).first();
    await drawerOpener.click();
    await page.waitForSelector('[data-character-shaper-drawer]', { timeout: 30_000 });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    const escOrder = {
      drawerClosed: (await page.locator('[data-character-shaper-drawer]').count()) === 0,
      dialogStillOpen: (await page.locator(DIALOG).count()) > 0,
    };
    evidence.escOrder = escOrder;
    invariant(escOrder.drawerClosed, "Esc did not close the reference drawer");
    invariant(escOrder.dialogStillOpen, "Esc closed the whole workspace while the drawer was open");

    await page.setViewportSize({ width: 1024, height: 900 });
    const tabletCameraBounds = await cameraChromeBounds(page, "tablet");
    evidence.tabletCameraBounds = tabletCameraBounds;
    invariant(tabletCameraBounds.violations.length === 0,
      `태블릿 카메라 도구: ${tabletCameraBounds.violations.join("; ")}`);
    await page.screenshot({ path: join(OUT_DIR, "character-tablet.png") });
    await page.setViewportSize({ width: 1440, height: 900 });
    const restoredDesktopCameraBounds = await cameraChromeBounds(page, "desktop");
    evidence.restoredDesktopCameraBounds = restoredDesktopCameraBounds;
    invariant(restoredDesktopCameraBounds.violations.length === 0,
      `데스크톱 복원 후 카메라 도구: ${restoredDesktopCameraBounds.violations.join("; ")}`);

    // Mobile
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ko-KR", isMobile: true, hasTouch: true });
    await mctx.addInitScript({ content: "globalThis.__name ??= (value) => value;" });
    await mctx.addInitScript(([q, m]) => {
      try { localStorage.setItem(q, "1"); localStorage.setItem(m, "1"); } catch { /* ignore */ }
    }, [QUICKSTART_KEY, MOBILE_HINT_KEY]);
    const mpage = await mctx.newPage();
    mpage.on("pageerror", (error) => consoleErrors.push(`mobile pageerror: ${error.message}`));
    await openShaper(mpage, origin);
    await mpage.screenshot({ path: join(OUT_DIR, "character-mobile.png") });
    const overflow = await mpage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    invariant(!overflow, "mobile layout overflows horizontally");
    const mobileBounds: Awaited<ReturnType<typeof mobileChromeBounds>>[] = [];
    evidence.mobileControlBounds = mobileBounds;
    const checkMobileBounds = async (exportOpen: boolean, cameraExtrasOpen = false) => {
      const result = await mobileChromeBounds(mpage, exportOpen, cameraExtrasOpen);
      mobileBounds.push(result);
      invariant(result.violations.length === 0, `${result.width}px mobile controls: ${result.violations.join("; ")}`);
    };
    const checkMobileCameraSettings = async () => {
      const expand = mpage.getByRole("button", { name: "세부 카메라 설정 펼치기" });
      await expand.scrollIntoViewIfNeeded();
      await checkMobileBounds(false);
      await expand.tap();
      await checkMobileBounds(false, true);
      await mpage.getByRole("button", { name: "세부 카메라 설정 접기" }).tap();
      await checkMobileBounds(false);
    };
    await checkMobileCameraSettings();
    await mpage.getByRole("button", { name: "내보내기 더 보기" }).click();
    await mpage.getByRole("combobox", { name: "파일 내보내기 해상도" }).selectOption("1024");
    await mpage.screenshot({ path: join(OUT_DIR, "character-mobile-export.png") });
    await checkMobileBounds(true);
    await mpage.setViewportSize({ width: 320, height: 740 });
    await mpage.waitForTimeout(300);
    await mpage.screenshot({ path: join(OUT_DIR, "character-mobile-320.png") });
    invariant(await mpage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "320px mobile export layout overflows horizontally");
    await checkMobileBounds(true);
    await mpage.getByRole("button", { name: "내보내기 더 보기" }).click();
    await checkMobileCameraSettings();
    await mpage.screenshot({ path: join(OUT_DIR, "character-mobile-320-controls.png") });
    evidence.mobileWidths = [390, 320];

    // 짧은 화면에서 처음 열리는 패널이 실제 캐릭터에 남기는 공간을 잰다.
    await mpage.setViewportSize({ width: 320, height: 568 });
    await openShaper(mpage, origin);
    const smallPhone = mpage.locator(DIALOG);
    const stage = smallPhone.locator('[data-character-shaper-stage="true"]');
    await stage.locator("canvas").first().waitFor({ state: "visible" });
    const minimumViewport = await stage.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth,
        stageWidth: bounds.width, stageHeight: bounds.height };
    });
    evidence.minimumMobileViewport = minimumViewport;
    invariant(minimumViewport.width === 320 && minimumViewport.height === 568 && minimumViewport.documentWidth <= minimumViewport.width + 1,
      `작은 휴대폰 화면이 320×568을 벗어났습니다. ${JSON.stringify(minimumViewport)}`);
    invariant(minimumViewport.stageWidth >= 160 && minimumViewport.stageHeight >= 180,
      `작은 휴대폰의 캐릭터 표시 영역이 160×180px보다 작습니다. ${JSON.stringify(minimumViewport)}`);
    for (const name of ["닫기", "캔버스에 추가", "내보내기 더 보기"]) {
      const button = smallPhone.getByRole("button", { name, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      const bounds = await button.boundingBox();
      invariant(bounds !== null && bounds.width >= 43.5 && bounds.height >= 43.5, `${name}의 터치 영역이 44px보다 작습니다.`);
      await button.tap({ trial: true });
    }
    invariant(consoleErrors.length === 0, `character workflow page errors: ${consoleErrors.join("; ")}`);
    evidence.consoleErrors = consoleErrors;
    evidence.status = "passed";
    writeFileSync(RESULT_PATH, JSON.stringify(evidence, null, 2));
    console.log(`character shaper evidence → ${RESULT_PATH}`);
  } finally {
    if (evidence.status !== "passed") evidence.status = "failed";
    const diagnostics = await Promise.all(browser.contexts().map(collectStudioQaDiagnostics));
    if (diagnostics.some((entry) => entry !== undefined)) evidence.layoutDiagnostics = diagnostics;
    writeFileSync(RESULT_PATH, JSON.stringify(evidence, null, 2));
    for (const context of browser.contexts()) {
      await context.pages()[0]?.screenshot({ path: join(OUT_DIR, `character-final-${context.pages()[0]?.viewportSize()?.width}.png`) }).catch(() => undefined);
    }
    await browser.close();
    if (preview) await stopChildProcess(preview);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
