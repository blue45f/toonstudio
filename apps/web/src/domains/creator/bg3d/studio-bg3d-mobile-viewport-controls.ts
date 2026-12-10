import type { StudioBg3dMobileViewportToolbarProps } from "./StudioBg3dMobileViewportToolbar";

export interface StudioBg3dMobileViewportControlHost {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly doUndo: () => void;
  readonly doRedo: () => void;
  readonly physicsInteractionLocked: boolean;
  readonly placementActive: boolean;
  readonly isCapturing: boolean;
  readonly isRestoringScene: boolean;
  readonly isBatchRenderingShots: boolean;
  readonly objectClipboard?: { readonly busy: boolean };
}

/** 원고 기록이 아닌 현재 배경 장면 기록을 연결하고 비동기 장면 변경 중 입력을 막는다. */
export function createStudioBg3dMobileViewportControls(host: StudioBg3dMobileViewportControlHost):
  Pick<StudioBg3dMobileViewportToolbarProps, "canUndo" | "canRedo" | "onUndo" | "onRedo" | "controlsDisabled"> {
  return {
    canUndo: host.canUndo, canRedo: host.canRedo, onUndo: host.doUndo, onRedo: host.doRedo,
    controlsDisabled: Boolean(host.physicsInteractionLocked || host.placementActive || host.isCapturing
      || host.isRestoringScene || host.isBatchRenderingShots || host.objectClipboard?.busy),
  };
}
