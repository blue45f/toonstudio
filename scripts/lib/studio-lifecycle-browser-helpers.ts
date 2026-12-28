import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { isStaticPreviewReadinessResponse, isStaticPreviewReadinessUnavailable } from "./studio-preview-readiness";
import { openStudioExportPanel, revealStudioExportScale, visibleStudioControl } from "./studio-shell-interactions";
import { enabledStudioHistoryControl } from "./studio-verify-history-controls.mjs";
import { isStudioStaticPreviewReadinessUnavailable } from "./studio-verify-preview-errors.mjs";

import type { PixelDiffEvidence, PngIntegrity } from "../studio-lifecycle-verifier-policy";
import type { StudioRecoveryReceipt } from "./studio-verify-recovery";
import type { Download, Locator, Page } from "playwright";

export const AUTOSAVE_PREFIX = "toonstudio-studio-autosave";
export const CLEAN_SESSION_KEY = "toonstudio-lifecycle-verifier-cleaned";
export const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
export const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
const OPTIONAL_STATIC_PREVIEW_API_PATHS = [
  "/api/auth/session",
  "/api/kmas/merge-on-access",
  "/api/studio-ai/status",
  "/api/analytics/traffic/",
] as const;

export interface BrowserErrorCollector {
  messages: string[];
  failedResponses: string[];
  optionalReadinessFailures: string[];
}

export interface AutosaveEvidence extends StudioRecoveryReceipt {
  authority: "durable-reload-recovery";
  browserCompatibilityKeysBeforeReload: number;
  browserCompatibilityKeysAtRecovery: number;
}

export interface DecodedPngStats {
  width: number;
  height: number;
  backgroundDifferentPixels: number;
  nonTransparentPixels: number;
}

export interface PixelCrop {
  leftRatio: number;
  topRatio: number;
  rightRatio: number;
  bottomRatio: number;
}

