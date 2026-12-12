import { expect, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu } from "../../scripts/lib/studio-shell-interactions";

/** 원고 정보 시트와 파일 메뉴가 공유하는 file.export-backup 명령의 실제 저장 준비까지 확인한다. */
export async function downloadStudioProjectBackup(page: Page, info?: TestInfo, name = "project", timeout = 60_000): Promise<Download> {
  const documentButton = page.locator('[data-studio-mobile-document-trigger="true"]').filter({ visible: true });
  const mobile = await documentButton.isVisible();
  let action: Locator;
  if (mobile) {
    await documentButton.tap({ timeout: 10_000 });
    action = page.locator('[data-studio-document-sheet="true"] [data-studio-document-popover-item="save-file"]');
  } else {
    const menu = await openStudioMainMenu(page, "file");
    action = menu.locator('[data-studio-menu-item-id="export-json"]');
  }

  await expect(action).toBeVisible({ timeout: 10_000 });
  try {
    await expect(action).toBeEnabled({ timeout: 30_000 });
    await expect(action).not.toHaveAttribute("aria-disabled", "true");
  } catch (error) {
    if (info) {
      const evidence = await action.evaluate(element => ({
        disabled: element.matches(":disabled") || element.getAttribute("aria-disabled") === "true",
        text: element.textContent,
        detail: element.closest("[data-studio-document-sheet]")?.querySelector(".studio-drawing-document-detail")?.textContent,
        reasons: (element.getAttribute("aria-describedby") ?? "").split(/\s+/u).filter(Boolean)
          .map(id => document.getElementById(id)?.textContent),
      }));
      await info.attach("backup-unavailable-" + name, { body: JSON.stringify(evidence), contentType: "application/json" });
    }
    throw error;
  }
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout }),
    mobile ? action.tap({ timeout: 10_000 }) : action.click({ timeout: 10_000 }),
  ]);
  return download;
}
