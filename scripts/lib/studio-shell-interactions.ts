import { errors, type Locator, type Page } from "playwright";

import { studioStandardSevenMenuGroupFor } from "../../apps/web/src/domains/creator/studio-shell/studio-standard-seven-menu-projection";

import { ensureStudioFullTools } from "./studio-drawing-readiness";
import { waitForStudioShellHydration } from "./studio-shell-hydration";

export { waitForStudioShellHydration };

/** 숨은 이전 셸과 현재 셸이 함께 마운트되어도 실제 조작 대상은 하나여야 한다. */
export async function visibleStudioControl(locator: Locator, description: string, timeoutMs?: number): Promise<Locator> {
  const visible = locator.filter({ visible: true });
  await visible.waitFor({ state: "visible", ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }) });
  const count = await visible.count();
  if (count !== 1) throw new Error(`${description}: 표시된 조작 대상이 ${count}개입니다 (기대: 1개).`);
  return visible;
}

/** 작업실 요약 막대가 압축된 화면에서는 더 보기를 거쳐 같은 고급 편집기를 연다. */
export async function enterStudioCharacterAdvancedEditing(page: Page, timeout = 60_000): Promise<Locator> {
  const studio = await visibleStudioControl(page.locator('[data-character-shaper="true"]'), "3D 캐릭터 작업실", timeout);
  const advanced = page.getByRole("button", { name: "고급 편집", exact: true }).filter({ visible: true });
  if (!(await advanced.isVisible())) {
    await studio.getByRole("button", { name: "더 보기", exact: true }).click({ timeout });
  }
  await advanced.click({ timeout });
  return visibleStudioControl(page.locator('[data-studio-vrm-dialog="true"]'), "고급 캐릭터 편집기", timeout);
}

export interface StudioWorkspaceDormancy {
  gateCount: number;
  heavyMenuCount: number;
  dialogCount: number;
  triggerCount: number;
  triggerVisible: boolean;
}

export function studioWorkspaceDormancyMatches(
  snapshot: StudioWorkspaceDormancy, clarity: boolean, phase: "initial" | "project-tools" = "initial",
): boolean {
  const expectedGateCount = clarity && phase === "initial" ? 0 : 1;
  const expectedTriggerVisible = clarity && phase === "project-tools";
  return snapshot.gateCount === expectedGateCount && snapshot.triggerCount === expectedGateCount
    && snapshot.heavyMenuCount === 0 && snapshot.dialogCount === 0 && snapshot.triggerVisible === expectedTriggerVisible;
}

async function workspaceDormancy(page: Page): Promise<StudioWorkspaceDormancy> {
  const trigger = page.locator('button[aria-haspopup="dialog"][aria-label^="작업공간:"]');
  const triggerCount = await trigger.count();
  return {
    gateCount: await page.getByTestId("studio-workspace-menu-gate").count(),
    heavyMenuCount: await page.getByTestId("studio-workspace-menu").count(),
    dialogCount: await page.getByTestId("studio-workspace-dialog").count(),
    triggerCount,
    triggerVisible: triggerCount > 0 && await trigger.isVisible(),
  };
}

/** 기본 그리기는 관리자를 로드하지 않고, 창 배치를 요청하면 경량 진입 버튼을 표시한다. */
export async function inspectStudioMobileWorkspaceMenuDormancy(page: Page) {
  await waitForStudioShellHydration(page, 5_000);
  const editor = await visibleStudioControl(page.locator('[data-studio-editor="true"]'), "Studio 편집기");
  const clarity = await editor.getAttribute("data-studio-drawing-clarity") === "true";
  const beforeIntent = await workspaceDormancy(page);
  if (!studioWorkspaceDormancyMatches(beforeIntent, clarity)) {
    throw new Error(`요청 전 작업공간 관리자가 휴면 상태가 아닙니다: ${JSON.stringify(beforeIntent)}`);
  }
  await showStudioProjectWindowTools(page);
  await page.getByTestId("studio-workspace-menu-gate").waitFor({ state: "attached", timeout: 5_000 });
  const afterIntent = await workspaceDormancy(page);
  return { ...afterIntent, beforeIntent, ok: studioWorkspaceDormancyMatches(afterIntent, clarity, "project-tools") };
}

