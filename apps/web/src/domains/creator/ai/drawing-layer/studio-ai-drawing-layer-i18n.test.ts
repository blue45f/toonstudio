import { describe, expect, it } from "vitest";

import { STUDIO_AI_DRAWING_COPY, studioAiDrawingText, type StudioAiDrawingCopyKey } from "./studio-ai-drawing-layer-i18n";

import { useI18n } from "@/shared/lib/i18n";

describe("AI 선화·그림자 안내", () => {
  it("모든 한·영 문구를 등록하고 일반 참조 모델·수동 적용·원본 보존을 구분한다", () => {
    const previous = useI18n.getState().lang;
    try {
      for (const [lang, index] of [["ko", 0], ["en", 1]] as const) {
        useI18n.setState({ lang });
        for (const key of Object.keys(STUDIO_AI_DRAWING_COPY) as StudioAiDrawingCopyKey[]) {
          expect(studioAiDrawingText(key)).toBe(STUDIO_AI_DRAWING_COPY[key][index]);
          expect(STUDIO_AI_DRAWING_COPY[key][index].trim()).not.toBe("");
        }
      }
      expect(STUDIO_AI_DRAWING_COPY.shadowHint[1]).toContain("Original RGB is not mixed");
      expect(STUDIO_AI_DRAWING_COPY.quality[1]).toContain("does not guarantee");
      expect(STUDIO_AI_DRAWING_COPY.preserve[1]).toContain("one page-sized layer");
      expect(STUDIO_AI_DRAWING_COPY.ready[1]).toContain("Review");
    } finally { useI18n.setState({ lang: previous }); }
  });
});
