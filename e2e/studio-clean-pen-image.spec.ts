import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioExportPanel, openStudioLayerNavigator, openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { enabledStudioHistoryControl } from "../scripts/lib/studio-verify-history-controls.mts";

import { installGuestOfflineEnvironment, warmUpEditor } from "./helpers/studio-editor-a11y";
import { confirmFixtureEditingRights } from "./helpers/studio-image-copy-rights";

const NATIVE_WIDTH = 721;
const NATIVE_HEIGHT = 480;
const PATH_START = { x: 140, y: 240 };
const PATH_END = { x: 580, y: 240 };
const RESULT_COLOR = "#e02040";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("원고 백업 객체가 없습니다.");
  return Object.fromEntries(Object.entries(value));
}
function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("원고 백업 배열이 없습니다.");
  return value.map(record);
}
function currentImages(project: Record<string, unknown>): Record<string, unknown>[] {
  const current = records(project.pagesList).find(page => page.id === project.currentPageId);
  if (!current) throw new Error("현재 페이지를 찾지 못했습니다.");
  return records(current.elements).filter(element => element.type === "image");
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.length) throw new Error("필수 문자열이 없습니다.");
  return value;
}
async function clickVisible(target: Locator): Promise<void> {
  await expect(target).toBeVisible({ timeout: 10_000 });
  if ((target.page().viewportSize()?.width ?? 1440) < 768) await target.tap({ timeout: 10_000 });
  else await target.click({ timeout: 10_000 });
}
async function closeProjectTools(page: Page): Promise<void> {
  const close = page.getByRole("button", { name: "프로젝트 도구 닫기", exact: true }).filter({ visible: true });
  if (await close.count()) await clickVisible(close);
}
async function closeInspector(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1440) >= 768) return;
  const inspector = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
  if (!await inspector.count()) return;
  await clickVisible(inspector.locator('[data-inspector-control-id="panel.chrome.close"]'));
  await expect(inspector).toHaveCount(0, { timeout: 10_000 });
}
async function projectBackup(page: Page, info: TestInfo, name: string): Promise<Record<string, unknown>> {
  await closeInspector(page);
  const menu = await openStudioMainMenu(page, "file");
  const action = menu.locator('[data-studio-menu-item-id="export-json"]');
  try { await expect(action).toBeEnabled({ timeout: 30_000 }); }
  catch (error) {
    await info.attach("backup-unavailable-" + name, { body: await action.evaluate(element => ({
      disabled: element.getAttribute("aria-disabled"), text: element.textContent,
      reasons: (element.getAttribute("aria-describedby") ?? "").split(/\s+/u).filter(Boolean)
        .map(id => document.getElementById(id)?.textContent),
    })).then(value => JSON.stringify(value)), contentType: "application/json" });
    throw error;
  }
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), clickVisible(action)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(name); await download.saveAs(path);
  const envelope = record(JSON.parse(await readFile(path, "utf8")));
  expect(record(envelope.format).id).toBe("toonstudio.studio-project");
  const payload = record(envelope.payload); expect(payload.type).toBe("project");
  await closeProjectTools(page);
  return record(payload.data);
}
async function fixturePng(page: Page): Promise<string> {
  // PNG 입력 파일만 만든다. 앱의 store·문서·자산 DB에는 쓰지 않는다.
  return page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("PNG fixture 표면이 없습니다.");
    context.fillStyle = "#111111"; context.fillRect(354, 40, 12, 400);
    context.fillStyle = "#28b450"; context.fillRect(30, 30, 64, 64);
    context.fillStyle = "#2040c0"; context.fillRect(620, 370, 64, 64);
    context.fillStyle = "#f4a020"; context.fillRect(width - 1, 8, 1, 32);
    return canvas.toDataURL("image/png");
  }, { width: NATIVE_WIDTH, height: NATIVE_HEIGHT });
}
async function importFixture(page: Page, png: string): Promise<void> {
  const encoded = png.split(",")[1]; if (!encoded) throw new Error("PNG 입력 데이터가 없습니다.");
  await openStudioLayerNavigator(page, 30_000);
  const previousRows = await page.locator('[data-studio-layer-row="true"]').evaluateAll(rows => rows.map(row => row.id));
  await closeInspector(page);
  const menu = await openStudioMainMenu(page, "layer");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"),
    clickVisible(menu.getByRole("menuitem", { name: /^이미지…/u }))]);
  await chooser.setFiles({ name: "clean-pen-crossing-721.png", mimeType: "image/png", buffer: Buffer.from(encoded, "base64") });
  await closeProjectTools(page);
  await openStudioLayerNavigator(page, 30_000);
  await expect.poll(async () => {
    const selectedIds = await page.locator('[data-studio-layer-row="true"][aria-selected="true"]')
      .evaluateAll(rows => rows.map(row => row.id));
    return selectedIds.some(id => id.startsWith("studio-layer-") && !previousRows.includes(id));
  }, { timeout: 30_000 }).toBe(true);
  await closeInspector(page);
}

