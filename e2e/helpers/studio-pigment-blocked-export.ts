import { openStudioExportPanel } from "../../scripts/lib/studio-shell-interactions";

import type { Locator, Page } from "@playwright/test";

/** 현재 셸의 실제 출력 설정에서 PNG를 요청하고 이전 안료 획의 차단 결과를 확인한다. */
export async function clickPigmentBlockedPngExport(page: Page, blocked: Locator): Promise<void> {
  const panel = await openStudioExportPanel(page);
  await panel.getByRole("button", { name: "현재 페이지 PNG 다운로드", exact: true }).click();
  await panel.waitFor({ state: "hidden" });
  await blocked.waitFor({ state: "visible" });
}
