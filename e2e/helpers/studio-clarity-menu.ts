import type { Locator, Page } from "@playwright/test";

/**
 * 원고 행1의 표준 메뉴 제목을 찾는다. '간단히' 화면 구성(그리고 '전체'의 1180px 아래)은 일곱 메뉴를
 * `메뉴` 단추 하나로 접어 두므로, 제목이 보이지 않으면 `메뉴`를 먼저 열고 그 안의 같은 제목을 돌려준다.
 */
export async function revealStudioClarityMenuTrigger(page: Page, groupId: string): Promise<Locator> {
  const selector = `[data-studio-main-menu-trigger="${groupId}"]`;
  const inline = page.locator(`[data-studio-drawing-clarity-header]:visible ${selector}`).filter({ visible: true });
  if (await inline.count() > 0) return inline.first();
  const folded = page.locator('[data-studio-clarity-menu-trigger="true"]').filter({ visible: true });
  await folded.first().waitFor({ state: "visible", timeout: 120_000 });
  if (await folded.first().getAttribute("aria-expanded") !== "true") await folded.first().click();
  const trigger = page.locator(`[data-studio-clarity-menu-popover="true"] ${selector}`);
  await trigger.waitFor({ state: "visible" });
  return trigger;
}
