import { runStudioClarityAction } from "./studio-shell-interactions";

import type { Locator, Page } from "playwright";

/** 혼자 그리는 Clarity 상태에서 플로팅 배치 제어를 검증할 수 있게 허들을 연다. */
export async function ensureClarityHuddleOpenForFloatingTest(
  page: Page,
  drawing: boolean,
  floatingTool: Locator,
): Promise<void> {
  if (!drawing || (await floatingTool.isVisible())) return;
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("toonspectrum:studio-p2p-huddle:open", { detail: { source: "verify-menus" } }));
  });
}

/** Clarity 저장/신뢰성 상태 팝오버와 문제 해결 다이얼로그를 함께 검증한다. */
export async function assertClaritySaveAndReliabilityPopover(
  page: Page,
  saveStatus: Locator,
): Promise<void> {
  const saveSummaryChip = page.locator('button[data-studio-drawing-save-summary="true"]');
  if (await saveSummaryChip.isVisible()) {
    await saveSummaryChip.click();
    const recovery = page.getByRole("dialog", { name: "저장과 복구", exact: true });
    const connection = recovery.locator("details").filter({ has: page.getByText("연결·복구 기록 보기", { exact: true }) });
    await connection.locator("summary").click();
    await connection.getByText(/서버 저장(은| 여부를) .*확인/).waitFor({ state: "visible", timeout: 5000 });
    await recovery.getByRole("button", { name: "저장 상태 닫기", exact: true }).click();
    await recovery.waitFor({ state: "hidden", timeout: 5000 });
    return;
  }

  await saveStatus.click();
  const docPopover = page.locator('[data-studio-document-popover="true"]');
  await docPopover.waitFor({ state: "visible", timeout: 5000 });
  await docPopover.locator(".studio-drawing-document-status").waitFor({ state: "visible", timeout: 5000 });
  await page.keyboard.press("Escape");
  await docPopover.waitFor({ state: "hidden", timeout: 5000 });

  await runStudioClarityAction(page, "status", 8_000);
  const reliabilityDialog = page.getByRole("dialog", { name: "저장·화면 문제 해결", exact: true });
  await reliabilityDialog.waitFor({ state: "visible", timeout: 5000 });
  await reliabilityDialog.locator('[data-studio-reliability-detail-channel="save"]').waitFor({ state: "visible", timeout: 5000 });
  await page.keyboard.press("Escape");
  await reliabilityDialog.waitFor({ state: "hidden", timeout: 5000 });
}
