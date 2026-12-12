import { useLayoutEffect, useReducer } from "react";

import type { StudioCharacterShaperDialogProps } from "./character-shaper-ui-contract";

/** 같은 원고의 배치 작업으로 들어가며 포즈 카드 위의 미리보기는 남기지 않는다. */
export function useCharacterCastEditor(
  h: StudioCharacterShaperDialogProps["h"],
  binding: StudioCharacterShaperDialogProps["binding"],
  reveal: () => void,
) {
  const [request, focusPanel] = useReducer((value: number) => value + 1, 0);
  const { dialogRef, castSetup } = h;
  useLayoutEffect(() => {
    const dialog: unknown = dialogRef?.current;
    if (!request || !(dialog instanceof HTMLElement)) return;
    const control = dialog.querySelector<HTMLElement>("[data-character-cast-toggle]");
    control?.focus({ preventScroll: true });
    control?.scrollIntoView?.({ block: "center", inline: "nearest" });
  }, [request, dialogRef]);
  if (!castSetup || h.status !== "ready" || typeof h.handlePlaceInBackground !== "function") return;
  const { state, update } = castSetup;
  return {
    count: state.enabled ? state.actorCount : 0,
    open() {
      if (binding.busyReason || binding.compareActive || h.isCapturing) return;
      binding.cancelPreview?.();
      if (!state.enabled) update({ ...state, enabled: true });
      reveal();
      focusPanel();
    },
  };
}
