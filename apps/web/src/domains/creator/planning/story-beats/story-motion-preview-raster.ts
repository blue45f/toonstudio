import type { MotionCut, MotionEpisode } from "../../motion-webtoon/motion-webtoon-model";
import type { PlotrDocumentState } from "./story-beat-types";

/** 원본이 없는 컷의 구도 미리보기도 기기 저장 계약에 맞는 PNG로 만든다. */
export async function rasterizeStoryMotionPreviews(document: PlotrDocumentState, episode: MotionEpisode): Promise<MotionEpisode> {
  const cuts: MotionCut[] = [];
  for (const [index, motionCut] of episode.cuts.entries()) {
    const cut = document.cuts[index];
    if (!cut || cut.generatedImage) { cuts.push(motionCut); continue; }
    const { renderStoryCut } = await import("./story-image-export-renderer");
    const { encodeStoryRaster } = await import("./story-export-raster");
    const raster = await renderStoryCut(document, { ...cut, bubblesApplied: false }, { widthPx: 640 });
    const bytes = await encodeStoryRaster(raster, "png");
    let encoded = "";
    for (let offset = 0; offset < bytes.length; offset += 32_768) encoded += String.fromCharCode(...bytes.subarray(offset, offset + 32_768));
    cuts.push({ ...motionCut, imageUrl: `data:image/png;base64,${btoa(encoded)}` });
  }
  return { ...episode, cuts };
}
