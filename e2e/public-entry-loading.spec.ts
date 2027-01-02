import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { COVER_STANDARD_WIDTHS } from "../apps/web/src/shared/lib/cover-proxy";

type Locale = "ko" | "en";
type Theme = "light" | "dark" | "contrast";
type Motion = "reduce" | "no-preference";

const environments: readonly { width: number; locale: Locale; theme: Theme; motion: Motion }[] = [
  { width: 375, locale: "ko", theme: "light", motion: "reduce" },
  { width: 390, locale: "en", theme: "dark", motion: "reduce" },
  { width: 1440, locale: "ko", theme: "contrast", motion: "reduce" },
  { width: 1440, locale: "en", theme: "light", motion: "no-preference" },
  { width: 390, locale: "ko", theme: "contrast", motion: "no-preference" },
  { width: 1440, locale: "en", theme: "dark", motion: "reduce" },
];

async function preparePage(page: Page, locale: Locale, theme: Theme, motion: Motion, width: number) {
  await page.setViewportSize({ width, height: width === 375 ? 812 : width < 600 ? 844 : 900 });
  await page.emulateMedia({ reducedMotion: motion, colorScheme: theme === "light" ? "light" : "dark" });
  await page.addInitScript(({ lang, preference }) => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang }, version: 0 }));
    localStorage.setItem("toonstudio-theme", JSON.stringify({
      state: { preference, studioPreference: "inherit" }, version: 0,
    }));
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    localStorage.setItem("toonstudio-studio-beta-notice-acknowledged", "2026-09-24-data-and-policy-v1");
  }, { lang: locale, preference: theme });
  // 정적 카탈로그와 실패 표지의 실제 대체 UI를 검사한다. 운영 API에 상태를 쓰지 않는다.
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    await route.fulfill(pathname.endsWith("/auth/session")
      ? { status: 200, json: { authenticated: false, user: null } }
      : { status: 503, json: { message: "공개 진입 접근성 검사의 오프라인 API 응답" } });
  });
}

async function settleVisibleContent(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  // 움직임 허용 환경에서는 유한 진입 연출이 끝난 색으로 대비를 판정한다.
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((animation) =>
      animation.playState === "running" && Number.isFinite(animation.effect?.getTiming().iterations ?? 1));
    // Site decoration can schedule new finite animations repeatedly. Wait for
    // this entrance batch, then audit the actual colors without changing motion.
    await Promise.race([
      Promise.allSettled(finite.map((animation) => animation.finished)),
      new Promise<void>((resolve) => setTimeout(resolve, 5_000)),
    ]);
  });
}

const visibleTextPattern = (text: string) => new RegExp(
  text.trim().split(/\s+/u).map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("\\s+"),
  "u",
);

async function assertPublicLabels(page: Page, selector: string) {
  for (const control of await page.locator(selector).all()) {
    const visible = await control.innerText();
    expect(visible.trim(), "검사 대상에는 화면에 보이는 이름이 있어야 한다").not.toBe("");
    await expect(control).toHaveAccessibleName(visibleTextPattern(visible));
  }
  await assertAxeRules(page, selector);
}

/** 보이는 글자가 없는 조작(아이콘 단추 등)과 패드처럼 이름표 대조가 맞지 않는 영역은 axe 규칙만 건다. */
async function assertAxeRules(page: Page, selector: string) {
  const result = await new AxeBuilder({ page }).include(selector)
    // label-content-name-mismatch는 기존 wcag21aa 필터에 포함되지 않는 wcag21a 규칙이다.
    .withRules(["label-content-name-mismatch", "color-contrast"])
    .analyze();
  expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
}

