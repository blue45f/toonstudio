import "./story-production-i18n";
import { translateNow } from "@/shared/lib/i18n";
import { isStoryAiGeneratedImage } from "./story-image-origin";
import type { El } from "../../studio-element-model";
import type { PlotrCutCard } from "./story-beat-types";
import { resolveStoryImagePlacement, storyPanelViewportHeight } from "./story-image-crop";

/** PNG와 같은 배치 기하를 실제 네이티브 frameClipId로 연결한다. */
export function storyNativeImagePlacement(cut: PlotrCutCard, pageId: string, width: number): { readonly imageHeight: number; readonly elements: El[] } {
  const source = cut.generatedImage;
  const sourceWidth = source?.width ?? 16;
  const sourceHeight = source?.height ?? 9;
  const imageHeight = storyPanelViewportHeight(width, sourceWidth, sourceHeight, cut.panelHeightWeight);
  if (!Number.isFinite(width) || width < 128 || width > 8192 || imageHeight > 90_000) throw new RangeError(translateNow("storyProduction.nativePanelSizeLimit"));
  if (!source) return { imageHeight, elements: [] };
  const placement = resolveStoryImagePlacement(sourceWidth, sourceHeight, width, imageHeight, cut.imageCrop);
  const frameId = `${pageId}-image-viewport`;
  return { imageHeight, elements: [
    { id: frameId, type: "frame", x: 0, y: 0, width, height: imageHeight, bgColor: "transparent", stroke: "transparent", strokeWidth: 0, noClip: true, name: translateNow("storyProduction.imageViewport") },
    { id: `${pageId}-image`, type: "image", src: source.dataUrl, x: placement.x, y: placement.y, width: placement.width, height: placement.height,
      rotation: 0, hidden: false, frameClipId: frameId, noClip: false, name: translateNow("storyProduction.originalImage"), ...(!isStoryAiGeneratedImage(source) ? {} : { aiProvenance: { action: "generated" as const, provider: source.provider, model: source.model, createdAt: source.createdAtIso } }) },
  ] };
}
