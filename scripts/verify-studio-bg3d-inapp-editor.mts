/**
 * 카카오톡·네이버·인스타그램의 화면 크기와 UA로 실제 배경 편집기를 검증한다.
 * 사용자가 WebGL2를 직접 고른 뒤 캔버스 픽셀, 터치 스크롤, 조작 영역과 카메라 복원을 측정한다.
 *
 * Run:
 *   pnpm run build && pnpm exec tsx scripts/verify-studio-bg3d-inapp-editor.mts
 *
 * Exit codes:
 *   0 = the 3D editor opened, rendered, and reported the expected engine in every profile
 *   1 = a profile failed
 */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium, type Browser, type Page } from "playwright";

import {
  INAPP_CONTEXT_OPTIONS,
  MIN_TOUCH_TARGET_PX,
  PROFILES,
  compareCompositedFrames,
  openBackground3d,
  prepareStudioPage,
  probeRailEntryVisible,
  readCanvasSignal,
  readEnginePanel,
  readOverlayLegibility,
  selectWebGl2Engine,
  type FramingFrame,
  type FramingProfileResult,
  type InAppProfile,
  type NativeTouchEventSample,
  type NativeTouchScrollDiagnostics,
  type ProfileResult,
} from "./lib/studio-bg3d-inapp-editor-probes";
import { prepareStudioBg3dViewportCapture, selectStudioBg3dTaskTab, studioBg3dSceneHistoryControl } from "./lib/studio-bg3d-ui-interactions";
import { dispatchNativeTouchDrag, readNativeTouchScrollGeometry } from "./lib/studio-inapp-bg3d-native-touch";
import {
  findFreePort,
  spawnVitePreview,
  stopChildProcess,
  waitForServer,
} from "./lib/studio-verify-preview-harness.mjs";

const SCRATCH =
  process.env.TOONSPECTRUM_BG3D_INAPP_VERIFY_DIR
  ?? process.env.TOONSPECTRUM_VERIFY_DIR
  ?? mkdtempSync(join(tmpdir(), "toonstudio-bg3d-inapp-"));
const EXECUTION_ENVIRONMENT = Object.freeze({ platform: process.platform, architecture: process.arch });

