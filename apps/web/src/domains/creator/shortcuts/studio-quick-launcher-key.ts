/** 편집기 단축키·퀵 휠·8방향 다이얼·보조 기기가 함께 쓰는 입력 판정. */

const TYPING = "input, textarea, select, [role='textbox']";
/** 초점이 남아 있어도 글자를 넣는 것이 아닌 칸. 크기 막대를 끈 뒤에도 단축키와 페달이 들어야 한다. */
const NOT_TYPING = "input:is([type='range'], [type='checkbox'], [type='radio'], [type='color'], [type='file'], [type='button'])";
const BOUNDARY = "[data-studio-shortcut-boundary='true'], [aria-modal='true']";

function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/**
 * 초점이 있는 칸이 스스로 쓰는 키인가. 슬라이더를 끌거나 체크박스를 눌러도 초점은 그 칸에 남는다. 글자 칸처럼 모든 키를
 * 넘겨주면 Ctrl+Z와 도구 단축키가 다른 곳을 누를 때까지 듣지 않는다.
 */
export function studioFocusTakesKey(target: EventTarget | null, event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey">): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.matches(NOT_TYPING)) {
    return (target as HTMLInputElement).type === "range"
      ? /^(?:Arrow|Page|Home$|End$)/u.test(event.key)
      : event.key === " " || event.key === "Enter" || event.key.startsWith("Arrow");
  }
  // 목록은 글자를 눌러 항목을 고른다. 조합 키는 쓰지 않는다.
  if (target.tagName === "SELECT") return !(event.ctrlKey || event.metaKey);
  return target.matches(TYPING) || target.isContentEditable;
}

/** 글자를 입력하는 칸이나 열려 있는 창이 받을 입력인가. */
export function studioInputGoesElsewhere(target: Element | null): boolean {
  if (target?.closest(BOUNDARY) || (target?.closest(TYPING) && !target.matches(NOT_TYPING))) return true;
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
