import { TriangleAlert, WandSparkles } from "lucide-react";
import { useMemo } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { planStudioTemplateApplication } from "../project/template-system";
import { auditStudioPresentation } from "../workspace/presentation-layout";
import { FIELD_CLASS, safeResult, statusLabel } from "./studio-feature-suite-helpers";
import { FeatureCard, Metric } from "./StudioFeatureSuiteParts";
import { useStudioProjectFeatureSuite } from "./useStudioProjectFeatureSuite";

const LAYOUT_LABELS: Readonly<Record<"single-column" | "two-column" | "hero" | "data", { readonly ko: string; readonly en: string }>> = {
  "single-column": { ko: "한 단", en: "Single column" },
  "two-column": { ko: "두 단", en: "Two columns" },
  hero: { ko: "큰 그림", en: "Large picture" },
  data: { ko: "표", en: "Data" },
};

/** 템플릿에 들어갈 작품 제목과 검사 결과. 소재 화면에서는 한 줄로 접어 두고 확인할 수만 보인다. */
export function StudioProjectDesignTemplatePanel({ projectId, locale, folded = false }: {
  readonly projectId: string;
  readonly locale: string;
  readonly folded?: boolean;
}) {
  const bt = useBilingual("studioFeatureSuite.design");
  const suite = useStudioProjectFeatureSuite(projectId, locale);
  const state = suite.state;
  const templatePlan = useMemo(
    () => state ? safeResult(() => planStudioTemplateApplication(state.design.template, state.design.values)) : null,
    [state],
  );
  const presentation = useMemo(
    () => state ? safeResult(() => auditStudioPresentation(state.design.slides)) : null,
    [state],
  );
  if (!state || !templatePlan || !presentation) return null;
  const titleValue = state.design.values.title;
  const title = titleValue?.kind === "text" ? titleValue.value : "";

  const updateTitle = (value: string) => {
    suite.update((current) => ({
      ...current,
      design: {
        ...current.design,
        values: { ...current.design.values, title: { kind: "text", value } },
        slides: current.design.slides.map((slide, slideIndex) => slideIndex === 0
          ? {
            ...slide,
            title: value || slide.title,
            blocks: slide.blocks.map((block) => block.kind === "title" ? { ...block, text: value || block.text } : block),
          }
          : slide),
      },
    }));
  };

  const layout = Object.values(presentation.recommendedLayoutBySlide)[0];
  const findings = [...templatePlan.findings, ...presentation.findings];
  const heading = bt("템플릿", "Template");
  const titleField = (
    <label className="text-xs font-bold text-fg-2">
      {bt("작품 제목", "Project title")}
      <input value={title} onChange={(event) => updateTitle(event.target.value)} className={`${FIELD_CLASS} mt-2`} />
    </label>
  );
  const metrics = (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Metric label={bt("템플릿", "Template")} value={statusLabel(templatePlan.status, bt)} />
      <Metric label={bt("빈 슬롯", "Missing slots")} value={templatePlan.missingSlotIds.length} />
      <Metric label={bt("발표 검사", "Presentation")} value={statusLabel(presentation.status, bt)} />
      <Metric label={bt("권장 배치", "Suggested layout")} value={layout ? bt(LAYOUT_LABELS[layout].ko, LAYOUT_LABELS[layout].en) : "-"} />
    </div>
  );
  const notices = findings.slice(0, 5).map((finding, index) => (
    <p key={`${"slotId" in finding ? finding.slotId : finding.slideId}:${finding.code}:${index}`} className="mt-2 rounded-xl border border-warning/25 bg-warning-soft/10 px-3 py-2 text-xs text-fg-2">
      {"messageKo" in finding ? bt(finding.messageKo, finding.messageEn) : finding.code}
    </p>
  ));

  if (folded) {
    return (
      <SiteDisclosure
        title={heading}
        icon={WandSparkles}
        badge={findings.length > 0 ? (
          <span className="inline-flex items-center gap-1 text-sm font-bold tabular-nums text-warn">
            <TriangleAlert size={16} aria-hidden="true" />
            <span className="sr-only">{bt("확인 필요", "Review")} </span>
            {findings.length}
          </span>
        ) : undefined}
      >
        {titleField}
        <div role="group" aria-label={bt("검사 결과", "Checks")} className="mt-4">{metrics}</div>
        {notices}
      </SiteDisclosure>
    );
  }
  return (
    <FeatureCard
      icon={WandSparkles}
      title={heading}
      description={bt("텍스트·이미지·색상 슬롯과 사용 권리를 확인하고, 발표 자료의 글자 크기·겹침·레이아웃을 함께 검사해요.", "Validate text, image, color slots and rights, then audit presentation type size, overlap and layout.")}
    >
      {titleField}
      <details className="mt-3 rounded-xl bg-panel px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg-2">{bt("검사 결과", "Checks")}</summary>
        <div className="pb-3">{metrics}</div>
      </details>
      {notices}
    </FeatureCard>
  );
}
