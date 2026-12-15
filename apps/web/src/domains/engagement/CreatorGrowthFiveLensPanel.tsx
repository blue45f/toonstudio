/**
 * CreatorGrowthFiveLensPanel.tsx — 성장 실험(A/B 퍼널) 5렌즈 병목 리믹서 점진적 공개 패널.
 *
 * 기본 접힘(`<details>`)으로 시각적 고요함을 유지하면서 활성 렌즈 수·최고 ROI 추천 배지를 노출하고,
 * 5대 직교 가설 선택 -> 1클릭 "실험 가설·변형안에 바로 반영" 및 "스튜디오 기획·발상실로 보내기"를 제공한다.
 */

import { ArrowUpRight, CheckCircle2, Compass, FlaskConical, Send } from "lucide-react";
import { useMemo, useState } from "react";

import { publishPaceHandoffToFreshIdeas } from "@/domains/creator/public/editorial-remix-bridges";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import {
  buildGrowthFiveLensAnalysis,
  buildGrowthPaceHandoffPacket,
  type GrowthFiveLensId,
  type GrowthFiveLensLocale,
} from "./creator-growth-5lens-remix";
import type { GrowthExperiment } from "./engagement-model";

const TACTILE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface CreatorGrowthFiveLensApplyPayload {
  readonly lensId: GrowthFiveLensId;
  readonly hypothesis: string;
  readonly variantId?: string;
  readonly variantNote: string;
}

export interface CreatorGrowthFiveLensPanelProps {
  readonly experiment: GrowthExperiment;
  readonly locale?: GrowthFiveLensLocale;
  readonly onApplyHypothesis: (payload: CreatorGrowthFiveLensApplyPayload) => void;
}

