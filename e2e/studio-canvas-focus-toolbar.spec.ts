import { expect, test, type Page } from "@playwright/test";

async function expectDrawingArea(page: Page) {
  const bar = page.locator('[data-studio-focus-pinned="true"]');
  await expect(bar).toBeVisible();
  await expect.poll(() => bar.evaluate((header) => {
    const bounds = header.getBoundingClientRect();
    const canvas = document.querySelector("[data-studio-canvas-viewport]")?.getBoundingClientRect();
    const notice = document.querySelector('[data-site-beta-notice="true"]')?.getBoundingClientRect();
    const problems: string[] = [];
    if ((notice?.bottom ?? 0) > bounds.top) problems.push("안내가 상단 도구를 가립니다.");
    if (!canvas || canvas.top < bounds.bottom || Math.min(canvas.bottom, innerHeight) - canvas.top < innerHeight * 0.82) {
      problems.push("도구가 원고를 가리거나 캔버스 높이가 부족합니다.");
    }
    for (const button of header.querySelectorAll("button")) {
      const rect = button.getBoundingClientRect();
      const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (rect.width < 44 || rect.height < 44 || (!button.disabled && !button.contains(target))) {
        problems.push(button.getAttribute("aria-label") ?? button.textContent ?? "이름 없는 도구");
      }
    }
    return problems;
  })).toEqual([]);
}

for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  test.describe(`첫 원고의 집중 도구 ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: viewport.width < 768, hasTouch: viewport.width < 768, locale: "ko-KR" });

    test("안내를 닫기 전후에 원고와 그리기 도구를 바로 쓸 수 있다", async ({ page }) => {
      await page.goto("/studio", { waitUntil: "domcontentloaded" });
      await page.locator("[data-studio-library-quick-draw]").click({ timeout: 60_000 });
      await expect(page.locator("[data-studio-canvas-viewport] .konvajs-content").first()).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("[data-studio-editor-opening-cover]")).toHaveCount(0);
      const confirm = page.locator("[data-site-beta-notice-acknowledge]");
      await expect(confirm).toBeVisible();
      await expectDrawingArea(page);
      await page.locator('[data-studio-focus-action="eraser"]').click();
      await expect(page.locator('[data-studio-focus-action="eraser"]')).toHaveAttribute("aria-pressed", "true");
      await confirm.click();
      await expect(confirm).toHaveCount(0);
      await expectDrawingArea(page);
      await page.locator('[data-studio-focus-action="pen"]').click();
      await expect(page.locator('[data-studio-focus-action="pen"]')).toHaveAttribute("aria-pressed", "true");
    });
  });
}
