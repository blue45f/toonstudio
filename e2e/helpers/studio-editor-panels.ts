import { expect, type Locator, type Page } from "@playwright/test";

import { revealStudioClarityMenuTrigger } from "./studio-clarity-menu";

/**
 * 열린 편집기에서 점검하는 대표 패널의 열기·닫기 절차.
 * 데스크톱(1440×900)과 모바일(390×844)은 화면 구성이 달라서 목록을 따로 둔다.
 * 각 단계는 사용자가 실제로 하는 조작(클릭·단축키)으로 열고, 닫는 표면이 사라질 때까지 기다린 뒤 끝난다.
 */

export interface PanelStep {
  readonly id: string;
  /** 점검 결과에 붙는 이름. */
  readonly label: string;
  readonly open: (page: Page) => Promise<void>;
  readonly close: (page: Page) => Promise<void>;
}

/** 열린 동안 보이는 떠 있는 창(소재·말풍선 등). */
export function toolPopover(page: Page, id: string): Locator {
  return page.locator(`[data-studio-tool-popover="${id}"]`);
}

function clarityRail(page: Page): Locator {
  return page.locator("nav.studio-drawing-clarity-rail");
}

function inspector(page: Page): Locator {
  return page.locator("#studio-inspector");
}

/** 레이어·속성 패널을 여는 단추. '간단히'에서는 머리 줄, '전체'에서는 도구 줄에 있다. */
export function desktopLayersOpener(page: Page): Locator {
  return page
    .locator('[data-studio-clarity-layers-btn="true"]')
    .or(clarityRail(page).getByRole("button", { name: "레이어", exact: true }))
    .filter({ visible: true });
}

/** 문서 메뉴의 화면 구성에서 '전체'를 고른다. 원고 도구(⋯)·수정이력·두께 읽기 단추는 이 구성에서만 늘 보인다. */
export async function ensureDesktopFullLayout(page: Page): Promise<void> {
  const editor = page.locator('[data-studio-editor="true"]');
  if (await editor.getAttribute("data-studio-ui-density") === "full") return;
  await page.locator('[data-studio-document-popover-trigger="true"]').filter({ visible: true }).click();
  const popover = page.locator('[data-studio-document-popover="true"]');
  await popover.locator('[data-studio-density-option="full"]').click();
  await expect(editor).toHaveAttribute("data-studio-ui-density", "full");
  if (await popover.isVisible()) await closeWithEscape(page, popover);
  await waitForNoBusySurface(page);
}

/** 데스크톱 기본 드로잉 셸에서 레이어·속성 패널이 닫혀 있으면 화면에 보이는 "레이어" 단추로 연다. */
export async function ensureDesktopInspectorOpen(page: Page): Promise<void> {
  if (await inspector(page).isVisible()) return;
  await desktopLayersOpener(page).click();
  await expect(inspector(page)).toBeVisible();
  await waitForNoBusySurface(page);
}

/** 펜·브러시 작업대가 닫혀 있으면 '전체' 화면 구성의 옵션 줄에서 두께 읽기 단추로 연다. */
export async function ensureDesktopBrushPanelOpen(page: Page): Promise<void> {
  const pane = page.locator("#studio-drawing-clarity-panel-brush");
  if (!(await pane.isVisible())) {
    await ensureDesktopFullLayout(page);
    // 요소를 고른 동안에는 옵션 줄이 선택 작업(정렬·복제)으로 바뀐다(펜으로 바꿔도 그대로). 선택을 해제해야 두께 단추가 돌아온다.
    const deselect = page.locator(".studio-drawing-selection-slot").getByRole("button", { name: "해제", exact: true });
    if (await deselect.isVisible()) {
      await deselect.click();
      await expect(deselect).toBeHidden();
    }
    await page.locator(".studio-drawing-clarity-context-row .studio-drawing-stepper-readout").first().click();
    await expect(pane).toBeVisible();
  }
  await expect(pane.locator("[data-studio-brush-kind-badge]").first()).toBeVisible({ timeout: 20_000 });
  await waitForNoBusySurface(page);
}

