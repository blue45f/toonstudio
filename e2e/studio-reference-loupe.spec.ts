import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";

import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";

interface RuntimeEvidence {
  readonly console: { type: string; text: string; url: string }[];
  readonly errors: string[];
  readonly offlineResponses: Set<string>;
}
const runtime = new WeakMap<Page, RuntimeEvidence>();
test.beforeEach(async ({ page }) => {
  const state: RuntimeEvidence = { console: [], errors: [], offlineResponses: new Set() };
  runtime.set(page, state);
  page.on("pageerror", error => state.errors.push(error.message));
  page.on("console", message => {
    if (["error", "warning"].includes(message.type())) state.console.push({ type: message.type(), text: message.text(), url: message.location().url });
  });
  page.on("response", response => {
    if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) state.offlineResponses.add(response.url());
  });
});
test.afterEach(async ({ page }, info) => {
  const state = runtime.get(page);
  const unexpectedConsole = (state?.console ?? []).filter(message => message.type === "error" && !(state?.offlineResponses.has(message.url)
    && message.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
  await info.attach("runtime-console-check", { body: JSON.stringify({ unexpectedConsole, pageErrors: state?.errors }), contentType: "application/json" });
  if (info.status !== info.expectedStatus || unexpectedConsole.length || state?.errors.length) {
    const startupResources = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(entry => /sqlite|opfs|wasm|studio-local-database/iu.test(entry.name))
      .map(entry => ({ url: entry.name, startTime: entry.startTime, duration: entry.duration })).slice(0, 100))
      .catch((error: unknown) => ({ unavailable: String(error) }));
    await info.attach("failure-startup-diagnostics", { body: JSON.stringify({ console: state?.console, startupResources }), contentType: "application/json" });
  }
  expect(unexpectedConsole).toEqual([]); expect(state?.errors).toEqual([]);
});

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("원고 객체 형식 오류");
  return Object.fromEntries(Object.entries(value));
}

async function clickVisible(target: Locator) {
  await expect(target).toBeVisible({ timeout: 10_000 });
  if ((target.page().viewportSize()?.width ?? 1440) < 768) await target.tap({ timeout: 10_000 });
  else await target.click({ timeout: 10_000 });
}

async function closeProjectTools(page: Page) {
  const close = page.getByRole("button", { name: "프로젝트 도구 닫기", exact: true }).filter({ visible: true });
  if (await close.count()) await clickVisible(close);
}

async function backup(page: Page, info: TestInfo, name: string) {
  const menu = await openStudioMainMenu(page, "file");
  const action = menu.locator('[data-studio-menu-item-id="export-json"]');
  await expect(action).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    clickVisible(action),
  ]);
  expect(await download.failure()).toBeNull();
  const file = info.outputPath(name); await download.saveAs(file);
  const envelope = record(JSON.parse(await readFile(file, "utf8")));
  expect(record(envelope.format).id).toBe("toonstudio.studio-project");
  await closeProjectTools(page);
  return record(record(envelope.payload).data);
}

/** 화면의 실제 object-contain 이미지에서 픽셀 가운데로 이동한다. 앱 상태를 주입하지 않는다. */
async function pixelPoint(image: Locator, x: number, y: number) {
  return image.evaluate((element, pixel) => {
    if (!(element instanceof HTMLImageElement)) throw new Error("참고 이미지 요소 없음");
    const rect = element.getBoundingClientRect();
    const scale = Math.min(rect.width / element.naturalWidth, rect.height / element.naturalHeight);
    const point = { x: rect.left + (rect.width - element.naturalWidth * scale) / 2 + (pixel.x + 0.5) * scale,
      y: rect.top + (rect.height - element.naturalHeight * scale) / 2 + (pixel.y + 0.5) * scale };
    const board = element.closest("[data-reference-board-canvas]")?.getBoundingClientRect();
    const hit = document.elementFromPoint(point.x, point.y);
    if (!board || point.x < board.left || point.x >= board.right || point.y < board.top || point.y >= board.bottom
      || !hit || !element.closest("button")?.contains(hit)) {
      throw new Error("원본 픽셀 좌표가 실제 보이는 참고 이미지 안에 없습니다: " + JSON.stringify({
        point, image: rect.toJSON(), board: board?.toJSON(), hit: hit?.outerHTML.slice(0, 400),
      }));
    }
    return point;
  }, { x, y });
}

async function expectLoupeContrast(page: Page) {
  const loupe = page.locator('[data-studio-eyedropper-loupe="true"]');
  await expect(loupe).toBeVisible({ timeout: 10_000 });
  const contrast = await new AxeBuilder({ page }).include('[data-studio-eyedropper-loupe="true"]').withRules(["color-contrast"]).analyze();
  expect(contrast.violations).toEqual([]);
  await expect(loupe).toBeVisible({ timeout: 10_000 });
}

