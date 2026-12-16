import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

import { type Page, type Browser, type Locator } from "playwright";

import { hasMeaningfulPixelChange } from "./lib/studio-brush-history-evidence";
import { activateDesktopPen } from "./lib/studio-desktop-brush-activation";
import { showStudioProjectWindowTools, openStudioLayerNavigator } from "./lib/studio-shell-interactions";
import { measureStudioSmartShapeCanvasSpace, waitForStudioSmartShapeFloatingReady, requiresStudioSmartShapeOfflinePanel, placeStudioSmartShapeGrid } from "./lib/studio-smart-shape-visible-grid";
import { meetsStudioMinimumTouchTarget } from "./lib/studio-touch-target-measurement.mjs";
import { studioPinnedToolButton } from "./lib/studio-verifier-entry-points";
import { openStudioShapeCorrectionMenu, waitForStudioRecoveredStrokeLayers, studioShapeLiveReadinessEvidence } from "./lib/studio-verify-shape-readiness.mjs";
import { invariant, SCRATCH, log, type SmartShapeResult, type SmartShapeExpectedKind, type SmartShapeEvidence } from "./verify-studio-brushes-catalog.mts";
import { persistedDrawElements, waitForPersistedDrawElements, waitForPersistedDrawCount, persistedSmartShapeRepresentation } from "./verify-studio-brushes-persistence.mts";
import { enabledHistoryButton, captureStableEvidence, compareScreenshotCoverage } from "./verify-studio-brushes-pixels.mts";
import { dismissTransientChrome, collectBrowserErrors, prepareStudioPage, reportBrowserErrors, captureBrushStageFailure } from "./verify-studio-brushes-session.mts";

type ScreenPoint = { x: number; y: number };

function sampledClosedPath(vertices: readonly ScreenPoint[], samplesPerEdge = 8): ScreenPoint[] {
  const points: ScreenPoint[] = [{ ...vertices[0]! }];
  for (let edge = 0; edge < vertices.length; edge += 1) {
    const start = vertices[edge]!;
    const end = vertices[(edge + 1) % vertices.length]!;
    for (let sample = 1; sample <= samplesPerEdge; sample += 1) {
      const amount = sample / samplesPerEdge;
      points.push({
        x: start.x + (end.x - start.x) * amount,
        y: start.y + (end.y - start.y) * amount,
      });
    }
  }
  return points;
}

function sampledLinePath(start: ScreenPoint, end: ScreenPoint, samples = 18): ScreenPoint[] {
  return Array.from({ length: samples }, (_, index) => {
    const amount = index / Math.max(1, samples - 1);
    return {
      x: start.x + (end.x - start.x) * amount,
      y: start.y + (end.y - start.y) * amount,
    };
  });
}

function sampledEllipsePath(
  box: { left: number; top: number; right: number; bottom: number },
  samples = 48,
): ScreenPoint[] {
  const centerX = (box.left + box.right) / 2;
  const centerY = (box.top + box.bottom) / 2;
  const radiusX = (box.right - box.left) / 2;
  const radiusY = (box.bottom - box.top) / 2;
  return Array.from({ length: samples + 1 }, (_, index) => {
    const angle = (index / samples) * Math.PI * 2;
    return { x: centerX + Math.cos(angle) * radiusX, y: centerY + Math.sin(angle) * radiusY };
  });
}

async function drawMousePath(page: Page, points: readonly ScreenPoint[]): Promise<void> {
  invariant(points.length >= 2, "shape fixture has too few pointer samples");
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(point.x, point.y);
  await page.mouse.up();
  await page.mouse.move(4, 4);
}

async function drawPenPathWithJitterHold(
  page: Page,
  points: readonly ScreenPoint[],
): Promise<void> {
  invariant(points.length >= 2, "pen shape fixture has too few pointer samples");
  const session = await page.context().newCDPSession(page);
  try {
    const first = points[0]!;
    await session.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: first.x,
      y: first.y,
      button: "left",
      buttons: 1,
      clickCount: 1,
      force: 0.55,
      pointerType: "pen",
    });
    for (const point of points.slice(1)) {
      await session.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: point.x,
        y: point.y,
        button: "none",
        buttons: 1,
        force: 0.55,
        pointerType: "pen",
      });
    }
    const endpoint = points.at(-1)!;
    for (let index = 0; index < 20; index += 1) {
      const angle = (index * Math.PI * 2) / 7;
      const radius = 2 + (index % 4);
      await page.waitForTimeout(20);
      await session.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: endpoint.x + Math.cos(angle) * radius,
        y: endpoint.y + Math.sin(angle) * radius,
        button: "none",
        buttons: 1,
        force: 0.55,
        pointerType: "pen",
      });
    }
    await session.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: endpoint.x,
      y: endpoint.y,
      button: "left",
      buttons: 0,
      clickCount: 1,
      force: 0,
      pointerType: "pen",
    });
  } finally {
    await session.detach();
  }
  await page.mouse.move(4, 4);
}