/** 작업 패널 맨 위의 탭(레이어·선택 항목·페이지). 페이지 탭 안쪽에도 같은 이름의 하위 탭이 있어 tablist 로 한정한다. */
function inspectorTab(page: Page, name: string): Locator {
  return inspector(page).getByRole("tablist", { name: "스튜디오 설정" }).getByRole("tab", { name, exact: true });
}

/** 레이어 목록의 "필터" 단추. 항목을 고른 상태에서는 속성 아래에 바로 보이고, 아니면 레이어 탭 안에 있다. */
export async function revealLayerFilterTrigger(page: Page): Promise<Locator> {
  const trigger = inspector(page).getByRole("button", { name: "필터", exact: true });
  const layersTab = inspectorTab(page, "레이어");
  await expect(trigger.or(layersTab).first()).toBeVisible();
  if (!(await trigger.isVisible())) await layersTab.click();
  await expect(trigger).toBeVisible();
  return trigger;
}

/** 지연 로딩 조각(aria-busy)이 끝날 때까지 기다린다. 패널 안의 늦은 렌더가 점검 도중 DOM 을 바꾸지 않게 한다. */
export async function waitForNoBusySurface(page: Page): Promise<void> {
  await expect
    .poll(() => page.locator('[aria-busy="true"], [data-studio-lazy-surface]').count(), {
      timeout: 30_000,
      message: "패널 안의 지연 로딩이 끝나지 않았어요",
    })
    .toBe(0);
}

/**
 * 내용을 처음 고치면 첫 저장이 끝난 뒤 "게시 준비 제안" 카드가 작업 패널 머리글 위에 뜬다(비모달, 한 번만).
 * 뜨는 시각이 저장 시점에 달려 있어서, 점검이 카드의 유무에 따라 흔들리지 않게 뜰 때까지 잠깐 기다렸다가 닫는다.
 * 끝내 뜨지 않으면(저장이 늦거나 이미 기억됨) 그대로 진행한다.
 */
export async function dismissFirstPublishSuggestion(page: Page): Promise<void> {
  const card = page.locator('[data-studio-first-publish-suggestion="true"]');
  const shown = await card.waitFor({ state: "visible", timeout: 8_000 }).then(() => true, () => false);
  if (!shown) return;
  await card.getByRole("button", { name: "게시 준비 제안 닫기" }).click();
  await expect(card).toBeHidden();
}

async function closeWithEscape(page: Page, surface: Locator): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(surface).toBeHidden();
}

/** 웹툰/식자 메뉴에서 텍스트를 하나 넣는다. 레이어 필터·속성처럼 내용이 있어야 나오는 단추를 점검할 때 쓴다. */
export async function addTextLayer(page: Page): Promise<void> {
  await (await revealStudioClarityMenuTrigger(page, "webtoon-lettering")).click();
  await page.locator('[data-studio-menu-item-id="text"]').click();
}

const START_DOCK = '[data-studio-cinematic-canvas-welcome="true"]';