async function assertThemeAndWidth(page: Page, theme: Theme) {
  await expect(page.locator("html")).toHaveAttribute("data-design-theme", theme);
  await expect(page.locator("html")).toHaveAttribute("data-contrast", theme === "contrast" ? "more" : "standard");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

for (const { width, locale, theme, motion } of environments) {
  test(`공개 진입 이름·테마: ${width}px ${locale} ${theme} ${motion}`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await preparePage(page, locale, theme, motion, width);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(motion === "reduce");

    // 첫 컷: 장면 위의 주 행동 하나.
    const hero = page.locator('[data-home-band="hero"]');
    await expect(hero).toBeVisible();
    await expect(hero.locator(".home-cover__category")).toBeVisible();
    await expect(hero.locator(".home-cover__detail")).toContainText("3D");
    await settleVisibleContent(page);
    await assertPublicLabels(page, '[data-home-band="hero"] a.home-cover__start');

    // 장면 컷: 컷마다 누르는 자리 하나. 이름표는 보이는 이름("그리기")으로 시작한다.
    const start = page.locator('[data-home-band="start"]');
    await expect(start.locator("a.home-cut__link")).toHaveCount(3);
    for (let index = 0; index < 3; index += 1) {
      const selector = `[data-home-band="start"] .home-cut:nth-child(${index + 1}) a.home-cut__link`;
      const link = page.locator(selector);
      await link.scrollIntoViewIfNeeded();
      await settleVisibleContent(page);
      await expect(link).toBeInViewport();
      await expect(link.locator(".home-cut__detail")).toBeVisible();
      const artHeight = await link.evaluate((element) => (element.querySelector(".home-cut__tag")?.getBoundingClientRect().top ?? 0) - element.getBoundingClientRect().top);
      expect(artHeight).toBeGreaterThan(35);
      await assertPublicLabels(page, selector);
    }

    // 해보기 칸: 가까워지면 그림 패드가 처음 마운트된다.
    const tryBand = page.locator("#home-try");
    await tryBand.scrollIntoViewIfNeeded();
    await expect(tryBand.locator('[data-home-try-pad="mounted"]')).toBeAttached();
    const pad = tryBand.locator(".hip-pad-demo");
    await expect(pad).toBeVisible();
    await settleVisibleContent(page);
    await assertAxeRules(page, "#home-try");

    // 마지막 컷: 새 작품 단추(보이는 이름 있음)와 더보기(아이콘 단추, 이름표만 있음).
    const finale = page.locator('[data-home-band="finale"]');
    await finale.scrollIntoViewIfNeeded();
    await settleVisibleContent(page);
    await finale.scrollIntoViewIfNeeded();
    await expect(finale).toBeInViewport({ ratio: 0.5 });
    await assertPublicLabels(page, '[data-home-band="finale"] a.home-finale__start');
    await expect(finale.locator("button.home-finale__more")).toHaveAccessibleName(locale === "ko" ? "더보기" : "More");
    await assertAxeRules(page, '[data-home-band="finale"] .home-finale__more');
    await assertThemeAndWidth(page, theme);
    await page.screenshot({ path: testInfo.outputPath("home-controls.png") });

    await page.goto("/discover", { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-discover-shelves]")).toBeVisible();
    const reel = page.getByTestId("discover-cover-reel");
    await expect(reel).toBeVisible();
    await reel.scrollIntoViewIfNeeded();
    await settleVisibleContent(page);
    const firstSlide = reel.locator('.discover-reel__slide[data-reel-index="0"]');
    const firstSlideLink = firstSlide.locator(".discover-reel__link").first();
    await expect(firstSlideLink).toBeVisible();
    const accessibleTitle = ((await firstSlideLink.getAttribute("aria-label")) ?? "").replace(/\s+/g, " ").trim();
    expect(accessibleTitle).not.toBe("");
    await expect(firstSlideLink).toHaveAccessibleName(visibleTextPattern(accessibleTitle));
    const posterText = (await firstSlide.locator(".discover-reel__poster").innerText()).replace(/\s+/g, " ").trim();
    expect(posterText).toBe("");
    const visibleTitle = firstSlide.locator(".discover-reel__title");
    await expect(visibleTitle).toBeVisible();
    const captionTitle = (await visibleTitle.innerText()).replace(/\s+/g, " ").trim();
    expect(captionTitle).toBe(accessibleTitle);
    await assertAxeRules(page, '[data-testid="discover-cover-reel"]');
    await assertThemeAndWidth(page, theme);
    await page.screenshot({ path: testInfo.outputPath("discover-cover.png") });
    expect(errors).toEqual([]);
  });
}

for (const width of [390, 1440]) {
  test(`화면 아래 작품은 스크롤·Tab으로 접근하고 포커스를 보존한다: ${width}px`, async ({ page, context }) => {
    await preparePage(page, "ko", "light", "reduce", width);
    await page.goto("/discover", { waitUntil: "domcontentloaded" });
    const shelf = page.locator(".discover-shelf-section").nth(2);
    await expect(shelf).toBeAttached();
    await expect(shelf.locator(".discover-shelf-rail")).toHaveCount(0);
    const action = shelf.locator("[data-section-action]");
    // 화면 밖 링크에 포커스만 놓아, 스크롤에 의한 사전 준비 없이 실제 Tab 기본 동작을 검사한다.
    await action.evaluate((element) => {
      if (!(element instanceof HTMLElement)) throw new Error("선반의 전체 보기 링크가 없습니다.");
      element.focus({ preventScroll: true });
    });
    await expect(action).toBeFocused();
    await expect(shelf.locator(".discover-shelf-rail")).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(shelf.locator(".discover-shelf-rail :focus")).toHaveCount(1);
    await page.keyboard.press("Shift+Tab");
    await expect(action).toBeFocused();
    await page.keyboard.press("Tab");
    const firstCard = shelf.locator('.discover-shelf-rail a[data-route-return-focus^="catalog-title:"]').first();
    // 연령 안내 등 카드 내부의 선행 컨트롤도 원래 Tab 순서대로 통과한다.
    for (let step = 0; step < 6 && !await firstCard.evaluate((element) => document.activeElement === element); step += 1) {
      await page.keyboard.press("Tab");
    }
    await expect(firstCard).toBeFocused();
    await expect(firstCard).toBeInViewport();

    // 첫 키 입력이 역방향이어도 아직 없는 앞 선반을 건너뛰지 않는다.
    const reversePage = await context.newPage();
    try {
      await preparePage(reversePage, "ko", "light", "reduce", width);
      await reversePage.goto("/discover", { waitUntil: "domcontentloaded" });
      const shelves = reversePage.locator(".discover-shelf-section");
      const previousRail = shelves.nth(1).locator(".discover-shelf-rail");
      const nextAction = shelves.nth(2).locator("[data-section-action]");
      await expect(nextAction).toBeAttached();
      await expect(previousRail).toHaveCount(0);
      await nextAction.evaluate((element) => {
        if (!(element instanceof HTMLElement)) throw new Error("다음 선반의 전체 보기 링크가 없습니다.");
        element.focus({ preventScroll: true });
      });
      await expect(nextAction).toBeFocused();
      await expect(previousRail).toHaveCount(0);
      await reversePage.keyboard.press("Shift+Tab");
      await expect(previousRail.locator(":focus")).toHaveCount(1);
      await expect(previousRail.locator(":focus")).toBeInViewport();
      await reversePage.keyboard.press("Tab");
      // 초기화 뒤 추가되는 페이지 버튼 수는 폭에 따라 달라지므로 실제 컨트롤 수만큼만 허용한다.
      const tabBudget = await previousRail.locator("a[href], button, input, select, textarea, [tabindex]").count() + 1;
      for (let step = 0; step < tabBudget && !await nextAction.evaluate((element) => document.activeElement === element); step += 1) {
        await expect(previousRail.locator(":focus")).toHaveCount(1);
        await reversePage.keyboard.press("Tab");
      }
      await expect(nextAction).toBeFocused();
    } finally {
      await reversePage.close();
    }

    // 별도 첫 방문에서 스크롤로 준비되는 경로도 검사한다. Tab 검사의 준비 상태를 재사용하지 않는다.
    const scrollingPage = await context.newPage();
    try {
      await preparePage(scrollingPage, "ko", "contrast", "reduce", width);
      await scrollingPage.goto("/discover", { waitUntil: "domcontentloaded" });
      const deferredShelf = scrollingPage.locator(".discover-shelf-section").nth(2);
      await expect(deferredShelf).toBeAttached();
      await expect(deferredShelf.locator(".discover-shelf-rail")).toHaveCount(0);
      const cover = scrollingPage.locator(".discover-reel__link").first();
      await cover.focus();
      await deferredShelf.scrollIntoViewIfNeeded();
      const card = deferredShelf.locator('.discover-shelf-rail a[data-route-return-focus^="catalog-title:"]').first();
      await expect(card).toBeVisible();
      await expect(cover).toBeFocused();
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeInViewport();
      await card.focus();
      await expect(card).toBeFocused();
      await assertThemeAndWidth(scrollingPage, "contrast");
    } finally {
      await scrollingPage.close();
    }
  });
}

for (const { width, dpr, imageWidth } of [
  { width: 375, dpr: 1, imageWidth: 320 },
  { width: 375, dpr: 2, imageWidth: 640 },
  { width: 375, dpr: 3, imageWidth: 960 },
  { width: 390, dpr: 2, imageWidth: 640 },
  { width: 767, dpr: 2, imageWidth: 640 },
  { width: 768, dpr: 2, imageWidth: 480 },
  { width: 800, dpr: 2, imageWidth: 480 },
  { width: 1440, dpr: 1, imageWidth: 480 },
  { width: 1440, dpr: 2, imageWidth: 960 },
]) {
  test.describe("대표 표지 선택 " + width + "px DPR " + dpr, () => {
    test.use({ deviceScaleFactor: dpr });
    test("실제 표시 폭을 충족하는 표지를 선택하고 과대 이미지를 받지 않는다", async ({ page }) => {
      await preparePage(page, "ko", "light", "reduce", width);
      const lead = {
        id: "responsive-cover", slug: "responsive-cover", type: "webtoon",
        title: "표지 검증 작품", author: "검증 작가", genres: ["드라마"], tags: [],
        synopsis: "대표 표지의 실제 선택 너비를 검증한다.", cover: ["#405060", "#203040"],
        coverImage: "https://image-comic.pstatic.net/fixture/spotlight.jpg",
        status: "completed", ageRating: "all", releaseYear: 2026, availability: [],
        stats: { views: 10, likes: 0, bookmarks: 0, ratingAvg: 4, ratingCount: 1,
          ratingDist: [0, 0, 0, 1, 0], rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0 },
      };
      const requestedWidths: Array<number | null> = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname !== "/api/cover" || url.searchParams.get("u") !== lead.coverImage) return;
        const width = url.searchParams.get("w");
        requestedWidths.push(width === null ? null : Number(width));
      });
      await page.route("**/data/home.json", (route) => route.fulfill({ json: {
        spotlight: lead, featured: [lead], topRated: [], waitFree: [], newest: [],
        todayDay: "월", todayReleases: [], genres: ["드라마"],
        stats: { titles: 1, platforms: 1, genres: 1 }, generatedAt: "2026-12-14T00:00:00.000Z",
      } }));
      await page.route("**/api/config", (route) => route.fulfill({ json: { showCovers: true, offlineFallback: false } }));
      await page.route("**/api/cover?**", (route) => route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="1440"><rect width="960" height="1440" fill="#405060"/></svg>',
      }));
      await page.goto("/discover", { waitUntil: "domcontentloaded" });
      const image = page.locator('[data-testid="discover-cover-reel"] .discover-reel__poster img[srcset]').first();
      await expect(image).toHaveAttribute("srcset", /\/api\/cover/u);
      await expect(image).toHaveAttribute("loading", "eager");
      await expect(image).toHaveAttribute("fetchpriority", "high");
      await expect.poll(() => image.evaluate((node) => {
        if (!(node instanceof HTMLImageElement) || !node.currentSrc) return null;
        return new URL(node.currentSrc).searchParams.get("w");
      })).toBe(String(imageWidth));
      await expect.poll(() => image.evaluate((node) =>
        node instanceof HTMLImageElement && node.complete && node.naturalWidth > 0)).toBe(true);
      await settleVisibleContent(page);
      const dimensions = await image.evaluate((node) => {
        if (!(node instanceof HTMLImageElement)) throw new Error("대표 표지 이미지가 없습니다.");
        const track = node.closest(".discover-reel__track");
        if (!track) throw new Error("대표 표지 목록이 없습니다.");
        return {
          rendered: node.getBoundingClientRect().width,
          track: track.getBoundingClientRect().width,
          dpr: devicePixelRatio,
        };
      });
      expect(dimensions.dpr).toBe(dpr);
      expect(dimensions.rendered).toBeGreaterThan(0);
      // 실측한 목록에서 한 카드의 양쪽 테두리(2px)·안쪽 여백(12px)과 3열 간격을 제외한 이미지 폭을 검산한다.
      const posterWidth = width < 768 ? Math.min(dimensions.track * 0.84, 304) - 14 : (dimensions.track - 36) / 3 - 14;
      expect(dimensions.rendered).toBeCloseTo(posterWidth, 1);
      const required = Math.min(Math.ceil(dimensions.rendered * dimensions.dpr), 960);
      expect(imageWidth).toBeGreaterThanOrEqual(required);
      expect(COVER_STANDARD_WIDTHS.find(candidate => candidate >= required)).toBe(imageWidth);
      await assertThemeAndWidth(page, "light");
      // 원본이나 다른 크기를 먼저 받았다가 교체하거나 같은 크기를 두 번 받는 경우도 잡는다.
      expect(requestedWidths).toEqual([imageWidth]);
    });
  });
}
