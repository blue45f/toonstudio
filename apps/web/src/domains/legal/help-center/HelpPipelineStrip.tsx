import { MANUAL_PIPELINE_STAGES, manualArticleHref } from "@/domains/creator/public/studio-manual";
import { ProcessStrip } from "@/shared/components/manuscript/sequence/ProcessStrip";
import type { ProcessStep, StageGlyphId } from "@/shared/components/manuscript/sequence/sequence-types";

/** 5단계 공정 → 단계 글리프. `/studio/manual` 나침반(ManualPipelineCompassSection)과 같은 짝이다. */
const STAGE_GLYPH: Readonly<Record<string, StageGlyphId>> = {
  plan: "storyboard",
  "stage-3d": "stage-3d",
  "draw-color-lettering": "color",
  "review-collaboration": "review-pin",
  "publish-discovery": "showcase",
};

const withoutNumber = (value: string) => value.replace(/^\d+\s*/u, "");

const STEPS: readonly ProcessStep[] = MANUAL_PIPELINE_STAGES.map((stage) => ({
  id: stage.id,
  label: { ko: withoutNumber(stage.shortLabel.ko), en: withoutNumber(stage.shortLabel.en) },
  glyph: STAGE_GLYPH[stage.id] ?? "plan",
  href: manualArticleHref(stage.primaryArticleId),
}));

/** 도움말의 5단계 공정 띠 — 칸을 누르면 그 공정의 매뉴얼 문서로. */
export function HelpPipelineStrip() {
  return (
    <div data-testid="help-center-pipeline-roadmap">
      <ProcessStrip
        steps={STEPS}
        plate="green"
        outputs="none"
        label={{ ko: "5단계 웹툰 완성 공정", en: "5-stage webtoon production" }}
        sessionKey="help-pipeline"
      />
    </div>
  );
}