export const DESKTOP_PANEL_STEPS: readonly PanelStep[] = [
  {
    id: "first-run",
    label: "첫 화면 — 빈 캔버스 시작 도크가 펼쳐진 편집기",
    open: async (page) => {
      await expect(page.locator(START_DOCK)).toBeVisible();
    },
    close: async (page) => {
      const dock = page.locator(START_DOCK);
      await dock.getByRole("button", { name: "시작 안내 닫기" }).click();
      await expect(dock).toBeHidden();
    },
  },
  {
    id: "assets",
    label: "소재 — 템플릿·소재 창",
    open: async (page) => {
      await (await revealStudioClarityMenuTrigger(page, "view-help")).click();
      await page.locator('[data-studio-menu-item-id="template"]').click();
      await expect(toolPopover(page, "asset-group")).toBeVisible();
      await waitForNoBusySurface(page);
    },
    close: async (page) => closeWithEscape(page, toolPopover(page, "asset-group")),
  },
  {
    id: "bubbles",
    label: "말풍선 창",
    open: async (page) => {
      // 말풍선은 도구 줄의 "컷·말풍선"을 펼쳐 고른다.
      await clarityRail(page).locator('[data-studio-rail-tool-id="panel"]').click();
      await clarityRail(page).locator('[data-studio-rail-panel-choice="bubble"]').click();
      await expect(toolPopover(page, "bubble-menu")).toBeVisible();
      await waitForNoBusySurface(page);
    },
    close: async (page) => closeWithEscape(page, toolPopover(page, "bubble-menu")),
  },
  {
    id: "brush-library",
    label: "브러시 — 간단한 화면의 브러시 전체 라이브러리",
    open: async (page) => {
      await page.getByRole("button", { name: /브러시 선택 열기$/u }).click();
      const library = page.getByRole("dialog", { name: "브러시 전체 라이브러리" });
      await expect(library.getByRole("tab", { name: "즐겨찾기" })).toBeVisible();
      await waitForNoBusySurface(page);
    },
    close: async (page) => closeWithEscape(page, page.getByRole("dialog", { name: "브러시 전체 라이브러리" })),
  },
  {
    id: "layers",
    label: "레이어 — 작업 패널의 레이어 탐색기",
    open: async (page) => {
      await ensureDesktopInspectorOpen(page);
      await expect(inspector(page).getByRole("tabpanel", { name: "레이어", exact: true })).toBeVisible();
      await waitForNoBusySurface(page);
    },
    close: async () => undefined,
  },
  {
    id: "pages",
    label: "페이지 — 작업 패널의 페이지 탭",
    open: async (page) => {
      await ensureDesktopInspectorOpen(page);
      await inspectorTab(page, "페이지").click();
      await expect(inspectorTab(page, "페이지")).toHaveAttribute("aria-selected", "true");
      await waitForNoBusySurface(page);
    },
    close: async (page) => {
      await inspectorTab(page, "선택 항목").click();
      await expect(inspectorTab(page, "선택 항목")).toHaveAttribute("aria-selected", "true");
    },
  },
  {
    id: "command-search",
    label: "기능·설정 찾기 — 모달 대화상자",
    open: async (page) => {
      await ensureDesktopInspectorOpen(page);
      await inspector(page).getByRole("button", { name: /^기능·설정 찾기/u }).first().click();
      await expect(page.locator('[role="dialog"][aria-modal="true"]')).toBeVisible();
      await waitForNoBusySurface(page);
    },
    close: async (page) => closeWithEscape(page, page.locator('[role="dialog"][aria-modal="true"]')),
  },
  {
    id: "file-menu",
    label: "파일 메뉴",
    open: async (page) => {
      await (await revealStudioClarityMenuTrigger(page, "file")).click();
      await expect(page.getByRole("menu", { name: "파일" })).toBeVisible();
    },
    close: async (page) => closeWithEscape(page, page.getByRole("menu", { name: "파일" })),
  },
  {
    id: "properties",
    label: "속성 — 텍스트를 고른 작업 패널(선택 동작 줄 포함)",
    open: async (page) => {
      await addTextLayer(page);
      await ensureDesktopInspectorOpen(page);
      await expect(inspector(page).getByRole("spinbutton", { name: "불투명도" })).toBeVisible();
      await dismissFirstPublishSuggestion(page);
      await waitForNoBusySurface(page);
    },
    close: async () => undefined,
  },
  {
    id: "layer-filter",
    label: "레이어 — 필터 팝업",
    open: async (page) => {
      await ensureDesktopInspectorOpen(page);
      // 필터 단추는 레이어가 있을 때만 나온다. 앞 단계(속성)에서 텍스트를 하나 넣어 두었다.
      await (await revealLayerFilterTrigger(page)).click();
      await expect(page.getByRole("dialog", { name: "레이어 필터" })).toBeVisible();
    },
    close: async (page) => closeWithEscape(page, page.getByRole("dialog", { name: "레이어 필터" })),
  },
  {
    id: "brush-panel",
    label: "브러시 — 전체 화면 구성의 펜·브러시 작업대",
    open: async (page) => {
      await ensureDesktopBrushPanelOpen(page);
      await expect(page.locator("#studio-drawing-clarity-panel-brush")).toBeVisible();
    },
    close: async (page) => closeWithEscape(page, page.locator("#studio-drawing-clarity-panel-brush")),
  },
];

