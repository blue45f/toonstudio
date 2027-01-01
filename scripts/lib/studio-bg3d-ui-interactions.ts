import { ensureStudioFullTools } from "./studio-drawing-readiness";
import { runStudioClarityAction, runStudioClarityDrawerQuickAction, visibleStudioControl } from "./studio-shell-interactions";

import type { Locator, Page } from "playwright";

const TASK_GROUPS: Readonly<Record<string, RegExp>> = {
  templates: /^(장면 만들기|Build scene)$/u,
  shapes: /^(장면 만들기|Build scene)$/u,
  models: /^(장면 만들기|Build scene)$/u,
  view: /^(구도·작화|Frame and render)$/u,
  lt: /^(구도·작화|Frame and render)$/u,
  layers: /^(장면 레이어|Scene layers)$/u,
};

/** 새 편집기는 장면 도우미로 열리므로 작업 탭을 찾기 전에 실제 정밀 편집 모드로 전환한다. */
export async function openStudioBg3dProfessionalMode(dialog: Locator, timeoutMs = 15_000): Promise<void> {
  const professional = await visibleStudioControl(dialog.getByRole("group", { name: "3D 편집 모드", exact: true })
    .getByRole("button", { name: /^정밀(?: 편집)?$/u }), "3D 정밀 편집 모드", timeoutMs);
  if (await professional.getAttribute("aria-pressed") !== "true") await professional.click();
  await dialog.and(dialog.page().locator('[data-studio-bg3d-experience="pro"]'))
    .waitFor({ state: "visible", timeout: timeoutMs });
}

/** 다른 작업 그룹의 탭은 마운트되지 않으므로 먼저 실제 그룹 버튼으로 이동한다. */
export async function selectStudioBg3dTaskTab(dialog: Locator, tabId: string, timeoutMs = 15_000): Promise<void> {
  const groupName = TASK_GROUPS[tabId];
  if (!Object.hasOwn(TASK_GROUPS, tabId) || !groupName) throw new Error(`알 수 없는 3D 작업 탭: ${tabId}`);
  const deadline = Date.now() + timeoutMs;
  const remaining = () => {
    const ms = deadline - Date.now();
    if (ms <= 0) throw new Error(`3D 작업 탭 ${tabId} 준비 기한을 초과했습니다.`);
    return ms;
  };
  // 정밀 모드 표시와 지연 로딩된 속성 패널의 마운트는 별개다. 로딩 중에는
  // 간편·전체 속성 모두 없으므로 실제 조작 대상이 나타날 때까지 기존 기한 내에서 기다린다.
  const expand = dialog.getByTestId("unified-stage-open-full-pro-tabs").filter({ visible: true });
  const group = dialog.getByRole("group", { name: /^(3D 작업 선택|Choose a 3D task)$/u });
  const tab = dialog.locator(`#bg3d-tab-${tabId}`).filter({ visible: true });
  await expand.or(group.filter({ visible: true })).or(tab).first().waitFor({ state: "visible", timeout: remaining() });
  if (await expand.count()) {
    const stage = tabId === "view" ? "shot" : tabId === "lt" ? "ink" : tabId === "shapes" ? "pose" : "build";
    const task = dialog.getByTestId(`unified-inspector-stage-${stage}`);
    if (await task.getAttribute("aria-pressed", { timeout: remaining() }) !== "true") await task.click({ timeout: remaining() });
    await expand.click({ timeout: remaining() });
    await dialog.getByTestId("unified-stage-return-streamlined-btn").waitFor({ state: "visible", timeout: remaining() });
  }
  if (await tab.count() === 0) {
    await (await visibleStudioControl(group.getByRole("button", { name: groupName }), `3D 작업 그룹 ${tabId}`, remaining())).click({ timeout: remaining() });
  }
  const control = await visibleStudioControl(tab, `3D 작업 탭 ${tabId}`, remaining());
  if (await control.getAttribute("aria-selected", { timeout: remaining() }) !== "true") await control.click({ timeout: remaining() });
  await dialog.locator(`#bg3d-tab-${tabId}[aria-selected="true"]`).waitFor({ state: "visible", timeout: remaining() });
}

export async function openStudioBg3dEnginePanel(dialog: Locator, timeoutMs = 15_000): Promise<void> {
  await selectStudioBg3dTaskTab(dialog, "view", timeoutMs);
  const camera = await visibleStudioControl(dialog.locator("#bg3d-view-tab-camera"), "3D 보기의 카메라·엔진 설정", timeoutMs);
  if (await camera.getAttribute("aria-selected") !== "true") await camera.click();
}

