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
      await expect(page.getByRole("heading", { level: 1, name: "웹툰을 기획하고 그리고 내보내는 브라우저 작업실.", exact: true })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "ToonStudio 소개 메뉴", exact: true })).toBeVisible();
      await expect(page.locator(gateSelector)).toHaveCount(0);
      expect(await page.evaluate((key) => localStorage.getItem(key), seenKey)).toBeNull();
    });
  }

  test("keeps the beta event details reachable without a nested modal", async ({ page }) => {
    await page.goto("/events/beta-open");
    await expect(page.getByRole("heading", {
      level: 1,
      name: "지금 가입하면 6개월 무료, 작품을 공개하면 1년까지.",
      exact: true,
    })).toBeVisible();
    await expect(page.locator(gateSelector)).toHaveCount(0);

    await page.getByRole("link", { name: "혜택 자세히 보기", exact: true }).click();
    await expect(page).toHaveURL(/\/events\/beta-open#benefits$/u);
    const benefits = page.locator("#benefits");
    await expect(benefits.getByRole("heading", { name: "베타 가입자는 가입일부터 6개월 무료", exact: true })).toBeVisible();
    await expect(benefits.getByRole("heading", { name: "공개 창작자는 최대 1년 무료", exact: true })).toBeVisible();
    await expect(benefits.getByText(/1개 이상 등록해 30일 이상 공개 상태로 유지하면 가입일부터 최대 1년 무료/u)).toBeVisible();
    await expect(page.getByText(/6개월 혜택과 1년 혜택은 합산되지 않으며/u)).toBeVisible();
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
  await page.getByRole("tab", { name: "리스트 보기", exact: true }).click();
  await expect(page.getByRole("tab", { name: "리스트 보기", exact: true })).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => (window as Window & { betaCloseClicks?: number }).betaCloseClicks)).toBe(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), seenKey)).toBeNull();
  await expect(page.locator(gateSelector)).toHaveCount(0);
});