async function expandDetailsAncestors(target: Locator): Promise<void> {
  const parent = target.locator("xpath=ancestor::details[1]");
  if (!await parent.count()) return;
  await expandDetailsAncestors(parent);
  if (await parent.getAttribute("open") === null) await clickVisible(parent.locator(":scope > summary"));
}

async function openCleanPen(page: Page, sourceId: string): Promise<Locator> {
  await closeInspector(page); await closeProjectTools(page);
  await openStudioLayerNavigator(page, 30_000);
  const row = page.locator('[id=' + JSON.stringify("studio-layer-" + sourceId) + ']');
  await expect(row).toBeVisible({ timeout: 10_000 }); await row.focus(); await row.press("Enter");
  await expect(row).toHaveAttribute("aria-selected", "true");
  await clickVisible(page.locator('[data-studio-inspector-primary-tab="properties"]').filter({ visible: true }));
  const fill = page.getByRole("tab", { name: "채우기·선화", exact: true }).filter({ visible: true });
  await clickVisible(fill);
  const launcher = page.locator('[data-studio-clean-pen-launch="true"]').filter({ visible: true });
  await expect(launcher).toBeEnabled({ timeout: 10_000 }); await clickVisible(launcher);
  const dialog = page.locator('[data-studio-clean-pen-dialog="true"]');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.locator("output[data-studio-clean-pen-phase]")).toHaveAttribute("data-studio-clean-pen-phase", "ready", { timeout: 60_000 });
  await expect(dialog.locator('[data-studio-clean-pen-surface="true"]')).toHaveAttribute("aria-disabled", "false", { timeout: 30_000 });
  return dialog;
}

