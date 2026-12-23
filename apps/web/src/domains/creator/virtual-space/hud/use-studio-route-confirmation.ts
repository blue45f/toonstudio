import { createElement, useCallback, useState } from "react";

import { StudioVirtualSpaceRouteConfirmDialog } from "./StudioVirtualSpaceRouteConfirmDialog";
import type { StudioPendingRouteNavigation } from "./studio-route-destination-copy";

/** 스튜디오·제작 워크스페이스 내부 경로는 확인 팝업 없이 현재 위치를 자동 저장하고 즉시 이동한다. */
function isDirectStudioWorkspaceHref(href: string): boolean {
  return /^\/(?:studio|production)(?:\/|\?|$)/u.test(href);
}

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
    if (isDirectStudioWorkspaceHref(next.href)) {
      onBeforeConfirm?.();
      onNavigate(next.href);
      return;
    }
    setPending(next);
  }, [onAfterRequest, onBeforeConfirm, onNavigate]);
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