async function enableSmartShape(page: Page): Promise<void> {
  const toggle = await studioPinnedToolButton(page, "smart-shape");
  if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
  await toggle.and(page.locator('[aria-pressed="true"]')).waitFor({ state: "visible" });
}

async function revealStudioViewTool(page: Page, mode: "zoom" | "rotate"): Promise<void> {
  const trigger = page.locator(`[data-studio-view-tool-trigger="${mode}"]`);
  if (!await trigger.isVisible()) await studioPinnedToolButton(page, mode === "zoom" ? "zoom" : "rotate-view");
  await trigger.waitFor({ state: "visible" });
}

async function runCurrentStrokeCorrection(page: Page, toScreen: (x: number, y: number) => Promise<ScreenPoint>): Promise<void> {
  const before = (await persistedDrawElements(page)).at(-1);
  invariant(before?.id, "current-stroke correction has no persisted source");
  const open = async () => {
    await showStudioProjectWindowTools(page);
    await openStudioShapeCorrectionMenu(page);
    await page.locator('[data-studio-menu-item-id="correct-current-stroke"]').click();
    await page.getByRole("dialog", { name: "현재 스트로크 교정", exact: true }).waitFor({ state: "visible" });
  };
  await open();
  let dialog = page.getByRole("dialog", { name: "현재 스트로크 교정", exact: true });
  await dialog.getByRole("button", { name: "사각형", exact: true }).click();
  await dialog.getByLabel("점 X", { exact: true }).fill(String(before.points[0]! + 12));
  await dialog.getByRole("button", { name: "원래 자유선과 비교", exact: true }).click();
  await dialog.getByRole("button", { name: "취소", exact: true }).click();
  invariant(JSON.stringify((await persistedDrawElements(page)).at(-1)) === JSON.stringify(before), "cancel changed the original stroke or durable metadata");
  // Cancellation returns focus to the menu; canvas shortcuts require leaving that keyboard boundary.
  await page.locator("[data-studio-canvas-viewport]").focus();
  await page.keyboard.press("Alt+Shift+Q");
  await page.getByRole("dialog", { name: "현재 스트로크 교정", exact: true }).waitFor({ state: "visible" });
  dialog = page.getByRole("dialog", { name: "현재 스트로크 교정", exact: true });
  await dialog.getByRole("button", { name: "타원", exact: true }).click();
  await dialog.getByLabel("회전 (°)", { exact: true }).fill("15");
  await dialog.getByLabel("회전 (°)", { exact: true }).press("Enter");
  await dialog.waitFor({ state: "hidden" });
  const corrected = (await waitForPersistedDrawElements(page, (draws) => draws.at(-1)?.smartShape?.kind === "ellipse", "correction did not reach SQLite" )).at(-1)!;
  invariant(corrected.smartShape?.version === 1, "correction snapshot version was not saved");
  invariant(JSON.stringify(corrected.smartShape?.original?.points) === JSON.stringify(before.points), "original authored points were not retained");
  invariant(JSON.stringify(corrected.points) !== JSON.stringify(before.points), "correction did not change the shape");
  invariant(corrected.brush === before.brush, "correction changed the captured brush identity");
  if (process.env.TOONSPECTRUM_BRUSH_VERIFY_GPU === "1") {
    // The existing QuickShape matrix uses the selected pen. Only a dry-media fixture can own
    // the anisotropic specialist canvas; other captured brushes retain their normal renderer.
    if (corrected.brush === "dry-media") {
      await page.locator('[data-studio-canonical-vnext-dry-media-authorized="true"]').waitFor({ state: "attached", timeout: 15_000 });
    }
    const adapters = await page.evaluate(() => (globalThis as typeof globalThis & { __studioShapeAdapters: Array<{ isFallbackAdapter?: boolean; options?: { forceFallbackAdapter?: boolean } }> }).__studioShapeAdapters);
    invariant(adapters.length >= 2 && adapters.every((adapter) => adapter.isFallbackAdapter === false && adapter.options?.forceFallbackAdapter !== true), `corrected-shape renderer used an unexpected GPU: ${JSON.stringify(adapters)}`);
    writeFileSync(join(SCRATCH, "studio-smart-shape-renderer-adapters.json"), JSON.stringify(adapters, null, 2));
    writeFileSync(join(SCRATCH, "studio-smart-shape-correction.json"), JSON.stringify({ before, corrected }, null, 2));
  }
  const handle = await toScreen(corrected.points[0]!, corrected.points[1]!);
  const controlPointStage = page.locator(".konvajs-content").first();
  const controlPointFrame = await controlPointStage.boundingBox();
  invariant(controlPointFrame, "control-point gesture has no stage coordinate frame");
  invariant(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".konvajs-content")), handle),
    "control-point gesture is covered by editor chrome");
  // 실제 교정점과 좌표 프레임을 보존해 잘못된 포인터 위치와 제품 편집 실패를 구분한다.
  writeFileSync(join(SCRATCH, "studio-smart-shape-control-point.json"), JSON.stringify({
    handle, controlPointFrame, corrected,
  }, null, 2));
  await page.screenshot({ path: join(SCRATCH, "studio-smart-shape-before-control-point.png"), animations: "disabled" });
  await page.mouse.move(handle.x, handle.y);
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(handle.x + 24, handle.y + 16, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  const releasedControlPointFrame = await controlPointStage.boundingBox();
  invariant(releasedControlPointFrame && (["x", "y", "width", "height"] as const).every((key) =>
    Math.abs(releasedControlPointFrame[key] - controlPointFrame[key]) < 0.5
  ), `the canvas coordinate frame changed during the control-point gesture: ${JSON.stringify({ before: controlPointFrame, after: releasedControlPointFrame })}`);
  const moved = (await waitForPersistedDrawElements(page, (draws) =>
    draws.at(-1)?.id === corrected.id && JSON.stringify(draws.at(-1)?.points) !== JSON.stringify(corrected.points),
  "canvas control-point drag did not change corrected shape")).at(-1)!;
  invariant(moved.points[0] !== corrected.points[0] || moved.points[1] !== corrected.points[1], "control-point drag missed the intended first endpoint");
  invariant(moved.points.every((point, index) => index < 2 || index >= moved.points.length - 2 || point === corrected.points[index]), `endpoint drag changed an unrelated control point: ${JSON.stringify(moved.points.flatMap((point, index) => index >= 2 && index < moved.points.length - 2 && point !== corrected.points[index] ? [{ index, before: corrected.points[index], after: point }] : []).slice(0, 8))}`);
  const angle = Math.atan2(moved.points[1]! - corrected.points[3]!, moved.points[0]! - corrected.points[2]!) / (Math.PI / 12);
  invariant(Math.abs(angle - Math.round(angle)) < 0.00001, "Shift control-point drag did not snap to 15 degrees");
  invariant(moved.points[0] === moved.points.at(-2) && moved.points[1] === moved.points.at(-1), "node drag broke closed-shape endpoints");
  invariant(JSON.stringify(moved.smartShape) === JSON.stringify(corrected.smartShape), "node drag changed captured original or shape metadata");
  await (await enabledHistoryButton(page, "실행취소")).click();
  await waitForPersistedDrawElements(page, (draws) => JSON.stringify(draws.at(-1)) === JSON.stringify(corrected), "control-point Undo did not restore shape");
  await (await enabledHistoryButton(page, "다시실행")).click();
  await waitForPersistedDrawElements(page, (draws) => JSON.stringify(draws.at(-1)) === JSON.stringify(moved), "control-point Redo did not restore point edit");
  await (await enabledHistoryButton(page, "실행취소")).click();
  await waitForPersistedDrawElements(page, (draws) => JSON.stringify(draws.at(-1)) === JSON.stringify(corrected), "control-point second Undo did not restore shape");
  await (await enabledHistoryButton(page, "실행취소")).click();
  await waitForPersistedDrawElements(page, (draws) => JSON.stringify(draws.at(-1)) === JSON.stringify(before), "correction Undo did not restore exact source");
  await (await enabledHistoryButton(page, "다시실행")).click();
  await waitForPersistedDrawElements(page, (draws) => JSON.stringify(draws.at(-1)) === JSON.stringify(corrected), "correction Redo did not restore exact result");
  await page.locator("[data-studio-canvas-viewport]").focus();
  await page.keyboard.press("Shift+Q");
  await page.getByRole("button", { name: "빠른 액세스 편집", exact: true }).click();
  await page.getByRole("searchbox", { name: "추가할 빠른 액세스 명령 검색", exact: true }).fill("현재 스트로크 교정");
  await page.getByRole("button", { name: "현재 스트로크 교정 세트에 추가", exact: true }).click();
  await page.getByRole("button", { name: "빠른 액세스 편집 완료", exact: true }).click();
  await page.getByRole("button", { name: "현재 스트로크 교정 실행", exact: true }).click();
  await page.getByRole("dialog", { name: "현재 스트로크 교정", exact: true }).waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  const quickAccessClose = page.getByRole("button", { name: "빠른 액세스 닫기", exact: true });
  if (await quickAccessClose.isVisible()) await quickAccessClose.click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible" });
  await dismissTransientChrome(page, false);
  // Compatible leaders now auto-resume. An unresolved lease still offers the manual choice.
  // Completion below also requires the exact snapshot and the live dialog's original-restore
  // command; an absent banner alone cannot make an empty or incorrectly restored document pass.
  const recoveredDraws = await waitForPersistedDrawElements(page, (draws) => JSON.stringify(draws.at(-1)) === JSON.stringify(corrected), "cold reload lost correction metadata");
  const recoveredStrokeIds = recoveredDraws.map((draw) => {
    invariant(typeof draw.id === "string" && draw.id.length > 0, "cold reload restored a stroke without a valid ID");
    return draw.id;
  });
  await openStudioLayerNavigator(page);
  await waitForStudioRecoveredStrokeLayers(page, recoveredStrokeIds);
  writeFileSync(join(SCRATCH, "studio-smart-shape-cold-recovery.json"), JSON.stringify({
    expectedStrokeIds: recoveredStrokeIds,
    correctedStrokeId: corrected.id,
    ...(await studioShapeLiveReadinessEvidence(page)),
  }, null, 2));
  await showStudioProjectWindowTools(page);
  await page.locator('[data-studio-command-bar-settings-trigger="true"]').click();
  await page.locator('[data-studio-command-bar-settings-panel="true"] select').nth(7).selectOption("correct-current-stroke");
  await page.keyboard.press("Escape");
  await page.locator('[data-studio-command-bar-command="correct-current-stroke"]').click();
  dialog = page.getByRole("dialog", { name: "현재 스트로크 교정", exact: true });
  await dialog.getByRole("button", { name: "원래 자유선 복원", exact: true }).waitFor({ state: "visible" });
  // The same portal is measured at narrow mobile widths; it is independent of canvas zoom and rotation.
  await page.setViewportSize({ width: 320, height: 720 });
  const layout = await dialog.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const controls = Array.from(element.querySelectorAll("button,input:not([type=checkbox]),select")).map((node) => {
      const bounds = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { tag: node.tagName, label: node.getAttribute("aria-label") || node.textContent?.trim(),
        width: bounds.width, height: bounds.height, minWidth: style.minWidth, minHeight: style.minHeight,
        transform: style.transform, zoom: style.zoom };
    }).filter((bounds) => bounds.width > 0);
    return { left: box.left, right: box.right, width: innerWidth, controls };
  });
  const smallControls = layout.controls.filter((bounds) => !meetsStudioMinimumTouchTarget(bounds));
  invariant(layout.left >= 0 && layout.right <= layout.width && smallControls.length === 0,
    `mobile correction controls overflow or miss 44px: ${JSON.stringify({ ...layout, smallControls })}`);
  await page.screenshot({ path: join(SCRATCH, "studio-current-stroke-correction-mobile.png"), animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await dialog.getByRole("button", { name: "원래 자유선 복원", exact: true }).click();
  await waitForPersistedDrawElements(page, (draws) => JSON.stringify(draws.at(-1)) === JSON.stringify(before), "explicit original restore was not exact");
  // Fresh profiles keep these tools in More; reveal them through the shipped toolbar controls.
  await revealStudioViewTool(page, "zoom");
  await revealStudioViewTool(page, "rotate");
  const viewEvidence: Array<{ zoom: string; rotation: string; bounds: unknown }> = [];
  for (const zoomAction of ["캔버스 축소", "캔버스 확대"] as const) {
    await page.locator('[data-studio-view-tool-trigger="zoom"]').click();
    const hud = page.getByRole("toolbar", { name: "캔버스 확대 및 축소 보기 도구", exact: true });
    const step = hud.getByRole("button", { name: zoomAction, exact: true });
    const zoomInput = hud.getByRole("textbox", { name: "캔버스 확대율 입력", exact: true });
    for (let count = 0; count < 30 && await step.getAttribute("aria-disabled") !== "true"; count += 1) {
      const before = await zoomInput.inputValue();
      try {
        // A busy Linux runner can deliver this state-only click and update the zoom before
        // Playwright receives the action-complete acknowledgement. Bound that acknowledgement;
        // the observable zoom/disabled state below remains the authority.
        await step.click({ noWaitAfter: true, timeout: 2_500 });
      } catch (cause: unknown) {
        if (!(cause instanceof Error) || cause.name !== "TimeoutError") throw cause;
        const delivered = await step.getAttribute("aria-disabled") === "true"
          || await zoomInput.inputValue() !== before;
        if (!delivered) {
          // Preserve the same button click contract, but bypass only Playwright's pointer-action
          // acknowledgement after the real hit-tested attempt failed to report completion.
          await step.dispatchEvent("click");
        }
      }
      const transitionDeadline = performance.now() + 2_500;
      while (
        performance.now() < transitionDeadline
        && await step.getAttribute("aria-disabled") !== "true"
        && await zoomInput.inputValue() === before
      ) {
        await page.waitForTimeout(50);
      }
      invariant(
        await step.getAttribute("aria-disabled") === "true" || await zoomInput.inputValue() !== before,
        `${zoomAction} did not update the zoom state`,
      );
    }
    invariant(await step.getAttribute("aria-disabled") === "true", "Smart Shape edge audit did not reach the real zoom limit");
    const zoomValue = await zoomInput.inputValue();
    invariant(/^\d+(?:\.\d+)?$/.test(zoomValue) && Number.isFinite(Number(zoomValue)) && Number(zoomValue) > 0,
      `Smart Shape edge audit received an invalid zoom percentage: ${JSON.stringify(zoomValue)}`);
    const zoom = `${zoomValue}%`;
    await hud.getByRole("button", { name: "보기 도구 닫기", exact: true }).click();
    await page.locator('[data-studio-view-tool-trigger="rotate"]').click();
    const rotationHud = page.getByRole("toolbar", { name: "캔버스 회전 보기 도구", exact: true });
    await rotationHud.getByRole("button", { name: "캔버스 오른쪽으로 90도 회전", exact: true }).click();
    const rotation = await rotationHud.getByRole("group", { name: "캔버스 회전", exact: true }).getByRole("status").innerText();
    invariant(/^(?:0|90|180|270)°$/.test(rotation),
      `Smart Shape edge audit received an invalid rotation: ${JSON.stringify(rotation)}`);
    await rotationHud.getByRole("button", { name: "보기 도구 닫기", exact: true }).click();
    await page.locator("[data-studio-canvas-viewport]").evaluate((viewport) => {
      viewport.scrollTo({ left: viewport.scrollWidth, top: viewport.scrollHeight });
    });
    await open();
    dialog = page.getByRole("dialog", { name: "현재 스트로크 교정", exact: true });
    for (const kind of ["직선", "곡선", "꺾은선", "사각형", "타원", "다각형"]) {
      const choice = dialog.getByRole("button", { name: kind, exact: true });
      await choice.click();
      invariant(await choice.getAttribute("aria-pressed") === "true", `${kind} correction did not become active at ${zoom}/${rotation}`);
    }
    const bounds = await dialog.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const svg = element.querySelector("svg")!;
      const polyline = svg.querySelector("polyline")!;
      const path = polyline.getBBox();
      const view = svg.viewBox.baseVal;
      return {
        left: box.left, right: box.right, top: box.top, bottom: box.bottom,
        viewportWidth: innerWidth, viewportHeight: innerHeight,
        pathInside: path.width > 0 && path.height > 0 && path.x >= view.x && path.y >= view.y
          && path.x + path.width <= view.x + view.width && path.y + path.height <= view.y + view.height,
      };
    });
    invariant(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= bounds.viewportWidth
      && bounds.bottom <= bounds.viewportHeight && bounds.pathInside, `Smart Shape review clipped at ${zoom}/${rotation}: ${JSON.stringify(bounds)}`);
    viewEvidence.push({ zoom, rotation, bounds });
    await page.screenshot({ path: join(SCRATCH, `studio-smart-shape-extreme-${viewEvidence.length}.png`), animations: "disabled" });
    await dialog.getByRole("button", { name: "취소", exact: true }).click();
    invariant(JSON.stringify((await persistedDrawElements(page)).at(-1)) === JSON.stringify(before), "view/kind audit mutated the source document");
  }
  writeFileSync(join(SCRATCH, "studio-smart-shape-extreme-views.json"), JSON.stringify(viewEvidence, null, 2));
  log("current stroke correction: kind/point preview, cancel, commit, canvas point drag with Shift, Undo/Redo, cold reload, exact restore and 320px controls OK");
}
export async function runSmartShapeMatrix(browser: Browser, studioUrl: string): Promise<SmartShapeResult> {
  const shapeDpr = Number(process.env.TOONSPECTRUM_BRUSH_VERIFY_DPR ?? "1");
  invariant(Number.isFinite(shapeDpr) && shapeDpr > 0 && shapeDpr <= 3, "Smart Shape DPR must be in (0, 3]");
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: shapeDpr });
  await context.addInitScript(() => {
    type AdapterRecord = { options: unknown; vendor?: string; architecture?: string; isFallbackAdapter?: boolean };
    const state = globalThis as typeof globalThis & { __studioShapeAdapters: AdapterRecord[] };
    state.__studioShapeAdapters = [];
    const gpu = navigator.gpu;
    if (!gpu) return;
    const original = gpu.requestAdapter.bind(gpu);
    gpu.requestAdapter = async (options) => {
      const adapter = await original(options);
      state.__studioShapeAdapters.push({ options: options ?? null, vendor: adapter?.info.vendor,
        architecture: adapter?.info.architecture, isFallbackAdapter: adapter?.info.isFallbackAdapter });
      return adapter;
    };
  });
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, "smart-shapes", studioUrl);
  const screenshot = join(SCRATCH, "studio-smart-shape-desktop.png");
  try {
    const preparationDeadline = Date.now() + 60_000;
    await prepareStudioPage(page, studioUrl);
    if (process.env.TOONSPECTRUM_BRUSH_VERIFY_GPU === "1") {
      const adapter = await page.evaluate(async () => {
        const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ info: { vendor: string; architecture: string; isFallbackAdapter: boolean }; features: Set<string>; limits: { maxBufferSize: number } } | null> } }).gpu;
        const selected = await gpu?.requestAdapter();
        return selected ? { origin: location.origin, vendor: selected.info.vendor, architecture: selected.info.architecture,
          isFallbackAdapter: selected.info.isFallbackAdapter, featureCount: selected.features.size, maxBufferSize: selected.limits.maxBufferSize } : null;
      });
      invariant(adapter && adapter.isFallbackAdapter === false, `Smart Shape GPU lane lacks a real adapter: ${JSON.stringify(adapter)}`);
      writeFileSync(join(SCRATCH, "studio-smart-shape-gpu.json"), JSON.stringify({ ...adapter, browserVersion: browser.version() }, null, 2));
      log(`Smart Shape actual GPU: ${adapter.vendor}/${adapter.architecture}, fallback=${adapter.isFallbackAdapter}`);
    }
    await activateDesktopPen(page);
    await enableSmartShape(page);
    const stage = page.locator(".konvajs-content").first();
    writeFileSync(join(SCRATCH, "studio-smart-shape-floating-initial.json"), JSON.stringify(await stage.evaluate(measureStudioSmartShapeCanvasSpace), null, 2));
    const prepared = await waitForStudioSmartShapeFloatingReady(stage, preparationDeadline, () => requiresStudioSmartShapeOfflinePanel(!process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim(), errors.optionalReadinessFailures, studioUrl));
    writeFileSync(join(SCRATCH, "studio-smart-shape-floating-settled.json"), JSON.stringify(prepared, null, 2));
    const stageBox = await stage.boundingBox();
    const viewport = page.viewportSize();
    invariant(stageBox && viewport, "could not measure canvas for Smart Shape");
    const left = Math.max(stageBox.x + 65, viewport.width * 0.33);
    const right = Math.min(stageBox.x + stageBox.width - 65, viewport.width * 0.70);
    const top = Math.max(stageBox.y + 90, viewport.height * 0.16); // 실제 상단 협업·작업 버튼 아래의 노출 문서에서 제스처한다.
    const bottom = Math.min(stageBox.y + stageBox.height - 65, viewport.height * 0.76);
    invariant(right - left >= 480, "visible canvas is too narrow for Smart Shape fixtures");
    invariant(bottom - top >= 380, "visible canvas is too short for Smart Shape fixtures");
    const triangleBox = { left: left + 20, top: top + 180, right: left + 320, bottom: top + 275 };
    const polygonBox = { left: right - 130, top: top + 180, right: right - 20, bottom: top + 380 };
    const fixtureDefinitions: Array<{
      expectedKind: SmartShapeExpectedKind;
      expectedPolygonSides?: number;
      box: { left: number; top: number; right: number; bottom: number };
      path: ScreenPoint[];
      enforceExtent: boolean;
      penJitterHold?: boolean;
    }> = [
      {
        expectedKind: "line",
        box: { left: left + 20, top: top + 20, right: right - 20, bottom: top + 26 },
        path: sampledLinePath({ x: left + 20, y: top + 22 }, { x: right - 20, y: top + 24 }),
        enforceExtent: false,
      },
      {
        expectedKind: "rect",
        box: { left: left + 20, top: top + 55, right: left + 175, bottom: top + 150 },
        path: sampledClosedPath([
          { x: left + 20, y: top + 55 },
          { x: left + 175, y: top + 55 },
          { x: left + 175, y: top + 150 },
          { x: left + 20, y: top + 150 },
        ]),
        enforceExtent: true,
      },
      {
        expectedKind: "ellipse",
        box: { left: right - 195, top: top + 55, right: right - 20, bottom: top + 150 },
        path: sampledEllipsePath({ left: right - 195, top: top + 55, right: right - 20, bottom: top + 150 }),
        enforceExtent: true,
      },
      {
        expectedKind: "triangle",
        box: triangleBox,
        path: sampledClosedPath([
          { x: (triangleBox.left + triangleBox.right) / 2, y: triangleBox.top },
          { x: triangleBox.right, y: triangleBox.bottom },
          { x: triangleBox.left, y: triangleBox.bottom },
        ], 10),
        enforceExtent: true,
      },
      {
        expectedKind: "rect",
        box: { left: left + 20, top: top + 295, right: left + 175, bottom: top + 380 },
        path: sampledClosedPath([
          { x: left + 20, y: top + 295 },
          { x: left + 175, y: top + 295 },
          { x: left + 175, y: top + 380 },
          { x: left + 20, y: top + 380 },
        ]),
        enforceExtent: true,
        penJitterHold: true,
      },
      {
        expectedKind: "polygon",
        expectedPolygonSides: 5,
        box: polygonBox,
        path: sampledClosedPath(Array.from({ length: 5 }, (_, index) => {
          const angle = -Math.PI / 2 + (index * Math.PI * 2) / 5;
          return {
            x: (polygonBox.left + polygonBox.right) / 2 + Math.cos(angle) * ((polygonBox.right - polygonBox.left) / 2),
            y: (polygonBox.top + polygonBox.bottom) / 2 + Math.sin(angle) * ((polygonBox.bottom - polygonBox.top) / 2),
          };
        }), 10),
        enforceExtent: true,
      },
    ];
    const visibleGrid = placeStudioSmartShapeGrid(fixtureDefinitions, await stage.evaluate(measureStudioSmartShapeCanvasSpace));
    const fixtures = visibleGrid.fixtures;
    writeFileSync(join(SCRATCH, "studio-smart-shape-visible-grid.json"), JSON.stringify(visibleGrid, null, 2));
    const evidence: SmartShapeEvidence[] = [];
    const fixtureStageFrames: NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>[] = [];
    for (const fixture of fixtures) {
      const blockedPoints = await page.evaluate((points) => points.flatMap(({ x, y }) => {
        const target = document.elementFromPoint(x, y);
        return target?.closest(".konvajs-content") ? [] : [{
          x, y, tag: target?.tagName ?? null,
          className: target?.getAttribute("class") ?? null,
        }];
      }), fixture.path);
      invariant(blockedPoints.length === 0,
        `${fixture.expectedKind}: ${blockedPoints.length} gesture points miss visible canvas: ${JSON.stringify(blockedPoints.slice(0, 8))}`);
      const clip = {
        x: Math.max(0, Math.floor(fixture.box.left - 20)),
        y: Math.max(0, Math.floor(fixture.box.top - 20)),
        width: Math.ceil(fixture.box.right - fixture.box.left + 40),
        height: Math.ceil(fixture.box.bottom - fixture.box.top + 40),
      };
      const before = await captureStableEvidence(page, clip);
      const gestureFrame = await stage.boundingBox();
      invariant(gestureFrame, `${fixture.expectedKind}: Smart Shape has no stage coordinate frame`);
      fixtureStageFrames.push(gestureFrame);
      if (fixture.penJitterHold) await drawPenPathWithJitterHold(page, fixture.path);
      else await drawMousePath(page, fixture.path);
      const releasedFrame = await stage.boundingBox();
      invariant(releasedFrame && (["x", "y", "width", "height"] as const).every((key) =>
        Math.abs(releasedFrame[key] - gestureFrame[key]) < 0.5
      ), `${fixture.expectedKind}: the canvas coordinate frame changed during the gesture: ${JSON.stringify({ before: gestureFrame, after: releasedFrame })}`);
      await page.waitForTimeout(300);
      const after = await page.screenshot({ animations: "disabled", clip });
      const coverage = await compareScreenshotCoverage(page, before, after, 1);
      const visualChanged = hasMeaningfulPixelChange(coverage);
      const actualWidth = coverage.bounds ? coverage.bounds.right - coverage.bounds.left + 1 : 0;
      const actualHeight = coverage.bounds ? coverage.bounds.bottom - coverage.bounds.top + 1 : 0;
      const expectedWidth = Math.max(1, fixture.box.right - fixture.box.left);
      const expectedHeight = Math.max(1, fixture.box.bottom - fixture.box.top);
      const widthCoverage = actualWidth / expectedWidth;
      const heightCoverage = actualHeight / expectedHeight;
      invariant(visualChanged, `${fixture.expectedKind}: Smart Shape produced no visible result`);
      if (fixture.enforceExtent) {
        invariant(
          widthCoverage >= 0.72 && heightCoverage >= 0.72,
          `${fixture.expectedKind}: Smart Shape collapsed its drawn bounds (${widthCoverage.toFixed(2)}× width, ${heightCoverage.toFixed(2)}× height)`,
        );
      }
      evidence.push({
        expectedKind: fixture.expectedKind,
        persistedKind: null,
        persistedBrush: null,
        polygonSides: null,
        persistenceMatched: false,
        persistenceRepresentation: null,
        visualChanged,
        widthCoverage,
        heightCoverage,
      });
      log(`Smart Shape ${fixture.expectedKind}: visible bounds ${widthCoverage.toFixed(2)}×${heightCoverage.toFixed(2)} OK`);
    }
    await waitForPersistedDrawCount(page, fixtures.length);
    const persisted = (await persistedDrawElements(page)).slice(-fixtures.length);
    invariant(persisted.length === fixtures.length, `autosave contains ${persisted.length}/${fixtures.length} Smart Shapes`);
    for (const [index, fixture] of fixtures.entries()) {
      const saved = persisted[index];
      evidence[index]!.persistedKind = saved?.kind ?? null;
      evidence[index]!.persistedBrush = saved?.brush ?? null;
      evidence[index]!.polygonSides = saved?.polygonSides ?? null;
      const representation = persistedSmartShapeRepresentation(saved, fixture);
      evidence[index]!.persistenceMatched = representation === "brush-outline";
      evidence[index]!.persistenceRepresentation = representation;
      if (representation !== "brush-outline") {
        log(`${fixture.expectedKind}: persisted mismatch ${JSON.stringify(saved)}`);
      }
      invariant(
        representation === "brush-outline",
        `${fixture.expectedKind}: persisted Smart Shape is not the selected-brush outline `
          + `(kind=${saved?.kind ?? "missing"}, brush=${saved?.brush ?? "missing"}, `
          + `samples=${(saved?.points.length ?? 0) / 2})`,
      );
    }
    // Calibrate page coordinates from a user-drawn rectangular fixture at this unchanged camera.
    const calibration = persisted[1]!.points;
    const xs = calibration.filter((_, index) => index % 2 === 0);
    const ys = calibration.filter((_, index) => index % 2 === 1);
    const box = fixtures[1]!.box;
    const calibrationFrame = fixtureStageFrames[1]!;
    const docLeft = Math.min(...xs), docTop = Math.min(...ys);
    const scaleX = (box.right - box.left) / (Math.max(...xs) - docLeft);
    const scaleY = (box.bottom - box.top) / (Math.max(...ys) - docTop);
    await runCurrentStrokeCorrection(page, async (x, y) => {
      const liveStageBox = await stage.boundingBox();
      invariant(liveStageBox, "corrected-shape canvas has no live coordinate frame");
      // Node-edit chrome can move or resize the stage after the pen fixture calibrated it.
      // Reproject its normalized stage position before hit testing the actual first endpoint.
      return {
        x: liveStageBox.x + (box.left + (x - docLeft) * scaleX - calibrationFrame.x) * liveStageBox.width / calibrationFrame.width,
        y: liveStageBox.y + (box.top + (y - docTop) * scaleY - calibrationFrame.y) * liveStageBox.height / calibrationFrame.height,
      };
    });
    await page.screenshot({ path: screenshot, animations: "disabled" });
    reportBrowserErrors(errors);
    invariant(errors.messages.length === 0, "Smart Shape browser emitted console/page errors");
    invariant(errors.failedResponses.length === 0, "Smart Shape browser received unexpected 5xx responses");
    return {
      ok: evidence.length === fixtures.length && evidence.every((entry) =>
        entry.visualChanged && entry.persistenceMatched
      ),
      evidence,
      screenshot,
      errorCount: errors.messages.length + errors.failedResponses.length,
    };
  } catch (error) {
    await captureBrushStageFailure(page, "shapes", error, errors);
    throw error;
  } finally {
    await context.close();
  }
}
