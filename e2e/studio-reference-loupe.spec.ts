import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu, waitForStudioShellHydration } from "../scripts/lib/studio-shell-interactions";

import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("원고 객체 형식 오류");
  return Object.fromEntries(Object.entries(value));
}

async function backup(page: Page, info: TestInfo, name: string) {
  const menu = await openStudioMainMenu(page, "file");
  const pending = page.waitForEvent("download", { timeout: 60_000 });
  await menu.locator('[data-studio-menu-item-id="export-json"]').click();
  const download = await pending;
  expect(await download.failure()).toBeNull();
  const file = info.outputPath(name); await download.saveAs(file);
  const envelope = record(JSON.parse(await readFile(file, "utf8")));
  expect(record(envelope.format).id).toBe("toonstudio.studio-project");
  return record(record(envelope.payload).data);
}

/** 화면의 실제 object-contain 이미지에서 픽셀 가운데로 이동한다. 앱 상태를 주입하지 않는다. */
async function pixelPoint(image: Locator, x: number, y: number) {
  return image.evaluate((element, pixel) => {
    if (!(element instanceof HTMLImageElement)) throw new Error("참고 이미지 요소 없음");
    const rect = element.getBoundingClientRect();
    const scale = Math.min(rect.width / element.naturalWidth, rect.height / element.naturalHeight);
    return { x: rect.left + (rect.width - element.naturalWidth * scale) / 2 + (pixel.x + 0.5) * scale,
      y: rect.top + (rect.height - element.naturalHeight * scale) / 2 + (pixel.y + 0.5) * scale };
  }, { x, y });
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
    test.use({ viewport: { width, height: mobile ? 812 : 900 }, isMobile: mobile, hasTouch: mobile });
    test("원본 확대·정확 색 선택·종료는 원고와 참고 배치를 바꾸지 않는다", async ({ page }, info) => {
      test.setTimeout(180_000);
      const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
      await waitForStudioShellHydration(page, 120_000);
      const view = await openStudioMainMenu(page, "view");
      await view.locator('[data-studio-menu-item-id="reference-window"]').click();
      const panel = page.locator('[data-studio-reference-canvas="true"]').filter({ visible: true });
      await expect(panel).toBeVisible({ timeout: 30_000 });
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
      const swatch = page.locator('[data-studio-rail-tool-id="color"] .studio-drawing-clarity-swatch').filter({ visible: true }).first();
      await expect(swatch).toBeVisible({ timeout: 10_000 });
      const beforeColor = await swatch.evaluate(element => getComputedStyle(element).backgroundColor);
      await panel.getByRole("button", { name: "선택 이미지 속성", exact: true }).click();
      const start = panel.getByRole("button", { name: "참고 이미지 스포이드 켜기", exact: true });
      await expect(start).toBeEnabled({ timeout: 30_000 }); await start.click();
      const exit = panel.getByRole("button", { name: "참고 이미지 스포이드 끄기", exact: true });
      await expect(exit).toBeVisible({ timeout: 10_000 });
      expect((await exit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      const point = await pixelPoint(source, 8, 8);
      const loupe = page.locator('[data-studio-eyedropper-loupe="true"]');
      if (mobile) {
        const input = await page.context().newCDPSession(page);
        try {
          await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: point.x, y: point.y, id: 1 }] });
          await expect(loupe).toBeVisible({ timeout: 10_000 });
          await expect(loupe).toContainText("원본 픽셀");
          await expect(loupe).toContainText("X 8 · Y 8");
          expect(await loupePixel(loupe)).toEqual([80, 80, 128, 255]);
          const last = await pixelPoint(source, 4, 4);
          await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: last.x, y: last.y, id: 1 }] });
          await expect(loupe).toContainText("#282880");
          await expect(loupe).toContainText("X 4 · Y 4");
          expect(await loupePixel(loupe)).toEqual([40, 40, 128, 255]);
          await page.screenshot({ path: info.outputPath("reference-loupe-touch.png") });
          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await expect(loupe).toHaveCount(0, { timeout: 10_000 });
          await expect(swatch).toHaveCSS("background-color", "rgb(40, 40, 128)");
        } finally { await input.detach(); }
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
        await page.screenshot({ path: info.outputPath("reference-loupe-desktop.png") });
        await page.mouse.click(point.x, point.y);
        await expect(swatch).toHaveCSS("background-color", "rgb(80, 80, 128)");
      }
      await exit.click(); await expect(loupe).toHaveCount(0);
      await start.click(); await expect(exit).toBeFocused({ timeout: 10_000 }); await page.keyboard.press("Escape");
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
