import type {
  StudioRasterReplayErrorInfo,
} from "./studio-producer-error-i18n-live-raster";
import { STUDIO_RASTER_REPLAY_ERROR_KEYS } from "./studio-raster-replay-error-keys";

type LiveRasterErrorI18nModule = typeof import("./studio-producer-error-i18n-live-raster");

let cachedModule: LiveRasterErrorI18nModule | null = null;
let inflightLoad: Promise<LiveRasterErrorI18nModule> | null = null;

function loadLiveRasterErrorI18n(): Promise<LiveRasterErrorI18nModule> {
  if (cachedModule) return Promise.resolve(cachedModule);
  if (!inflightLoad) {
    inflightLoad = import("./studio-producer-error-i18n-live-raster")
      .then((mod) => {
        cachedModule = mod;
        return mod;
      })
      .catch((error: unknown) => {
        inflightLoad = null;
        throw error;
      });
  }
  return inflightLoad;
}

const PATCH_PUBLISH_FALLBACK = "실시간 픽셀 획을 게시하지 못해 기존 벡터 획을 유지했어요.";
const REPLAY_ERROR_FALLBACK = "실시간 픽셀 표면을 복원하지 못했어요.";

export function peekStudioRasterReplayErrorInfo(cause: unknown): {
  readonly code: StudioRasterReplayErrorInfo["code"];
  readonly params?: Readonly<Record<string, string>>;
} | null {
  if (!cause || typeof cause !== "object") return null;
  const { name, code, params } = cause as { name?: unknown; code?: unknown; params?: unknown };
  if (name !== "StudioRasterReplayRuntimeError" || typeof code !== "string") return null;
  if (!Object.hasOwn(STUDIO_RASTER_REPLAY_ERROR_KEYS, code)) return null;
  return {
    code: code as StudioRasterReplayErrorInfo["code"],
    params: params as Readonly<Record<string, string>> | undefined,
  };
}

export async function resolveStudioRasterPatchPublishNoticeAsync(cause: unknown): Promise<string> {
  try {
    const mod = await loadLiveRasterErrorI18n();
    return mod.resolveStudioRasterPatchPublishNotice(cause);
  } catch {
    return cause instanceof Error && cause.message
      ? `실시간 픽셀 획 게시: ${cause.message} 기존 벡터 획은 안전하게 유지돼요.`
      : PATCH_PUBLISH_FALLBACK;
  }
}

export async function resolveStudioRasterReplayErrorAsync(
  info: StudioRasterReplayErrorInfo,
): Promise<string> {
  try {
    const mod = await loadLiveRasterErrorI18n();
    return mod.resolveStudioRasterReplayError(info);
  } catch {
    return REPLAY_ERROR_FALLBACK;
  }
}