async function downloadNativePng(page: Page, info: TestInfo, layerId: string): Promise<string> {
  await closeInspector(page); await closeProjectTools(page);
  await openStudioLayerNavigator(page, 30_000);
  const row = page.locator('[id=' + JSON.stringify("studio-layer-" + layerId) + ']');
  await expect(row).toBeVisible({ timeout: 10_000 }); await row.focus(); await row.press("Enter");
  await expect(row).toHaveAttribute("aria-selected", "true");
  await closeInspector(page);
  const panel = await openStudioExportPanel(page);
  const section = panel.locator('[data-studio-export-section="image-layers"]');
  await expect(section).toHaveCount(1, { timeout: 10_000 });
  await expandDetailsAncestors(section);
  if (await section.getAttribute("open") === null) await clickVisible(section.locator(":scope > summary"));
  await confirmFixtureEditingRights(section);
  const action = section.getByRole("button", { name: "선택 이미지 원본 크기 PNG", exact: true });
  await expect(action).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), clickVisible(action)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath("clean-pen-applied-native.png"); await download.saveAs(path);
  const bytes = await readFile(path);
  expect(Array.from(bytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  if (await panel.isVisible()) {
    const close = panel.getByRole("button", { name: "닫기", exact: true }).filter({ visible: true });
    await expect(close).toHaveCount(1, { timeout: 10_000 }); await clickVisible(close);
    await expect(panel).toBeHidden({ timeout: 10_000 });
  }
  return "data:image/png;base64," + bytes.toString("base64");
}

async function nativePoint(surface: Locator, pixel: { x: number; y: number }): Promise<{ x: number; y: number }> {
  await expect(surface).toBeVisible({ timeout: 10_000 });
  return surface.evaluate((element, point) => {
    const width = Number(element.getAttribute("data-native-width"));
    const height = Number(element.getAttribute("data-native-height"));
    const bounds = element.getBoundingClientRect();
    if (!(width > 0 && height > 0 && bounds.width > 0 && bounds.height > 0)) throw new Error("실제 native 표면 크기가 없습니다.");
    const scale = Math.min(bounds.width / width, bounds.height / height);
    const x = bounds.left + (bounds.width - width * scale) / 2 + point.x * scale;
    const y = bounds.top + (bounds.height - height * scale) / 2 + point.y * scale;
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(hit === element || element.contains(hit))) throw new Error("포인터 좌표가 실제 선 정리 표면에 닿지 않습니다.");
    return { x, y };
  }, pixel);
}

async function drawPath(page: Page, dialog: Locator, info: TestInfo): Promise<string> {
  await dialog.getByLabel("그리는 선 굵기", { exact: true }).fill("8");
  await dialog.getByLabel("지우는 범위", { exact: true }).fill("48");
  await dialog.getByLabel("선 색상", { exact: true }).fill(RESULT_COLOR);
  const surface = dialog.locator('[data-studio-clean-pen-surface="true"]');
  await expect(surface).toHaveAttribute("aria-disabled", "false", { timeout: 30_000 });
  const originalPreview = await surface.locator("img").getAttribute("src");
  const start = await nativePoint(surface, PATH_START); const end = await nativePoint(surface, PATH_END);
  const status = dialog.locator("output[data-studio-clean-pen-phase]");
  const beforeCount = Number(await status.getAttribute("data-studio-clean-pen-strokes"));
  if (!Number.isSafeInteger(beforeCount)) throw new Error("완료된 획 수가 없습니다.");
  if ((page.viewportSize()?.width ?? 1440) < 768) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...start, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
      for (let step = 1; step <= 16; step += 1) {
        const x = start.x + (end.x - start.x) * step / 16;
        const y = start.y + (end.y - start.y) * step / 16;
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
      }
      // 손을 놓기 전에는 안내선만 보이고 PNG 결과가 바뀌지 않는다.
      expect(await surface.locator("img").getAttribute("src")).toBe(originalPreview);
      await expect(status).toHaveAttribute("data-studio-clean-pen-strokes", String(beforeCount));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await cdp.detach(); }
  } else {
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 16 });
    expect(await surface.locator("img").getAttribute("src")).toBe(originalPreview);
    await expect(status).toHaveAttribute("data-studio-clean-pen-strokes", String(beforeCount));
    await page.mouse.up();
  }
  await expect(status).toHaveAttribute("data-studio-clean-pen-strokes", String(beforeCount + 1), { timeout: 60_000 });
  await expect(status).toHaveAttribute("data-studio-clean-pen-phase", "ready");
  await expect(dialog.getByRole("button", { name: "새 레이어로 적용", exact: true })).toBeEnabled({ timeout: 30_000 });
  const png = text(await surface.locator("img").getAttribute("src"));
  expect(png.startsWith("data:image/png;base64,")).toBe(true);
  await info.attach("clean-pen-path", { body: JSON.stringify({ start, end, nativeStart: PATH_START,
    nativeEnd: PATH_END, penWidth: 8, eraseWidth: 48, beforeCount, status: await status.textContent() }), contentType: "application/json" });
  return png;
}

