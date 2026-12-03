import { openStudioExportPanel, visibleStudioControl } from "../../scripts/lib/studio-shell-interactions";

import type { Locator, Page } from "@playwright/test";

/** 기존 획의 PNG 내보내기 차단을 현재 보이는 실제 진입점으로 요청한다. */
export async function clickPigmentBlockedPngExport(page: Page, blocked: Locator): Promise<void> {
  const clarity = page.locator('[data-studio-editor="true"][data-studio-drawing-clarity="true"]:visible');
  if (await clarity.isVisible()) {
    const panel = await openStudioExportPanel(page);
    await panel.getByRole("button", { name: "현재 페이지 PNG 다운로드", exact: true }).click();
    await panel.waitFor({ state: "hidden" });
  } else {
    const directExport = page.locator('button[data-studio-primary-action="export"]');
    await (await visibleStudioControl(directExport, "현재 페이지 내보내기")).click();
  }
  await blocked.waitFor({ state: "visible" });
}
