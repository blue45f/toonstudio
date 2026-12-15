import { assertLipSyncActive } from "./lip-sync-audio";
import { lipSyncMouthShape, sampleLipSyncViseme, validateLipSyncPlacement, lipSyncText as t,
  type LipSyncMouthImages, type LipSyncMouthPlacement, type LipSyncMouthShape, type LipSyncPlan, type LipSyncRaster } from "./lip-sync-model";
import { isStoryRasterDataUrl } from "../planning/story-beats/story-image-model";
import { hasStudioAiMedia, paintStudioAiDisclosure, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import { lipSyncRasterProvenance } from "./lip-sync-disclosure";

export interface LipSyncSprites {
  readonly base: HTMLImageElement; readonly mouths: Readonly<Partial<Record<LipSyncMouthShape, HTMLImageElement>>>;
  readonly baseProvenance?: StudioMediaProvenance; readonly mouthProvenance?: Readonly<Partial<Record<LipSyncMouthShape, StudioMediaProvenance>>>;
}
async function load(source: LipSyncRaster, signal?: AbortSignal): Promise<HTMLImageElement> {
  assertLipSyncActive(signal);
  if (!isStoryRasterDataUrl(source.dataUrl)) throw new Error(t("원본 래스터 이미지가 필요해요.", "An original raster image is required."));
  return new Promise((resolve, reject) => {
    const image = new Image();
    const cleanup = () => { clearTimeout(timeout); signal?.removeEventListener("abort", abort); image.onload = null; image.onerror = null; };
    const fail = () => { cleanup(); reject(new Error(t("이미지의 실제 크기나 형식을 확인하지 못했어요.", "The image dimensions or format could not be verified."))); };
    const abort = () => { cleanup(); image.src = ""; reject(new DOMException("Aborted", "AbortError")); };
    const timeout = setTimeout(fail, 15_000);
    image.onerror = fail; image.onload = () => { if (image.naturalWidth !== source.width || image.naturalHeight !== source.height) { fail(); return; } cleanup(); resolve(image); };
    signal?.addEventListener("abort", abort, { once: true }); image.src = source.dataUrl;
  });
}
export async function loadLipSyncSprites(base: LipSyncRaster, mouths: LipSyncMouthImages, signal?: AbortSignal): Promise<LipSyncSprites> {
  if (!mouths.closed || !mouths.open) throw new Error(t("닫힌 입과 열린 입 PNG가 모두 필요해요.", "Both closed and open mouth PNG images are required."));
  assertLipSyncActive(signal); const baseProvenance = lipSyncRasterProvenance(base);
  const source = await load(base, signal);
  const resolved: Partial<Record<LipSyncMouthShape, HTMLImageElement>> = {};
  const mouthProvenance: Partial<Record<LipSyncMouthShape, StudioMediaProvenance>> = {};
  for (const shape of ["closed", "open", "wide", "round"] as const) {
    const image = mouths[shape]; if (!image) continue;
    if (!image.dataUrl.startsWith("data:image/png;base64,")) throw new Error(t("입모양은 투명 배경을 보존하는 PNG로 첨부해 주세요.", "Attach mouth shapes as PNG files to preserve transparency."));
    mouthProvenance[shape] = lipSyncRasterProvenance(image);
    resolved[shape] = await load(image, signal);
  }
  assertLipSyncActive(signal); return { base: source, mouths: resolved, baseProvenance, mouthProvenance };
}

export function lipSyncFrameUsesAi(sprites: LipSyncSprites, plan: LipSyncPlan, seconds: number): boolean {
  const shape = lipSyncMouthShape(sampleLipSyncViseme(plan, seconds));
  const selected = sprites.mouths[shape] ? shape : "open";
  return hasStudioAiMedia([sprites.baseProvenance, sprites.mouthProvenance?.[selected]]);
}

/** 미리보기와 인코더가 같은 실제 캔버스 합성기를 사용한다. */
export function drawLipSyncFrame(context: CanvasRenderingContext2D, size: { width: number; height: number }, sprites: LipSyncSprites, plan: LipSyncPlan, placement: LipSyncMouthPlacement, seconds: number): void {
  validateLipSyncPlacement(placement);
  context.save(); context.setTransform(1, 0, 0, 1, 0, 0); context.fillStyle = "#ffffff"; context.fillRect(0, 0, size.width, size.height);
  context.drawImage(sprites.base, 0, 0, size.width, size.height);
  const shape = lipSyncMouthShape(sampleLipSyncViseme(plan, seconds));
  const mouth = sprites.mouths[shape] ?? sprites.mouths.open;
  if (!mouth) { context.restore(); throw new Error(t("사용할 입모양 이미지가 없어요.", "The mouth image is missing.")); }
  const width = size.width * placement.widthPercent / 100; const height = width * mouth.naturalHeight / mouth.naturalWidth;
  context.translate(size.width * placement.x / 100, size.height * placement.y / 100); context.rotate(placement.rotationDeg * Math.PI / 180);
  context.drawImage(mouth, -width / 2, -height / 2, width, height); context.restore();
  if (lipSyncFrameUsesAi(sprites, plan, seconds)) paintStudioAiDisclosure(context, size.width, size.height);
}
