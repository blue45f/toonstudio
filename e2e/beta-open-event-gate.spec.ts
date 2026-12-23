import { expect, test } from "./fixtures/non-studio-test";

const gateSelector = '[role="dialog"][aria-labelledby="beta-open-gate-title"]';
const seenKey = "toonspectrum:marketing-event-seen:v1:beta-open-2026:guest";

test.beforeEach(async ({ page }) => {
  await page.addInitScript((key) => {
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    localStorage.removeItem(key);
  }, seenKey);
  await page.route("**/api/**", async (route) => {
    const session = new URL(route.request().url()).pathname.endsWith("/auth/session");
    await route.fulfill({ status: session ? 200 : 503, json: session ? { authenticated: false, user: null } : { message: "Browser regression: API unavailable" } });
  });
});

test.describe("public-route marketing ownership", () => {
  test.use({ dismissBetaEvent: false });

  for (const width of [390, 1440]) {
    test(`keeps the service introduction uninterrupted at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/about");
      await expect(page.locator("#main-content")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1, name: "툰스튜디오", exact: true })).toBeVisible();
      // 다른 소개 페이지로 가는 길은 제목 옆 '더보기'에 모여 있다.
      const more = page.getByRole("main").locator(".more-menu__trigger").first();
      await more.press("Enter");
      for (const [name, href] of [
        ["제품 투어", "/product-tour"],
        ["웹툰 제작 과정", "/about/workflow"],
        ["기술과 신뢰", "/about/technology"],
        ["제품 원칙", "/about/principles"],
      ] as const) {
        await expect(page.locator(".more-menu__item").filter({ hasText: name })).toHaveAttribute("href", href);
      }
      await page.keyboard.press("Escape");
      await expect(more).toBeFocused();
      await expect(page.getByRole("main").getByRole("link", { name: "그려 보기", exact: true })).toHaveAttribute("href", "/create");
      await expect(page.locator(gateSelector)).toHaveCount(0);
      expect(await page.evaluate((key) => localStorage.getItem(key), seenKey)).toBeNull();
    });
  }

  test("keeps the beta event details reachable without a nested modal", async ({ page }) => {
    await page.goto("/events/beta-open");
    await expect(page.getByRole("heading", {
      level: 1,
      name: "베타 오픈",
      exact: true,
    })).toBeVisible();
    await expect(page.locator(gateSelector)).toHaveCount(0);

    // 조건은 혜택마다 접어 둔다. 옛 #benefits 주소로 들어와도 같은 칸이 열리고, 펼치면 조건 전문을 읽는다.
    await page.goto("/events/beta-open#benefits");
    const benefits = page.locator("#benefits");
    await expect(benefits).toBeInViewport();
    const joined = benefits.locator("summary").filter({ hasText: "베타 가입자는 가입일부터 6개월 무료" });
    await joined.press("Enter");
    await expect(joined).toBeFocused();
    const published = benefits.locator("summary").filter({ hasText: "공개 창작자는 최대 1년 무료" });
    await published.press("Enter");
    await expect(benefits.getByText(/1개 이상 등록해 30일 이상 공개 상태로 유지하면 가입일부터 최대 1년 무료/u)).toBeVisible();
    await page.locator("summary").filter({ hasText: "운영 기준" }).press("Enter");
    await expect(page.getByText(/6개월 \+ 1년을 합산하지 않아요/u)).toBeVisible();
    await expect(page.locator(gateSelector)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test("journey fixture remains a no-op when the route has no marketing gate", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addInitScript(() => {
    const tracked = Object.assign(window, { betaCloseClicks: 0 });
    document.addEventListener("click", (event) => {
      if ((event.target as Element | null)?.closest('[aria-label="베타 이벤트 닫기"]')) {
        tracked.betaCloseClicks++;
      }
    }, true);
  });
  await page.goto("/search?q=검증");
  // 목록 보기는 화면 머리의 ⋯ 시트 안에 있다. 다시 열면 켜진 표시가 남아 있다.
  const more = page.locator("main .scene-head__more");
  const list = page.locator(".more-menu__item").filter({ hasText: /^리스트 보기$/u });
  await more.click();
  await list.click();
  await expect(page).toHaveURL(/view=list/u);
  await more.click();
  await expect(list).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => (window as Window & { betaCloseClicks?: number }).betaCloseClicks)).toBe(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), seenKey)).toBeNull();
  await expect(page.locator(gateSelector)).toHaveCount(0);
});
