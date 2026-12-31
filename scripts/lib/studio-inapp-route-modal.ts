import { ensureStudioFullTools } from "./studio-drawing-readiness";
import { visibleStudioControl } from "./studio-shell-interactions";

import type { Page } from "playwright";


/** 만화 라우트가 의도적으로 연 컨트롤 룸의 감사 후 실제 닫기 동선부터 검증한다. */
export async function closeStudioInAppRouteModal(page: Page, routeId: string, timeoutMs = 10_000): Promise<string | null> {
  if (routeId !== "comic") return null;
  const name = "스토리보드 컨트롤 룸";
  const dialog = page.getByRole("dialog", { name, exact: true }).filter({ visible: true });
  await dialog.waitFor({ state: "visible", timeout: timeoutMs });
  if (await dialog.count() !== 1 || await dialog.getAttribute("aria-modal") !== "true") {
    throw new Error("만화 라우트의 스토리보드 모달이 유일한 활성 대화상자가 아닙니다.");
  }
  const close = await visibleStudioControl(dialog.getByRole("button", { name: "닫기", exact: true }),
    "스토리보드 닫기", timeoutMs);
  await close.click({ timeout: timeoutMs });
  await dialog.waitFor({ state: "hidden", timeout: timeoutMs });
  return name;
}


export function isStudioInAppEditorRoute(routeId: string): boolean {
  return ["editor", "comic", "animation", "brushes"].includes(routeId);
}

// The initial focus canvas is an intentional editor surface, not the full mobile dock.
// The actual return journey below verifies both the tool transition and the destination.
export const STUDIO_INAPP_EDITOR_CANVAS_READY = '[data-studio-editor="true"] [data-studio-canvas-viewport="true"]';
export const STUDIO_INAPP_EDITOR_TOOLS_READY = [
  '[data-studio-canvas-focus-bar="true"] [data-studio-focus-action="pen"]:visible',
  '[data-studio-mobile-editing-dock="true"]:visible',
  '[data-studio-mobile-primary-actions="true"]:visible',
].join(", ");

export async function verifyStudioInAppEditorReturn(
  page: Page,
  auditExpanded: () => Promise<void>,
  timeoutMs = 10_000,
): Promise<{ expandedFocusCanvas: boolean; returnDestination: string }> {
  const expandedFocusCanvas = await ensureStudioFullTools(page, timeoutMs);
  const editorReturn = page.locator('[data-studio-editor-return]').filter({ visible: true });
  await editorReturn.waitFor({ state: "visible", timeout: timeoutMs });
  if (await editorReturn.count() !== 1) throw new Error("보이는 편집기 복귀 단추는 하나여야 합니다.");
  await auditExpanded();
  await editorReturn.click({ timeout: timeoutMs });
  await page.waitForURL((url) => url.pathname === "/studio", { timeout: timeoutMs });
  const returnDestination = new URL(page.url()).pathname;
  if (returnDestination !== "/studio") throw new Error(`편집기 복귀 경로가 잘못됐어요: ${returnDestination}`);
  return { expandedFocusCanvas, returnDestination };
}
