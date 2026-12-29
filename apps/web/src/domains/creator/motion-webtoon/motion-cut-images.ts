import { MOTION_EPISODE_MAX_CUTS, MOTION_EPISODE_MAX_MEDIA_BYTES, MOTION_IMAGE_MAX_BYTES } from "./motion-episode-validation";
import type { MotionEpisode } from "./motion-webtoon-model";

export const MOTION_CUT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

type CutImagesResult =
  | { readonly ok: false; readonly reason: "count" | "file" | "total" | "invalid" }
  | { readonly ok: true; readonly urls: readonly string[] };

function localImageBytes(url: string): number {
  if (!/^data:image\/(?:png|jpeg|webp);base64,/u.test(url)) return 0;
  const length = url.length - url.indexOf(",") - 1;
  return Math.floor(length / 4) * 3 - (url.endsWith("==") ? 2 : url.endsWith("=") ? 1 : 0);
}

/** 모두 읽은 뒤 한 번에 추가한다. 큰 원본을 동시에 여러 장 디코딩하지 않는다. */
export async function readMotionCutImages(
  episode: MotionEpisode,
  files: readonly File[],
  signal: AbortSignal,
): Promise<CutImagesResult> {
  signal.throwIfAborted();
  if (files.length === 0 || files.length + episode.cuts.length > MOTION_EPISODE_MAX_CUTS) {
    return { ok: false, reason: "count" };
  }
  let total = episode.cuts.reduce((sum, cut) => sum + localImageBytes(cut.imageUrl), 0);
  for (const file of files) {
    if (file.size === 0 || file.size > MOTION_IMAGE_MAX_BYTES || !MOTION_CUT_IMAGE_TYPES.some((mime) => mime === file.type)) {
      return { ok: false, reason: "file" };
    }
    total += file.size;
    if (total > MOTION_EPISODE_MAX_MEDIA_BYTES) return { ok: false, reason: "total" };
  }
  const urls: string[] = [];
  try {
    const { validatedScenarioImage } = await import("./scenario-runtime-media");
    for (const file of files) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      urls.push(await validatedScenarioImage(bytes, file.type, signal));
    }
  } catch (error) {
    if (signal.aborted) throw error;
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, urls };
}
