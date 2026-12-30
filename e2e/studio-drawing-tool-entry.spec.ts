import { expect, type Page } from "@playwright/test";

import { assembleApng } from "../apps/web/src/domains/creator/timeline/apng-encoder";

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

  test("검색에서 말풍선을 고정하면 그 도구로 바로 이동하고 눌렀을 때만 한 번 넣는다", async ({ page }) => {
    await page.goto("/studio/canvas?startTool=draw", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    await page.getByRole("button", { name: "모든 도구 보기", exact: true }).tap();
    await page.keyboard.press("F1");
    const search = page.getByRole("dialog").getByRole("combobox").last();
    await search.fill("말풍선 추가");
    await page.locator('[data-studio-search-quick-pin="add-bubble"]').tap();
    await page.getByRole("button", { name: "빠른 액세스 열기", exact: true }).tap();
    const palette = page.locator("[data-studio-quick-access-palette]");
    const bubble = palette.getByRole("button", { name: "말풍선 추가 실행" });
    await expect(bubble).toBeFocused();
    await expect(bubble).toBeInViewport({ ratio: 0.9 });
    const shell = page.locator("#studio-app-shell");
    await expect(shell).toHaveAttribute("data-studio-history-total-appends", "0");
    await bubble.tap();
    await expect(palette).toHaveCount(0);
    await expect(shell).toHaveAttribute("data-studio-history-total-appends", "1");
    await expect(shell).toHaveAttribute("data-studio-history-undo-depth", "1");
  });

  test("검색에서 전문 도구로 이동해도 입력 초점이 남고 원고로 돌아올 때 도구 설명이 덮지 않는다", async ({ page }) => {
    await page.goto("/studio/canvas?startTool=draw", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    await page.getByRole("button", { name: "모든 도구 보기", exact: true }).tap();
    await page.keyboard.press("F1");
    await page.getByRole("dialog").getByRole("combobox").last().fill("휴대폰 한 화면");
    await page.locator("[data-studio-pro-search]").tap();
    const input = page.getByTestId("expanded-tools-search-input");
    await expect(input).toHaveValue("휴대폰 한 화면");
    await expect(input).toBeFocused();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await expect(page.locator("[data-studio-mobile-sheet=true]:visible")).toHaveCount(0);
    await page.getByTestId("expanded-tool-card-eco.view.webtoon-view-area").tap();
    await page.getByRole("button", { name: "원고에서 휴대폰 한 화면 보기" }).tap();
    await expect(page.getByRole("toolbar", { name: "휴대폰 한 화면 보기" })).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page.locator("[data-studio-clarity-more-trigger]:visible")).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await expect(page.locator("#studio-app-shell")).toHaveAttribute("data-studio-history-total-appends", "0");
  });

  test("컷 나이프를 열면 선택한 컷을 한 번 나누고 실행 취소와 다시 실행이 된다", async ({ page }) => {
    await page.goto("/studio/canvas?startTool=draw", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    await page.getByRole("button", { name: "모든 도구 보기", exact: true }).tap();
    const shell = page.locator("#studio-app-shell");
    const more = page.locator("[data-studio-clarity-more-trigger]:visible").first();
    const cut = page.locator('[data-studio-clarity-action="cut"]:visible').first();
    await more.tap();
    await cut.tap();
    await page.getByRole("button", { name: "컷 추가", exact: true }).tap();
    await expect(shell).toHaveAttribute("data-studio-history-total-appends", "1");
    const close = page.getByRole("button", { name: "컷 닫기", exact: true });
    if (await close.isVisible()) await close.tap();
    await expect(close).toBeHidden();

    await page.keyboard.press("F1");
    await page.locator('input[role="combobox"]:visible').fill("컷 나누기");
    await page.locator("[data-studio-pro-search]").tap();
    await page.getByTestId("expanded-tool-card-eco.comic.panel-knife").tap();
    const split = page.getByRole("button", { name: "이 선으로 컷 나누기" });
    await expect(split).toBeInViewport({ ratio: 1 });
    await split.tap();
    await expect(page.getByTestId("studio-expanded-tool-runner")).toBeHidden();
    await expect(shell).toHaveAttribute("data-studio-history-total-appends", "2");
    await page.keyboard.press("Control+z");
    await expect(shell).toHaveAttribute("data-studio-history-undo-depth", "1");
    await page.keyboard.press("Control+Shift+z");
    await expect(shell).toHaveAttribute("data-studio-history-undo-depth", "2");
    await more.tap();
    await cut.tap();
    await expect(page.locator("summary").filter({ hasText: "컷 수 조절 · 현재 2컷" })).toBeVisible();
  });

  test("휴대폰 한 화면의 비율과 안전선을 바꾸고 원고 수정 없이 돌아온다", async ({ page }) => {
    await page.goto("/studio/canvas?startTool=draw", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    await page.getByRole("button", { name: "모든 도구 보기", exact: true }).tap();
    await page.locator("[data-studio-clarity-more-trigger]:visible").tap();
    await page.locator("[data-studio-clarity-preview-btn]:visible").tap();
    await page.locator("[data-studio-phone-guide-toggle]:visible").tap();
    const guide = page.getByRole("toolbar", { name: "휴대폰 한 화면 보기" });
    const margins = guide.getByRole("button", { name: "안전선" });
    await expect(margins).toHaveAttribute("aria-pressed", "true");
    await margins.tap();
    const ratio = guide.getByRole("button", { name: "9:16", exact: true });
    await ratio.tap();
    await expect(ratio).toHaveAttribute("aria-pressed", "true");
    await expect(margins).toHaveAttribute("aria-pressed", "false");
    await guide.getByRole("button", { name: "휴대폰 미리보기 닫기" }).tap();
    await expect(guide).toBeHidden();
    await expect(page.locator("#studio-app-shell")).toHaveAttribute("data-studio-history-total-appends", "0");
  });

  test("검색한 지우개와 지울 범위가 일치하고 첫 획 전에는 원고가 그대로다", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator('button[data-mobile-tab="all-menu"]:visible').waitFor({ timeout: 45_000 });
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog").getByRole("combobox").last();
    await search.fill("/지우개");
    const tabs = page.getByRole("tablist", { name: "검색 범위" });
    await expect(tabs.getByRole("tab")).toHaveCount(6);
    expect(await tabs.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const choices = page.getByRole("listbox");
    await expect(choices.locator('[data-value="tool-eraser"]')).toHaveAttribute("aria-selected", "true");
    await expect(choices.locator('[data-value="tool-import-skp"]')).toHaveCount(0);
    await choices.locator('[data-value="tool-vector-eraser"]').tap();
    await expect(page).toHaveURL(/openTool=vector-eraser/u);
    await waitForCanvas(page);
    const bar = page.locator('[data-studio-canvas-focus-bar="true"]:visible');
    const eraser = bar.locator('[data-studio-focus-action="eraser"]');
    await expect(eraser).toHaveAccessibleName("교점 지우개", { timeout: 20_000 });
    await expect(eraser).toHaveAttribute("aria-pressed", "true");
    await eraser.tap();
    const range = page.getByRole("dialog", { name: "지울 범위" });
    await expect(range).toBeInViewport({ ratio: 1 });
    const panelRect = await range.boundingBox(), barRect = await bar.boundingBox();
    if (!panelRect || !barRect) throw new Error("도구막대와 지우개 영역을 찾지 못했어요.");
    expect(panelRect.y).toBeGreaterThanOrEqual(barRect.y + barRect.height);
    await expect(range.getByRole("button", { name: "교점까지" })).toHaveAttribute("aria-pressed", "true");
    await range.getByRole("button", { name: "닿은 부분만" }).tap();
    await expect(eraser).toHaveAccessibleName("지우개");
    await page.keyboard.press("b");
    await expect(bar.locator('[data-studio-focus-action="pen"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#studio-app-shell")).toHaveAttribute("data-studio-history-total-appends", "0");
  });

  test("검색으로 연 레이어 창은 집중 캔버스 설정을 바꾸지 않고 닫힌다", async ({ page }) => {
    await page.goto("/studio/canvas?startTool=draw&openTool=layers", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    const panel = page.locator('#studio-inspector[data-studio-inspector-primary="layers"]');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    const close = panel.getByRole("button", { name: "설정 닫기", exact: true });
    const grip = panel.getByRole("slider", { name: /작업 패널 크기 조절/ });
    await expect(close).toBeInViewport({ ratio: 1 });
    const closeBox = await close.boundingBox(), gripBox = await grip.boundingBox();
    if (!closeBox || !gripBox) throw new Error("손잡이와 닫기 단추 위치를 찾지 못했어요.");
    expect(Math.min(closeBox.width, closeBox.height, gripBox.width, gripBox.height)).toBeGreaterThanOrEqual(44);
    expect(Math.abs(closeBox.y - gripBox.y)).toBeLessThan(8);
    await close.tap();
    await expect(panel).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-studio-canvas-focus-mode", "focus");
    await expect(page.locator("#studio-app-shell")).toHaveAttribute("data-studio-history-total-appends", "0");
  });

  test("움직이는 그림을 놓고 프레임을 바로 열어 정지한 장을 편집한다", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-studio-quick-start-dismissed", "1");
      localStorage.setItem("toonstudio-studio-mobile-hint-dismissed", "1");
      localStorage.setItem("toonstudio-studio-beta-notice-acknowledged", "2026-09-24-data-and-policy-v1");
    });
    await page.goto("/studio/canvas?startTool=draw", { waitUntil: "domcontentloaded" });
    await waitForCanvas(page);
    test.skip(!await page.evaluate(() => "ImageDecoder" in window), "이 브라우저에서는 원본 이미지로 재생합니다.");
    const images = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 160;
      const pen = canvas.getContext("2d")!;
      return ["#f8b04b", "#14a8ac", "#df5230"].map((color) => {
        pen.fillStyle = color;
        pen.fillRect(0, 0, canvas.width, canvas.height);
        return canvas.toDataURL().split(",")[1]!;
      });
    });
    const bytes = await assembleApng({
      frames: images.map((image) => ({ png: Buffer.from(image, "base64"), delayMs: 320 })),
      yieldToUi: () => Promise.resolve(),
    });
    await page.locator("[data-studio-canvas-viewport] .konvajs-content").first().drop({
      files: [{ name: "세-장.apng", mimeType: "image/apng", buffer: Buffer.from(bytes) }],
    });
    const editor = page.locator("#studio-app-shell");
    await expect(editor).toHaveAttribute("data-studio-history-total-appends", "1", { timeout: 30_000 });
    const frames = page.getByRole("button", { name: "프레임 편집 · 3장" });
    await expect(frames).toHaveText("프레임");
    await frames.tap();
    const panel = page.locator("[data-studio-frame-animation]");
    await expect(panel.getByRole("option")).toHaveCount(3);
    await panel.getByRole("button", { name: "현재 그림을 새 프레임으로 캡처" }).tap({ trial: true });
    const preview = panel.getByRole("img", { name: "프레임 미리보기" });
    const start = await preview.getAttribute("src");
    await panel.getByRole("button", { name: "프레임 애니메이션 재생" }).tap();
    await expect.poll(() => preview.getAttribute("src")).not.toBe(start);
    await expect(editor).toHaveAttribute("data-studio-history-total-appends", "1");
    await panel.getByRole("button", { name: "프레임 애니메이션 정지" }).tap();
    await expect(panel.getByRole("option", { selected: true }).locator("img")).toHaveAttribute("src", (await preview.getAttribute("src"))!);
    const key = panel.getByTestId("frame-drawing-role-bar").getByRole("button", { name: "키", exact: true });
    await key.tap();
    await expect(key).toHaveAttribute("aria-pressed", "true");
    await panel.getByTestId("frame-soundtrack-bar").getByText("소리 붙이기", { exact: true }).tap({ trial: true });
    await panel.getByRole("button", { name: "프레임 애니메이션 패널 닫기" }).tap();
    await expect(panel).toBeHidden();
    await expect(page.locator("[data-studio-thumb-arc-trigger]:visible")).toBeVisible();
    await expect(page.locator("[data-studio-focus-proof-trigger]:visible")).toBeVisible();
  });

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
