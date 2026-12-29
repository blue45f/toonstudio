import { expect, type Page } from "@playwright/test";

import { test } from "./fixtures/studio-durable-test";

test.beforeEach(async ({ page }) => {
  test.setTimeout(155_000);
  await page.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  });
  await page.route("**/api/**", route => {
    const guest = new URL(route.request().url()).pathname.endsWith("/auth/session");
    return route.fulfill({ json: guest ? { authenticated: false, user: null } : { items: [] } });
  });
});

async function waitForCanvas(page: Page) {
  await expect(page.locator("[data-studio-canvas-viewport] .konvajs-content").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.locator("[data-studio-editor-opening-cover]")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator("#studio-app-shell")).toHaveAttribute("data-studio-history-undo-depth", "0");
}

test.describe("첫 방문 도구 검색", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 } });
  for (const [query, action, tool, close] of [
    ["말풍선 넣고 싶어", "말풍선 넣기", "bubble", "말풍선 닫기"],
    ["컷 나누기", "컷 넣기·나누기", "cut", "컷 닫기"],
  ] as const) {
    test(`${query} 검색에서 안내를 닫지 않고 도구만 열고 돌아온다`, async ({ page }) => {
      await page.goto("/sitemap", { waitUntil: "domcontentloaded" });
      await page.locator('button[data-mobile-tab="all-menu"]:visible').tap({ timeout: 45_000 });
      const panel = page.locator("[data-site-menu-panel]");
      const search = panel.getByRole("searchbox");
      await search.fill(query);
      const shortcut = panel.getByRole("link", { name: action, exact: true });
      await expect(shortcut).toHaveAttribute("href", `/studio/canvas?startTool=draw&openTool=${tool}`);
      await shortcut.tap();
      await waitForCanvas(page);
      const editor = page.locator("#studio-app-shell");
      const dismiss = page.getByRole("button", { name: close, exact: true });
      const notice = page.locator(".site-beta-strip");
      await expect(dismiss).toBeVisible({ timeout: 20_000 });
      await expect(notice).toBeVisible();
      const button = await dismiss.boundingBox();
      const strip = await notice.boundingBox();
      if (!button || !strip) throw new Error("안내와 닫기 위치를 결정하지 못했어요.");
      expect(button.y).toBeGreaterThanOrEqual(strip.y + strip.height);
      expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
      await expect(editor).toHaveAttribute("data-studio-history-total-appends", "0");
      await dismiss.tap();
      await expect(dismiss).not.toBeVisible();
      await expect(notice).toBeVisible();
      await expect(editor).toHaveAttribute("data-studio-history-total-appends", "0");
      await page.goBack();
      await expect(search).toHaveValue(query, { timeout: 20_000 });
      await expect(shortcut).toBeFocused();
    });
  }
});

test("도형 선택을 취소하면 펜을 유지하고, 고른 모양을 그린 뒤 한 번에 되돌린다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio", { waitUntil: "domcontentloaded" });
  await page.locator('[data-studio-library-quick-draw="true"]').click({ timeout: 45_000 });
  await waitForCanvas(page);
  const notice = page.locator('[data-site-beta-notice-acknowledge="true"]');
  if (await notice.isVisible()) await notice.click();
  await page.getByRole("button", { name: "모든 도구 보기", exact: true }).click();
  const button = page.locator('[data-studio-shape-trigger="true"]:visible');
  await button.press("Enter");
  const choices = page.getByRole("dialog", { name: "도형 그리기" });
  await expect(choices.getByRole("option")).toHaveCount(7);
  await expect(choices.getByRole("option", { selected: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await choices.getByRole("option", { name: "별" }).click();
  await expect(button).toHaveAccessibleName("도형 그리기 · 별");
  const editor = page.locator("#studio-app-shell");
  await expect(editor).toHaveAttribute("data-studio-history-total-appends", "0");
  await page.mouse.move(580, 280);
  await page.mouse.down();
  await page.mouse.move(785, 480, { steps: 24 });
  await page.mouse.up();
  await expect(editor).toHaveAttribute("data-studio-history-undo-depth", "1");
  await page.getByRole("button", { name: "펜으로 돌아가기", exact: true }).click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: /^되돌리기/u }).first().click();
  await expect(editor).toHaveAttribute("data-studio-history-undo-depth", "0");
});
