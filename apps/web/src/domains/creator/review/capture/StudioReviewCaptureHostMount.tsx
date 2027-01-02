import { useEffect } from "react";

import type { StudioReviewEditorHostNavigation } from "../handoff/studio-review-editor-host";
import type { StudioReviewCaptureHostBindings } from "./studio-review-capture-host-context";
import { useStudioReviewCaptureHost } from "./useStudioReviewCaptureHost";

export interface PendingReviewCaptureOpen {
  readonly authUserId: string | null;
  readonly workId: string | null;
}

export interface StudioReviewCaptureHostMountProps {
  readonly bindings: StudioReviewCaptureHostBindings & {
    readonly reviewHandoff?: StudioReviewEditorHostNavigation;
  };
  readonly openRef: { current: (() => void) | null };
  readonly pendingOpenRef: { current: PendingReviewCaptureOpen | null };
}

export function StudioReviewCaptureHostMount({
  bindings,
  openRef,
  pendingOpenRef,
}: StudioReviewCaptureHostMountProps) {
  const host = useStudioReviewCaptureHost(bindings);
  const open = host.open;
  useEffect(() => {
    openRef.current = open;
    return () => {
      if (openRef.current === open) openRef.current = null;
    };
  }, [open, openRef]);
  useEffect(() => {
    const pending = pendingOpenRef.current;
    if (!pending) return;
    pendingOpenRef.current = null;
    if (pending.authUserId === bindings.studioAuthUserId && pending.workId === bindings.workId) {
      open();
    }
  }, [open, pendingOpenRef, bindings.studioAuthUserId, bindings.workId]);
  return host.dialog;
}