const CLARITY_ACTION_CATEGORIES: Readonly<Record<string, string>> = {
  pages: "document", preview: "document", history: "document",
  layers: "drawing", character3d: "drawing", all: "drawing", expanded: "drawing", search: "drawing",
  brush: "drawing", assets: "drawing", cut: "drawing", bubble: "drawing", shape: "drawing", fill: "drawing",
  export: "output", team: "output",
  windows: "workspace", view: "workspace", help: "workspace", device: "workspace", status: "workspace",
};

/** 간단한 화면의 상단 메뉴에서 실제 빠른 작업을 실행한다. 다른 셸은 기존 진입점을 쓴다. */
export async function runStudioClarityDrawerQuickAction(page: Page, action: "search" | "all-tools"): Promise<boolean> {
  const trigger = page.locator('[data-studio-clarity-menu-trigger="true"][data-studio-menu-drawer="true"]');
  if (await trigger.filter({ visible: true }).count() === 0) return false;
  const menu = await visibleStudioControl(trigger, "Studio 간단한 메뉴", 10_000);
  if (await menu.getAttribute("aria-expanded") !== "true") await menu.click({ timeout: 10_000 });
  const command = page.locator(`[data-studio-clarity-menu-popover="true"] button[data-studio-menu-quick="${action}"]`);
  await (await visibleStudioControl(command, `Studio 빠른 작업 ${action}`, 10_000)).click({ timeout: 10_000 });
  return true;
}

/** 현재 그리기 셸에 표시된 헤더 버튼이나 더보기 메뉴로 명령을 실행한다. */
export async function runStudioClarityAction(page: Page, actionId: string, timeoutMs?: number): Promise<void> {
  const categoryId = CLARITY_ACTION_CATEGORIES[actionId];
  if (!categoryId) throw new Error(`알 수 없는 Studio 더보기 명령: ${actionId}`);
  const deadline = timeoutMs === undefined ? undefined : Date.now() + timeoutMs;
  const remaining = () => {
    if (deadline === undefined) return undefined;
    const milliseconds = deadline - Date.now();
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) throw new errors.TimeoutError(`Studio 명령 ${actionId}의 준비 기한 ${timeoutMs}ms를 넘었습니다.`);
    return milliseconds;
  };
  const click = async (target: Locator) => {
    const timeout = remaining();
    if (timeout === undefined) await target.click();
    else await target.click({ timeout });
  };
  await ensureStudioFullTools(page, remaining() ?? 30_000);
  remaining();
  const action = page.locator(actionId === "search"
    ? '[data-studio-clarity-action="search"], [data-studio-more-search-all="true"]'
    : `[data-studio-clarity-action="${actionId}"]`);
  if (await action.filter({ visible: true }).count() === 0) {
    const taskBrowser = page.locator('[data-studio-drawing-task-browser="true"]').filter({ visible: true });
    if (await taskBrowser.count() === 0) {
      if (actionId === "layers") {
        const headerButton = page.locator('button[data-studio-clarity-layers-btn="true"]').filter({ visible: true });
        if (await headerButton.count() > 0) {
          await click(await visibleStudioControl(headerButton, "레이어", remaining()));
          remaining();
          return;
        }
      }
      const trigger = await visibleStudioControl(page.locator('[data-studio-clarity-more-trigger="true"]'), "Studio 더보기", remaining());
      await click(trigger);
      const timeout = remaining();
      await page.locator('[data-studio-drawing-task-browser="true"], [data-studio-clarity-action]').filter({ visible: true }).first().waitFor({
        state: "visible", ...(timeout === undefined ? {} : { timeout }),
      });
    }
    if (await action.filter({ visible: true }).count() === 0) {
      const category = page.locator(`[data-drawing-task-category="${categoryId}"]`);
      if (await category.filter({ visible: true }).count() === 0) {
        const collapsedTools = taskBrowser.locator("details.studio-drawing-all-tools:not([open]) > summary");
        if (await collapsedTools.filter({ visible: true }).count() > 0) {
          await click(await visibleStudioControl(collapsedTools, "모든 원고 도구 펼치기", remaining()));
        } else {
          await click(await visibleStudioControl(page.getByRole("button", { name: /^(원고 도구 분류로 돌아가기|Back to draft tool categories)$/u }), "원고 도구 분류 복귀", remaining()));
        }
      }
      if (await action.filter({ visible: true }).count() === 0) {
        await click(await visibleStudioControl(category, `Studio 작업 분류 ${categoryId}`, remaining()));
      }
    }
  }
  await click(await visibleStudioControl(action, `Studio 명령 ${actionId}`, remaining()));
  remaining();
}

