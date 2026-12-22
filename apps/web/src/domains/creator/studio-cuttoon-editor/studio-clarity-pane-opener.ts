/**
 * 옆 칸을 닫았을 때 초점이 돌아갈 곳. 쓰던 자리가 화면에 남으면 그 자리다.
 *
 * 칸은 누른 단추 말고도 열린다(기능 찾기 결과, 시트 요청, 메뉴 명령). 이때 돌아갈 단추를 머리 줄에서 찾는데,
 * 어떤 단추가 있는지는 화면 구성(전체·간단히·집중)과 기기마다 다르다. 단추가 없다고 칸 열기를 그만두면
 * 요청이 조용히 사라지므로, 하나도 없으면 본문을 돌려줘 칸은 언제나 열리게 한다.
 */
const MENU_BUTTONS = ['[data-studio-clarity-menu-trigger="true"]', "[data-studio-clarity-more-trigger]"] as const;

const OPENER_BUTTONS: Record<"layers" | "pages", readonly string[]> = {
  layers: ['[data-studio-clarity-layers-btn="true"]', "[data-studio-clarity-find-tools]", ...MENU_BUTTONS],
  pages: ['[data-studio-rail-tool-id="cut-split"]', '[data-studio-rail-tool-id="panel"]', ...MENU_BUTTONS],
};

/** 닫히거나 자리를 옮기는 화면. 이 안의 단추로는 초점을 돌려줄 수 없다. */
const LEAVING_SURFACES = '[data-studio-sheet-id],[role="dialog"],.studio-drawing-clarity-pane';

export function studioClarityPaneOpener(panel: "layers" | "pages"): HTMLElement {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && !active.closest(LEAVING_SURFACES)) return active;
  for (const selector of OPENER_BUTTONS[panel]) {
    const found = document.querySelector<HTMLElement>(selector);
    if (found) return found;
  }
  return document.body;
}
