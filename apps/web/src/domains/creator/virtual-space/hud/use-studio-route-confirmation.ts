import { createElement, useCallback, useState } from "react";

import { StudioVirtualSpaceRouteConfirmDialog } from "./StudioVirtualSpaceRouteConfirmDialog";
import type { StudioPendingRouteNavigation } from "./studio-route-destination-copy";

export function useStudioRouteConfirmation({
  language,
  onNavigate,
  onStay,
  onBeforeConfirm,
  onAfterRequest,
}: {
  language: "ko" | "en";
  onNavigate: (href: string) => void;
  onStay?: () => void;
  onBeforeConfirm?: () => void;
  onAfterRequest?: () => void;
}) {
  const [pending, setPending] = useState<StudioPendingRouteNavigation | null>(null);
  const request = useCallback((next: StudioPendingRouteNavigation) => {
    onAfterRequest?.();
    setPending(next);
  }, [onAfterRequest]);
  const confirm = useCallback(() => {
    if (!pending) return;
    const target = pending.href;
    setPending(null);
    onBeforeConfirm?.();
    onNavigate(target);
  }, [onBeforeConfirm, onNavigate, pending]);
  const cancel = useCallback(() => {
    setPending(null);
    onStay?.();
  }, [onStay]);
  const element = createElement(StudioVirtualSpaceRouteConfirmDialog, {
    pending,
    language,
    onConfirm: confirm,
    onCancel: cancel,
  });
  return { open: pending !== null, request, cancel, element };
}