async function loupePixel(loupe: Locator) {
  return loupe.evaluate(element => {
    const canvas = element.querySelector("canvas");
    const marker = canvas?.nextElementSibling;
    if (!canvas || !(marker instanceof HTMLElement)) throw new Error("실제 확대경 표면 없음");
    const context = canvas.getContext("2d"); if (!context) throw new Error("확대경 픽셀 읽기 실패");
    return [...context.getImageData(Math.floor(parseFloat(marker.style.left)), Math.floor(parseFloat(marker.style.top)), 1, 1).data];
  });
}

for (const width of [1440, 375]) {
  const mobile = width < 768;
  test.describe(width + "px 참고 원본 확대경", () => {
    test.use({ viewport: { width, height: mobile ? 812 : 900 }, isMobile: mobile, hasTouch: mobile, actionTimeout: 10_000 });
    test("원본 확대·정확 색 선택·종료는 원고와 참고 배치를 바꾸지 않는다", async ({ page }, info) => {
      test.setTimeout(180_000);
      const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
      await page.locator(mobile ? '[data-studio-clarity-more-trigger="true"]'
        : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]')
        .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
      const referenceMenu = await openStudioMainMenu(page, "window");
      await clickVisible(referenceMenu.locator('[data-studio-menu-item-id="reference-window"]'));
      await closeProjectTools(page);
      const panel = page.locator('[data-studio-reference-canvas="true"]').filter({ visible: true });
      await expect(panel).toBeVisible({ timeout: 30_000 });
      // 작은 기본 창에서 이미지 가운데가 잘리지 않도록 공개 키보드 크기 조절을 사용한다.
      const resize = panel.getByRole("button", { name: "패널 크기 조절 (방향키로도 조절 가능, 더블클릭으로 기본 크기)", exact: true });
      await expect(resize).toBeVisible({ timeout: 10_000 });
      for (let step = 0; step < 8; step += 1) await resize.press("Shift+ArrowDown", { timeout: 10_000 });
      const panelBounds = await panel.boundingBox();
      expect(panelBounds?.height).toBeGreaterThanOrEqual(480);
      expect((panelBounds?.y ?? 0) + (panelBounds?.height ?? 0)).toBeLessThanOrEqual(mobile ? 812 : 900);
      const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = canvas.height = 16;
        const context = canvas.getContext("2d"); if (!context) throw new Error("PNG 준비 실패");
        const pixels = context.createImageData(16, 16);
        for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) pixels.data.set([x * 10, y * 10, 128, 255], (y * 16 + x) * 4);
        context.putImageData(pixels, 0, 0); return canvas.toDataURL("image/png");
      });
      await panel.getByLabel("참고 이미지 파일 선택", { exact: true }).setInputFiles({
        name: "reference-pixels.png", mimeType: "image/png", buffer: Buffer.from(png.split(",")[1], "base64"),
      });
      const source = panel.locator('[data-reference-board-canvas] > button img');
      await expect(source).toHaveCount(1, { timeout: 30_000 });
      await expect.poll(() => source.evaluate(element => element instanceof HTMLImageElement && element.naturalWidth)).toBe(16);
      const before = await backup(page, info, "before-reference-pick.json");
      const referenceBoard = record(before.referenceBoard);
      expect(referenceBoard.version).toBe(1);
      if (!Array.isArray(referenceBoard.items)) throw new Error("백업에 참고 배치 항목이 없습니다.");
      expect(referenceBoard.items).toHaveLength(1);
      const referenceAsset = record(record(referenceBoard.items[0]).asset);
      expect(referenceAsset).toMatchObject({ width: 16, height: 16 });
      expect(referenceAsset.sha256).toMatch(/^sha256:[a-f0-9]{64}$/u);
      const swatch = page.locator('[data-studio-color-swatch-ring="true"] .studio-drawing-color-swatch-fill, [data-studio-rail-tool-id="color"] .studio-drawing-clarity-swatch, [data-studio-dock-primary-chip="true"]')
        .filter({ visible: true }).first();
      await expect(swatch).toBeVisible({ timeout: 10_000 });
      const beforeColor = await swatch.evaluate(element => getComputedStyle(element).backgroundColor);
      await clickVisible(panel.getByRole("button", { name: "선택 이미지 속성", exact: true }));
      const start = panel.getByRole("button", { name: "참고 이미지 스포이드 켜기", exact: true });
      await expect(start).toBeEnabled({ timeout: 30_000 }); await clickVisible(start);
      const exit = panel.getByRole("button", { name: "참고 이미지 스포이드 끄기", exact: true });
      await expect(exit).toBeVisible({ timeout: 10_000 });
      expect((await exit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await expect(source.locator("xpath=..")).toHaveCSS("touch-action", "none", { timeout: 10_000 });
      const point = await pixelPoint(source, 8, 8);
      const loupe = page.locator('[data-studio-eyedropper-loupe="true"]');
      if (mobile) {
        const pointerEvidence: string[] = [];
        page.on("console", message => { if (message.text().startsWith("reference-pointer-diagnostic ")) pointerEvidence.push(message.text()); });
        // 실제 브라우저 이벤트를 수동적으로 관찰한다. 이벤트·문서·선택 상태를 변경하지 않는다.
        await page.evaluate(() => {
          const source = document.querySelector('[data-reference-board-canvas] > button');
          const observer = (event: Event) => {
            const target = event.target instanceof Element ? event.target : null;
            console.debug("reference-pointer-diagnostic " + JSON.stringify({
              type: event.type, now: performance.now(), target: target?.tagName, label: target?.getAttribute("aria-label"),
              sourceConnected: source?.isConnected, sourceRect: source?.getBoundingClientRect().toJSON(),
              boardRect: source?.closest("[data-reference-board-canvas]")?.getBoundingClientRect().toJSON(),
              touchAction: source ? getComputedStyle(source).touchAction : null,
              active: document.activeElement?.getAttribute("aria-label"),
              pointer: event instanceof PointerEvent ? { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY,
                captured: source?.hasPointerCapture(event.pointerId) } : null,
              loupeVisible: Boolean(document.querySelector('[data-studio-eyedropper-loupe="true"]')),
            }));
          };
          for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "gotpointercapture", "lostpointercapture", "pointerleave", "blur", "contextmenu"]) {
            document.addEventListener(type, observer, { capture: true, passive: true });
          }
        });
        const input = await page.context().newCDPSession(page);
        try {
          await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: point.x, y: point.y, id: 1 }] });
          await expect(loupe).toBeVisible({ timeout: 10_000 });
          await expect(loupe).toContainText("원본 픽셀");
          await expect(loupe).toContainText("X 8 · Y 8");
          expect(await loupePixel(loupe)).toEqual([80, 80, 128, 255]);
          const last = await pixelPoint(source, 4, 4);
          await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: last.x, y: last.y, id: 1 }] });
          await expect(loupe).toContainText("#282880", { timeout: 10_000 });
          await expect(loupe).toContainText("X 4 · Y 4", { timeout: 10_000 });
          expect(await loupePixel(loupe)).toEqual([40, 40, 128, 255]);
          await expectLoupeContrast(page);
          await page.screenshot({ path: info.outputPath("reference-loupe-touch.png") });
          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await expect(loupe).toHaveCount(0, { timeout: 10_000 });
          await expect(swatch).toHaveCSS("background-color", "rgb(40, 40, 128)");
          expect(pointerEvidence.filter(event => event.includes('"type":"pointercancel"'))).toEqual([]);
        } finally {
          await info.attach("reference-touch-events", { body: JSON.stringify(pointerEvidence), contentType: "application/json" });
          await input.detach();
        }
      } else {
        await page.mouse.move(point.x, point.y);
        await expect(loupe).toBeVisible({ timeout: 10_000 });
        await expect(loupe).toContainText("원본 픽셀");
        await expect(loupe).toContainText("X 8 · Y 8");
        expect(await loupePixel(loupe)).toEqual([80, 80, 128, 255]);
        await expect(swatch).toHaveCSS("background-color", beforeColor);
        const bounds = await loupe.boundingBox();
        expect(bounds?.x).toBeGreaterThanOrEqual(0);
        expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
        await expectLoupeContrast(page);
        await page.screenshot({ path: info.outputPath("reference-loupe-desktop.png") });
        await page.mouse.click(point.x, point.y);
        await expect(swatch).toHaveCSS("background-color", "rgb(80, 80, 128)");
      }
      await clickVisible(exit); await expect(loupe).toHaveCount(0);
      await clickVisible(start); await expect(exit).toBeFocused({ timeout: 10_000 }); await page.keyboard.press("Escape");
      await expect(start).toBeVisible({ timeout: 10_000 });
      await expect(loupe).toHaveCount(0);
      const after = await backup(page, info, "after-reference-pick.json");
      expect(after.pagesList).toEqual(before.pagesList);
      expect(after.referenceBoard).toEqual(before.referenceBoard);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      expect(errors).toEqual([]);
    });
  });
}
