import type { Page } from "playwright";

/** 실제로 마운트된 셸의 사용자 조작 진입점을 기다린다. 로딩 표지만으로 준비를 선언하지 않는다. */
export async function waitForStudioShellHydration(page: Page, timeoutMs = 60_000): Promise<void> {
  const editor = '[data-studio-editor="true"]:visible';
  const hydrated = page.locator([
    `${editor}[data-studio-drawing-clarity="true"] [data-studio-clarity-more-trigger="true"]:visible`,
    `${editor}:not([data-studio-drawing-clarity="true"]) [data-studio-command-bar-settings-trigger="true"]`,
  ].join(", "));
  await hydrated.waitFor({ state: "attached", timeout: timeoutMs });
  if (await hydrated.count() !== 1) throw new Error("Studio 셸 준비 진입점은 정확히 하나여야 합니다.");
}
