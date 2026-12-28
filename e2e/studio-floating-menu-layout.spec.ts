import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { openStudioMainMenu, runStudioClarityAction } from "../scripts/lib/studio-shell-interactions";

import { createStudioStageJourney } from "./helpers/studio-stage-journey";

test.use({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block" });

async function openStudio(page: Page, baseURL: string | undefined) {
  test.setTimeout(180_000);
  const { prepare, assertClean } = createStudioStageJourney(baseURL, false);
  await prepare(page, "/studio/draft/tool-windows-" + randomUUID() + "?workspace=draw");
  return assertClean;
}

async function openCommand(page: Page, group: string, item: string) {
  const menu = await openStudioMainMenu(page, group);
  await menu.locator(`[data-studio-menu-item-id="${item}"]`).press("Enter");
}

async function expectFloatingSurfaceInsideViewport(
  page: Page,
  selector: string,
  minimumWidth: number,
  minimumHeight: number,
): Promise<void> {
  const surface = page.locator(selector);
  await expect(surface).toBeVisible({ timeout: 20_000 });
  await expect(surface).toHaveAttribute("data-studio-floating-surface", "true");
  const box = await surface.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("도구 창과 화면의 크기를 확인할 수 없습니다.");
  expect(box.width).toBeGreaterThanOrEqual(minimumWidth);
  expect(box.height).toBeGreaterThanOrEqual(minimumHeight);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(await surface.locator("[data-studio-floating-surface-resize-handle]").count()).toBeGreaterThan(0);
}

async function moveAndResize(page: Page, selector: string, label: string) {
  const surface = page.locator(selector);
  const move = surface.getByRole("button", { name: label + " 이동", exact: true });
  await expect(move).toBeVisible();
  const before = await surface.boundingBox();
  if (!before) throw new Error(label + " 도구 창의 크기를 읽지 못했습니다.");
  // 가장자리 스냅 영역을 한 번에 벗어난다.
  await move.press("Alt+Shift+ArrowRight");
  await expect.poll(async () => (await surface.boundingBox())?.x).toBeGreaterThan(before.x);
  const right = surface.getByRole("button", { name: label + " 오른쪽 크기 조절", exact: true });
  await right.press("Alt+ArrowRight");
  await expect.poll(async () => (await surface.boundingBox())?.width).toBeGreaterThan(before.width);
}

const viewPanel = '[data-studio-shell-view-options-panel="true"]';
const workspace = "화면과 작업 환경";

test("화면과 작업 환경 창을 키보드로 이동하고 크기를 바꾼다", async ({ page, baseURL }, info) => {
  const assertClean = await openStudio(page, baseURL);
  await openCommand(page, "window", "density-full");
  await runStudioClarityAction(page, "view");
  await expectFloatingSurfaceInsideViewport(page, viewPanel, 520, 640);
  await moveAndResize(page, viewPanel, workspace);
  await expectFloatingSurfaceInsideViewport(page, viewPanel, 520, 640);
  await page.screenshot({ path: info.outputPath("view-options-floating.png") });
  assertClean();
});

test("소재·3D 장면·스타일·AI·말풍선을 메뉴로 열고 작업 창을 조작한다", async ({ page, baseURL }, info) => {
  const assertClean = await openStudio(page, baseURL);

  const cases = [
    { group: "window", item: "template", id: "asset-group", label: "소재", minWidth: 500, minHeight: 600 },
    { group: "brush", item: "bg", id: "bg-group", label: "장면", minWidth: 460, minHeight: 580 },
    { group: "brush", item: "style", id: "style-group", label: "스타일", minWidth: 400, minHeight: 540 },
    { group: "ai", item: "ai-assist", id: "ai-group", label: "AI 도우미", minWidth: 520, minHeight: 600 },
    { group: "text", item: "bubble", id: "bubble-menu", label: "말풍선", minWidth: 440, minHeight: 560 },
  ] as const;

  for (const item of cases) {
    await openCommand(page, item.group, item.item);
    const selector = `[data-studio-tool-popover="${item.id}"]`;
    await expectFloatingSurfaceInsideViewport(page, selector, item.minWidth, item.minHeight);
    const surface = page.locator(selector);
    await expect(surface.getByRole("button", { name: `${item.label} 이동`, exact: true })).toBeVisible();
    if (item.id === "bg-group") {
      await expect(surface.getByRole("button", { name: "3D 장면 만들기" })).toBeVisible({ timeout: 30_000 });
      await moveAndResize(page, selector, item.label);
      await expectFloatingSurfaceInsideViewport(page, selector, item.minWidth, item.minHeight);
    }
    await page.screenshot({ path: info.outputPath(`${item.id}.png`) });
    await surface.getByRole("button", { name: `${item.label} 닫기`, exact: true }).click();
    await expect(surface).toBeHidden();
  }
  assertClean();
});

test("전체 도구와 더보기가 겹치지 않고 보기 창을 닫으면 초점이 돌아온다", async ({ page, baseURL }) => {
  const assertClean = await openStudio(page, baseURL);
  await openCommand(page, "window", "density-full");
  for (const width of [1024, 1440, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    const more = page.locator('[data-studio-rail-all-tools="true"]');
    const view = page.locator('[data-studio-clarity-more-trigger="true"]');
    await expect(more).toBeVisible();
    await expect(view).toBeVisible();
    const railBox = await more.boundingBox();
    const viewBox = await view.boundingBox();
    if (!railBox || !viewBox) throw new Error("작업대의 단추 위치를 확인할 수 없습니다.");
    const overlaps = railBox.x < viewBox.x + viewBox.width
      && viewBox.x < railBox.x + railBox.width
      && railBox.y < viewBox.y + viewBox.height
      && viewBox.y < railBox.y + railBox.height;
    expect(overlaps, `${width}px에서 전체 도구와 더보기 겹침`).toBe(false);
    await more.click();
    const tools = page.getByRole("dialog", { name: "전체 도구", exact: true });
    await expect(tools).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tools).toBeHidden();
    await runStudioClarityAction(page, "view");
    const panel = page.locator(viewPanel);
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: workspace + " 닫기", exact: true }).click();
    await expect(panel).toBeHidden();
    await expect(view).toBeFocused();
  }
  assertClean();
});
