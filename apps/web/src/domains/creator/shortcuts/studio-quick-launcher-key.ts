/** 퀵 휠·8방향 다이얼·보조 기기가 함께 쓰는 입력 판정. 편집기의 단축키 처리(`studio-page-shortcut-dispatcher`)와 같은 때에 물러선다. */

const TYPING = "input, textarea, select, [role='textbox']";
const BOUNDARY = "[data-studio-shortcut-boundary='true'], [aria-modal='true']";

function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/** 글자를 입력하는 칸이나 열려 있는 창이 받을 입력인가. */
export function studioInputGoesElsewhere(target: Element | null): boolean {
  if (target?.closest(`${TYPING}, ${BOUNDARY}`)) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return [...document.querySelectorAll<HTMLElement>("[aria-modal='true']")]
    .some((modal) => !modal.hidden && !modal.inert && modal.getClientRects().length > 0);
}

/** 휠이나 다이얼을 여는 키를 지금 받아도 되는가. 다른 곳이 이미 쓴 키, 글자 입력, 열려 있는 창에서는 받지 않는다. */
export function acceptsQuickLauncherKey(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat || isComposing(event)) return false;
  return !studioInputGoesElsewhere(event.target instanceof Element ? event.target : null);
}

/** 열려 있는 휠이나 다이얼이 쓸 키인가. 조합 키는 편집기의 것이고, 칸이 아닌 버튼 위의 Enter와 Space는 그 버튼의 것이다. */
export function openQuickMenuTakesKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || isComposing(event)) return false;
  if (event.key !== "Enter" && event.key !== " ") return true;
  const control = event.target instanceof Element ? event.target.closest("[role='menu'] button") : null;
  return control === null || control.getAttribute("role") === "menuitem";
}