async function pixelFacts(page: Page, original: string, output: string) {
  return page.evaluate(async ({ source, candidate }) => {
    async function pixels(src: string) {
      const image = new Image(); image.src = src; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d"); if (!context) throw new Error("PNG 픽셀 읽기 표면이 없습니다.");
      context.drawImage(image, 0, 0);
      return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
    }
    const before = await pixels(source); const after = await pixels(candidate);
    const read = (data: Uint8ClampedArray, width: number, x: number, y: number) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));
    let totalChanged = 0; let outsideChanged = 0; let outsideMaxDelta = 0;
    if (before.width === after.width && before.height === after.height) {
      for (let y = 0; y < before.height; y += 1) for (let x = 0; x < before.width; x += 1) {
        const outside = !(x >= 112 && x <= 608 && y >= 212 && y <= 268);
        const offset = (y * before.width + x) * 4;
        let changed = false;
        for (let channel = 0; channel < 4; channel += 1) {
          const delta = Math.abs(before.data[offset + channel] - after.data[offset + channel]);
          if (outside) outsideMaxDelta = Math.max(outsideMaxDelta, delta);
          changed ||= delta !== 0;
        }
        if (changed) { totalChanged += 1; if (outside) outsideChanged += 1; }
      }
    }
    return {
      before: { width: before.width, height: before.height }, after: { width: after.width, height: after.height },
      totalChanged, outsideChanged, outsideMaxDelta,
      originalUpperGap: read(before.data, before.width, 360, 225), originalLowerGap: read(before.data, before.width, 360, 255),
      upperGap: read(after.data, after.width, 360, 225), lowerGap: read(after.data, after.width, 360, 255),
      center: read(after.data, after.width, 360, 240), lineAbove: read(after.data, after.width, 360, 200),
      lineBelow: read(after.data, after.width, 360, 280), transparent: read(after.data, after.width, 40, 400),
    };
  }, { source: original, candidate: output });
}

async function assertPixels(page: Page, info: TestInfo, original: string, output: string, name: string): Promise<void> {
  const facts = await pixelFacts(page, original, output);
  await info.attach(name + "-pixel-facts", { body: JSON.stringify(facts), contentType: "application/json" });
  await info.attach(name + ".png", { body: Buffer.from(output.split(",")[1] ?? "", "base64"), contentType: "image/png" });
  expect(facts.before).toEqual({ width: NATIVE_WIDTH, height: NATIVE_HEIGHT });
  expect(facts.after).toEqual(facts.before);
  expect(facts.outsideChanged).toBe(0); expect(facts.outsideMaxDelta).toBe(0);
  expect(facts.originalUpperGap[3]).toBe(255); expect(facts.originalLowerGap[3]).toBe(255);
  expect(facts.upperGap[3]).toBeLessThanOrEqual(1); expect(facts.lowerGap[3]).toBeLessThanOrEqual(1);
  expect(facts.center[3]).toBeGreaterThanOrEqual(240);
  for (const [channel, expected] of [224, 32, 64].entries()) expect(Math.abs(facts.center[channel] - expected)).toBeLessThanOrEqual(2);
  expect(facts.lineAbove).toEqual([17, 17, 17, 255]); expect(facts.lineBelow).toEqual([17, 17, 17, 255]);
  expect(facts.transparent).toEqual([0, 0, 0, 0]);
}