/** Fresh contexts preserve the original in-app profiles' scene, selection, scroll and tab state. */
async function verifyFramingProfile(
  browser: Browser,
  baseUrl: string,
  profile: { readonly id: string; readonly width: number; readonly height: number; readonly mobile: boolean },
): Promise<FramingProfileResult> {
  const context = await browser.newContext({
    viewport: { width: profile.width, height: profile.height },
    ...(profile.mobile ? { ...INAPP_CONTEXT_OPTIONS, userAgent: PROFILES[0].userAgent } : {}),
  });
  const page = await context.newPage();
  const failures: string[] = [];
  const pageErrors: string[] = [];
  let fitMeanPixelDelta: number | null = null;
  let undoMeanPixelDelta: number | null = null;
  let guideAspectRatio: number | null = null;
  page.on("pageerror", (error) => pageErrors.push(error.message));
  try {
    await prepareStudioPage(page);
    await openBackground3d(page, baseUrl);
    await selectWebGl2Engine(page);
    // The backend badge reports the selected plan before R3F has created its renderer and
    // restored the initial scene. Use the same painted-canvas readiness check as the original
    // in-app profiles before building this framing fixture; otherwise late initial hydration
    // can replace the just-added subject and its history with the initial empty document.
    const initialCanvas = await readCanvasSignal(page);
    if (initialCanvas.distinctColors < 3) {
      throw new Error(`Framing fixture canvas has not painted (${initialCanvas.distinctColors} colours)`);
    }
    const dialog = page.getByTestId("studio-bg3d-dialog");
    await selectStudioBg3dTaskTab(dialog, "shapes");
    await dialog.getByRole("button", { name: "상자 추가", exact: true }).first().click();
    for (const [axis, value] of [["X", "0.8"], ["Y", "6"], ["Z", "0.4"]]) {
      const field = dialog.getByRole("spinbutton", { name: `크기 ${axis}`, exact: true }).first();
      await field.fill(value);
      // Vec3Field commits onChange, including on mobile; a physical Tab key is unnecessary.
      if (Number(await field.inputValue()) !== Number(value)) {
        throw new Error(`Framing fixture did not retain scale ${axis}=${value}`);
      }
    }
    const reset = dialog.getByRole("button", { name: "시점 초기화", exact: true });
    await reset.click();
    await prepareStudioBg3dViewportCapture(dialog);
    const viewport = page.getByTestId("studio-bg3d-viewport");
    const canvas = dialog.locator("canvas").first();
    const capture = async (phase: string): Promise<FramingFrame> => {
      await viewport.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(1_000);
      const controls = await canvas.evaluate((element) => {
        const area = element.getBoundingClientRect();
        return [...document.querySelectorAll('button, [role="tablist"]')].map((control) => control.getBoundingClientRect())
          .filter((rect) => rect.width > 0 && rect.height > 0 && rect.right > area.left && rect.left < area.right && rect.bottom > area.top && rect.top < area.bottom)
          .map((rect) => ({ x: (rect.left - area.left - 6) / area.width, y: (rect.top - area.top - 6) / area.height,
            width: (rect.width + 12) / area.width, height: (rect.height + 12) / area.height }));
      });
      return { png: await canvas.screenshot({ path: join(SCRATCH, `${profile.id}-${phase}.png`), type: "png" }), controls };
    };
    const baseline = await capture("before-fit");
    await dialog.getByRole("button", { name: "선택 객체 화면 맞춤", exact: true }).click();
    const alignment = await viewport.evaluate((host) => {
      const canvas = host.querySelector("canvas")!.getBoundingClientRect();
      const bounds = host.getBoundingClientRect();
      return { scroll: host.scrollTop, offset: canvas.top - bounds.top - host.clientTop };
    });
    if (alignment.scroll !== 0 || Math.abs(alignment.offset) > 1) {
      throw new Error(`화면 맞춤 후 캔버스가 뷰포트에서 벗어났습니다 (스크롤 ${alignment.scroll}px, 오차 ${alignment.offset}px).`);
    }
    const fitted = await capture("fitted");
    fitMeanPixelDelta = await compareCompositedFrames(page, baseline, fitted);
    if (fitMeanPixelDelta <= 0.5) failures.push(`Screen fit did not visibly change the tall subject (${fitMeanPixelDelta})`);
    await (await studioBg3dSceneHistoryControl(dialog, "undo")).click();
    const restored = await capture("undo-restored");
    undoMeanPixelDelta = await compareCompositedFrames(page, baseline, restored);
    if (undoMeanPixelDelta > 1) failures.push(`Undo did not restore the baseline camera (${undoMeanPixelDelta} mean channel delta)`);
    // none -> thirds -> verticalWebtoon. A physical SVG rect, not the normalized viewBox, is read.
    const guideToggle = page.getByTestId("bg3d-composition-guide-toggle");
    await guideToggle.click();
    await guideToggle.click();
    const guide = page.getByTestId("bg3d-vertical-webtoon-frame");
    await guide.waitFor({ state: "visible", timeout: 5_000 });
    const guideBox = await guide.boundingBox();
    if (!guideBox || guideBox.height <= 0) throw new Error("Vertical composition guide has no physical bounds");
    guideAspectRatio = guideBox.width / guideBox.height;
    if (Math.abs(guideAspectRatio - 9 / 16) > 0.003) {
      failures.push(`Vertical composition guide is ${guideAspectRatio}, expected physical 9:16`);
    }
    await viewport.screenshot({ path: join(SCRATCH, `${profile.id}-vertical-guide.png`) });
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
    await page.screenshot({ path: join(SCRATCH, `${profile.id}-failure.png`), timeout: 5_000 }).catch(() => undefined);
  } finally {
    await context.close();
  }
  if (pageErrors.length > 0) failures.push(`page errors: ${pageErrors.join("; ")}`);
  return { id: profile.id, fitMeanPixelDelta, undoMeanPixelDelta, guideAspectRatio, pageErrors, failures };
}

function writeJson(fileName: string, value: unknown): void {
  writeFileSync(join(SCRATCH, fileName), `${JSON.stringify(value, null, 2)}\n`);
}

