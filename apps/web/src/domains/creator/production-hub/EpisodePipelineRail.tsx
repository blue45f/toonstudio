/**
 * 회차 파이프라인 레일 — 제작 흐름(기획→콘티→작화→식자·연출→검수→게시→운영)을
 * 한 줄 도형으로 보여 주는 개요 상단 시각 요소.
 *
 * 상태 판정은 `deriveEpisodeStageStates`, 레일 구성은 `buildEpisodePipelineRail`
 * 모델이 정본이다. 이 컴포넌트는 그리기만 한다:
 * - 단계마다 상태 점(완료 체크·지금 단계 강조·예정·확인 불가)을 찍고,
 *   단계를 누르면 그 단계의 주 행동 화면으로 한 번에 이동한다.
 * - 다음 행동은 버튼 하나로 따로 세워 "지금 할 일"이 한 번의 탭으로 끝나게 한다.
 * - 근거가 없는 회차(전부 unknown)는 상태를 지어내지 않고 확인 불가로만 보인다.
 */
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { ArrowRight, Check, CircleHelp } from "lucide-react";
import { Link } from "react-router-dom";

import { buildEpisodePipelineRail, episodePipelineTargetHref } from "./episode-pipeline-rail-model";
import { deriveEpisodeStageStates, selectStepperEpisode, type EpisodeStageStatus } from "./production-episode-stage";
import { EPISODE_STAGES } from "./production-project-surfaces";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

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

  return (
    <section
      aria-label={bt("회차 제작 흐름", "Episode production flow")}
      className="rounded-2xl border border-line bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 text-sm font-bold text-fg">
          {bt("제작 흐름", "Production flow")}
          <span className="ml-2 font-semibold text-fg-3">{episodeTitle}</span>
        </h3>
        {knownCount > 0 ? (
          <span className="text-xs font-bold tabular-nums text-fg-3">
            {formatI18nTemplate(bt("완료 {v0}/{v1}단계", "{v0}/{v1} stage(s) done"), { v0: doneCount, v1: rail.segments.length })}
          </span>
        ) : null}
      </div>

      {knownCount > 0 ? (
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-raised"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={rail.segments.length}
          aria-valuenow={doneCount}
          aria-label={bt("완료한 단계 수", "Completed stages")}
        >
          <div
            className="h-full rounded-full bg-good transition-[width] motion-reduce:transition-none"
            style={{ width: `${(doneCount / rail.segments.length) * 100}%` }}
          />
        </div>
      ) : null}

      <ol className="mt-3 flex gap-1 overflow-x-auto pb-1" aria-label={bt("단계 순서", "Stage order")}>
        {rail.segments.map((segment, index) => {
          const stage = EPISODE_STAGES.find((item) => item.id === segment.id);
          const href = stage
            ? episodePipelineTargetHref(stage.primaryAction.target, {
              projectId: aggregate.projectId,
              episodeId: selection?.episode.episodeId,
            })
            : "#";
          const statusLabel = STATUS_LABEL[segment.status];
          return (
            <li key={segment.id} className="min-w-0 flex-1">
              <Link
                to={href}
                aria-current={segment.status === "current" ? "step" : undefined}
                aria-label={formatI18nTemplate(bt("{v0} · {v1} — {v2}", "{v0} · {v1} — {v2}"), { v0: bt(segment.label.ko, segment.label.en), v1: bt(statusLabel.ko, statusLabel.en), v2: stage ? bt(stage.primaryAction.label.ko, stage.primaryAction.label.en) : "" })}
                className={cn(
                  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  segment.status === "current" && "border-accent bg-accent text-on-accent",
                  segment.status === "done" && "border-good/40 bg-good/10 text-fg hover:border-good/70",
                  segment.status === "todo" && "border-line bg-panel text-fg-3 hover:border-accent/45 hover:text-fg",
                  segment.status === "unknown" && "border-dashed border-line bg-panel text-fg-3 hover:border-accent/45 hover:text-fg",
                )}
              >
                <span aria-hidden="true" className="grid size-5 place-items-center">
                  {segment.status === "done" ? (
                    <Check className="size-4 text-good" />
                  ) : segment.status === "unknown" ? (
                    <CircleHelp className="size-4" />
                  ) : (
                    <span
                      className={cn(
                        "grid size-5 place-items-center rounded-full text-[11px] font-extrabold tabular-nums",
                        segment.status === "current" ? "bg-on-accent/20" : "bg-raised",
                      )}
                    >
                      {index + 1}
                    </span>
                  )}
                </span>
                <span className="w-full truncate text-xs font-bold">{bt(segment.label.ko, segment.label.en)}</span>
              </Link>
            </li>
          );
        })}
      </ol>

      {rail.transitionNote || rail.nextAction ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {rail.transitionNote ? (
            <p className="min-w-0 flex-1 text-xs font-semibold leading-5 text-fg-2">
              {bt(rail.transitionNote.text.ko, rail.transitionNote.text.en)}
            </p>
          ) : null}
          {rail.nextAction ? (
            <Link
              to={episodePipelineTargetHref(rail.nextAction.target, {
                projectId: aggregate.projectId,
                episodeId: selection?.episode.episodeId,
              })}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {bt(rail.nextAction.label.ko, rail.nextAction.label.en)}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
