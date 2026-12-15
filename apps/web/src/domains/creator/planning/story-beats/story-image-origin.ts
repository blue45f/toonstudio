import "./story-production-i18n";
import { translateNow } from "@/shared/lib/i18n";
import type { StoryCutImage } from "./story-beat-types";

/** 기존 origin 없는 생성 기록과 새 원고·네이티브 렌더를 구별한다. */
export function isStoryAiGeneratedImage(image: StoryCutImage | undefined): boolean {
  return Boolean(image && (image.origin === undefined || image.origin === "generated"));
}

export function storyImageOriginLabel(image: StoryCutImage): string {
  if (image.origin === "imported") return translateNow("storyProduction.importedImage");
  if (image.origin === "rendered") return translateNow("storyProduction.renderedImage");
  return "AI GENERATED";
}