/** Proves a finger gesture reaches the scrolling surface instead of the canvas's touch:none. */
async function verifyNativeTouchScroll(
  page: Page,
  diagnostics: NativeTouchScrollDiagnostics,
): Promise<NonNullable<ProfileResult["touchScroll"]>> {
  const selector = '[data-testid="bg3d-scroll-handle"]';
  const handle = page.locator(selector);
  diagnostics.phase = "measure";
  await handle.waitFor({ state: "visible", timeout: 10_000 });
  await page.mouse.move(0, 0);
  await handle.scrollIntoViewIfNeeded();
  const scrollOwner = await handle.evaluateHandle((element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (/^(auto|scroll|overlay)$/u.test(getComputedStyle(parent).overflowY)) return parent;
    }
    throw new Error("3D 스크롤 손잡이의 세로 스크롤 영역을 찾지 못했습니다.");
  });
  let geometry = await readNativeTouchScrollGeometry(handle, scrollOwner);
  diagnostics.initialGeometry = geometry;
  if (Math.min(geometry.width, geometry.height) < MIN_TOUCH_TARGET_PX) {
    throw new Error(`3D scroll handle exposes ${geometry.width}x${geometry.height}px; requires 44x44px`);
  }
  if (geometry.scrollHeight <= geometry.clientHeight + 1) {
    throw new Error("3D touch-scroll fixture has no overflow to exercise");
  }

  const observation = await page.evaluateHandle(({ selector, scrollOwner }) => {
    const events: NativeTouchEventSample[] = [];
    const kinds = ["touchstart", "touchmove", "touchend", "touchcancel", "pointerdown", "pointercancel"];
    const record = (event: Event) => {
      if (events.length >= 128) return;
      const target = event.target instanceof Element ? event.target : null;
      const point = event instanceof TouchEvent ? event.changedTouches[0]
        : event instanceof PointerEvent ? event : null;
      const sample: NativeTouchEventSample = {
        type: event.type, target: target?.getAttribute("data-testid") ?? target?.tagName ?? "unknown",
        onHandle: target !== null && target.closest(selector) !== null,
        trusted: event.isTrusted, defaultPrevented: event.defaultPrevented,
        x: point?.clientX ?? null, y: point?.clientY ?? null,
        scrollTop: scrollOwner.scrollTop,
        timestamp: performance.now(),
      };
      events.push(sample);
      // A task runs after dispatch; a microtask can precede later event handlers.
      setTimeout(() => { sample.defaultPrevented = event.defaultPrevented; }, 0);
    };
    for (const kind of kinds) document.addEventListener(kind, record, { capture: true, passive: true });
    return {
      stop() {
        for (const kind of kinds) document.removeEventListener(kind, record, true);
        return events;
      },
    };
  }, { selector, scrollOwner });
  const cdp = await page.context().newCDPSession(page);
  try {
    // 현재 위치에서 더 내려갈 수 없을 때만 실제 터치로 위로 돌아간다.
    if (geometry.scrollTop > 1 && geometry.scrollTop + geometry.clientHeight + 2 >= geometry.scrollHeight) {
      diagnostics.phase = "reset-input";
      await dispatchNativeTouchDrag(cdp, { x: geometry.x, y: geometry.y, yDistance: geometry.scrollTop + geometry.clientHeight, speed: 400 });
      diagnostics.phase = "reset-wait";
      await page.waitForFunction((owner) => owner.scrollTop === 0, scrollOwner, { timeout: 5_000 });
      diagnostics.phase = "reset-measure";
      geometry = await readNativeTouchScrollGeometry(handle, scrollOwner);
      if (Math.min(geometry.width, geometry.height) < MIN_TOUCH_TARGET_PX) {
        throw new Error(`3D scroll handle exposes ${geometry.width}x${geometry.height}px; requires 44x44px`);
      }
      if (geometry.scrollHeight <= geometry.clientHeight + 1) {
        throw new Error("3D touch-scroll fixture has no overflow to exercise");
      }
    }
    const scrollTopBefore = await scrollOwner.evaluate((owner) => owner.scrollTop);
    const touchStarted = page.evaluate((selector) => new Promise<{
      target: string; onHandle: boolean; trusted: boolean;
    } | null>((resolve) => {
      const record = (event: TouchEvent) => {
        clearTimeout(timer);
        document.removeEventListener("touchstart", record, true);
        const target = event.target instanceof Element ? event.target : null;
        resolve({
          target: target?.getAttribute("data-testid") ?? target?.tagName ?? "unknown",
          onHandle: target !== null && target.closest(selector) !== null,
          trusted: event.isTrusted,
        });
      };
      const timer = setTimeout(() => {
        document.removeEventListener("touchstart", record, true);
        resolve(null);
      }, 5_000);
      document.addEventListener("touchstart", record, { capture: true, passive: true });
    }), selector);
    let touchStart: Awaited<typeof touchStarted>;
    try {
      // This second evaluation also completes after the observation listener is installed.
      const hitHandle = await handle.evaluate((element, { x, y }) => (
        element.contains(document.elementFromPoint(x, y))
      ), geometry);
      if (!hitHandle) throw new Error("3D scroll handle center is covered by another element");
      diagnostics.phase = "drag-input";
      await dispatchNativeTouchDrag(cdp, {
        x: geometry.x, y: geometry.y, yDistance: -180,
        speed: 400,
      });
      diagnostics.phase = "drag-wait";
      await page.waitForFunction(({ scrollOwner, before }) => scrollOwner.scrollTop > before + 1,
        { scrollOwner, before: scrollTopBefore }, { timeout: 5_000 });
    } finally {
      touchStart = await touchStarted;
    }
    if (!touchStart?.onHandle || !touchStart.trusted) {
      throw new Error(`Native touch was not delivered to the 3D scroll handle: ${JSON.stringify(touchStart)}`);
    }
    diagnostics.phase = "complete";
    return {
      handleWidth: geometry.width, handleHeight: geometry.height, scrollTopBefore,
      scrollTopAfter: await scrollOwner.evaluate((owner) => owner.scrollTop),
      touchStartTarget: touchStart.target, trustedTouchStart: touchStart.trusted,
    };
  } finally {
    const [finalGeometry, events] = await Promise.allSettled([
      readNativeTouchScrollGeometry(handle, scrollOwner),
      observation.evaluate((observer) => observer.stop()),
    ]);
    if (finalGeometry.status === "fulfilled") diagnostics.finalGeometry = finalGeometry.value;
    else diagnostics.observationErrors.push(`final geometry: ${String(finalGeometry.reason)}`);
    if (events.status === "fulfilled") diagnostics.events = events.value;
    else diagnostics.observationErrors.push(`touch events: ${String(events.reason)}`);
    await observation.dispose()
      .catch((error) => { diagnostics.observationErrors.push(`observation cleanup: ${String(error)}`); });
    await scrollOwner.dispose();
    await cdp.detach();
  }
}

