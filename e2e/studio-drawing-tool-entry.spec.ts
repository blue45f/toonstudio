import { expect, type Page } from "@playwright/test";

import { prepareDrawingGuest } from "./fixtures/studio-drawing-guest";
import { test } from "./fixtures/studio-durable-test";

test.use({ locale: "ko-KR" });
test.beforeEach(prepareDrawingGuest);

test.beforeEach(async ({ page, locale }) => {
  test.setTimeout(155_000);
  await page.addInitScript((lang) => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang }, version: 0 }));
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, locale === "en-US" ? "en" : "ko");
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

test.describe("작은 화면에서 그리기 도구 이동", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 568 } });

  test.describe("영어 선택 도구", () => {
    test.use({ locale: "en-US" });
    test("말풍선의 여섯 작업이 버튼 안에 들어가고 대사를 바로 다시 편집할 수 있다", async ({ page }) => {
      await page.goto("/studio/canvas?startTool=draw&openTool=bubble", { waitUntil: "domcontentloaded" });
      await waitForCanvas(page);
      const panel = page.locator('[data-studio-tool-popover="bubble-menu"]:visible');
      await panel.locator('[data-bubble-task="style"]').tap();
      const presets = panel.locator('[data-bubble-style="presets"]');
      await presets.locator(":scope > summary").tap();
      await presets.getByTestId("ggumtoon-bubble-number-search").fill("57");
      await presets.locator(".bubble-insert").tap();
      const editor = page.locator("textarea:focus");
      await editor.fill("Wait for me!");
      await page.getByTestId("studio-text-edit-commit").tap();
      const bar = page.getByRole("toolbar", { name: "Quick actions for the selection" });
      const actions = bar.locator(":scope > div:first-child > *");
      await expect(actions).toHaveCount(6);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      expect(await actions.evaluateAll((buttons) => buttons.filter((button) => {
        const { width, height, x, y } = button.getBoundingClientRect();
        return width < 44 || height < 44 || button.scrollWidth > button.clientWidth + 1
          || !button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }).map((button) => button.textContent))).toEqual([]);
      await bar.getByRole("button", { name: "Edit dialogue" }).tap();
      await expect(editor).toHaveValue("Wait for me!");
    });
  });

  test("색상표에서 레이어·도형을 열면 색상표가 닫히고, 도형을 닫으면 더보기로 돌아온다", async ({ page }) => {
    await page.goto("/studio/canvas?startTool=draw", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    const tools = page.getByRole("button", { name: "모든 도구 보기", exact: true });
    await tools.tap();
    const dock = page.locator('[data-studio-mobile-editing-dock="true"]');
    const colors = dock.locator('button[aria-controls$="-colors"]');
    const palette = page.locator('[data-studio-mobile-color-controls="true"]');
    const more = page.locator('[data-studio-clarity-more-trigger="true"]:visible');
    await colors.tap();
    await expect(palette).toBeVisible();
    await dock.getByRole("button", { name: "레이어 열기", exact: true }).tap();
    await expect(palette).toBeHidden();
    await page.getByRole("dialog", { name: "작업 패널" }).getByRole("button", { name: "설정 닫기", exact: true }).tap();
    await expect(colors).toHaveAttribute("aria-expanded", "false");
    await colors.tap();
    await expect(palette).toBeVisible();
    await more.tap();
    await expect(palette).toBeHidden();
    await page.locator('[data-studio-drawing-shortcut="shape"]').tap();
    const shapes = page.getByRole("dialog", { name: "도형 설정" });
    await expect(shapes.getByRole("option")).toHaveCount(7);
    await shapes.getByRole("button", { name: "도형 설정 닫기" }).tap();
    await expect(more).toBeFocused();
    await expect(page.locator("#studio-app-shell")).toHaveAttribute("data-studio-history-total-appends", "0");
  });

  test("말풍선 스타일을 열고 번호를 찾으면 선택 결과와 넣기 버튼이 바로 보인다", async ({ page }) => {
    await page.goto("/studio/canvas?startTool=draw&openTool=bubble", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    const panel = page.locator('[data-studio-tool-popover="bubble-menu"]:visible');
    await panel.getByRole("tab", { name: "꾸미기", exact: true }).tap();
    const chooser = panel.locator('[data-bubble-style="presets"]');
    const title = chooser.locator(":scope > summary");
    await title.tap();
    const search = chooser.getByTestId("ggumtoon-bubble-number-search");
    await expect(search).toBeInViewport({ ratio: 1, timeout: 30_000 });
    const header = panel.getByRole("button", { name: "말풍선 닫기", exact: true });
    await expect.poll(async () => {
      const close = await header.boundingBox();
      const summary = await title.boundingBox();
      return close && summary && summary.y >= close.y + close.height;
    }).toBe(true);
    await search.fill("57");
    const result = chooser.getByTestId("ggumtoon-tpl-bubble-57");
    await expect(result).toBeChecked();
    await expect(result).toBeInViewport({ ratio: 1 });
    const insert = chooser.getByRole("button", { name: "이 모양으로 대사 쓰기" });
    await expect(insert).toBeInViewport({ ratio: 1 });
    await insert.tap();
    const editor = page.getByRole("textbox", { name: "말풍선 대사 편집" });
    await expect(editor).toBeFocused();
    const shell = page.locator("#studio-app-shell");
    const history = "data-studio-history-undo-depth";
    await expect(shell).toHaveAttribute(history, "1");
    await editor.fill("같이 갈래?");
    await expect(shell).toHaveAttribute(history, "1");
    await page.getByTestId("studio-text-edit-commit").tap();
    await expect(editor).toBeHidden();
    await expect(shell).toHaveAttribute(history, "2");
    const undo = page.locator('[data-studio-focus-action="undo"]');
    await undo.tap();
    await expect(shell).toHaveAttribute(history, "1");
    await undo.tap();
    await expect(shell).toHaveAttribute(history, "0");
  });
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