const MOBILE_SHEET = (name: string): string => `[data-studio-mobile-sheet="${name}"]:not([aria-hidden="true"])`;

async function openMobileMoreDialog(page: Page): Promise<void> {
  await page.locator('[data-studio-clarity-more-trigger="true"]').first().click();
  await expect(page.getByRole("dialog", { name: "원고 도구" })).toBeVisible();
}

export const MOBILE_PANEL_STEPS: readonly PanelStep[] = [
  {
    id: "first-run",
    label: "첫 화면 — 모바일 캔버스와 편집기 크롬",
    open: async (page) => {
      await expect(page.locator("#studio-menubar")).toBeVisible();
      await expect(page.locator("#studio-canvas-workspace")).toBeVisible();
      await expect(page.getByRole("navigation", { name: "스튜디오 모바일 도구막대" })).toBeVisible();
    },
    close: async (page) => {
      const dock = page.locator(START_DOCK);
      if (await dock.isVisible()) {
        await dock.getByRole("button", { name: "시작 안내 닫기" }).click();
        await expect(dock).toBeHidden();
      }
    },
  },
  {
    id: "work-menu",
    label: "원고 도구 시트(더보기)",
    open: openMobileMoreDialog,
    close: async (page) => closeWithEscape(page, page.getByRole("dialog", { name: "원고 도구" })),
  },
  {
    id: "device-guide",
    label: "기기 안내 — 가능한 작업과 제한 상세",
    open: async (page) => {
      await openMobileMoreDialog(page);
      await page.locator("details.studio-drawing-all-tools:not([open]) > summary").click();
      await page.locator('[data-drawing-task-category="workspace"]').click();
      await page.getByRole("button", { name: "이 기기에서 할 수 있는 작업", exact: true }).click();
      const notice = page.getByRole("complementary", { name: "모바일 편집 안내" });
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute("data-studio-mobile-notice-expanded", "true");
      await expect(notice.getByRole("heading", { name: "지금 할 수 있어요", exact: true })).toBeVisible();
      await expect(notice.getByRole("heading", { name: "이 기기에서는 안 돼요", exact: true })).toBeVisible();
    },
    close: async (page) => {
      const notice = page.locator('[data-testid="mobile-full-edit-notice"]');
      await notice.getByRole("button", { name: "모바일 편집 안내 닫기", exact: true }).click();
      await expect(notice).toHaveAttribute("data-studio-mobile-notice-compact", "true");
      await expect(notice).toBeHidden();
      await expect(page.locator('[data-studio-clarity-more-trigger="true"]').first()).toBeFocused();
    },
  },
  {
    id: "colors",
    label: "브러시 색상 시트",
    open: async (page) => {
      await page.getByRole("button", { name: "브러시 색상", exact: true }).first().click();
      await expect(page.locator(MOBILE_SHEET("colors"))).toBeVisible();
    },
    close: async (page) => closeWithEscape(page, page.locator(MOBILE_SHEET("colors"))),
  },
  {
    id: "inspector",
    label: "레이어·속성 — 작업 패널 시트",
    open: async (page) => {
      await page.getByRole("button", { name: "레이어 열기", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "작업 패널" })).toBeVisible();
      await waitForNoBusySurface(page);
    },
    close: async (page) => closeWithEscape(page, page.getByRole("dialog", { name: "작업 패널" })),
  },
];