export interface LifecycleResult {
  ok: true;
  origin: string;
  externalPreview: boolean;
  autosave: AutosaveEvidence;
  timings: {
    pointerGestureMs: number;
    historyReadyAfterPointerUpMs: number;
    autosaveSettleBeforeReloadMs: number;
    recoveryReadyAfterReloadMs: number;
  };
  presentation: { initialPreviewToCommitted: PixelDiffEvidence };
  visual: {
    blankToCommitted: PixelDiffEvidence;
    blankToUndone: PixelDiffEvidence;
    committedToRedone: PixelDiffEvidence;
    redoneToReloaded: PixelDiffEvidence;
    beforeToAfterReloadExport: PixelDiffEvidence;
  };
  export: {
    beforeReload: PngIntegrity & DecodedPngStats & { sha256: string; bytes: number; path: string };
    afterReload: PngIntegrity & DecodedPngStats & { sha256: string; bytes: number; path: string };
    expectedWidth: number;
    expectedHeight: number;
  };
  artifacts: {
    directory: string;
    initialPreview: string;
    baseline: string;
    committed: string;
    undone: string;
    redone: string;
    reloaded: string;
    surfaceDiagnostics: string[];
    report: string;
  };
  browserErrors: BrowserErrorCollector;
  limitations: string[];
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isExpectedStaticPreviewError(message: string, studioUrl: string): boolean {
  if (isStudioStaticPreviewReadinessUnavailable(message, studioUrl)) {
    console.log(`[static-preview] backend unavailable (not an API readiness pass): ${message}`);
    return true;
  }
  let preview: URL;
  try {
    preview = new URL(studioUrl);
  } catch {
    return false;
  }
  if (
    preview.protocol !== "http:"
    || preview.hostname !== "127.0.0.1"
    || preview.port.length === 0
  ) {
    return false;
  }
  if (
    OPTIONAL_STATIC_PREVIEW_API_PATHS.some(
      (path) => message.includes(`${preview.origin}${path}`),
    )
  ) {
    return true;
  }
  const base = `ws://127.0.0.1:${preview.port}/socket.io/?EIO=4&transport=websocket`;
  const expectedMessages = [
    `WebSocket connection to '${base}' failed: Connection closed before receiving a handshake response`,
    `WebSocket connection to '${base}' failed: Error during WebSocket handshake: Unexpected response code: 400`,
  ];
  if (expectedMessages.includes(message)) return true;
  const sourcePrefix = expectedMessages
    .map((entry) => `${entry} @ `)
    .find((entry) => message.startsWith(entry));
  if (!sourcePrefix) return false;
  try {
    const source = new URL(message.slice(sourcePrefix.length));
    return source.origin === preview.origin
      && /^\/assets\/[A-Za-z0-9._-]+\.js$/u.test(source.pathname)
      && source.search === ""
      && source.hash === "";
  } catch {
    return false;
  }
}

export function collectBrowserErrors(
  page: Page,
  studioUrl: string,
  options: { verifyOfflineDrawing: boolean; log: (message: string) => void },
  collector: BrowserErrorCollector = { messages: [], failedResponses: [], optionalReadinessFailures: [] },
): BrowserErrorCollector {
  page.on("console", (entry) => {
    if (entry.type() !== "error") return;
    const location = entry.location().url;
    // These resources are intentionally outside offline preparation. Preserve
    // their evidence separately; never ignore failed editor modules or page errors.
    if (options.verifyOfflineDrawing && entry.text().includes("net::ERR_INTERNET_DISCONNECTED")) {
      const origin = new URL(studioUrl).origin;
      const optionalUrls = [
        `${origin}/bootstrap-compat.js`, `${origin}/bootstrap-theme.js`,
        "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap",
        "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css",
      ];
      if (optionalUrls.includes(location)) {
        options.log(`EXPECTED OFFLINE OPTIONAL RESOURCE: ${location}`);
        return;
      }
    }
    const message = location ? `${entry.text()} @ ${location}` : entry.text();
    if (isStaticPreviewReadinessUnavailable(message, studioUrl)) {
      collector.optionalReadinessFailures.push(message);
      options.log(`STATIC PREVIEW API UNAVAILABLE (not a live API pass): ${message}`);
    } else if (!isExpectedStaticPreviewError(message, studioUrl)) collector.messages.push(message);
  });
  page.on("pageerror", (error) => collector.messages.push(String(error)));
  page.on("response", (response) => {
    if (response.status() < 500) return;
    const message = `${response.status()} ${response.url()}`;
    if (isStaticPreviewReadinessResponse(response.status(), response.url(), studioUrl)) {
      collector.optionalReadinessFailures.push(message);
    } else if (!isExpectedStaticPreviewError(message, studioUrl)) {
      collector.failedResponses.push(message);
    }
  });
  return collector;
}

export async function installCleanStudioState(page: Page): Promise<void> {
  await page.addInitScript(
    ({ autosavePrefix, cleanSessionKey, mobileHintKey, quickstartKey }) => {
      try {
        window.localStorage.setItem(quickstartKey, "1");
        window.localStorage.setItem(mobileHintKey, "1");
        // Init scripts run before reload as well. Clear stale records exactly once so the gate can
        // exercise the real autosave recovery path on its second Studio boot.
        if (window.sessionStorage.getItem(cleanSessionKey) !== "1") {
          for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
            const key = window.localStorage.key(index);
            if (key?.startsWith(autosavePrefix)) window.localStorage.removeItem(key);
          }
          window.sessionStorage.setItem(cleanSessionKey, "1");
        }
      } catch {
        // Visible persistence assertions below remain strict if storage is unavailable.
      }
    },
    {
      autosavePrefix: AUTOSAVE_PREFIX,
      cleanSessionKey: CLEAN_SESSION_KEY,
      mobileHintKey: MOBILE_HINT_KEY,
      quickstartKey: QUICKSTART_KEY,
    },
  );
}

export async function dismissQuickStart(page: Page): Promise<void> {
  const quickstart = page.locator('[data-studio-creative-starter="true"]');
  // The lazy coach can mount after the editor shell; isVisible() does not wait for hydration.
  if (await quickstart.waitFor({ state: "visible", timeout: 2_000 }).then(() => true, () => false)) {
    await quickstart.locator('[data-studio-quickstart-dismiss="true"]').click();
  }
  // A fresh /studio/canvas page also exposes the shipped scene-start welcome. It owns the same
  // canvas hit area, so lifecycle input must explicitly close it through its real control before
  // testing pointer routing. Do not force-click the canvas or hide the welcome with CSS.
  const cinematicWelcome = page.locator('[data-studio-cinematic-canvas-welcome="true"]');
  if (await cinematicWelcome.waitFor({ state: "visible", timeout: 2_000 }).then(() => true, () => false)) {
    await cinematicWelcome.getByRole("button", { name: "시작 안내 닫기", exact: true }).click();
    await cinematicWelcome.waitFor({ state: "detached", timeout: 3_000 });
  }
}