async function runProfile(
  browser: Browser,
  baseUrl: string,
  profile: InAppProfile,
): Promise<ProfileResult> {
  const context = await browser.newContext({
    userAgent: profile.userAgent,
    viewport: { width: profile.width, height: profile.height },
    ...INAPP_CONTEXT_OPTIONS,
  });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedHttpResponses: Array<ProfileResult["failedHttpResponses"][number]> = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  page.on("response", (response) => {
    if (response.status() < 400) return;
    const request = response.request();
    const url = new URL(response.url());
    failedHttpResponses.push({
      url: `${url.origin}${url.pathname}`,
      status: response.status(),
      method: request.method(),
      resourceType: request.resourceType(),
    });
  });

  const failures: string[] = [];
  let opened = false;
  let canvas: ProfileResult["canvas"] = { cssWidth: 0, cssHeight: 0, distinctColors: 0 };
  let engine: ProfileResult["engine"] = { badge: null, status: null, smallestTouchTargetPx: null };
  let horizontalOverflowPx = 0;
  let touchScroll: ProfileResult["touchScroll"] = null;
  const touchScrollDiagnostics: NativeTouchScrollDiagnostics = {
    phase: "not-started", initialGeometry: null, finalGeometry: null, events: [], observationErrors: [],
  };
  let overlayLegibility: { failures: readonly string[]; overlaps: readonly string[] } =
    { failures: [], overlaps: [] };
  let railEntryVisible = false;

  try {
    await prepareStudioPage(page);
    await openBackground3d(page, baseUrl);
    await selectWebGl2Engine(page);

    canvas = await readCanvasSignal(page);
    opened = true;
    overlayLegibility = await readOverlayLegibility(page);
    engine = await readEnginePanel(page);

    horizontalOverflowPx = await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
    await page.screenshot({ path: join(SCRATCH, `${profile.id}.png`), fullPage: false });
    touchScroll = await verifyNativeTouchScroll(page, touchScrollDiagnostics);

    railEntryVisible = await probeRailEntryVisible(page, baseUrl);
  } catch (error) {
    failures.push(`could not drive the 3D editor: ${error instanceof Error ? error.message : String(error)}`);
    await page.screenshot({ path: join(SCRATCH, `${profile.id}-failure.png`), timeout: 5_000 })
      .catch((cause) => { touchScrollDiagnostics.observationErrors.push(`failure screenshot: ${String(cause)}`); });
  } finally {
    await context.close();
  }

  if (opened) {
    // A canvas that painted only its clear colour is not a rendered scene.
    if (canvas.distinctColors < 3) {
      failures.push(`3D canvas rendered ${canvas.distinctColors} distinct colours; the scene did not paint`);
    }
    if (engine.badge === null) {
      failures.push("engine status card was unreachable from the 보기 tab");
    } else if (!engine.badge.includes(profile.expectedBackendLabel)) {
      failures.push(`engine badge read "${engine.badge}", expected ${profile.expectedBackendLabel}`);
    }
    if (engine.smallestTouchTargetPx !== null && engine.smallestTouchTargetPx < MIN_TOUCH_TARGET_PX) {
      failures.push(
        `engine preference control is ${engine.smallestTouchTargetPx}px, under the ${MIN_TOUCH_TARGET_PX}px touch target`,
      );
    }
    if (horizontalOverflowPx > 0) {
      failures.push(`document overflows horizontally by ${horizontalOverflowPx}px`);
    }
    failures.push(...overlayLegibility.failures);
  }
  if (pageErrors.length > 0) failures.push(`page errors: ${pageErrors.join("; ")}`);

  return {
    id: profile.id,
    opened,
    canvas,
    engine,
    horizontalOverflowPx,
    touchScroll,
    touchScrollDiagnostics,
    overlayOverlaps: overlayLegibility.overlaps,
    railEntryVisible,
    pageErrors,
    consoleErrors,
    failedHttpResponses,
    failures,
  };
}