/** 간단히 화면의 파일 → 프로젝트 센터는 같은 원고의 프로젝트 도구 패널도 연다. */
export async function openStudioProjectToolsFromCompactMenu(page: Page, remaining?: () => number): Promise<boolean> {
  const menu = page.locator('[data-studio-clarity-menu-trigger="true"]').filter({ visible: true });
  if (await menu.count() === 0) return false;
  if (await menu.getAttribute("aria-expanded", { timeout: remaining?.() }) !== "true") {
    await menu.click({ timeout: remaining?.() });
  }
  const file = page.locator('[data-studio-clarity-menu-popover="true"] [data-studio-main-menu-trigger="file"]');
  await file.press("ArrowRight", { timeout: remaining?.() });
  await page.locator('[data-studio-main-menu-panel="true"] [data-studio-menu-item-id="project"]').click({ timeout: remaining?.() });
  await page.getByRole("button", { name: /^(프로젝트 센터 닫기|Close project center)$/iu }).click({ timeout: remaining?.() });
  return true;
}

/** 원고 위의 프로젝트 도구를 열고, 이미 열린 패널과 독립 작업 화면은 그대로 둔다. */
export async function showStudioProjectWindowTools(page: Page): Promise<void> {
  const editor = await visibleStudioControl(page.locator('[data-studio-editor="true"]'), "Studio 편집기");
  if (await editor.getAttribute("data-studio-drawing-clarity") !== "true") return;
  const rawPanel = page.locator('[data-studio-drawing-project-tools="true"]');
  if (await rawPanel.filter({ visible: true }).count() === 0) {
    const openedFromMenu = await editor.getAttribute("data-studio-ui-density") === "simple" && await openStudioProjectToolsFromCompactMenu(page);
    if (!openedFromMenu) await runStudioClarityAction(page, "windows");
  }
  await visibleStudioControl(rawPanel, "프로젝트 도구 패널", 20_000);
}

/** 집중 캔버스에서는 사용자가 보는 ‘모든 도구 보기’를 누른 뒤 실제 메뉴가 나타날 때까지 기다린다. */
export async function waitForStudioMenuEntry(page: Page, entry: Locator, timeout?: number): Promise<void> {
  const showAll = page.locator('[data-studio-canvas-focus-toggle="show-all-tools"]').filter({ visible: true });
  const visible = { state: "visible" as const, timeout };
  await entry.or(showAll).first().waitFor(visible);
  if (await showAll.isVisible()) {
    await showAll.click();
    await entry.waitFor(visible);
  }
}

/** 빈 캔버스에서는 집중 모드가 결정되기 전 잠깐 보이는 메뉴로 준비를 판정하지 않는다. */
export async function waitForStudioCanvasMenu(page: Page, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const fullTools = page.locator('html[data-studio-canvas-focus-mode="full-tools"]');
  await waitForStudioMenuEntry(page, fullTools, timeoutMs);
  await waitForStudioShellHydration(page, Math.max(1, deadline - Date.now()));
}

