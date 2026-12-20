// @ts-check

/** 실제로 마운트된 셸의 사용자 조작 진입점을 기다린다. 로딩 표지만으로 준비를 선언하지 않는다.
 * @param {import("playwright").Page} page
 * @param {number} [timeoutMs]
 */
export async function waitForStudioShellHydration(page, timeoutMs = 60_000) {
  const editor = '[data-studio-editor="true"]:visible';
  const clarity = `${editor}[data-studio-drawing-clarity="true"]`;
  const hydrated = page.locator([
    `${clarity} [data-studio-clarity-more-trigger="true"]:visible`,
    `${clarity} button[data-studio-clarity-menu-trigger="true"]:visible`,
    `${clarity} nav[data-studio-standard-seven-menu="true"]:visible [data-studio-main-menu-trigger="file"]:visible`,
    `${editor}:not([data-studio-drawing-clarity="true"]) [data-studio-command-bar-settings-trigger="true"]`,
  ].join(", "));
  await hydrated.waitFor({ state: "attached", timeout: timeoutMs });
  if (await hydrated.count() !== 1) throw new Error("Studio 셸 준비 진입점은 정확히 하나여야 합니다.");
}
