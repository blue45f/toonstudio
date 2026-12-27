import { selectStudioBg3dQualityProfile } from "./studio-bg3d-device-quality";
import { collectDeviceSignals } from "./studio-bg3d-browser-device-signals";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

export function chooseStageAssetProfile(h: StudioStageSpawnerHostLike) {
  if ("deviceQuality" in h && h.deviceQuality && typeof h.deviceQuality === "object"
    && "profile" in h.deviceQuality && (h.deviceQuality.profile === "desktop" || h.deviceQuality.profile === "mobile")) {
    return h.deviceQuality.profile;
  }
  return selectStudioBg3dQualityProfile(collectDeviceSignals()).profile;
}
