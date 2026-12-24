import { TriangleAlert, WandSparkles } from "lucide-react";
import { useMemo } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_TEMPLATE_CATALOG } from "../project/template-catalog";
import { planStudioTemplateApplication, type StudioTemplateValue } from "../project/template-system";
import { FIELD_CLASS, safeResult, statusLabel } from "./studio-feature-suite-helpers";
import { FeatureCard, Metric } from "./StudioFeatureSuiteParts";
import { useStudioProjectFeatureSuite } from "./useStudioProjectFeatureSuite";

/** 새 작품을 시작할 때 고른 템플릿과 그 검사 결과. 고른 것이 없으면 아무것도 보이지 않는다. */
export function StudioProjectDesignTemplatePanel({ projectId, locale, folded = false }: {
  readonly projectId: string;
  readonly locale: string;
  readonly folded?: boolean;
}) {
  const bt = useBilingual("studioFeatureSuite.design");
  const suite = useStudioProjectFeatureSuite(projectId, locale);
  const design = suite.state?.design ?? null;
  const template = design?.template ?? null;
  // 예전 화면이 모든 작품에 넣어 둔 보기 템플릿은 목록에 없다. 작가가 고른 것만 보인다.
  const chosen = STUDIO_TEMPLATE_CATALOG.find((item) => item.definition.id === template?.id);
  const plan = useMemo(() => {
    if (!design || !template) return null;
    // 이 템플릿에 없는 칸의 값이 남아 있으면 검사가 통째로 멈추므로 있는 칸만 넘긴다.
    const values: Record<string, StudioTemplateValue> = {};
    for (const slot of template.slots) {
      const value = design.values[slot.id];
      if (value) values[slot.id] = value;
    }
    return safeResult(() => planStudioTemplateApplication(template, values));
  }, [design, template]);
  if (!template || !chosen || !plan) return null;

  const hasTitle = template.slots.some((slot) => slot.id === "title");
  const titleValue = plan.values.title;
  const title = titleValue?.kind === "text" ? titleValue.value : "";
  const updateTitle = (value: string) => {
    suite.update((current) => ({
      ...current,
      design: {
        ...current.design,
        values: { ...current.design.values, title: { kind: "text", value } },
      },
    }));
  };

  const heading = bt("템플릿", "Template");
  const name = <p className="mb-3 text-sm font-semibold text-fg">{bt(chosen.titleKo, chosen.titleEn)}</p>;
  const titleField = hasTitle ? (
    <label className="mb-3 block text-xs font-bold text-fg-2">
      {bt("작품 제목", "Project title")}
      <input value={title} onChange={(event) => updateTitle(event.target.value)} className={`${FIELD_CLASS} mt-2`} />
    </label>
  ) : null;
  const metrics = (
    <div className="grid grid-cols-2 gap-3">
      <Metric label={bt("템플릿", "Template")} value={statusLabel(plan.status, bt)} />
      <Metric label={bt("빈 슬롯", "Missing slots")} value={plan.missingSlotIds.length} />
    </div>
  );
  const notices = plan.findings.slice(0, 5).map((finding) => (
    <p key={`${finding.slotId}:${finding.code}`} className="mt-2 rounded-xl border border-warning/25 bg-warning-soft/10 px-3 py-2 text-xs text-fg-2">
      {bt(finding.messageKo, finding.messageEn)}
    </p>
  ));

  if (folded) {
    return (
      <SiteDisclosure
        title={heading}
        icon={WandSparkles}
        badge={plan.findings.length > 0 ? (
          <span className="inline-flex items-center gap-1 text-sm font-bold tabular-nums text-warn">
            <TriangleAlert size={16} aria-hidden="true" />
            <span className="sr-only">{bt("확인 필요", "Review")} </span>
            {plan.findings.length}
          </span>
        ) : undefined}
      >
        {name}
        {titleField}
        <div role="group" aria-label={bt("검사 결과", "Checks")}>{metrics}</div>
        {notices}
      </SiteDisclosure>
    );
  }
  return (
    <FeatureCard
      icon={WandSparkles}
      title={heading}
      description={bt("새 작품을 시작할 때 고른 템플릿의 텍스트·이미지·색상 슬롯을 확인해요.", "Check the text, image and color slots of the template this project started from.")}
    >
      {name}
      {titleField}
      <details className="rounded-xl bg-panel px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg-2">{bt("검사 결과", "Checks")}</summary>
        <div className="pb-3">{metrics}</div>
      </details>
      {notices}
    </FeatureCard>
  );
}
