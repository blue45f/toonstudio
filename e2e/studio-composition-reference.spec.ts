import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioCanvasTools } from "./helpers/studio-canvas-entry";
import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";

/** 실제 포저의 카메라 탭에서 외부 생성 없이 연결 상태·테마·터치 영역을 확인한다. */
for (const [width, height] of [[1440, 900], [375, 812]]) {
  test(`${width}px에서 제작 단계의 포저와 구도 참조 생성 화면에 도달한다`, async ({ page }, info) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await installGuestOfflineEnvironment(page, { dismissStartDock: true });
    const errors: string[] = [];
    const generationRequests: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (request.method() === "POST" && /(?:generate|colorize|images|train|relight)/u.test(new URL(request.url()).pathname)) generationRequests.push(request.url());
    });
    await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
    await waitForStudioCanvasTools(page, page.locator('[data-studio-editor="true"]'), 120_000);
    await page.locator('[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"], [data-studio-clarity-more-trigger="true"]').filter({ visible: true }).first().waitFor({ state: "visible" });
    const menu = await openStudioMainMenu(page, "ai");
    await menu.locator('[data-studio-menu-item-id="ai-assist"]').click();
    const workflow = page.locator('[data-studio-production-workflow="true"]');
    await workflow.getByRole("button", { name: "콘티", exact: true }).click();
    await workflow.getByRole("button", { name: "3D 포즈·카메라 열기", exact: true }).click();
    const poser = page.getByRole("dialog", { name: "3D 데생 인형", exact: true });
    await expect(poser).toBeVisible();
    await poser.getByRole("button", { name: "카메라·캡처", exact: true }).click();
    const selector = '[data-testid="composition-image-assist"]';
    const assist = poser.locator(selector);
    await assist.scrollIntoViewIfNeeded();
    await expect(assist).toBeVisible();
    await assist.locator('a[href="/settings/ai"]').scrollIntoViewIfNeeded();
    await expect(assist.getByRole("link", { name: "이미지 AI 설정", exact: true })).toBeVisible();
    await expect(assist.getByRole("button", { name: "이 구도로 생성하기", exact: true })).toHaveCount(0);
    for (const theme of ["dark", "light", "contrast"]) {
      await page.evaluate(value => {
        document.documentElement.dataset.theme = value === "light" ? "light" : "dark";
        document.documentElement.dataset.designTheme = value;
        document.documentElement.dataset.contrast = value === "contrast" ? "more" : "normal";
      }, theme);
      const geometry = await assist.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), viewport: innerWidth };
      });
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1);
      expect(geometry.overflow).toBeLessThanOrEqual(1);
      const audit = await new AxeBuilder({ page }).include(selector).withRules(["color-contrast"]).analyze();
      await info.attach(`composition-contrast-${theme}`, { body: JSON.stringify({ violations: audit.violations, incomplete: audit.incomplete }), contentType: "application/json" });
      expect(audit.violations).toEqual([]);
      await page.screenshot({ path: info.outputPath(`composition-${width}-${theme}.png`) });
    }
    const controls = await assist.locator("button:not(:disabled), a").evaluateAll(elements => elements.map(element => {
      const box = element.getBoundingClientRect();
      return { label: element.textContent?.trim() ?? "", width: box.width, height: box.height };
    }).filter(box => box.width > 0 && box.height > 0));
    for (const control of controls) {
      expect(control.width, control.label).toBeGreaterThanOrEqual(44);
      expect(control.height, control.label).toBeGreaterThanOrEqual(44);
    }
    expect(generationRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
}
