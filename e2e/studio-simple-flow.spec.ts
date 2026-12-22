import { expect, test } from "./fixtures/non-studio-test";
import { capturePageEvidence } from "./helpers/capture-page-evidence";

const THEME_STORAGE_KEY = "toonstudio-theme";

function themeEnvelope() {
  return JSON.stringify({
    state: { preference: "light", studioPreference: "inherit", theme: "light" },
    version: 0,
  });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ themeKey, theme }) => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({
      state: { lang: "ko" },
      version: 0,
    }));
    localStorage.setItem(themeKey, theme);
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, { themeKey: THEME_STORAGE_KEY, theme: themeEnvelope() });

  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (/\/auth\/session$/u.test(pathname)) {
      await route.fulfill({ status: 200, json: { authenticated: false, user: null } });
      return;
    }
    await route.fulfill({ status: 503, json: { message: "Deliberate offline fixture" } });
  });
});

for (const width of [320, 1280]) {
  test(`project flow keeps five clear stages at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/studio/p/project-1/review?view=inbox", {
      waitUntil: "domcontentloaded",
    });

    await expect(page.locator('[data-workspace-surface="focused"]')).toBeVisible();
    await expect(page.locator(".workspace-sidebar, .campus-toolbar")).toHaveCount(0);
    await expect(page.getByTestId("site-background-music-player")).toHaveCount(0);

    // 지금 단계 이름표 하나만 보이고, 누르면 다섯 단계가 펼쳐진다.
    const stageTrigger = page.getByRole("navigation", { name: "프로젝트 주요 단계" }).getByRole("button");
    await expect(stageTrigger).toHaveText("검토");
    await stageTrigger.click();
    const stages = page.locator("a.more-menu__item");
    const names = (await stages.allTextContents()).map((name) => name.trim());
    expect(names.slice(0, 5)).toEqual(["홈", "기획", "제작", "검토", "배포"]);
    await expect(stages.filter({ hasText: /^검토$/u })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await expect(stages).toHaveCount(0);
    await expect(stageTrigger).toBeFocused();
    await expect(page.locator('[data-studio-project-header-continue="true"]')).toBeVisible();
    await expect(page.locator('[data-studio-project-primary-action="true"]')).toHaveCount(1);

    // 세부 화면은 이름표 메뉴로, 나머지 도구와 작품 상태는 접힌 채로 시작한다.
    await expect(page.locator('[data-studio-project-view-picker="true"] nav button')).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("main .scene-head__more")).toHaveAttribute("aria-expanded", "false");
    for (const selector of [
      '[data-studio-project-more-actions="true"]',
      '[data-studio-project-health="true"]',
    ]) {
      const fold = page.locator("details").filter({ has: page.locator(selector) });
      await expect(fold).toHaveCount(1);
      await expect(fold).not.toHaveAttribute("open", "");
      await expect(page.locator(selector)).toBeHidden();
    }

    const hasNoHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(hasNoHorizontalOverflow).toBe(true);
    await capturePageEvidence(page, testInfo, `studio-project-simple-${width}`);
  });
}