export async function prepareStudio(page: Page, studioUrl: string): Promise<void> {
  page.setDefaultTimeout(8_000);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
  await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 12_000 });
  await dismissQuickStart(page);
  const shell = await page.evaluate(() => ({
    textLength: document.body.innerText.trim().length,
    hasErrorOverlay: Boolean(
      document.querySelector("vite-error-overlay, .vite-error-overlay, #webpack-dev-server-client-overlay"),
    ),
  }));
  invariant(shell.textLength > 0, "Studio rendered a blank document");
  invariant(!shell.hasErrorOverlay, "Vite error overlay is visible");
}

export async function activatePen(page: Page): Promise<void> {
  await page.keyboard.press("b");
  const drawOptions = page.locator('[data-studio-draw-options="true"]');
  await drawOptions.waitFor({ state: "visible", timeout: 8_000 });
  await page.waitForFunction(() =>
    document.querySelector('[data-studio-draw-options="true"]')
      ?.getAttribute("data-studio-active-draw-mode") === "pen"
  );
  await drawOptions.locator('[data-studio-brush-active-pill="true"]').waitFor({ state: "visible" });
}

export async function enabledHistoryButton(
  page: Page,
  ariaLabel: "실행취소" | "다시실행",
): Promise<Locator> {
  return enabledStudioHistoryControl(page, ariaLabel === "실행취소" ? "undo" : "redo");
}

export async function decodedPngStats(page: Page, bytes: Buffer): Promise<DecodedPngStats> {
  return page.evaluate(async (base64) => {
    const response = await fetch(`data:image/png;base64,${base64}`);
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("could not create PNG statistics context");
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const background = [data[0]!, data[1]!, data[2]!, data[3]!] as const;
    let backgroundDifferentPixels = 0;
    let nonTransparentPixels = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3]! > 0) nonTransparentPixels += 1;
      const delta = Math.max(
        Math.abs(data[offset]! - background[0]),
        Math.abs(data[offset + 1]! - background[1]),
        Math.abs(data[offset + 2]! - background[2]),
        Math.abs(data[offset + 3]! - background[3]),
      );
      if (delta > 4) backgroundDifferentPixels += 1;
    }
    return {
      width: canvas.width,
      height: canvas.height,
      backgroundDifferentPixels,
      nonTransparentPixels,
    };
  }, bytes.toString("base64"));
}