async function inspectDialog(page: Page, info: TestInfo, dialog: Locator, label: string): Promise<void> {
  const geometry = await dialog.evaluate(element => {
    const controls = Array.from(element.querySelectorAll("button,input")).filter(control => control.getBoundingClientRect().width > 0)
      .map(control => { const bounds = control.getBoundingClientRect(); return {
        tag: control.tagName, label: control.getAttribute("aria-label") ?? control.closest("label")?.textContent ?? control.textContent,
        width: bounds.width, height: bounds.height,
      }; });
    return { controls, viewportOverflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      dialogOverflow: Math.max(0, element.scrollWidth - element.clientWidth) };
  });
  expect(geometry.viewportOverflow).toBe(0); expect(geometry.dialogOverflow).toBe(0);
  expect(geometry.controls.length).toBeGreaterThanOrEqual(7);
  for (const control of geometry.controls) {
    expect(control.width, String(control.label)).toBeGreaterThanOrEqual(44);
    expect(control.height, String(control.label)).toBeGreaterThanOrEqual(44);
  }
  const contrast = await new AxeBuilder({ page }).include('[data-studio-clean-pen-dialog="true"]').withRules(["color-contrast"]).analyze();
  await info.attach(label + "-new-dialog-a11y", { body: JSON.stringify({ geometry, violations: contrast.violations,
    incomplete: contrast.incomplete }), contentType: "application/json" });
  expect(contrast.violations).toEqual([]); expect(contrast.incomplete).toEqual([]);
  await dialog.locator('[data-studio-clean-pen-surface="true"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath(label + "-preview.png") });
  await dialog.getByRole("button", { name: "새 레이어로 적용", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath(label + "-controls.png") });
}

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  await warmUpEditor(browser, baseURL);
});

