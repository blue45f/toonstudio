import { inspectStudioAiReferenceImageDataUrl } from "../ai/studio-ai-reference-images";
import { CREATIVE_INPUT_LIMITS } from "./creative-tools/creative-input";

// RGBA 4바이트와 PNG 행 필터·압축 오버헤드를 12MiB 결과 보관 한도 안에 둔다.
export const CREATIVE_REGION_PIXELS = 2_880_000;

export function canSelectCreativeRegion(source: { readonly width: number; readonly height: number; readonly dataUrl: string }): boolean {
  if (source.width * source.height > CREATIVE_REGION_PIXELS) return false;
  const metadata = inspectStudioAiReferenceImageDataUrl(source.dataUrl);
  return metadata.ok && metadata.data.decodedBytes <= CREATIVE_INPUT_LIMITS.imageBytes;
}
