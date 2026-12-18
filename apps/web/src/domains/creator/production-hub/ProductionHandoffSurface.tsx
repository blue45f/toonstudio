import { Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { evaluateHandoffReadiness, type CreativeInstructionPriority, type HandoffStatus, type ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { AlertTriangle, ArrowRight } from "lucide-react";

import { ProductionClarificationAnswer } from "./ProductionClarificationAnswer";
import { ProductionDivisionHandoffTriageSuite } from "./ProductionDivisionHandoffTriageSuite";
import type { ProductionCommandExecutor } from "./production-command-execution";
import { currentEpisodeHandoff, handoffBoardHref, handoffDirections, handoffNextProcess, readHandoffEpisodeScope } from "./handoff-next-process-model";
import {
  clarificationCategoryLabel,
  clarificationStatusLabel,
  latitudeLabel,
  productionAssignmentName,
  productionProcessLabel,
  type BilingualLabel,
} from "./production-labels";
import { productionSurfacePath } from "./production-project-surfaces";
import { ProductionEmptyState, ProductionPill, ProductionSectionCard } from "./production-ui";

import { buttonClass } from "@/shared/components/ui/button-utils";

import type { CreatorRoleLens } from "@/shared/lib/creator-role-contract";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";

const LazyLayerOwnersMergeGateSuite = lazyRetry(
  () => import("./ProductionLayerOwnersMergeGateSuite").then((m) => ({ default: m.ProductionLayerOwnersMergeGateSuite })),
  "ProductionLayerOwnersMergeGateSuite",
);

const HANDOFF_STATUS_LABELS: Readonly<Record<HandoffStatus, BilingualLabel>> = Object.freeze({
  draft: { ko: "초안", en: "Draft" },
  "internal-story-review": { ko: "스토리 내부 검토", en: "Story review" },
  "ready-to-offer": { ko: "넘길 준비 완료", en: "Ready to hand off" },
  "offered-to-art": { ko: "그림 작가 확인 중", en: "With the artist" },
  "clarification-open": { ko: "질문 답변 대기", en: "Questions open" },
  "accepted-by-art": { ko: "그림 작가 수락", en: "Accepted" },
  "production-started": { ko: "작화 시작", en: "In production" },
  superseded: { ko: "새 버전으로 대체", en: "Superseded" },
  cancelled: { ko: "취소", en: "Cancelled" },
});

const READINESS_METRIC_LABELS: Readonly<Record<string, BilingualLabel>> = Object.freeze({
  narrativeIntent: { ko: "서사 의도", en: "Narrative intent" },
  sceneStructure: { ko: "장면 구성", en: "Scene structure" },
  references: { ko: "참고 자료", en: "References" },
  dialogue: { ko: "확정 대사", en: "Locked dialogue" },
  continuity: { ko: "연속성", en: "Continuity" },
  technical: { ko: "규격", en: "Technical" },
  reviewOwnership: { ko: "검수 담당", en: "Review owners" },
  rightsAiCredit: { ko: "권리, AI, 크레딧", en: "Rights, AI & credit" },
});

const INSTRUCTION_GROUPS: readonly { readonly priority: CreativeInstructionPriority; readonly label: BilingualLabel; readonly hint: BilingualLabel }[] = [
  { priority: "MUST_PRESERVE", label: { ko: "반드시 보존", en: "Must preserve" }, hint: { ko: "바꾸면 이야기가 달라지는 부분", en: "Changing it changes the story" } },
  { priority: "INTENT", label: { ko: "의도", en: "Intent" }, hint: { ko: "지켜야 할 감정과 목적", en: "Feeling and purpose to keep" } },
  { priority: "ARTIST_CHOICE", label: { ko: "작가 선택", en: "Artist's choice" }, hint: { ko: "그림 작가가 자유롭게 결정", en: "The artist decides freely" } },
  { priority: "DO_NOT_USE", label: { ko: "사용 금지", en: "Do not use" }, hint: { ko: "쓰면 안 되는 표현·요소", en: "Expressions to avoid" } },
];

export function ProductionHandoffSurface({
  aggregate,
  execute,
  roleLens,
  canEdit,
  isDemo,
  refresh,
  hasUnconfirmedCommand,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: ProductionCommandExecutor;
  readonly roleLens: CreatorRoleLens;
  readonly canEdit: boolean;
  readonly isDemo: boolean;
  readonly refresh?: () => Promise<void>;
  readonly hasUnconfirmedCommand?: boolean;
}) {
  const bt = useBilingual("ProductionHandoffSurface");
  const [mergeGateOpen, setMergeGateOpen] = useState(false);
  const userId = useApp((state) => state.userId);
  const [params, setParams] = useSearchParams();
  const { targeted, episode: requestedEpisode } = readHandoffEpisodeScope(aggregate, params);
  const allHandoffsLink = <Link className={buttonClass({ variant: "outline", className: "min-h-11" })}
    to={productionSurfacePath(aggregate.projectId, "handoff")}>{bt("전체 회차 인계 보기", "Browse all episode handoffs")}</Link>;
  if (targeted && !requestedEpisode) {
    return <ProductionEmptyState title={bt("주소에 지정된 회차를 열 수 없어요", "Can't open the episode in this link")}
      description={bt("회차 주소를 확인하거나 전체 회차 목록에서 다시 선택하세요.", "Check the link or choose an episode from the handoff list.")}
      action={allHandoffsLink} />;
  }
  const episodeNameFor = (episodeId: string) => {
    const plan = aggregate.episodePlans.filter((entry) => entry.episodeId === episodeId).sort((left, right) => right.revision - left.revision)[0];
    return plan ? formatI18nTemplate(bt("{v0}화 · {v1}", "Ep. {v0} · {v1}"), { v0: plan.episodeNumber, v1: plan.title }) : episodeId;
  };
  const activeHandoffs = aggregate.episodes.map((episode) => currentEpisodeHandoff(aggregate, episode)).filter((entry) => entry !== null);
  const handoff = requestedEpisode ? activeHandoffs.find((entry) => entry.episodeId === requestedEpisode.episodeId) : activeHandoffs[0];
  if (!handoff) {
    return (
      <div className="space-y-4">
        <ProductionDivisionHandoffTriageSuite aggregate={aggregate} episodeId={requestedEpisode?.episodeId ?? null}
          episodeLabel={requestedEpisode ? episodeNameFor(requestedEpisode.episodeId) : bt("전체 회차", "All episodes")} canEdit={canEdit}
          execute={execute} refresh={refresh} hasUnconfirmedCommand={hasUnconfirmedCommand} />
        <ProductionEmptyState
          title={requestedEpisode ? bt("이 회차의 현재 인계 패키지를 확인하지 못했어요", "No current handoff package could be verified for this episode") : bt("스토리 인계 패키지가 없어요", "No story handoff package")}
          description={requestedEpisode
            ? bt("이 회차의 분업 작업은 확인할 수 있어요. 스토리 인계는 회차의 현재 패키지 지정을 확인해 주세요.", "This episode's queue is available. Check the episode's current story handoff assignment before proceeding.")
            : bt("스토리 확정 후 회차 의도와 참고 파일을 묶어 다음 작업자에게 전달하세요.", "After locking the story, bundle the episode intent and references for the next artist.")}
          action={requestedEpisode ? allHandoffsLink : undefined}
        />
      </div>
    );
  }
  const clarifications = aggregate.clarifications.filter((entry) => entry.handoffId === handoff.id);
  const readiness = evaluateHandoffReadiness({ package: handoff, clarifications });
  const viewerPartyId = userId ? aggregate.parties.find((party) => party.accountUserId === userId)?.id : undefined;
  const viewerAssignmentIds = new Set(aggregate.assignments
    .filter((assignment) => assignment.partyId === viewerPartyId && assignment.status === "active")
    .map((assignment) => assignment.id));
  const episodeName = episodeNameFor(handoff.episodeId);
  const statusLabel = HANDOFF_STATUS_LABELS[handoff.status];
  const nextProcess = handoffNextProcess(aggregate, handoff.episodeId);
  const nextProcessLabel = nextProcess ? productionProcessLabel(aggregate, nextProcess.key, bt) : null;
  const nextBoardHref = nextProcess ? handoffBoardHref(aggregate.projectId, handoff.episodeId, nextProcess.key) : null;
  const directions = handoffDirections(aggregate, handoff.episodeId);

  return (
    <div className="grid gap-4 xl:grid-cols-[0.78fr_1.22fr]">
      {activeHandoffs.length > 1 ? (
        <div className="xl:col-span-2">
          <ProductionSectionCard
            title={formatI18nTemplate(bt("진행 중인 인계 {v0}건", "{v0} handoff(s) in progress"), { v0: activeHandoffs.length })}
            description={bt("회차를 골라 인계 내용을 확인하세요. 주간 연재는 여러 회차의 인계가 함께 진행돼요.", "Pick an episode to review its handoff. A weekly series often runs several episode handoffs in parallel.")}
          >
            <div className="flex flex-wrap gap-2" role="group" aria-label={bt("인계 선택", "Choose a handoff")}>
              {activeHandoffs.map((entry) => {
                const selected = entry.id === handoff.id;
                const entryStatusLabel = HANDOFF_STATUS_LABELS[entry.status];
                const entryNext = handoffNextProcess(aggregate, entry.episodeId);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setParams((previous) => {
                      const next = new URLSearchParams(previous);
                      next.set("episode", entry.episodeId);
                      return next;
                    })}
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors",
                      selected
                        ? "border-accent/50 bg-accent-soft text-fg"
                        : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                    )}
                  >
                    <span>{episodeNameFor(entry.episodeId)}</span>
                    {entryNext ? (
                      <span className="text-fg-3">→ {productionProcessLabel(aggregate, entryNext.key, bt)}</span>
                    ) : null}
                    <ProductionPill tone={selected ? "accent" : "neutral"}>{bt(entryStatusLabel.ko, entryStatusLabel.en)}</ProductionPill>
                  </button>
                );
              })}
            </div>
          </ProductionSectionCard>
        </div>
      ) : null}
      <div className="xl:col-span-2">
        <ProductionDivisionHandoffTriageSuite aggregate={aggregate} episodeId={handoff.episodeId} episodeLabel={episodeName}
          canEdit={canEdit} execute={execute} refresh={refresh} hasUnconfirmedCommand={hasUnconfirmedCommand} />
      </div>
      <ProductionSectionCard
        title={bt("인계 준비도", "Handoff readiness")}
        description={bt("필수 확인 항목이 하나라도 남으면 다음 작업을 시작할 수 없어요.", "The next step can't start while a required item is missing.")}
      >
        <div className="flex items-end justify-between gap-4 rounded-xl border border-line bg-panel p-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-fg-3">{bt("준비도", "Readiness")}</p>
            <p className="mt-1 text-4xl font-bold text-fg">{readiness.score}<span className="text-base text-fg-3">/100</span></p>
          </div>
          <ProductionPill tone={readiness.ready ? "success" : "danger"}>
            {readiness.ready ? bt("작화 시작 가능", "Ready for art") : formatI18nTemplate(bt("막힌 항목 {v0}개", "{v0} blocker(s)"), { v0: readiness.hardBlocks.length })}
          </ProductionPill>
        </div>
        {nextProcess && nextProcessLabel && nextBoardHref ? (
          <div className="mt-3">
            {readiness.ready ? (
              <>
                <Link
                  to={nextBoardHref}
                  data-testid="handoff-open-next-process"
                  className={buttonClass({ className: "min-h-11 w-full gap-1.5" })}
                >
                  {formatI18nTemplate(bt("다음 공정 열기 · {v0}", "Open the next process · {v0}"), { v0: nextProcessLabel })}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <p className="mt-2 text-xs leading-4 text-fg-3">
                  {nextProcess.taskCount > 0
                    ? formatI18nTemplate(bt("{v0} {v1} 작업 {v2}개 중 열린 작업 {v3}개가 제작 보드에 있어요.", "{v3} of {v2} {v1} task(s) for {v0} are open on the board."), { v0: episodeName, v1: nextProcessLabel, v2: nextProcess.taskCount, v3: nextProcess.openTaskCount })
                    : formatI18nTemplate(bt("{v0} {v1} 작업이 아직 없어요. 제작 보드에서 만들 수 있어요.", "No {v1} tasks yet for {v0} — you can create them on the board."), { v0: episodeName, v1: nextProcessLabel })}
                </p>
              </>
            ) : (
              <p className="rounded-xl border border-line bg-panel p-3 text-xs leading-5 text-fg-2">
                {formatI18nTemplate(bt("막힌 항목 {v0}개를 해결하면 다음 공정({v1})을 바로 열 수 있어요.", "Clear the {v0} blocker(s) to open the next process ({v1}) right away."), { v0: readiness.hardBlocks.length, v1: nextProcessLabel })}
              </p>
            )}
          </div>
        ) : null}
        <dl className="mt-3 grid grid-cols-2 gap-2">
          {Object.entries(readiness.metrics).map(([key, value]) => {
            const label = READINESS_METRIC_LABELS[key];
            return (
              <div key={key} className="rounded-xl border border-line bg-panel p-2.5">
                <dt className="truncate text-xs text-fg-3">{label ? bt(label.ko, label.en) : key}</dt>
                <dd className="mt-1 font-bold text-fg">{value}</dd>
              </div>
            );
          })}
        </dl>
        <div className="mt-3 space-y-2">
          {readiness.hardBlocks.map((block) => (
            <p key={block.code} className="flex gap-2 rounded-xl border border-bad/30 bg-bad/10 p-3 text-xs text-fg">
              <AlertTriangle className="size-4 shrink-0 text-bad" aria-hidden="true" />
              {block.message}
            </p>
          ))}
          {readiness.advisories.map((entry) => <p key={entry.code} className="rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-fg">{entry.message}</p>)}
        </div>
      </ProductionSectionCard>

      <div className="space-y-4">
        <ProductionSectionCard
          title={formatI18nTemplate(bt("스토리 → 작화 · {v0}", "Story → art · {v0}"), { v0: episodeName })}
          description={formatI18nTemplate(bt("스토리 {v0} · 인계 버전 {v1}", "Story {v0} · handoff version {v1}"), { v0: String(handoff.storyLockRef ? formatI18nTemplate(bt("버전 {v0}", "version {v0}"), { v0: String(handoff.storyLockRef.revision) }) : bt("미확정", "not locked")), v1: String(handoff.handoffRevision) })}
          action={<ProductionPill tone="accent">{bt(statusLabel.ko, statusLabel.en)}</ProductionPill>}
        >
          <div className="grid gap-3 md:grid-cols-2">
            {INSTRUCTION_GROUPS.map((group) => {
              const entries = handoff.instructions.filter((entry) => entry.priority === group.priority);
              return (
                <div key={group.priority} className="rounded-xl border border-line bg-panel p-3">
                  <p className="text-xs font-bold text-fg">{bt(group.label.ko, group.label.en)}</p>
                  <p className="text-xs text-fg-3">{bt(group.hint.ko, group.hint.en)}</p>
                  <div className="mt-2 space-y-2">
                    {entries.map((entry) => (
                      <div key={entry.id} className="rounded-lg bg-raised p-2.5">
                        <p className="text-xs leading-5 text-fg">{entry.text}</p>
                        <p className="mt-1 text-xs text-fg-3">{bt("자율도", "Latitude")}: {latitudeLabel(entry.latitude, bt)}</p>
                      </div>
                    ))}
                    {entries.length === 0 ? <p className="text-xs text-fg-3">{bt("항목 없음", "None")}</p> : null}
                  </div>
                </div>
              );
            })}
          </div>
          {directions.length > 0 ? (
            <div className="mt-4 border-t border-line pt-3">
              <p className="text-xs font-bold text-fg">{bt("이 회차의 인계 방향", "Handoff directions for this episode")}</p>
              <p className="mt-0.5 text-xs leading-4 text-fg-3">
                {bt(
                  "방향을 누르면 그 공정의 보드 열로 이동해요. 첫 방향이 지금 열 다음 공정이고, 나머지는 후단 인계예요.",
                  "Select a direction to open that process column on the board. The first direction is the next process; the rest are downstream handoffs.",
                )}
              </p>
              <ul className="mt-2 space-y-1.5">
                {directions.map((direction) => (
                  <li key={`${direction.fromKey}-${direction.toKey}`}>
                    <Link
                      to={handoffBoardHref(aggregate.projectId, handoff.episodeId, direction.toKey)}
                      className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:bg-raised"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {productionProcessLabel(aggregate, direction.fromKey, bt)} → {productionProcessLabel(aggregate, direction.toKey, bt)}
                      </span>
                      <ProductionPill tone={direction.stage === "next" ? "accent" : "neutral"}>
                        {direction.stage === "next" ? bt("다음 공정", "Next") : bt("후단 인계", "Downstream")}
                      </ProductionPill>
                      <ArrowRight className="size-4 shrink-0 text-fg-3" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </ProductionSectionCard>

        <ProductionSectionCard
          title={bt("질문·결정", "Questions & decisions")}
          description={bt("막힌 질문은 답변이나 명시적인 위험 감수 전까지 다음 공정을 열지 않아요.", "Blocking questions keep the next step closed until answered or the risk is accepted.")}
        >
          <div className="space-y-2">
            {clarifications.map((thread) => {
              const blockingOpen = thread.blocking && thread.status === "open";
              const owner = productionAssignmentName(aggregate, thread.answerOwnerAssignmentId);
              const canAnswer = canEdit && (isDemo ? roleLens === "story" : viewerAssignmentIds.has(thread.answerOwnerAssignmentId));
              return (
                <article key={thread.id} className={cn("rounded-xl border p-3", blockingOpen ? "border-bad/30 bg-bad/10" : "border-line bg-panel")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <ProductionPill tone={thread.blocking ? "danger" : "neutral"}>{thread.blocking ? bt("진행 막힘", "Blocking") : clarificationCategoryLabel(thread.category, bt)}</ProductionPill>
                    <ProductionPill tone={thread.status === "decision-recorded" ? "success" : "warning"}>{clarificationStatusLabel(thread.status, bt)}</ProductionPill>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-fg">{thread.question}</p>
                  {thread.answer ? <p className="mt-2 rounded-lg bg-raised p-2.5 text-xs leading-5 text-fg-2">{bt("결정", "Decision")}: {thread.answer}</p> : null}
                  <p className="mt-2 text-xs text-fg-3">
                    {bt("질문", "Asked by")} {productionAssignmentName(aggregate, thread.askedByAssignmentId)} → {bt("답변", "Answer")} {owner}
                  </p>
                  {blockingOpen ? (
                    <ProductionClarificationAnswer
                      thread={thread}
                      canAnswer={canAnswer}
                      isDemo={isDemo}
                      execute={execute}
                      lockedHint={isDemo
                        ? formatI18nTemplate(bt("{v0}님(답변 담당)만 기록할 수 있어요. 위 \"내 역할\"을 스토리 작가로 바꿔 보세요.", "Only {v0} (answer owner) can record it. Switch \"My role\" above to Story writer."), { v0: owner })
                        : formatI18nTemplate(bt("{v0}님(답변 담당)만 기록할 수 있어요.", "Only {v0} (answer owner) can record it."), { v0: owner })}
                    />
                  ) : null}
                </article>
              );
            })}
            {clarifications.length === 0 ? <p className="text-xs text-fg-3">{bt("질문이 없어요.", "No questions.")}</p> : null}
          </div>
        </ProductionSectionCard>
      </div>

      <details
        data-testid="production-handoff-layer-owners-disclosure"
        className="rounded-2xl border border-line bg-card p-4"
        onToggle={(event) => {
          if (event.currentTarget.open) setMergeGateOpen(true);
        }}
      >
        <summary
          onClick={() => setMergeGateOpen(true)}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-bold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span>{bt("레이어 오너 승인 라우팅 · 보호 회차 병합 게이트", "Layer owner review routing · Protected merge gate")}</span>
          <span className="font-mono text-xs text-fg-3">{bt("승인 게이트 점검", "Merge gate check")}</span>
        </summary>
        {mergeGateOpen ? (
          <div className="mt-4 border-t border-line pt-4">
            <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("레이어 병합 게이트를 여는 중…", "Opening layer merge gate…")}</p>}>
              <LazyLayerOwnersMergeGateSuite />
            </Suspense>
          </div>
        ) : null}
      </details>
    </div>
  );
}