export function CreatorGrowthFiveLensPanel({
  experiment,
  locale,
  onApplyHypothesis,
}: CreatorGrowthFiveLensPanelProps) {
  const appLang = useI18n((state) => state.lang);
  const resolvedLocale: GrowthFiveLensLocale =
    locale ?? (appLang.startsWith("en") ? "en" : "ko");
  const isKo = resolvedLocale === "ko";

  const analysis = useMemo(
    () => buildGrowthFiveLensAnalysis(experiment, resolvedLocale),
    [experiment, resolvedLocale],
  );
  const [selectedLensId, setSelectedLensId] = useState<GrowthFiveLensId>(
    () => analysis.recommendedLensId,
  );
  const [statusNotice, setStatusNotice] = useState<{
    readonly kind: "applied" | "sent";
    readonly message: string;
  } | null>(null);

  const activeLens =
    analysis.lenses.find((item) => item.id === selectedLensId) ??
    analysis.lenses[analysis.recommendedLensIndex] ??
    analysis.lenses[0]!;

  const recommendedLens =
    analysis.lenses[analysis.recommendedLensIndex] ?? analysis.lenses[0]!;

  const targetVariant = useMemo(() => {
    if (analysis.assessment.leaderId) {
      const challenger = experiment.variants.find(
        (variant) => variant.id !== analysis.assessment.leaderId,
      );
      if (challenger) return challenger;
    }
    return experiment.variants[experiment.variants.length - 1] ?? experiment.variants[0];
  }, [analysis.assessment.leaderId, experiment.variants]);

  const handleApplyToExperiment = () => {
    onApplyHypothesis({
      lensId: activeLens.id,
      hypothesis: activeLens.hypothesis,
      variantId: targetVariant?.id,
      variantNote: activeLens.suggestedVariantNote,
    });
    setStatusNotice({
      kind: "applied",
      message: isKo
        ? `${activeLens.labelKo} 가설을 실험과 ${targetVariant?.label ?? "변형안"} 메모에 반영했어요.`
        : `Applied ${activeLens.labelEn} hypothesis to this experiment and ${targetVariant?.label ?? "challenger variant"}.`,
    });
  };

  const handleSendToStudio = () => {
    const packet = buildGrowthPaceHandoffPacket(experiment, analysis, activeLens.id);
    publishPaceHandoffToFreshIdeas(packet);
    setStatusNotice({
      kind: "sent",
      message: isKo
        ? `${activeLens.labelKo} 병목 가설을 스튜디오 기획·발상실 브리지로 보냈어요.`
        : `Sent the ${activeLens.labelEn} bottleneck hypothesis to Studio Story Planning & Fresh Ideas.`,
    });
  };

  return (
    <details
      data-testid={`growth-5lens-panel-${experiment.id}`}
      className="rounded-2xl border border-line bg-panel [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <span className="inline-flex items-center gap-2">
          <Compass size={15} aria-hidden="true" className="shrink-0 text-accent" />
          <span>
            {isKo ? "독자 이탈 5가지 개선 관점" : "5-Lens Funnel Bottleneck Helper"}
          </span>
        </span>
        <span
          data-testid={`growth-5lens-badge-${experiment.id}`}
          className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold tabular-nums text-accent"
        >
          {isKo
            ? `${analysis.lenses.length}개 관점 · 추천 ${recommendedLens.indexTag}`
            : `${analysis.lenses.length} lenses · Top ${recommendedLens.indexTag}`}
        </span>
      </summary>

      <div className="space-y-3 border-t border-line px-4 pb-4 pt-3">
        <p
          data-testid={`growth-5lens-recommendation-${experiment.id}`}
          className="rounded-xl bg-accent-soft/55 px-3 py-2.5 text-xs font-medium leading-5 text-fg tabular-nums"
        >
          {analysis.highestRoiRecommendation}
        </p>

        <div
          role="group"
          aria-label={isKo ? "5가지 가설 관점 선택" : "Choose 5-lens hypothesis angle"}
          className="flex flex-wrap gap-1.5"
        >
          {analysis.lenses.map((lens) => {
            const selected = lens.id === activeLens.id;
            return (
              <button
                key={lens.id}
                type="button"
                aria-pressed={selected}
                data-testid={`growth-5lens-tab-${lens.indexTag}`}
                onClick={() => setSelectedLensId(lens.id)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium tabular-nums",
                  TACTILE_TRANSITION,
                  selected
                    ? "border-accent bg-accent-soft font-semibold text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                <span>{isKo ? lens.labelKo : lens.labelEn}</span>
                {lens.isHighestRoi ? (
                  <span className="rounded bg-accent px-1.5 py-0.5 text-xs font-semibold text-on-accent">
                    {isKo ? "추천" : "Top"}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="space-y-2 rounded-xl bg-card p-3.5 text-xs leading-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-fg">{activeLens.headline}</h4>
            <span className="text-xs font-medium text-fg-3 tabular-nums">
              {isKo ? `병목: ${analysis.bottleneckLabel}` : `Bottleneck: ${analysis.bottleneckLabel}`}
            </span>
          </div>
          <p className="text-xs leading-5 text-fg-3 tabular-nums">{analysis.evidenceSummary}</p>
          <p className="text-xs leading-6 text-fg">{activeLens.hypothesis}</p>
          <p className="text-xs leading-5 text-fg-2">
            <strong className="text-fg">
              {isKo
                ? `${targetVariant?.label ?? "변형안"} 적용 포인트:`
                : `${targetVariant?.label ?? "Variant"} focus:`}
            </strong>{" "}
            {activeLens.suggestedVariantNote}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid={`growth-5lens-apply-hypothesis-btn-${experiment.id}`}
            onClick={handleApplyToExperiment}
            className={buttonClass({
              size: "sm",
              variant: "solid",
              className: cn("min-h-11 gap-1.5 text-xs", TACTILE_TRANSITION),
            })}
          >
            <FlaskConical size={14} aria-hidden="true" />
            <span>
              {isKo ? "실험 가설·변형안에 바로 반영" : "Apply to experiment hypothesis & variant"}
            </span>
          </button>

          <button
            type="button"
            data-testid={`growth-5lens-send-studio-btn-${experiment.id}`}
            onClick={handleSendToStudio}
            className={buttonClass({
              size: "sm",
              variant: "outline",
              className: cn("min-h-11 gap-1.5 text-xs", TACTILE_TRANSITION),
            })}
          >
            <Send size={14} aria-hidden="true" />
            <span>
              {isKo ? "스튜디오 기획·발상실로 보내기" : "Send to Studio planning & Fresh Ideas"}
            </span>
          </button>
        </div>

        {statusNotice ? (
          <div
            role="status"
            aria-live="polite"
            data-testid={`growth-5lens-status-${experiment.id}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-soft/55 px-3 py-2.5 text-xs text-fg"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 size={14} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{statusNotice.message}</span>
            </span>
            {statusNotice.kind === "sent" ? (
              <a
                href="/studio?tool=fresh-ideas"
                data-testid={`growth-5lens-open-studio-link-${experiment.id}`}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-card px-3 py-1.5 text-xs font-semibold text-accent hover:bg-raised",
                  TACTILE_TRANSITION,
                )}
              >
                <span>{isKo ? "스튜디오 열기" : "Open Studio"}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