async function main(): Promise<void> {
  mkdirSync(SCRATCH, { recursive: true });
  const externalOrigin = process.env.TOONSPECTRUM_BG3D_INAPP_VERIFY_ORIGIN?.trim().replace(/\/+$/u, "") || null;
  const port = externalOrigin ? null : await findFreePort();
  const preview = port === null ? null
    : spawnVitePreview({ port, runner: "node-vite-bin", logPath: join(SCRATCH, "preview.log") });
  const baseUrl = externalOrigin ?? `http://127.0.0.1:${port}`;
  let browser: Browser | null = null;
  try {
    await waitForServer(`${baseUrl}/studio/canvas`, { timeoutMs: 60_000, requestInit: { method: "GET" } });
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined,
      args: ["--no-sandbox"],
    });
    const results: ProfileResult[] = [];
    for (const profile of PROFILES) results.push(await runProfile(browser, baseUrl, profile));
    const framingProfiles: FramingProfileResult[] = [];
    for (const profile of [
      { id: "framing-desktop", width: 1_440, height: 1_000, mobile: false },
      { id: "framing-mobile", width: 390, height: 844, mobile: true },
    ]) framingProfiles.push(await verifyFramingProfile(browser, baseUrl, profile));

    const failures = [...results, ...framingProfiles].flatMap((result) => result.failures.map((f) => `${result.id}: ${f}`));
    const summary = {
      status: failures.length === 0 ? "ok" : "failed",
      browserVersion: browser.version(),
      execution: EXECUTION_ENVIRONMENT,
      contextOptions: INAPP_CONTEXT_OPTIONS,
      profiles: results,
      framingProfiles,
      failures,
      evidenceDirectory: SCRATCH,
    };
    writeJson("summary.json", summary);
    console.log(JSON.stringify(summary, null, 2));
    if (failures.length > 0) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    if (preview) await stopChildProcess(preview);
  }
}

main().catch((error: unknown) => {
  mkdirSync(SCRATCH, { recursive: true });
  const failure = {
    status: "error",
    execution: EXECUTION_ENVIRONMENT,
    contextOptions: INAPP_CONTEXT_OPTIONS,
    message: error instanceof Error ? error.message : String(error),
    evidenceDirectory: SCRATCH,
  };
  writeJson("summary.json", failure);
  console.error(JSON.stringify(failure, null, 2));
  process.exitCode = 1;
});
