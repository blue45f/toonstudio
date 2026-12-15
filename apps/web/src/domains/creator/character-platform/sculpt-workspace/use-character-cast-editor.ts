import { useRef, useState } from "react";

import type { StudioCharacterShaperDialogProps } from "./character-sculpt-ui-contract";

/** 배역을 고르는 동안에는 원고를 바꾸지 않는다. 원고나 모델이 달라지면 편집 중인 구성도 닫는다. */
export function useCharacterCastEditor(
  h: StudioCharacterShaperDialogProps["h"],
  binding: StudioCharacterShaperDialogProps["binding"],
) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<{ owner?: object; modelId?: string } | null>(null);
  const setup = h.castSetup;
  const ready = setup && h.status === "ready" && typeof h.handlePlaceInBackground === "function";
  const active = ready && editing !== null && editing.owner === setup.owner && editing.modelId === setup.state.leadModelId;
  if (editing && !active) setEditing(null);
  if (!ready) return;
  const blocked = Boolean(binding.busyReason || binding.compareActive || h.isCapturing || h.vrmCreativeReadOnly);
  return {
    count: setup.state.enabled ? setup.state.actorCount : 0,
    blocked,
    trigger,
    active,
    close: () => setEditing(null),
    open(button: HTMLButtonElement) {
      if (blocked) return;
      trigger.current = button;
      binding.cancelPreview?.();
      setEditing({ owner: setup.owner, modelId: setup.state.leadModelId });
    },
  };
}
