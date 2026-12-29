import type { StudioRasterReplayErrorInfo } from "../status-i18n/studio-producer-error-i18n-live-raster";

export type StudioRasterErrorCurrent = () => boolean;

/** Per-surface error epoch: a newer error or successful frame retires pending translations. */
export function createStudioRasterErrorPublicationScope() {
  let revision = 0;
  return {
    invalidate() { revision += 1; },
    capture(isFrameCurrent: StudioRasterErrorCurrent): StudioRasterErrorCurrent {
      const captured = ++revision;
      return () => revision === captured && isFrameCurrent();
    },
  };
}

export async function publishStudioRasterErrorMessage(
  error: string | StudioRasterReplayErrorInfo,
  isCurrent: StudioRasterErrorCurrent,
  translate: (info: StudioRasterReplayErrorInfo) => Promise<string>,
  setError: (update: (current: string | null) => string | null) => void,
): Promise<void> {
  if (!isCurrent()) return;
  const message = typeof error === "string" ? error : await translate(error);
  if (!isCurrent()) return;
  // React may apply a queued functional updater after the surface has switched again.
  setError((current) => isCurrent() ? current ?? message : current);
}
