import { runStudioClarityAction } from "./studio-shell-interactions";
import { waitForRendererQuiet } from "./studio-verify-render-settle";

import type { Locator, Page } from "playwright";

/** 보기 설정 창의 접힌 배치 칸을 열어 배치 편집·완료 단추를 누를 수 있게 한다. */
export async function openFloatingArrangementSection(dialog: Locator): Promise<void> {
  const summary = dialog.locator("#studio-shell-floating-arrangement-heading");
  await summary.waitFor({ state: "visible", timeout: 5000 });
  const details = summary.locator("xpath=ancestor::details[1]");
  if (await details.getAttribute("open") === null) await summary.click();
}

/** 참여자가 준비되기 전 지나간 요청만 다시 보낸다. 이미 붙은 패널의 표시 여부는 별도로 검사한다. */
export async function openMissingStudioHuddle(
  panel: Pick<Locator, "count" | "waitFor">,
  open: () => Promise<void>,
): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (await panel.count()) return;
    await open();
    try {
      await panel.waitFor({ state: "attached", timeout: 4_000 });
      return;
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "TimeoutError" || attempt === 3) throw error;
    }
  }
}

/** 혼자 그리는 Clarity 상태에서 플로팅 배치 제어를 검증할 수 있게 허들을 연다. */
export async function ensureClarityHuddleOpenForFloatingTest(
  page: Page,
  drawing: boolean,
  floatingTool: Locator,
): Promise<void> {
  if (!drawing || (await floatingTool.isVisible())) return;
  await page.locator('html[data-studio-canvas-focus-mode="full-tools"]:not([data-studio-stroke-focus-phase])')
    .waitFor({ state: "attached", timeout: 10_000 });
  await waitForRendererQuiet(page, { quietMs: 500, timeoutMs: 5_000 });
  await openMissingStudioHuddle(floatingTool, () => page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("toonspectrum:studio-p2p-huddle:open", { detail: { source: "toolbar" } }));
  }));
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
