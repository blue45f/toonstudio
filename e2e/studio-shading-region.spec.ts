import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import {
  activate, backup, history, historyDepth, images, importPng,
} from "./helpers/studio-auto-color-workflow";
import { installGuestOfflineEnvironment, warmUpEditor } from "./helpers/studio-editor-a11y";
import { verifyShadingContrast } from "./helpers/studio-shading-accessibility";
import {
  decodedRasterIdentity, drawRegion, nativePng, openShading, regionFixture, regionStatus, shadingPixels,
  SHADING_REGION_HEIGHT, SHADING_REGION_WIDTH,
} from "./helpers/studio-shading-region";

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  await warmUpEditor(browser, baseURL);
});

for (const [width, height] of [[1440, 900], [375, 812]]) {
  const mobile = width < 768;
  test.describe(width + "px 명암 적용 영역", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
      locale: "ko-KR", reducedMotion: "reduce", actionTimeout: 10_000 });
    test("실제 라소와 배경 제외를 PNG 알파에 반영하고 취소·빈 선택·단일 기록을 보존한다", async ({ page }, info) => {
      test.setTimeout(360_000);
      const pageErrors: string[] = [], executionRequests: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [], offlineResponses = new Set<string>();
      page.on("pageerror", error => pageErrors.push(error.message));
      page.on("console", message => {
        if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url });
      });
      page.on("response", response => {
        if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) offlineResponses.add(response.url());
      });
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (/\.onnx$/iu.test(path) || request.method() === "POST"
          && (/^\/api\/.*(?:generate|relight|depth|comfy)/iu.test(path) || /\/(?:ai|studio-ai)(?:\/|$)/u.test(path))) {
          executionRequests.push(request.url());
        }
      });
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
      await page.locator(mobile ? '[data-studio-clarity-more-trigger="true"]'
        : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]')
        .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
      await backup(page, info, "empty-before-region-input.json");

      const png = await regionFixture(page);
      const encoded = png.split(",")[1]; if (!encoded) throw new Error("원본 PNG가 없습니다.");
      const sourceId = await importPng(page, png, "shading-region-source.png");
      const before = await backup(page, info, "before-shading-region.json");
      expect(images(before)).toHaveLength(1);
      const source = images(before).find(image => image.id === sourceId);
      if (!source) throw new Error("가져온 원본이 없습니다.");
      const initialDepth = await historyDepth(page);
      let panel = await openShading(page, sourceId);
      const coverage = panel.getByRole("slider", { name: "음영 경계", exact: true });
      await coverage.press("End");
      await expect(coverage).toHaveValue("100");
      const apply = panel.getByRole("button", { name: "명암 레이어 만들기", exact: true });

      // 완료된 빈 선택은 전체 영역으로 자동 복귀하거나 문서를 변경하지 않는다.
      await drawRegion(page, panel, "empty");
      await expect(apply).toBeDisabled();
      expect(await historyDepth(page)).toBe(initialDepth);
      await drawRegion(page, panel, "rectangle");
      await expect(apply).toBeEnabled();

      // 모바일은 실제 touchCancel, 데스크톱은 드래그 중 실제 취소 단추의 키보드 실행이다.
      await drawRegion(page, panel, "cancel");
      await expect(apply).toBeEnabled();
      expect(await historyDepth(page)).toBe(initialDepth);
      const region = panel.locator('[data-studio-shading-region="true"]');
      await activate(region.getByRole("checkbox", { name: "가장자리와 이어진 단색 배경 제외", exact: true }));
      await expect(region.getByRole("checkbox", { name: "가장자리와 이어진 단색 배경 제외", exact: true })).toBeChecked();
      await expect(region.getByLabel("제외할 배경색", { exact: true })).toHaveValue("#ffffff");
      await expect(region.getByRole("slider", { name: "배경색 허용 범위", exact: true })).toHaveValue("0");

      const allButton = region.getByRole("button", { name: "전체 영역", exact: true });
      expect((await allButton.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      const backgroundToggle = region.getByRole("checkbox", { name: "가장자리와 이어진 단색 배경 제외", exact: true });
      expect((await backgroundToggle.locator("xpath=..").boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      const audit = await new AxeBuilder({ page }).include('[data-studio-shading-region="true"]')
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(audit.violations).toEqual([]);
      const contrastMeasured = await verifyShadingContrast(page, audit.incomplete);
      await info.attach("shading-region-a11y", { body: JSON.stringify({ ...audit, contrastMeasured }), contentType: "application/json" });
      await region.locator('[data-studio-shading-region-canvas="true"]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("shading-lasso-" + width + ".png") });
      await backgroundToggle.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("shading-background-controls-" + width + ".png") });
      expect(await historyDepth(page)).toBe(initialDepth);

      await activate(apply);
      await expect.poll(() => historyDepth(page), { timeout: 30_000 }).toBe(initialDepth + 1);
      await expect(panel).toContainText("그림자·빛 레이어를 만들었어요. 되돌리기 한 번으로 지워져요.", { timeout: 30_000 });
      const after = await backup(page, info, "shading-region-applied.json");
      const allImages = images(after);
      expect(allImages).toHaveLength(3);
      expect(allImages.find(image => image.id === sourceId)).toEqual(source);
      const outputs = allImages.filter(image => image.id !== sourceId);
      const shadow = outputs.find(image => image.blendMode === "multiply");
      const light = outputs.find(image => image.blendMode === "screen");
      if (!shadow || !light) throw new Error("실제 그림자·빛 출력이 없습니다.");
      expect(shadow.clipBelow).toBe(true);
      for (const output of outputs) {
        expect([output.x, output.y, output.width, output.height, output.rotation ?? 0])
          .toEqual([source.x, source.y, source.width, source.height, source.rotation ?? 0]);
        expect(output.src).not.toBe(source.src);
      }

      const shadowBytes = await nativePng(page, shadow, info, "shading-region-shadow.png");
      const lightBytes = await nativePng(page, light, info, "shading-region-light.png");
      const originalBytes = await nativePng(page, source, info, "shading-region-original.png");
      const inputBytes = Buffer.from(encoded, "base64");
      expect(source.src).toBe(png);
      // Native-size PNG is re-encoded. Compare exact decoded RGBA, not container bytes.
      expect(await decodedRasterIdentity(page, originalBytes)).toEqual(await decodedRasterIdentity(page, inputBytes));
      const shadowFacts = await shadingPixels(page, shadowBytes), lightFacts = await shadingPixels(page, lightBytes);
      for (const facts of [shadowFacts, lightFacts]) {
        expect([facts.width, facts.height]).toEqual([SHADING_REGION_WIDTH, SHADING_REGION_HEIGHT]);
        expect(facts.outsideAlpha).toBe(0);
        expect(facts.insideAlpha).toBeGreaterThan(0);
        expect(facts.transparentHoleAlpha).toBe(0);
        expect(facts.insideBackground[3]).toBe(0);
        expect(facts.outsideSelection[3]).toBe(0);
      }
      // 닫힌 내부의 흰색은 배경색과 같아도 제외하지 않는다.
      expect(shadowFacts.insideWhite[3]).toBe(140);
      expect((await backup(page, info, "after-shading-png-downloads.json")).pagesList).toEqual(after.pagesList);
      expect(await historyDepth(page)).toBe(initialDepth + 1);
      await history(page, "undo");
      expect((await backup(page, info, "shading-region-single-undo.json")).pagesList).toEqual(before.pagesList);
      await history(page, "redo");
      expect((await backup(page, info, "shading-region-single-redo.json")).pagesList).toEqual(after.pagesList);

      // 이전 대상의 빈 영역이 다른 이미지로 전파되지 않는다. 실제 레이어 탐색기만 사용한다.
      panel = await openShading(page, sourceId);
      await drawRegion(page, panel, "empty");
      await expect(panel.getByRole("button", { name: "명암 레이어 만들기", exact: true })).toBeDisabled();
      panel = await openShading(page, light.id);
      await expect(regionStatus(panel)).toHaveText("전체 영역");
      await expect(panel.getByRole("button", { name: "명암 레이어 만들기", exact: true })).toBeEnabled();
      expect((await backup(page, info, "shading-region-target-switch.json")).pagesList).toEqual(after.pagesList);
      expect(await historyDepth(page)).toBe(initialDepth + 1);
      await info.attach("shading-region-pixel-evidence", { body: JSON.stringify({
        viewport: { width, height }, sourceId, outputIds: outputs.map(image => image.id), initialDepth,
        shadowFacts, lightFacts, originalPngBytesPreserved: true,
        cancelInput: mobile ? "trusted touchCancel" : "keyboard cancel button during mouse drag",
      }), contentType: "application/json" });
      expect(executionRequests).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(consoleErrors.filter(error => !(offlineResponses.has(error.url)
        && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"))).toEqual([]);
    });
  });
}