// artwork 캡처와 별도로 전체 stage의 canvas 원본·DOM 기하를 보존한다.
// 주입된 Skia canvas도 포함되므로 이 진단은 GPU readback을 수행할 수 있다.
export async function recordStageSurfaces(
  stage: Locator,
  label: string,
  scratchDir: string,
  log: (message: string) => void,
): Promise<string> {
  const path = join(scratchDir, `studio-lifecycle-${label}-surfaces.json`);
  try {
    const observed = await stage.evaluate((root) => {
      const stageRect = root.getBoundingClientRect();
      // Method syntax keeps tsx's serialized callback independent of its module-level __name helper.
      const geometry = { describe(element: Element) {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const left = Math.max(0, stageRect.left, rect.left);
        const top = Math.max(0, stageRect.top, rect.top);
        const right = Math.min(innerWidth, stageRect.right, rect.right);
        const bottom = Math.min(innerHeight, stageRect.bottom, rect.bottom);
        return {
          tag: element.tagName, id: element.id, role: element.getAttribute("role"),
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          stageIntersection: right > left && bottom > top
            ? { x: left, y: top, width: right - left, height: bottom - top } : null,
          display: style.display, visibility: style.visibility, opacity: style.opacity,
          position: style.position, zIndex: style.zIndex, background: style.backgroundColor,
          transform: style.transform, overflow: [style.overflowX, style.overflowY],
          attributes: Object.fromEntries([...element.attributes]
            .filter(attribute => attribute.name.startsWith("data-studio-") || attribute.name === "aria-hidden")
            .map(attribute => [attribute.name, attribute.value])),
        };
      } };
      const selectors = ["[data-studio-tool-hint]", "[data-studio-creative-starter]",
        "[data-studio-canvas-transient]", "[data-studio-canvas-status-rail]",
        "[role=tooltip]", "[role=status]", "[role=alert]"].join(",");
      const overlayElements = new Set(document.querySelectorAll(selectors));
      for (const element of document.querySelectorAll("body *")) {
        if (root.contains(element) || !element.getAttributeNames().some(name => name.startsWith("data-studio-"))) continue;
        const style = getComputedStyle(element);
        if (!["fixed", "absolute"].includes(style.position) || style.display === "none"
          || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
        if (geometry.describe(element).stageIntersection) overlayElements.add(element);
      }
      const overlays = [...overlayElements].slice(0, 100).map(element => ({
        ...geometry.describe(element), insideStage: root.contains(element),
        text: (element.textContent ?? "").trim().slice(0, 300),
      }));
      const ancestors = [];
      for (let element: Element | null = root; element; element = element.parentElement) {
        ancestors.push(geometry.describe(element));
      }
      const canvases = [...root.querySelectorAll<HTMLCanvasElement>(":scope > canvas")].map((canvas, index) => {
        // These are existing Konva 2D surfaces. Never request a context or read back a GPU sibling.
        let png: string | null = null;
        let error: string | null = null;
        try { png = canvas.toDataURL("image/png"); }
        catch (cause) { error = String(cause); }
        return { index, width: canvas.width, height: canvas.height, ...geometry.describe(canvas), png, error };
      });
      return {
        observedAt: performance.now(), documentReady: document.readyState, fonts: document.fonts.status,
        viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, scrollX, scrollY },
        stage: geometry.describe(root), ancestors, overlays, overlayCount: overlayElements.size, canvases,
      };
    });
    const canvases = observed.canvases.map(({ png, ...canvas }) => {
      const prefix = "data:image/png;base64,";
      const pngPath = png?.startsWith(prefix)
        ? join(scratchDir, `studio-lifecycle-${label}-konva-${canvas.index}.png`) : null;
      if (pngPath && png) writeFileSync(pngPath, Buffer.from(png.slice(prefix.length), "base64"));
      return { ...canvas, pngPath };
    });
    writeFileSync(path, `${JSON.stringify({ ...observed, canvases }, null, 2)}\n`);
  } catch (error) {
    // Diagnostics must not replace the original visual policy with a new readiness requirement.
    writeFileSync(path, `${JSON.stringify({ diagnosticError: String(error) }, null, 2)}\n`);
    log(`surface observation failed for ${label}: ${String(error)}`);
  }
  return path;
}

export async function countBrowserCompatibilityAutosaveKeys(page: Page): Promise<number> {
  return page.evaluate((prefix) => {
    let count = 0;
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(prefix)) count += 1;
    }
    return count;
  }, AUTOSAVE_PREFIX);
}

export async function captureDownload(
  page: Page,
  destination: string,
): Promise<{ bytes: Buffer; download: Download; scale: number }> {
  const panel = await openStudioExportPanel(page);
  const basic = panel.locator('[data-studio-export-basic="true"]');
  const png = await visibleStudioControl(basic.getByRole("button", { name: "PNG", exact: true }), "PNG 출력 형식");
  invariant(await png.getAttribute("aria-pressed") === "true", "lifecycle verifier requires the selected PNG export format");
  const scaleButton = await revealStudioExportScale(basic);
  const scaleLabel = (await scaleButton.textContent())?.trim() ?? "";
  const scale = Number(scaleLabel.replace(/×$/u, ""));
  invariant(Number.isFinite(scale) && scale > 0, `could not read export scale from: ${scaleLabel}`);
  const button = await visibleStudioControl(panel.locator("[data-studio-export-primary-action=\"true\"]").getByRole("button", { name: "PNG로 내려받기", exact: true }), "PNG로 내려받기");
  invariant(await button.isEnabled(), "current-page download button is disabled");

  const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
  await button.click();
  const download = await downloadPromise;
  const failure = await download.failure();
  invariant(failure === null, `PNG download failed: ${failure}`);
  await download.saveAs(destination);
  const bytes = readFileSync(destination);
  invariant(bytes.byteLength > 0, "PNG download is empty");
  return { bytes, download, scale };
}
