/**
 * 회차 파이프라인 레일 — 제작 흐름(기획→콘티→작화→식자·연출→검수→게시→운영)을
 * 한 줄 도형으로 보여 주는 개요 상단 시각 요소.
 *
 * 상태 판정은 `deriveEpisodeStageStates`, 레일 구성은 `buildEpisodePipelineRail`
 * 모델이 정본이다. 이 컴포넌트는 그리기만 한다:
 * - 화면에는 단계마다 상태 점(완료 체크·지금 단계 강조·예정·확인 불가)만 찍은 길 하나를 둔다.
 * - 길을 누르면 단계별 화면과 다음 행동이 판으로 열린다.
 * - 근거가 없는 회차(전부 unknown)는 상태를 지어내지 않고 확인 불가로만 보인다.
 */
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { ArrowRight, Check } from "lucide-react";
import { Link } from "react-router-dom";

import { buildEpisodePipelineRail, episodePipelineTargetHref } from "./episode-pipeline-rail-model";
import { deriveEpisodeStageStates, selectStepperEpisode, type EpisodeStageStatus } from "./production-episode-stage";
import { EPISODE_STAGES, type ProductionSurfaceTarget } from "./production-project-surfaces";
import { ProductionPickerSheet } from "./ProductionPickerSheet";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const STATUS_LABEL: Readonly<Record<EpisodeStageStatus, { readonly ko: string; readonly en: string }>> = Object.freeze({
  done: { ko: "완료", en: "Done" },
  current: { ko: "지금 단계", en: "Current stage" },
  todo: { ko: "예정", en: "Upcoming" },
  unknown: { ko: "확인 불가", en: "Unknown" },
});

export function EpisodePipelineRail({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const bt = useBilingual("EpisodePipelineRail");
  const selection = selectStepperEpisode(aggregate.episodes, aggregate.episodePlans);
  const rail = buildEpisodePipelineRail(deriveEpisodeStageStates(selection?.episode));
  const doneCount = rail.segments.filter((segment) => segment.status === "done").length;
  const knownCount = rail.segments.filter((segment) => segment.status !== "unknown").length;
  const episodeTitle = selection?.title
    ?? (selection?.episodeNumber != null
      ? formatI18nTemplate(bt("{v0}화", "Episode {v0}"), { v0: selection.episodeNumber })
      : bt("대표 회차", "Featured episode"));

  const hrefFor = (target: ProductionSurfaceTarget) => episodePipelineTargetHref(target, {
    projectId: aggregate.projectId,
    episodeId: selection?.episode.episodeId,
  });
  const countText = formatI18nTemplate(bt("완료 {v0}/{v1}단계", "{v0}/{v1} stage(s) done"), { v0: doneCount, v1: rail.segments.length });

  return (
    <section aria-label={bt("회차 제작 흐름", "Episode production flow")}>
      <ProductionPickerSheet
        title={episodeTitle}
        triggerLabel={formatI18nTemplate(bt("{v0} 제작 흐름, {v1}", "{v0} production flow, {v1}"), { v0: episodeTitle, v1: knownCount > 0 ? countText : bt("확인 불가", "Unknown") })}
        triggerClassName="block w-full rounded-lg py-3 outline-none focus-visible:ring-2 focus-visible:ring-accent"
        trigger={(
          <span role="presentation" className="production-stages">
            {rail.segments.map((segment) => (
              <span key={segment.id} data-status={segment.status}>
                <span className="production-stages__dot">{segment.status === "done" ? <Check className="size-4" strokeWidth={3} aria-hidden="true" /> : null}</span>
                <span className="production-stages__name">{bt(segment.label.ko, segment.label.en).split("·")[0]}</span>
              </span>
            ))}
          </span>
        )}
      >
        {knownCount > 0 ? (
          <div
            className="mx-2.5 mb-2 h-2 overflow-hidden rounded-full bg-raised"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={rail.segments.length}
            aria-valuenow={doneCount}
            aria-valuetext={countText}
            aria-label={bt("완료한 단계 수", "Completed stages")}
          >
            <div className="h-full rounded-full bg-good" style={{ width: `${(doneCount / rail.segments.length) * 100}%` }} />
          </div>
        ) : null}
        <ol aria-label={bt("단계 순서", "Stage order")}>
          {rail.segments.map((segment) => {
            const stage = EPISODE_STAGES.find((item) => item.id === segment.id);
            if (!stage) return null;
            const label = bt(segment.label.ko, segment.label.en);
            const status = bt(STATUS_LABEL[segment.status].ko, STATUS_LABEL[segment.status].en);
            const action = bt(stage.primaryAction.label.ko, stage.primaryAction.label.en);
            return (
              <li key={segment.id}>
                <Link
                  to={hrefFor(stage.primaryAction.target)}
                  aria-current={segment.status === "current" ? "step" : undefined}
                  aria-label={formatI18nTemplate(bt("{v0} · {v1} — {v2}", "{v0} · {v1} — {v2}"), { v0: label, v1: status, v2: action })}
                  className="production-route__link w-full justify-between"
                >
                  <span className={segment.status === "current" ? "font-extrabold text-accent" : undefined}>{label}</span>
                  <span className="text-xs font-medium text-fg-3">{status}</span>
                </Link>
              </li>
            );
          })}
        </ol>
        {rail.transitionNote ? <p className="px-2.5 pt-2 text-xs leading-5 text-fg-2">{bt(rail.transitionNote.text.ko, rail.transitionNote.text.en)}</p> : null}
        {rail.nextAction ? (
          <Link to={hrefFor(rail.nextAction.target)} className={buttonClass({ className: "mt-3 min-h-11 w-full gap-1.5" })}>
            {bt(rail.nextAction.label.ko, rail.nextAction.label.en)}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </ProductionPickerSheet>
    </section>
  );
}
