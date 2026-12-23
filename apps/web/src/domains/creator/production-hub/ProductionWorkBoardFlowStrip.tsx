import {
  episodeScope,
  type ProductionProjectAggregate,
  type ProductionTask,
} from "@toonstudio/contracts/production";
import { useState } from "react";

import {
  countProductionFlowStages,
  type ProductionFlowStageFilter,
} from "./production-flow-stage-filter";
import { createProductionTaskDraft } from "./production-workboard-model";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

interface FlowStageFilterProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly stageFilter: ProductionFlowStageFilter;
  readonly onStageFilterChange: (next: ProductionFlowStageFilter) => void;
  readonly bt: (ko: string, en: string) => string;
}

/** 요청·진행·피드백·완료 네 단계 거르기. 보드의 "보기·필터" 안에 놓인다. */
export function ProductionFlowStageFilterChips({ aggregate, stageFilter, onStageFilterChange, bt }: FlowStageFilterProps) {
  const flowStageCounts = countProductionFlowStages(aggregate.tasks);
  return (
    <div data-testid="production-flow-stage-strip" className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("요청·진행·피드백·완료 빠른 필터", "Request, progress, feedback, complete filter")}>
      {([
        { id: "request", ko: "1. 요청", en: "1. Request", count: flowStageCounts.request },
        { id: "progress", ko: "2. 진행", en: "2. In progress", count: flowStageCounts.progress },
        { id: "feedback", ko: "3. 피드백", en: "3. Feedback", count: flowStageCounts.feedback },
        { id: "done", ko: "4. 완료", en: "4. Done", count: flowStageCounts.done },
      ] as const).map((stage) => {
        const active = stageFilter === stage.id;
        return (
          <button
            key={stage.id}
            type="button"
            data-testid={`flow-stage-filter-${stage.id}`}
            aria-pressed={active}
            onClick={() => onStageFilterChange(stageFilter === stage.id ? "all" : stage.id)}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold tabular-nums transition-colors",
              active
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
            )}
          >
            <span>{bt(stage.ko, stage.en)}</span>
            <span className={cn("rounded-full px-1.5 py-0.5 text-[11px]", active ? "bg-card/20 text-on-accent" : "bg-card text-fg-3")}>
              {stage.count}
            </span>
          </button>
        );
      })}
      {stageFilter !== "all" ? (
        <button
          type="button"
          onClick={() => onStageFilterChange("all")}
          className="min-h-11 rounded-xl px-2.5 text-xs font-semibold text-accent hover:underline"
        >
          {bt("전체 단계", "All stages")}
        </button>
      ) : null}
    </div>
  );
}

interface EpisodeWizardProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeFilter?: string;
  readonly busy: boolean;
  readonly fieldClassName: string;
  readonly bt: (ko: string, en: string) => string;
  readonly onAddCards: (drafts: readonly ProductionTask[]) => Promise<boolean>;
  readonly onClose: () => void;
}

/** 한 줄 주제로 네 단계 카드를 한 번에 만드는 칸. 보드 ⋯에서 연다. */
export function ProductionEpisodeWizard({ aggregate, episodeFilter, busy, fieldClassName, bt, onAddCards, onClose }: EpisodeWizardProps) {
  const [aiEpisodePremise, setAiEpisodePremise] = useState("");
  return (
    <form
      data-testid="production-ai-episode-wizard-form"
      onSubmit={(event) => {
        event.preventDefault();
        const topic = aiEpisodePremise.trim() || bt("새 회차 핵심 장면", "New episode key scene");
        const steps = aggregate.workflowProfile?.steps ?? [];
        const specs = [
          { title: `[요청] ${topic} · 콘티·컷 흐름 확정`, processKey: steps[0]?.key ?? "story-lock", priority: "high" as const },
          { title: `[진행] ${topic} · 선화·캐릭터 작화`, processKey: steps[1]?.key ?? steps[0]?.key ?? "story-lock", priority: "normal" as const },
          { title: `[피드백] ${topic} · 채색·말풍선 검수`, processKey: steps[2]?.key ?? steps[0]?.key ?? "story-lock", priority: "normal" as const },
          { title: `[완료] ${topic} · 플랫폼 리플로우 납품`, processKey: steps[3]?.key ?? steps[0]?.key ?? "story-lock", priority: "normal" as const },
        ];
        const scope = episodeFilter ? episodeScope(aggregate.projectId, episodeFilter) : undefined;
        const drafts = specs.map((spec) => ({
          ...createProductionTaskDraft(aggregate, crypto.randomUUID()),
          ...(scope ? { scope } : {}),
          processKey: spec.processKey,
          title: spec.title,
          priority: spec.priority,
        }));
        void onAddCards(drafts).then((ok) => {
          if (ok) {
            setAiEpisodePremise("");
            onClose();
          }
        });
      }}
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-accent/35 bg-panel p-3"
    >
      <input
        type="text"
        // eslint-disable-next-line jsx-a11y/no-autofocus -- 방금 메뉴에서 이 칸을 열었으므로 곧바로 주제를 적을 수 있어야 한다.
        autoFocus
        value={aiEpisodePremise}
        onChange={(event) => setAiEpisodePremise(event.target.value)}
        placeholder={bt("예: 12화 옥상 추격전 (콘티→작화→피드백→마감 4개 카드 자동 생성)", "e.g. Ep 12 rooftop chase (auto-creates 4 workflow tasks)")}
        aria-label={bt("한 줄 회차 주제", "One-line episode premise")}
        className={cn(fieldClassName, "min-w-[14rem] flex-1")}
      />
      <button type="submit" disabled={busy} className={cn(buttonClass({ size: "sm" }), "min-h-11")}>
        {bt("4단계 카드 생성", "Generate 4 stage cards")}
      </button>
      <button type="button" className={cn(buttonClass({ variant: "ghost", size: "sm" }), "min-h-11")} onClick={onClose}>
        {bt("닫기", "Close")}
      </button>
    </form>
  );
}
