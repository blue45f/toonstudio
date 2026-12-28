import { expect, type Locator, type Page } from "@playwright/test";

/** 지연 로딩되는 집중 캔버스가 모드를 정하기 전에는 기존 메뉴가 잠깐 보일 수 있다. */
export async function waitForStudioCanvasTools(page: Page, ready: Locator, timeout: number): Promise<void> {
  // 모드 확인, 실제 전환, 원래 조작 대상 확인까지 같은 준비 시간 안에서 끝낸다.
  const deadline = Date.now() + timeout;
  const remaining = () => Math.max(1, deadline - Date.now());
  const root = page.locator("html");
  const mode = "data-studio-canvas-focus-mode";
  await expect(root).toHaveAttribute(mode, /^(focus|full-tools)$/u, { timeout });
  // 도구가 먼저 그려져도 시작 화면 덮개가 포인터 입력을 가로채는 동안에는 도구 전환을 시도하지 않는다.
  await expect(page.locator('[data-studio-editor-opening-cover="cover"]')).toBeHidden({ timeout: remaining() });
  if (await root.getAttribute(mode) === "focus") {
    const toggle = page.locator('[data-studio-canvas-focus-bar="true"] button[data-studio-canvas-focus-toggle="show-all-tools"]')
      .filter({ visible: true });
    await expect(toggle).toHaveAccessibleName(/^(모든 도구 보기|Show all tools)$/u, { timeout: remaining() });
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    const action = { timeout: Math.min(10_000, remaining()) };
    if (touch) await toggle.tap(action);
    else await toggle.click(action);
    await expect(toggle).toBeHidden({ timeout: remaining() });
  }
  await expect(root).toHaveAttribute(mode, "full-tools", { timeout: remaining() });
  await expect(ready).toBeVisible({ timeout: remaining() });
}

/** 새 원고와 저장한 원고 모두 데스크톱 메뉴 또는 휴대폰 더보기가 실제로 열릴 때까지 기다린다. */
export async function openDrawingEditor(page: Page, url = "/studio/canvas"): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const entry = (page.viewportSize()?.width ?? 1440) < 768
    ? '[data-studio-clarity-more-trigger="true"]'
    : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]';
  await waitForStudioCanvasTools(page, page.locator(entry).filter({ visible: true }).first(), 120_000);
  await expect(page.locator("[data-studio-canvas-viewport]").first()).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
}
