import { openStudioExportPanel } from "../../scripts/lib/studio-shell-interactions";

import type { Locator, Page } from "@playwright/test";

/** 기존 획의 내보내기 차단을 현재 보이는 실제 진입점으로 요청한다. */
export async function clickPigmentBlockedPngExport(page: Page, blocked: Locator): Promise<void> {
  const panel = page.locator('[data-studio-export-menu-panel="true"]');
  if (!await panel.isVisible()) {
    const entry = page.locator('button[data-studio-clarity-export-btn="true"]:visible, button[data-studio-primary-action="export"]:visible, [data-studio-clarity-more-trigger="true"]:visible');
    if (await entry.count() === 0) {
      await openStudioExportPanel(page);
    } else {
      // 배치가 바뀌어도 실제 클릭과 그 결과는 현재 보이는 진입점에서 판정한다.
      await entry.first().click();
      const task = page.locator('dialog[data-studio-drawing-task="tools"]');
      // 원고 헤더는 출력 패널, 구형 직접 동작은 차단 결과, 더보기는 도구 선택 화면을 연다.
      await task.or(panel).or(blocked).filter({ visible: true }).first().waitFor({ state: "visible" });
      if (await blocked.isVisible()) return;
      if (await task.isVisible()) {
        await task.locator('[data-drawing-task-category="output"]').click();
        await task.getByRole("button", { name: "원고 내보내기", exact: true }).click();
        await task.waitFor({ state: "detached" });
      }
    }
  }
  await panel.waitFor({ state: "visible" });
  await panel.getByRole("button", { name: "현재 페이지 PNG 다운로드", exact: true }).click();
  await panel.waitFor({ state: "hidden" });
  await blocked.waitFor({ state: "visible" });
}
