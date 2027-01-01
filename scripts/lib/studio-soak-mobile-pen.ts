import { ensureStudioFullTools } from "./studio-drawing-readiness";

import type { Page } from "playwright";


export async function ensureStudioSoakMobilePen(page: Page, timeoutMs: number): Promise<boolean> {
  const mobileDock = page.locator('[data-studio-mobile-editing-dock="true"]');
  const deadline = Date.now() + timeoutMs;
  const remaining = () => {
    const value = deadline - Date.now();
    if (value <= 0) throw new Error("모바일 소크의 펜 준비 예산을 초과했습니다.");
    return value;
  };
  // 집중 캔버스는 모바일 도크를 숨긴다. 실제 전체 도구 진입 후 모바일 도크를 기다린다.
  // 도크의 초기 가시성으로 PC 준비 경로를 선택하지 않는다.
  await ensureStudioFullTools(page, remaining());
  await mobileDock.waitFor({ state: "visible", timeout: remaining() });
  const pen = mobileDock.getByRole("button", { name: /^(?:펜|Pen)$/u });
  if (!(await pen.isVisible().catch(() => false))) return false;
  if (await pen.getAttribute("aria-pressed", { timeout: remaining() }) !== "true") await pen.click({ timeout: remaining() });
  await page.waitForTimeout(Math.min(80, remaining()));
  return await pen.getAttribute("aria-pressed", { timeout: remaining() }) === "true" && Date.now() < deadline;
}
