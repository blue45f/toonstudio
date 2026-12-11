import type { BgViewportApi } from "./studio-bg3d-camera-application";

const revisions = new WeakMap<BgViewportApi, number>();

/** R3F의 카메라 props 재적용과 사용자의 새 카메라 명령을 구분한다. */
export function createStudioBg3dTrackedViewportApi(api: BgViewportApi) {
  const markInteraction = () => revisions.set(tracked, (revisions.get(tracked) ?? 0) + 1);
  const changed = (success: boolean) => {
    if (success) markInteraction();
    return success;
  };
  const tracked: BgViewportApi = {
    ...api,
    zoomBy: (factor) => changed(api.zoomBy(factor)),
    applyPreset: (preset) => changed(api.applyPreset(preset)),
    applyView: (view) => changed(api.applyView(view)),
    focusOn: (position) => { api.focusOn(position); markInteraction(); },
  };
  revisions.set(tracked, 0);
  return { api: tracked, markInteraction };
}

export function readStudioBg3dViewportMutationRevision(api: BgViewportApi | null): number | undefined {
  return api ? revisions.get(api) : undefined;
}