export async function openStudioMainMenu(page: Page, groupId: string): Promise<Locator> {
  if (await page.locator('[data-studio-main-menu-panel="true"]').filter({ visible: true }).count() > 0) {
    await page.keyboard.press("Escape");
  }
  const editor = await visibleStudioControl(page.locator('[data-studio-editor="true"]'), "Studio 편집기");
  let vertical = false;
  let menuScope: Locator | undefined;
  if (await editor.getAttribute("data-studio-drawing-clarity") === "true") {
    const compact = editor.locator('[data-studio-clarity-menu-trigger="true"]').filter({ visible: true });
    const standard = editor.locator('[data-studio-standard-seven-menu="true"]').filter({ visible: true });
    const more = page.locator('[data-studio-clarity-more-trigger="true"]').filter({ visible: true });
    // 머리줄이 먼저 뜨고 단추는 조금 뒤에 붙는다. 그 사이에 길을 고르면 프로젝트 도구 창이 열려 메뉴 단추를 덮는다.
    await waitForStudioMenuEntry(page, compact.or(standard).or(more).first());
    vertical = await compact.count() > 0;
    if (vertical) {
      const toggle = await visibleStudioControl(compact, "Studio 표준 메뉴 열기");
      const opening = await toggle.getAttribute("aria-expanded") !== "true";
      if (opening) await toggle.click();
      menuScope = await visibleStudioControl(page.locator('[data-studio-clarity-menu-popover="true"]'), "Studio 표준 메뉴");
      const popoverId = await menuScope.getAttribute("id");
      if (!popoverId || await toggle.getAttribute("aria-controls") !== popoverId) {
        throw new Error("표준 메뉴 팝오버가 현재 편집기의 진입 버튼과 연결되지 않았습니다.");
      }
      // 팝오버는 열린 다음 프레임에 첫 단추로 초점을 옮긴다. 그보다 먼저 메뉴를 잡으면 방향키가 첫 단추로 간다.
      if (opening) await menuScope.locator(":focus").waitFor({ state: "attached" });
    } else if (await standard.count() > 0) {
      menuScope = await visibleStudioControl(standard, "Studio 표준 메뉴");
    }
  }
  const projected = menuScope !== undefined;
  if (!menuScope) {
    await showStudioProjectWindowTools(page);
    // 이전 Clarity 빠른 메뉴와 전체 메뉴의 같은 그룹 ID는 프로젝트 도구 범위로 구분한다.
    const projectTools = page.locator('[data-studio-drawing-project-tools="true"]').filter({ visible: true });
    menuScope = await visibleStudioControl(await projectTools.count() > 0 ? projectTools : editor, "Studio 메뉴 영역");
  }
  // 새 표준 메뉴는 quick 렌더러를 쓰며 원본 그룹을 명령 손실 없이 7개 그룹으로 묶는다.
  const menuRoot = projected ? '[data-studio-drawing-quick-menu="true"]' : '[data-studio-main-menu="true"]';
  const renderedGroupId = projected ? studioStandardSevenMenuGroupFor(groupId) ?? groupId : groupId;
  const triggers = menuScope.locator(`${menuRoot} [data-studio-main-menu-trigger]`).filter({ visible: true });
  await triggers.first().waitFor({ state: "visible" });
  const ids = await triggers.evaluateAll(buttons => buttons.map(button => button.getAttribute("data-studio-main-menu-trigger")));
  const index = ids.indexOf(renderedGroupId);
  if (index === -1 || ids.lastIndexOf(renderedGroupId) !== index) throw new Error(`등록된 Studio 메뉴가 하나여야 합니다: ${groupId}`);
  const trigger = triggers.nth(index);
  // 빈 캔버스에서 Escape를 누르면 활성 선택 영역이 해제된다. 메뉴가 열려 있을 때만 닫는다.
  // 세로 팝오버는 오른쪽, 수평 메뉴는 아래 방향키로 열어 hover·click 토글 경합을 피한다.
  await trigger.focus();
  await trigger.press(vertical ? "ArrowRight" : "ArrowDown");
  return visibleStudioControl(page.locator('[data-studio-main-menu-panel="true"] [role="menu"]'), `Studio ${groupId} 메뉴 항목`);
}

/** 현재 출력 배율은 사용자와 똑같이 직접 고르기·해상도 메뉴를 펼쳐 확인한다. */
export async function revealStudioExportScale(basic: Locator): Promise<Locator> {
  const fold = basic.locator('details[data-studio-export-manual="true"], details[data-studio-export-resolution="true"]').first();
  const resolution = basic.locator('[data-studio-export-resolution="true"]');
  const selectedScale = resolution.getByRole("button", { name: /^\d+(?:\.\d+)?×$/u, pressed: true });
  if (!(await selectedScale.isVisible())) {
    const summary = await visibleStudioControl(fold.locator(":scope > summary"), "출력 해상도 펼치기");
    await summary.click();
  }
  return visibleStudioControl(selectedScale, "선택한 출력 배율");
}

export async function openStudioExportPanel(page: Page): Promise<Locator> {
  const panel = page.locator('[data-studio-export-menu-panel="true"]');
  if (await panel.filter({ visible: true }).count() === 0) {
    const clarityExport = page.locator('[data-studio-clarity-export-btn="true"]').filter({ visible: true });
    if (await clarityExport.count() > 0) await (await visibleStudioControl(clarityExport, "Studio 출고")).click();
    else if (await page.locator('[data-studio-clarity-more-trigger="true"]').filter({ visible: true }).count() > 0) await runStudioClarityAction(page, "export");
    else {
      const menu = await openStudioMainMenu(page, "file");
      await (await visibleStudioControl(menu.getByRole("menuitem", { name: /^내보내기/u }), "Studio 내보내기")).click();
    }
  }
  return visibleStudioControl(panel, "Studio 출력 설정");
}

export function studioMobileLayerButton(page: Page): Locator {
  return page.locator('[data-studio-mobile-editing-dock="true"]')
    .getByRole("button", { name: /^(레이어 열기|Open layers)$/u }).filter({ visible: true });
}

