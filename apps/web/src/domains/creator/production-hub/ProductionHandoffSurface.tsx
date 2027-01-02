import { Link, useSearchParams } from "react-router-dom";

import { evaluateHandoffReadiness, type CreativeInstructionPriority, type HandoffStatus, type ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { AlertTriangle, ArrowRight, Layers, MessageCircleQuestion } from "lucide-react";

import { activeClarificationAssignmentIds } from "./production-clarification-actor";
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
import { DESK_ART, processArt } from "./production-desk-art";
import { HandoffArt } from "./ProductionDeskArt";
import { ProductionDesk, type DeskAction, type DeskPanel } from "./ProductionDesk";
import { ProductionEmptyState, ProductionPill } from "./production-ui";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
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
  const episodeShort = (episodeId: string) => {
    const plan = aggregate.episodePlans.find((entry) => entry.episodeId === episodeId);
    return plan ? formatI18nTemplate(bt("{v0}화", "Ep. {v0}"), { v0: plan.episodeNumber }) : episodeNameFor(episodeId);
  };
  const activeHandoffs = aggregate.episodes.map((episode) => currentEpisodeHandoff(aggregate, episode)).filter((entry) => entry !== null);
  const handoff = requestedEpisode ? activeHandoffs.find((entry) => entry.episodeId === requestedEpisode.episodeId) : activeHandoffs[0];
  if (!handoff) {
    return (
      <ProductionDesk
        label={bt("인계", "Handoff")}
        art={(
          <>
            <ScenePanel scene="bicycle" ratio="photo" decorative className="w-full max-w-lg" />
            <p className="text-center text-base font-semibold text-fg [word-break:keep-all]">
              {requestedEpisode ? bt("이 회차의 현재 인계 패키지를 확인하지 못했어요", "No current handoff package could be verified for this episode") : bt("스토리 인계 패키지가 없어요", "No story handoff package")}
            </p>
            {requestedEpisode ? allHandoffsLink : null}
          </>
        )}
        action={{ label: bt("분업 작업 보기", "See the split work"), icon: ArrowRight, panel: "division" }}
        panels={[{
          id: "division", label: bt("분업 작업", "Split work"), picture: DESK_ART.assist, wide: true,
          content: () => (
            <ProductionDivisionHandoffTriageSuite aggregate={aggregate} episodeId={requestedEpisode?.episodeId ?? null}
              episodeLabel={requestedEpisode ? episodeNameFor(requestedEpisode.episodeId) : bt("전체 회차", "All episodes")} canEdit={canEdit}
              execute={execute} refresh={refresh} hasUnconfirmedCommand={hasUnconfirmedCommand} />
          ),
        }]}
      />
    );
  }
  const clarifications = aggregate.clarifications.filter((entry) => entry.handoffId === handoff.id);
  const readiness = evaluateHandoffReadiness({ package: handoff, clarifications });
  const viewerAssignmentIds = activeClarificationAssignmentIds(aggregate, userId);
  const episodeName = episodeNameFor(handoff.episodeId);
  const statusLabel = HANDOFF_STATUS_LABELS[handoff.status];
  const nextProcess = handoffNextProcess(aggregate, handoff.episodeId);
  const nextProcessLabel = nextProcess ? productionProcessLabel(aggregate, nextProcess.key, bt) : null;
  const nextBoardHref = nextProcess ? handoffBoardHref(aggregate.projectId, handoff.episodeId, nextProcess.key) : null;
  const directions = handoffDirections(aggregate, handoff.episodeId);

  const openQuestions = clarifications.filter((entry) => entry.status === "open");
  const blockingQuestions = openQuestions.filter((entry) => entry.blocking);
  const readinessLabel = readiness.ready ? bt("작화 시작 가능", "Ready for art") : formatI18nTemplate(bt("막힌 항목 {v0}개", "{v0} blocker(s)"), { v0: readiness.hardBlocks.length });

  const panels: readonly DeskPanel[] = [
    {
      id: "questions", label: bt("질문·결정", "Questions & decisions"), picture: DESK_ART.question, value: openQuestions.length ? String(openQuestions.length) : undefined,
      tone: blockingQuestions.length ? "bad" : openQuestions.length ? "wait" : "good",
      content: () => (
        <>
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
                        ? formatI18nTemplate(bt("{v0}님(답변 담당)만 기록할 수 있어요. 오른쪽 위 ⋯의 \"보기·권한\"에서 내 역할을 스토리 작가로 바꿔 보세요.", "Only {v0} (answer owner) can record it. Switch your role to Story writer under ⋯ → View & access."), { v0: owner })
                        : formatI18nTemplate(bt("{v0}님(답변 담당)만 기록할 수 있어요.", "Only {v0} (answer owner) can record it."), { v0: owner })}
                    />
                  ) : null}
                </article>
              );
            })}
            {clarifications.length === 0 ? <p className="text-xs text-fg-3">{bt("질문이 없어요.", "No questions.")}</p> : null}
          </div>
        </>
      ),
    },
    {
      id: "instructions", label: bt("지킬 것·맡길 것", "Keep & choose"), picture: DESK_ART.contract, value: String(handoff.instructions.length),
      title: formatI18nTemplate(bt("스토리 → 작화 · {v0}", "Story → art · {v0}"), { v0: episodeName }),
      content: () => (
        <div className="space-y-4">
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg-2">
            <ProductionPill tone="accent">{bt(statusLabel.ko, statusLabel.en)}</ProductionPill>
            {formatI18nTemplate(bt("스토리 {v0} · 인계 버전 {v1}", "Story {v0} · handoff version {v1}"), { v0: String(handoff.storyLockRef ? formatI18nTemplate(bt("버전 {v0}", "version {v0}"), { v0: String(handoff.storyLockRef.revision) }) : bt("미확정", "not locked")), v1: String(handoff.handoffRevision) })}
          </p>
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
        </div>
      ),
    },
    {
      id: "readiness", label: bt("인계 준비도", "Handoff readiness"), picture: DESK_ART.suitcase, value: readiness.ready ? String(readiness.score) : formatI18nTemplate(bt("막힘 {v0}", "{v0} blocked"), { v0: readiness.hardBlocks.length }), tone: readiness.ready ? "good" : "bad",
      content: () => (
        <div>
          <ProductionPill tone={readiness.ready ? "success" : "danger"}>{readinessLabel}</ProductionPill>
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
        </div>
      ),
    },
    ...(directions.length > 0 ? [{
      id: "directions", label: bt("보낼 곳", "Where it goes"), title: bt("이 회차의 인계 방향", "Handoff directions for this episode"), picture: DESK_ART.send, value: String(directions.length),
      content: () => (
        <>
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
          {nextProcess && nextProcessLabel ? (
            <p className="mt-2 text-xs leading-4 text-fg-3">
              {nextProcess.taskCount > 0
                ? formatI18nTemplate(bt("{v0} {v1} 작업 {v2}개 중 열린 작업 {v3}개가 제작 보드에 있어요.", "{v3} of {v2} {v1} task(s) for {v0} are open on the board."), { v0: episodeName, v1: nextProcessLabel, v2: nextProcess.taskCount, v3: nextProcess.openTaskCount })
                : formatI18nTemplate(bt("{v0} {v1} 작업이 아직 없어요. 제작 보드에서 만들 수 있어요.", "No {v1} tasks yet for {v0} — you can create them on the board."), { v0: episodeName, v1: nextProcessLabel })}
            </p>
          ) : null}
        </>
      ),
    } satisfies DeskPanel] : []),
    {
      id: "division", label: bt("분업 작업", "Split work"), picture: DESK_ART.assist, wide: true,
      content: () => (
        <ProductionDivisionHandoffTriageSuite aggregate={aggregate} episodeId={handoff.episodeId} episodeLabel={episodeName}
          canEdit={canEdit} execute={execute} refresh={refresh} hasUnconfirmedCommand={hasUnconfirmedCommand} />
      ),
    },
    ...(isDemo ? [{
      id: "layers", label: bt("레이어 승인·합치기 (샘플)", "Layer approvals & merge (sample)"), title: bt("레이어 오너 승인 라우팅 · 보호 회차 병합 게이트", "Layer owner review routing · Protected merge gate"), icon: Layers, wide: true,
      content: () => <LazyLayerOwnersMergeGateSuite />,
    }] : []),
  ];
  const action: DeskAction = readiness.ready && nextBoardHref && nextProcessLabel
    ? { label: formatI18nTemplate(bt("다음 공정 열기 · {v0}", "Open the next process · {v0}"), { v0: nextProcessLabel }), icon: ArrowRight, to: nextBoardHref, testId: "handoff-open-next-process" }
    : blockingQuestions.length
      ? { label: formatI18nTemplate(bt("막힌 질문 {v0}개 풀기", "Resolve {v0} blocking question(s)"), { v0: blockingQuestions.length }), icon: MessageCircleQuestion, panel: "questions" }
      : { label: bt("막힌 항목 보기", "See blockers"), icon: AlertTriangle, panel: "readiness" };

  return (
    <ProductionDesk
      label={bt("인계", "Handoff")}
      art={(
        <HandoffArt
          fromLabel={bt("이야기", "Story")}
          toLabel={nextProcessLabel ?? bt("다음 공정", "Next process")}
          toPicture={processArt(nextProcess?.key ?? "art")}
          percent={readiness.score}
          blocked={readiness.hardBlocks.length}
          label={`${episodeName} · ${readinessLabel}`}
        />
      )}
      action={action}
      picker={activeHandoffs.length > 1 ? (
        <MoreMenu
          label={bt("인계 선택", "Choose a handoff")}
          text={episodeShort(handoff.episodeId)}
          items={activeHandoffs.map((entry) => {
            const entryStatus = HANDOFF_STATUS_LABELS[entry.status];
            return {
              id: entry.id, label: `${episodeNameFor(entry.episodeId)} · ${bt(entryStatus.ko, entryStatus.en)}`, active: entry.id === handoff.id,
              onSelect: () => setParams((previous) => {
                const next = new URLSearchParams(previous);
                next.set("episode", entry.episodeId);
                return next;
              }),
            };
          })}
        />
      ) : null}
      panels={panels}
    />
  );
}
