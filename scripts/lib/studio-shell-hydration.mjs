// @ts-check

/** 실제로 마운트된 셸의 사용자 조작 진입점을 기다린다. 로딩 표지만으로 준비를 선언하지 않는다.
 * @param {import("playwright").Page} page
 * @param {number} [timeoutMs]
 */
export async function waitForStudioShellHydration(page, timeoutMs = 60_000) {
  const editor = '[data-studio-editor="true"]:visible';
  const clarity = `${editor}[data-studio-drawing-clarity="true"]`;
  // 좁은 헤더의 메뉴와 가로 메뉴는 같은 명령의 입구다. 더보기는 두 입구가 모두 없을 때만 쓴다.
  // 서랍을 연 상태에서도 안쪽의 파일 버튼과 토글을 중복해서 세지 않는다.
  const menu = 'button[data-studio-clarity-menu-trigger="true"]:visible';
  const file = 'nav[data-studio-standard-seven-menu="true"]:visible [data-studio-main-menu-trigger="file"]:visible';
  const withoutMenu = `${clarity}:not(:has(${menu}))`;
  const hydrated = page.locator([
    `${clarity} ${menu}`,
    `${withoutMenu} ${file}`,
    `${withoutMenu}:not(:has(${file})) [data-studio-clarity-more-trigger="true"]:visible`,
    `${editor}:not([data-studio-drawing-clarity="true"]) [data-studio-command-bar-settings-trigger="true"]`,
  ].join(", "));
  await hydrated.waitFor({ state: "attached", timeout: timeoutMs });
  if (await hydrated.count() !== 1) throw new Error("Studio 셸 준비 진입점은 정확히 하나여야 합니다.");
}