/** 닫힌 인스펙터는 사용자 명령으로 열고, 분할 레이어와 기존 탭 배치를 모두 확인한다. */
export async function openStudioLayerNavigator(page: Page, timeoutMs?: number): Promise<void> {
  const budgetMs = timeoutMs ?? 10_000;
  const deadline = Date.now() + budgetMs;
  const remaining = () => {
    const milliseconds = deadline - Date.now();
    if (milliseconds <= 0) {
      const message = `레이어 탐색기 준비 기한 ${budgetMs}ms를 넘었습니다.`;
      // 명시한 단계 예산은 호출자의 기존 TimeoutError 재시도에 연결한다.
      throw timeoutMs === undefined ? new Error(message) : new errors.TimeoutError(message);
    }
    return milliseconds;
  };
  // The closed mobile inspector can stay mounted for an in-flight color session.
  // Offscreen visibility does not make an inert navigator interactive.
  const interactive = ":not([inert], [inert] *)";
  const splitPane = page.locator('[data-studio-inspector-layers-split="true"]' + interactive).filter({ visible: true });
  // Query from the document root so the ancestor check includes the owning sheet,
  // not only the ancestors of the tab inside the navigator.
  const layersSelector = '[data-testid="studio-inspector-navigator"] [data-studio-inspector-primary-tab="layers"]';
  const layers = page.locator(layersSelector + interactive).filter({ visible: true });
  const selectedTab = page.locator(layersSelector + '[aria-selected="true"]' + interactive).filter({ visible: true });
  const openLayers = splitPane.or(selectedTab).first();
  // 이미 열린 목록은 대기나 클릭 없이 성공하며, 실제 조작부터 준비 기한을 적용한다.
  if (await openLayers.isVisible()) return;
  if (await splitPane.count() === 0 && await layers.count() === 0) {
    const mobileLayers = studioMobileLayerButton(page);
    const headerLayers = page.locator('[data-studio-clarity-layers-btn="true"]').filter({ visible: true });
    if (await mobileLayers.count() > 0) await (await visibleStudioControl(mobileLayers, "모바일 레이어", remaining())).click({ timeout: remaining() });
    else if (await headerLayers.count() > 0) await (await visibleStudioControl(headerLayers, "레이어", remaining())).click({ timeout: remaining() });
    // 명시한 기한만 명령의 각 단계까지 전달하고 기존 기본 대기 동작은 보존한다.
    else await runStudioClarityAction(page, "layers", timeoutMs === undefined ? undefined : remaining());
  }
  if (await openLayers.isVisible()) { if (timeoutMs !== undefined) remaining(); return; }
  await splitPane.or(layers).first().waitFor({ state: "visible", timeout: remaining() });
  if (await openLayers.isVisible()) { if (timeoutMs !== undefined) remaining(); return; }
  // 배치 복원이 클릭 직전에 끝나면 탭이 분할 패널로 교체된다. 실제 열린 목록을 확인한다.
  try {
    await layers.click({ timeout: remaining() });
  } catch (error) {
    if (await openLayers.isVisible()) { if (timeoutMs !== undefined) remaining(); return; }
    throw error;
  }
  await openLayers.waitFor({ state: "visible", timeout: remaining() });
  if (timeoutMs !== undefined) remaining();
}

/** 지정한 레이어를 트리 키보드로 선택하고 촬영 전에 탐색기 표시 상태를 복원한다. */
export async function selectStudioLayerThroughNavigator(page: Page, layerId: string): Promise<void> {
  const row = page.locator(`[id=${JSON.stringify(`studio-layer-${layerId}`)}]:not([inert], [inert] *)`);
  const pane = page.locator("#studio-drawing-clarity-panel-layers");
  const wasOpen = await pane.isVisible();
  if (!await row.isVisible()) await openStudioLayerNavigator(page);
  await row.scrollIntoViewIfNeeded();
  // 행 중앙에는 가시성 버튼이 있을 수 있으므로 정식 트리 키보드 선택을 사용한다.
  await row.focus();
  await row.press("Enter");
  await page.waitForFunction((id) => document.getElementById(`studio-layer-${id}`)
    ?.getAttribute("aria-selected") === "true", layerId);
  if (!wasOpen && await pane.isVisible()) {
    await pane.getByRole("button", { name: /레이어·속성 · 닫기|Layers and properties · Close/u }).click();
    await pane.waitFor({ state: "hidden" });
  }
}
