import { useEffect, useRef } from "react";

import { matchStudioShortcut } from "../studio-app-settings";

/**
 * 이 안에 초점이 있으면 키를 글자·메뉴 조작으로 남겨 둔다. 캔버스는 페이지 단축키가 이미 처리한다.
 * 메뉴 막대(`role=menubar`)의 항목도 메뉴 조작이라 건너뛴다(`메뉴` 팝오버 항목이 이 안에 있다).
 */
const SKIP_TARGET = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="menubar"], [role="listbox"], [data-studio-canvas-viewport]';

/**
 * `캔버스만 보기`(기본 키 `` ` ``)를 크롬이 보일 때 어디서든 켠다.
 * 페이지 단축키는 Tab 시절 계약 때문에 캔버스에 초점이 있을 때만 이 키를 받는다(그 밖에서는 무반응이었다).
 * 켠 뒤에는 캔버스로 초점을 옮겨, 같은 키·Esc로 페이지 단축키가 다시 끌 수 있게 한다.
 */
export function useStudioCanvasOnlyKey(chord: string | undefined, enter: (() => void) | undefined): void {
  const latest = useRef({ chord, enter });
  useEffect(() => { latest.current = { chord, enter }; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      const { chord: current, enter: run } = latest.current;
      const binding = current?.trim() || "`";
      // Tab으로 바꿔 둔 사람은 초점 이동이 먼저다(페이지 단축키와 같은 규칙).
      if (!run || binding.toLowerCase() === "tab" || !matchStudioShortcut(binding, event)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(SKIP_TARGET) || (target instanceof HTMLElement && target.isContentEditable)) return;
      event.preventDefault();
      run();
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>("[data-studio-canvas-viewport]")?.focus({ preventScroll: true });
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
