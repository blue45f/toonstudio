import { expect, test } from "./fixtures/non-studio-test";
import { capturePageEvidence } from "./helpers/capture-page-evidence";

for (const width of [320, 390, 820, 1440]) {
  test(`search view controls remain pointer-reachable at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    });
    await page.route("**/api/**", async (route) => {
      if (new URL(route.request().url()).pathname.endsWith("/auth/session")) {
        await route.fulfill({ status: 200, json: { user: null, expires: null } });
      } else {
        await route.fulfill({ status: 503, json: { message: "Isolated browser outage fixture" } });
      }
    });
    await page.goto("/search?q=모바일%20검색%20검증", { waitUntil: "domcontentloaded" });
    const field = page.locator("#search-explorer-query");
    await expect(field).toHaveValue("모바일 검색 검증");
    // 목록·격자 전환은 화면 머리의 ⋯ 안에 있는 켜고 끄는 항목 하나다. 폰은 시트, 넓은 화면은 단추 곁의 목록으로 열린다.
    const more = page.locator("main .scene-head__more");
    const list = page.locator(".more-menu__item").filter({ hasText: /^리스트 보기$/u });
    const activeState = width < 768 ? "aria-pressed" : "aria-checked";
    const openViewItem = async (active: boolean) => {
      await more.scrollIntoViewIfNeeded();
      await expect(more).toBeInViewport({ ratio: 1 });
      await more.click();
      await expect(list).toBeInViewport({ ratio: 1 });
      await expect(list).toHaveAttribute(activeState, String(active));
    };
    await openViewItem(false);
    await list.click();
    await expect(page).toHaveURL(/[?&]view=list(?:&|$)/u);
    await openViewItem(true);
    await list.click();
    await expect(page).not.toHaveURL(/[?&]view=list(?:&|$)/u);
    await openViewItem(false);
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(more).toBeFocused();
    await expect(field).toHaveValue("모바일 검색 검증");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
    await capturePageEvidence(page, testInfo, `search-${width}`);
  });
}
