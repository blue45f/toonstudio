import { visibleStudioControl } from "./studio-shell-interactions";
import { studioHistoryControlSelector, type StudioHistoryControlKind } from "./studio-verify-history-controls.mjs";

import type { Page } from "playwright";

/**
 * 지금 보이는 기록 명령 하나를 실제로 누른다. PC의 `.studio-drawing-clarity-history` 영역을 먼저 쓰고,
 * 폰에서는 하단 독에 늘 보이는 되돌리기·다시(`data-studio-primary-action`)를 쓴다. 폰 상단에 펼칠 편집 행은 없다.
 */
export async function clickStudioSoakHistoryAction(page: Page, action: StudioHistoryControlKind): Promise<boolean> {
  const selector = studioHistoryControlSelector(action);
  const current = page.locator(selector).and(page.locator(".studio-drawing-clarity-history button")).filter({ visible: true });
  const candidates = await current.count() > 0 ? current : page.locator(selector).filter({ visible: true });
  if (await candidates.count() === 0) return false;
  const button = await visibleStudioControl(candidates, "소크 " + action + " 기록 명령", 1_000);
  if (await button.isDisabled()) return false;
  await button.click({ timeout: 5_000 });
  return true;
}
