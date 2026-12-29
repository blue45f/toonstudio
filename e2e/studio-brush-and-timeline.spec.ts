import { expect, test, type Locator } from "@playwright/test";

async function expectReachable(control: Locator) {
  await expect(control).toBeVisible();
  await expect.poll(() => control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return rect.width >= 44 && rect.height >= 44 && element.contains(hit);
  })).toBe(true);
}

for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  const phone = viewport.width < 768;
  test.describe(`편집 도구 바로 열기 ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: phone, hasTouch: phone, locale: "ko-KR" });

    test("브러시 목록에서 획을 비교하고 G펜을 고르면 다시 그릴 수 있다", async ({ page }) => {
      await page.goto("/studio/brushes", { waitUntil: "domcontentloaded" });
      const library = page.locator('[data-studio-brush-library="true"]');
      await expect(library).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("[data-studio-cinematic-canvas-welcome]")).toBeHidden();
      const brush = library.locator('[data-studio-brush-select="gpen"]');
      await expectReachable(brush);
      await expectReachable(library.locator('[data-studio-brush-favorite="gpen"]'));
      const options = library.locator("summary", { hasText: "필터" });
      await options.click();
      await library.getByRole("button", { name: "작은 타일" }).click();
      await page.keyboard.press("Escape");
      await expect(options).toBeFocused();
      await expect(library.locator('[data-studio-brush-view="tile"]')).toBeVisible();
      await library.getByRole("button", { name: "브러시 분류 펼치기" }).click();
      await library.getByRole("tab", { name: "펜·잉크" }).click();
      await library.getByRole("searchbox").fill("G펜");
      await brush.click();
      if (phone) {
        await expect(library).toBeHidden();
        const settings = page.getByRole("dialog", { name: "브러시 설정" });
        await expect(settings.getByRole("spinbutton").first()).toHaveValue("7");
        await expect(page.locator('[data-studio-mobile-thumb-arc="true"]')).toBeHidden();
        await settings.getByRole("button", { name: "브러시 설정 닫기" }).click();
        await expect(settings).toBeHidden();
      } else {
        await expect(brush).toHaveAttribute("aria-pressed", "true");
        await page.getByRole("button", { name: "브러시 전체 라이브러리 닫기" }).click();
        await expect(library).toBeHidden();
      }
      await expectReachable(page.locator('[data-studio-focus-action="pen"]'));
      await expect(page.locator('[data-studio-focus-action="pen"]')).toHaveAttribute("aria-pressed", "true");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    });

    test("타임라인은 상단 도구와 시작 안내 사이에 겹치지 않고 닫힌다", async ({ page }) => {
      await page.goto("/studio/animation", { waitUntil: "domcontentloaded" });
      const panel = page.locator("[data-studio-anim-timeline]");
      await expect(panel).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("[data-studio-cinematic-canvas-welcome]")).toBeHidden();
      await expect(page.locator("[data-studio-mobile-full-edit-notice]")).toBeHidden();
      await expect(page.getByTestId("timeline-track-copy")).toHaveCount(0);
      await expectReachable(panel.getByRole("button", { name: "재생", exact: true }));
      const next = panel.getByRole("button", { name: "다음 프레임" });
      await expectReachable(next);
      await next.click();
      await expect(panel.getByText(/재생헤드\s*2\s*\/\s*24/u)).toBeVisible();
      const close = panel.getByRole("button", { name: "다중 레이어 타임라인 패널 닫기" });
      await expectReachable(close);
      await close.click();
      await expect(panel).toBeHidden();
      await expect(page.locator("[data-studio-canvas-viewport] .konvajs-content").first()).toBeVisible();
    });
  });
}
