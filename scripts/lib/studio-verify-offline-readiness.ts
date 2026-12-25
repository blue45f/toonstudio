import { visibleStudioControl } from "./studio-shell-interactions";

import type { Page } from "playwright";

/** 작가가 저장 상태에서 현재 빌드의 도구 준비 완료를 확인한 뒤 네트워크를 끊는다. */
export async function prepareOfflineLifecycle(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 20_000 });
  const documentMenu = page.locator('[data-studio-document-popover-trigger="true"]');
  const documentDetails = page.locator('details[data-studio-document-offline-details="true"]');
  const documentVisible = await documentMenu.filter({ visible: true }).count() > 0;
  const center = page.getByRole("button", { name: /^저장 상태 열기:/u });
  const standalone = page.locator('details[data-studio-offline-panel="true"] > summary');
  if (documentVisible) {
    const menu = await visibleStudioControl(documentMenu, "원고 정보");
    if (await menu.getAttribute("aria-expanded") !== "true") await menu.click();
    const details = await visibleStudioControl(documentDetails, "오프라인 도구 준비");
    if (await details.getAttribute("open") === null) await (await visibleStudioControl(details.locator("summary"), "오프라인 도구 준비 펼치기")).click();
  } else {
    const entry = await visibleStudioControl(center.or(standalone), "오프라인 준비가 있는 저장 상태");
    await entry.click();
  }
  const panel = page.locator('[data-studio-offline-panel="true"]:visible');
  // Automatic preparation can still be working when the document menu opens.
  // Share the original click (8s) + readiness (50s) budget, rather than
  // failing before the enabled manual check can appear.
  const deadline = Date.now() + 58_000;
  await panel.getByRole("button", { name: /^오프라인 준비 다시 (확인|시도)$/u }).click({ timeout: Math.max(1, deadline - Date.now()) });
  await panel.getByText(/^(?:오프라인 전환 준비가 완료됐어요\. 편집 도구|오프라인 앱 준비가 완료됐어요\. 필수 리소스) [1-9]\d*개를 이 기기에서 확인했어요\.$/u)
    .waitFor({ state: "visible", timeout: Math.max(1, deadline - Date.now()) });
  if (documentVisible) {
    await page.keyboard.press("Escape");
    await documentDetails.waitFor({ state: "hidden" });
  } else if (await center.isVisible()) await page.keyboard.press("Escape");
  else await standalone.click();
}