for (const width of [1440, 375]) {
  const mobile = width < 768;
  test.describe(width + "px 이미지 선 정리 펜", () => {
    test.use({ viewport: { width, height: mobile ? 812 : 900 }, isMobile: mobile, hasTouch: mobile, actionTimeout: 10_000 });
    test("native 픽셀과 알파를 보존하며 미리보기는 문서 밖에서, 적용은 한 번의 undo/redo로 처리한다", async ({ page }, info) => {
      test.setTimeout(360_000);
      const errors: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [];
      const offlineResponses = new Set<string>();
      const failedRequests: { url: string; error: string | null }[] = [];
      const unexpectedConsoleErrors = () => consoleErrors.filter(error => !(offlineResponses.has(error.url)
        && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
      page.on("response", response => {
        const url = new URL(response.url());
        // 정본 오프라인 fixture에서 실제 관측한 같은 origin의 API URL만 예외 목록에 넣는다.
        if (response.status() === 503 && url.origin === new URL(page.url()).origin && url.pathname.startsWith("/api/")) {
          offlineResponses.add(response.url());
        }
      });
      page.on("requestfailed", request => failedRequests.push({ url: request.url(), error: request.failure()?.errorText ?? null }));
      try {
        await installGuestOfflineEnvironment(page, { dismissStartDock: true });
        const onboarding = page.getByRole("dialog").filter({
          has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }),
        });
        await page.addLocatorHandler(onboarding, async () => {
          await clickVisible(onboarding.locator('button[aria-label="나중에 설정"]'));
        });
        await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
        await page.locator(mobile ? '[data-studio-clarity-more-trigger="true"]'
          : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]')
          .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
        await expect(page.locator("[data-studio-canvas-viewport]").first())
          .toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 60_000 });
        const empty = await projectBackup(page, info, "before-import.json");
        expect(currentImages(empty)).toHaveLength(0);
        const fixture = await fixturePng(page); await importFixture(page, fixture);
        const before = await projectBackup(page, info, "before-clean-pen.json");
        const [source] = currentImages(before); expect(currentImages(before)).toHaveLength(1);
        if (!source) throw new Error("실제 가져온 이미지가 없습니다.");
        const sourceId = text(source.id);

        let dialog = await openCleanPen(page, sourceId);
        const prepared = text(await dialog.locator('[data-studio-clean-pen-surface="true"] img').getAttribute("src"));
        expect((await pixelFacts(page, fixture, prepared)).totalChanged).toBe(0);
        const firstPreview = await drawPath(page, dialog, info);
        await assertPixels(page, info, fixture, firstPreview, "first-preview");
        await clickVisible(dialog.getByRole("button", { name: "마지막 선 되돌리기", exact: true }));
        await expect(dialog.locator("output[data-studio-clean-pen-phase]")).toHaveAttribute("data-studio-clean-pen-strokes", "0");
        await expect(dialog.getByRole("button", { name: "새 레이어로 적용", exact: true })).toBeDisabled();
        const reverted = text(await dialog.locator('[data-studio-clean-pen-surface="true"] img').getAttribute("src"));
        expect(reverted).toBe(prepared);
        expect((await pixelFacts(page, fixture, reverted)).totalChanged).toBe(0);
        await drawPath(page, dialog, info);
        await inspectDialog(page, info, dialog, "clean-pen-" + width);
        await clickVisible(dialog.getByRole("button", { name: "닫기", exact: true }));
        await expect(dialog).toHaveCount(0, { timeout: 10_000 });
        expect((await projectBackup(page, info, "cancel-keeps-document.json")).pagesList).toEqual(before.pagesList);

        // 미리보기·로컬 되돌리기·닫기 뒤 첫 Undo는 여전히 원래 이미지 가져오기다.
        await closeInspector(page); await clickVisible(await enabledStudioHistoryControl(page, "undo"));
        expect((await projectBackup(page, info, "undo-import-after-preview.json")).pagesList).toEqual(empty.pagesList);
        await clickVisible(await enabledStudioHistoryControl(page, "redo"));
        expect((await projectBackup(page, info, "redo-import-after-preview.json")).pagesList).toEqual(before.pagesList);

        dialog = await openCleanPen(page, sourceId);
        const approvedPreview = await drawPath(page, dialog, info);
        await assertPixels(page, info, fixture, approvedPreview, "approved-preview");
        await clickVisible(dialog.getByRole("button", { name: "새 레이어로 적용", exact: true }));
        await expect(dialog).toHaveCount(0, { timeout: 10_000 });
        const applied = await projectBackup(page, info, "applied-new-image.json");
        const images = currentImages(applied); expect(images).toHaveLength(2);
        const original = images.find(image => image.id === sourceId);
        const output = images.find(image => image.id !== sourceId);
        expect(original).toEqual({ ...source, hidden: true });
        if (!output) throw new Error("새 PNG 결과 레이어가 없습니다.");
        for (const property of ["x", "y", "width", "height", "rotation", "opacity"]) {
          expect(output[property], property).toEqual(source[property]);
        }
        expect(output.hidden ?? false).toBe(false);
        expect(output).not.toHaveProperty("normalLighting");
        expect(output).not.toHaveProperty("normalLightingAttachment");
        expect(output).not.toHaveProperty("autoColorLayerPair");
        const native = await downloadNativePng(page, info, text(output.id));
        await assertPixels(page, info, fixture, native, "applied-native-source");
        expect((await pixelFacts(page, approvedPreview, native)).totalChanged).toBe(0);
        expect((await projectBackup(page, info, "after-native-export.json")).pagesList).toEqual(applied.pagesList);

        await closeInspector(page); await clickVisible(await enabledStudioHistoryControl(page, "undo"));
        expect((await projectBackup(page, info, "single-undo-apply.json")).pagesList).toEqual(before.pagesList);
        await clickVisible(await enabledStudioHistoryControl(page, "redo"));
        expect((await projectBackup(page, info, "single-redo-apply.json")).pagesList).toEqual(applied.pagesList);
        expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
        expect(errors).toEqual([]); expect(unexpectedConsoleErrors()).toEqual([]);
      } finally {
        await info.attach("clean-pen-runtime-diagnostics", { body: JSON.stringify({ errors, consoleErrors,
          offlineResponses: [...offlineResponses], unexpectedConsoleErrors: unexpectedConsoleErrors(), failedRequests }), contentType: "application/json" });
      }
    });
  });
}
