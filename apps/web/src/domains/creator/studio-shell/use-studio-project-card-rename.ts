import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 카드의 이름 바꾸기 상태. ⋯ 메뉴의 '이름 바꾸기'가 열고, 저장·취소로 닫히면 초점을 ⋯ 단추로 돌려놓는다.
 */
export function useStudioProjectCardRename() {
  const [renaming, setRenaming] = useState(false);
  const menuTrigger = useRef<HTMLElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (renaming || !restoreFocus.current) return;
    restoreFocus.current = false;
    menuTrigger.current?.focus();
  }, [renaming]);
  const start = useCallback(() => setRenaming(true), []);
  const close = useCallback(() => {
    restoreFocus.current = true;
    setRenaming(false);
  }, []);
  return { renaming, start, close, menuTrigger };
}
