import { useEffect, useRef, type Dispatch } from "react";

import type { CharacterShaperBinding, CharacterShaperDrawerMode } from "./character-sculpt-ui-contract";
import type { CharacterShaperUiAction } from "./character-sculpt-ui-model";

/** 참고·생성 창을 오가더라도 처음 연 곳으로 돌아간다. 새 인물을 만든 뒤에는 사라진 목록 대신 뷰포트로 돌아간다. */
export function useCharacterSculptDrawer(
  drawer: CharacterShaperDrawerMode,
  dispatch: Dispatch<CharacterShaperUiAction>,
  binding: Pick<CharacterShaperBinding, "cancelPreview">,
) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerReturnFocusRef = useRef<HTMLElement | null>(null);
  const restoreDrawerFocusRef = useRef(false);

  const openDrawer = (mode: Exclude<CharacterShaperDrawerMode, null>) => {
    binding.cancelPreview?.();
    if (drawer === null) {
      drawerReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    dispatch({ type: "open-drawer", mode });
  };

  const closeDrawer = () => {
    restoreDrawerFocusRef.current = true;
    dispatch({ type: "close-drawer" });
  };

  useEffect(() => {
    if (drawer !== null) {
      drawerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!restoreDrawerFocusRef.current) return;
    restoreDrawerFocusRef.current = false;
    const target = drawerReturnFocusRef.current;
    drawerReturnFocusRef.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [drawer]);

  const returnToViewport = () => {
    const dialog = drawerRef.current?.closest('[role="dialog"]');
    drawerReturnFocusRef.current = dialog?.querySelector<HTMLElement>("[data-character-viewport-focus]") ?? null;
  };
  return { drawerRef, openDrawer, closeDrawer, returnToViewport };
}
