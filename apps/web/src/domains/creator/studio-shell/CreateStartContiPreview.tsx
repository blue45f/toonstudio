import { useMemo } from "react";

import { ProContiRhythmVisualizer } from "../ai-quick-blueprint/ProContiRhythmVisualizer";
import { analyzeBlueprintScrollConti } from "../ai-quick-blueprint/ai-quick-blueprint-diagnostics";
import { buildAiQuickBlueprint } from "../ai-quick-blueprint/ai-quick-blueprint-engine";

/** 콘티 예시를 펼칠 때 생성과 분석을 함께 준비한다. 다른 도구를 열어도 같은 분석을 재사용한다. */
export default function CreateStartContiPreview({ locale }: { readonly locale: "ko" | "en" }) {
  const { cuts, audit } = useMemo(() => {
    const sample = buildAiQuickBlueprint({
      idea: locale === "ko" ? "비 오는 옥상에서 만난 내일의 예고장" : "A courier finds tomorrow's message on a rainy rooftop",
      formatId: "webtoon-6",
      toneId: "mystery",
      locale,
    });
    return { cuts: sample.cuts, audit: analyzeBlueprintScrollConti(sample) };
  }, [locale]);
  return <ProContiRhythmVisualizer cuts={cuts} audit={audit} locale={locale} compact />;
}
