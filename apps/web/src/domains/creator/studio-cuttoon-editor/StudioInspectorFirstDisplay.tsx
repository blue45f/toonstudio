import { Suspense, useLayoutEffect, useState, type ReactNode } from "react";

/** 데스크톱 간편 모드에서만 첫 표시까지 기다리고, 이후 닫힘·재개방 때 패널 상태를 보존한다. */
export function StudioInspectorFirstDisplay({ compact, layersOpen, children }: {
  readonly compact: boolean;
  readonly layersOpen: boolean;
  readonly children: ReactNode;
}) {
  const requested = !compact || layersOpen;
  const [wasDisplayed, setWasDisplayed] = useState(requested);
  useLayoutEffect(() => {
    if (requested && !wasDisplayed) setWasDisplayed(true);
  }, [requested, wasDisplayed]);
  return requested || wasDisplayed ? <Suspense fallback={null}>{children}</Suspense> : null;
}