/** 컷 프로젝트의 별도 기록과 구별해 실제 장면 뷰포트의 Undo/Redo를 선택한다. */
export async function studioBg3dSceneHistoryControl(
  dialog: Locator, action: "undo" | "redo", timeoutMs = 15_000,
): Promise<Locator> {
  const name = action === "undo" ? "실행 취소" : "다시 실행";
  const viewport = dialog.getByTestId("studio-bg3d-viewport");
  const mobile = dialog.getByTestId("bg3d-mobile-viewport-toolbar").filter({ visible: true });
  const compact = await mobile.count() > 0;
  const more = compact ? mobile.getByTestId("bg3d-mobile-viewport-more-btn") : viewport.getByTestId("bg3d-viewport-more-tools-btn");
  const control = compact ? mobile.getByTestId(`bg3d-mobile-scene-${action}`) : viewport.getByRole("button", { name, exact: true });
  if (!await control.filter({ visible: true }).count() && await more.isVisible() && await more.getAttribute("aria-expanded") === "false") {
    await more.click({ timeout: timeoutMs });
  }
  return visibleStudioControl(control, `3D 장면 ${name}`, timeoutMs);
}

/** 픽셀 검사는 사용자가 접을 수 있는 컷·에셋 패널을 먼저 접고 같은 온전한 캔버스를 측정한다. */
export async function prepareStudioBg3dViewportCapture(dialog: Locator): Promise<void> {
  const cuts = dialog.getByTestId("scene3d-cut-panel").filter({ visible: true });
  if (await cuts.count() > 0) {
    const panel = await visibleStudioControl(cuts, "3D 컷 버전 패널");
    if (await panel.getAttribute("open") !== null) {
      await panel.locator(":scope > summary").click();
      await panel.and(dialog.page().locator("details:not([open])")).waitFor({ state: "visible" });
    }
  }
  const shelf = dialog.getByTestId("studio-bg3d-asset-shelf").filter({ visible: true });
  if (await shelf.count() > 0) {
    await (await visibleStudioControl(shelf.getByRole("button", { name: /^(쉘프 접기|Collapse shelf)$/u }), "3D 에셋 쉘프 접기")).click();
    await shelf.waitFor({ state: "hidden" });
  }
  await dialog.getByTestId("studio-bg3d-viewport").scrollIntoViewIfNeeded();
}

/** 데스크톱의 전체 도구와 모바일 더보기는 같은 출시 카탈로그로 연결된다. */
export async function openStudioAllTools(page: Page, timeoutMs = 60_000): Promise<Locator> {
  const catalog = page.getByRole("dialog", { name: "전체 도구", exact: true }).filter({ visible: true });
  if (await catalog.count() === 0) {
    const deadline = Date.now() + timeoutMs;
    await ensureStudioFullTools(page, timeoutMs);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("전체 도구 카탈로그 준비 기한을 초과했습니다.");
    const trigger = page.locator('[data-studio-rail-all-tools="true"]')
      .or(page.locator('[data-studio-tool-rail-settings="true"]').getByRole("button", { name: "전체 도구", exact: true }))
      .filter({ visible: true });
    // 머리글이 먼저 뜨고 도구 줄과 메뉴는 조금 뒤에 붙는다. 어느 길이든 보인 뒤에 고른다.
    await trigger
      .or(page.locator('[data-studio-clarity-menu-trigger="true"][data-studio-menu-drawer="true"], [data-studio-clarity-more-trigger="true"]'))
      .filter({ visible: true }).first().waitFor({ state: "visible", timeout: remaining });
    if (await trigger.count() > 0) await (await visibleStudioControl(trigger, "전체 도구 열기")).click();
    else if (!await runStudioClarityDrawerQuickAction(page, "all-tools")) await runStudioClarityAction(page, "all");
  }
  return visibleStudioControl(catalog, "전체 도구 카탈로그");
}

/** 3D background is a locked built-in command in the compact rail, not a pinnable shortcut. */
export async function openStudioBg3dFromCurrentTools(page: Page, timeoutMs = 60_000): Promise<void> {
  const rail = page.locator('button[data-studio-rail-tool-id="bg3d"]').filter({ visible: true });
  if (await rail.count() > 0) {
    await (await visibleStudioControl(rail, "3D 배경 레일", timeoutMs)).click();
    return;
  }
  const catalog = await openStudioAllTools(page, timeoutMs);
  await catalog.getByRole("searchbox", { name: "전체 도구 검색", exact: true }).fill("bg3d");
  const entry = catalog.locator('button[data-studio-catalog-tool-id="bg3d"]');
  await (await visibleStudioControl(entry, "3D 배경 카탈로그 명령", timeoutMs)).click();
  await catalog.waitFor({ state: "hidden", timeout: timeoutMs });
}
