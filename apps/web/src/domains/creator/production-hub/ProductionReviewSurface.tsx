import type { ProductionProjectAggregate } from "@toonstudio/core/production";
import { ArrowRight, ClipboardCheck, Columns2, MessageSquareMore } from "lucide-react";
import { Suspense, useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { ProductionReviewRequestForm } from "./ProductionReviewRequestForm";
import { ProductionReviewWorkspace } from "./ProductionReviewWorkspace";
import {
  buildProductionReviewDeepLinkSearch,
  parseProductionReviewDeepLinkParams,
  type BuildProductionReviewDeepLinkInput,
} from "./production-review-deep-link-model";
import { buildCompareReviewPath } from "./review-request-model";
import type { ProductionClientCommand } from "./production-api";
import { deriveEpisodeApprovalGate, describeDecisionRevisionContext } from "./production-episode-room-model";
import {
  productionAssignmentName,
  reviewDecisionLabel,
  reviewDecisionTone,
  reviewLaneLabel,
} from "./production-labels";
import { productionEpisodeRoomPath } from "./production-project-surfaces";
import { formatProductionRelative } from "./production-format";
import { ProductionAvatar, ProductionEmptyState, ProductionPill, ProductionSectionCard } from "./production-ui";

import type { CreatorRoleLens } from "@/shared/lib/creator-role-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ProductionReviewPolicyEditor } from "./ProductionReviewPolicyEditor";
import { ProductionMyReviewTriageSection } from "./ProductionMyReviewTriageSection";
import type { RoleTransitionSummary } from "./production-role-transition-model";

const ConsensusPreview = lazyRetry(() => import("./ProductionCreativeReviewConsensusSuite").then((module) => ({ default: module.ProductionCreativeReviewConsensusSuite })), "ProductionReviewConsensusPreview");
const WalkthroughPreview = lazyRetry(() => import("./ProductionAsyncWalkthroughButlerSuite").then((module) => ({ default: module.ProductionAsyncWalkthroughButlerSuite })), "ProductionReviewWalkthroughPreview");
const LazyReviewPlaylistPanel = lazyRetry(() => import("./ReviewPlaylistPanel").then((module) => ({ default: module.ReviewPlaylistPanel })), "ReviewPlaylistPanel");
const LazyExternalReviewSection = lazyRetry(() => import("./ProductionExternalReviewSection").then((module) => ({ default: module.ProductionExternalReviewSection })), "ProductionExternalReviewSection");

/**
 * 검수 화면: 검수할 회차(승인 게이트 요약) → 원고 비교·주석 작업대 → 결정 기록 순서로 보여 준다.
 * 원고 위 핀 코멘트는 회차 룸에서 남기고, 여기서는 무엇이 게시를 막는지 한눈에 본다.
 */
export function ProductionReviewSurface({
  aggregate,
  execute,
  canEdit,
  canReview,
  canManage = false,
  refresh,
  isDemo = false,
  roleLens,
  roleTransition = null,
  onDismissRoleTransition,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canEdit: boolean;
  readonly canReview?: boolean;
  readonly canManage?: boolean;
  readonly refresh?: () => Promise<void>;
  readonly isDemo?: boolean;
  readonly roleLens: CreatorRoleLens;
  readonly roleTransition?: RoleTransitionSummary | null;
  readonly onDismissRoleTransition?: () => void;
}) {
  const bt = useBilingual("ProductionReviewSurface");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [externalWizardOpen, setExternalWizardOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const viewerUserId = useApp((state) => state.userId);
  const deepLinkParams = useMemo(() => parseProductionReviewDeepLinkParams(params), [params]);
  const targetTaskId = deepLinkParams.task;
  const preferredEpisodeId = deepLinkParams.episode;
  const hasDeepLinkCoordinates =
    targetTaskId !== undefined
    || preferredEpisodeId !== undefined
    || deepLinkParams.cut !== undefined
    || deepLinkParams.submission !== undefined
    || deepLinkParams.revision !== undefined;
  const handleSyncDeepLink = useCallback(
    (next: Omit<BuildProductionReviewDeepLinkInput, "projectId">) => {
      setParams((previous) => buildProductionReviewDeepLinkSearch(next, previous), { replace: true });
    },
    [setParams],
  );
  const viewerAssignmentIds = aggregate.projectId === "sample-project" ? undefined : aggregate.assignments
    .filter((assignment) => viewerUserId && aggregate.parties.some((party) => party.id === assignment.partyId && party.accountUserId === viewerUserId))
    .map((assignment) => assignment.id);
  const workspace = <ProductionReviewWorkspace aggregate={aggregate} execute={execute} canEdit={canReview ?? canEdit} roleLens={roleLens}
    roleTransition={roleTransition} onDismissRoleTransition={onDismissRoleTransition}
    targetTaskId={targetTaskId} preferredEpisodeId={preferredEpisodeId} deepLinkParams={deepLinkParams} onSyncDeepLink={handleSyncDeepLink}
    viewerAssignmentIds={viewerAssignmentIds} viewerUserId={aggregate.projectId === "sample-project" ? undefined : viewerUserId} />;
  const [now] = useState(() => Date.now());
  const queue = aggregate.episodes
    .map((episode) => {
      const gate = deriveEpisodeApprovalGate(aggregate, episode.episodeId);
      const plan = aggregate.episodePlans
        .filter((entry) => entry.episodeId === episode.episodeId)
        .sort((left, right) => right.revision - left.revision)[0];
      const handoffIds = new Set(aggregate.handoffs.filter((handoff) => handoff.episodeId === episode.episodeId).map((handoff) => handoff.id));
      const openQuestions = aggregate.clarifications.filter((thread) => handoffIds.has(thread.handoffId) && thread.status === "open").length;
      return { episode, gate, plan, openQuestions };
    })
    .filter((entry) => entry.gate.policyId !== null && entry.episode.state !== "published");
  const decisions = [...aggregate.reviewDecisions].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));

  return (
    <div className="space-y-4">
      <ProductionMyReviewTriageSection
        aggregates={[aggregate]}
        roleLens={roleLens}
        viewerAssignmentIds={viewerAssignmentIds}
      />
      {hasDeepLinkCoordinates ? workspace : null}
      <ProductionReviewPolicyEditor aggregate={aggregate} canManage={canManage} execute={execute} refresh={refresh} />
      <ProductionReviewRequestForm aggregate={aggregate} execute={execute} canEdit={canEdit} refresh={refresh} />

      <ProductionSectionCard
        title={bt("검수할 회차", "Episodes to review")}
        description={bt("역할별 승인이 모두 모여야 게시할 수 있어요. 원고 위 핀 코멘트는 회차 룸에서 남겨요.", "Every role must approve before publishing. Leave pinned comments in the episode room.")}
      >
        {queue.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {queue.map(({ episode, gate, plan, openQuestions }) => {
              const approvedCount = gate.lanes.filter((lane) => lane.approved).length;
              return (
                <li key={episode.episodeId}>
                  <div className="group rounded-2xl border border-line bg-panel p-4 transition-colors hover:border-accent/45 motion-reduce:transition-none">
                    <Link
                      to={productionEpisodeRoomPath(aggregate.projectId, episode.episodeId)}
                      className="block outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-black text-fg group-hover:text-accent">
                          {plan ? bt(`${plan.episodeNumber}화 · ${plan.title}`, `Ep. ${plan.episodeNumber} · ${plan.title}`) : episode.episodeId}
                        </p>
                        <ProductionPill tone={gate.approved ? "success" : "warning"}>
                          <ClipboardCheck className="size-3" aria-hidden="true" />
                          {bt(`승인 ${approvedCount}/${gate.lanes.length}`, `${approvedCount}/${gate.lanes.length} approved`)}
                        </ProductionPill>
                      </div>
                      <ul className="mt-3 flex flex-wrap gap-1.5">
                        {gate.lanes.map((lane) => (
                          <li key={lane.lane}>
                            <ProductionPill tone={lane.approved ? "success" : lane.changeRequested ? "danger" : "neutral"}>
                              {reviewLaneLabel(lane.lane, bt)} · {lane.approved ? bt("승인", "OK") : lane.changeRequested ? bt("수정 요청", "Changes") : bt("대기", "Waiting")}
                            </ProductionPill>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 flex items-center gap-1 text-xs text-fg-2">
                        <MessageSquareMore className="size-3.5" aria-hidden="true" />
                        {openQuestions ? bt(`답을 기다리는 질문 ${openQuestions}개`, `${openQuestions} open questions`) : bt("열린 질문 없음", "No open questions")}
                      </p>
                    </Link>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                      <Link
                        to={productionEpisodeRoomPath(aggregate.projectId, episode.episodeId)}
                        className="inline-flex min-h-9 items-center gap-1 font-bold text-fg-2 outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {bt("회차 룸에서 검수", "Review in room")}
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                      <Link
                        to={buildCompareReviewPath(aggregate.projectId, episode.episodeId)}
                        className="inline-flex min-h-9 items-center gap-1 font-bold text-accent outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <Columns2 className="size-3.5" aria-hidden="true" />
                        {bt("바로 비교 검수", "Compare review")}
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <ProductionEmptyState
            title={bt("검수 기준이 있는 회차가 없어요", "No episodes with review rules")}
            description={bt("스토리, 그림, 제작, 권리별 검수 항목과 필수 승인 수를 정하면 여기에 모여요.", "Set review lanes and required approvals to see episodes here.")}
          />
        )}
      </ProductionSectionCard>

      {!hasDeepLinkCoordinates ? workspace : null}

      <details
        data-testid="production-review-playlist-disclosure"
        className="rounded-2xl border border-line bg-panel p-4"
        onToggle={(event) => {
          if (event.currentTarget.open) setPlaylistOpen(true);
        }}
      >
        <summary
          onClick={() => setPlaylistOpen(true)}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-bold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span>{bt("오늘의 검수 플레이리스트 · 순서대로 일괄 판정", "Today's review playlist · Sequential triage")}</span>
          <span className="font-mono text-xs tabular-nums text-fg-3">{bt(`${queue.length}개 회차`, `${queue.length} episodes`)}</span>
        </summary>
        {playlistOpen ? (
          <div className="mt-4 border-t border-line pt-4">
            <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("검수 플레이리스트를 여는 중…", "Opening review playlist…")}</p>}>
              <LazyReviewPlaylistPanel
                aggregate={aggregate}
                execute={execute}
                canEdit={canReview ?? canEdit}
                roleLens={roleLens}
                isDemo={isDemo}
                viewerAssignmentIds={viewerAssignmentIds ?? []}
              />
            </Suspense>
          </div>
        ) : null}
      </details>

      <details
        data-testid="production-external-review-wizard-disclosure"
        className="rounded-2xl border border-line bg-panel p-4"
        onToggle={(event) => {
          if (event.currentTarget.open) setExternalWizardOpen(true);
        }}
      >
        <summary
          onClick={() => setExternalWizardOpen(true)}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-bold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span>{bt("외부 검수 링크 만들기 (3단계 마법사)", "Create external review link (3-step wizard)")}</span>
          <span className="font-mono text-xs tabular-nums text-fg-3">{bt(`제출본 ${aggregate.submissions.length}건`, `${aggregate.submissions.length} submissions`)}</span>
        </summary>
        {externalWizardOpen ? (
          <div className="mt-4 border-t border-line pt-4">
            <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("외부 검수 마법사를 여는 중…", "Opening external review wizard…")}</p>}>
              <LazyExternalReviewSection
                aggregate={aggregate}
                execute={execute}
                canManage={canManage}
                viewerAssignmentIds={viewerAssignmentIds}
              />
            </Suspense>
          </div>
        ) : null}
      </details>


      <ProductionSectionCard
        title={bt("결정 기록", "Decision log")}
        description={bt("수정 요청과 거부는 확정된 의도, 설정, 규격, 권리 조건을 근거로 남겨요.", "Change requests and vetoes cite agreed intent, canon, specs or rights.")}
      >
        {decisions.length ? (
          <ul className="space-y-2">
            {decisions.map((decision) => {
              const name = productionAssignmentName(aggregate, decision.assignmentId);
              const revCtx = describeDecisionRevisionContext(aggregate, decision);
              return (
                <li
                  key={decision.id}
                  data-decision-superseded={revCtx.isSuperseded ? "true" : "false"}
                  className="flex flex-wrap items-start gap-3 rounded-xl border border-line bg-panel p-3 text-xs"
                >
                  <ProductionAvatar name={name} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-fg">{name}</span>
                      <ProductionPill tone={revCtx.isSuperseded ? "neutral" : reviewDecisionTone(decision.value)}>
                        {revCtx.isSuperseded
                          ? decision.value === "approve"
                            ? bt(`${reviewLaneLabel(decision.lane, bt)} · 구버전(${revCtx.revisionNumber ?? "이전"}차) 승인`, `${reviewLaneLabel(decision.lane, bt)} · Older rev. ${revCtx.revisionNumber ?? "prev"} approval`)
                            : bt(`${reviewLaneLabel(decision.lane, bt)} · 구버전(${revCtx.revisionNumber ?? "이전"}차) ${reviewDecisionLabel(decision.value, bt)}`, `${reviewLaneLabel(decision.lane, bt)} · Older rev. ${revCtx.revisionNumber ?? "prev"} ${reviewDecisionLabel(decision.value, bt)}`)
                          : `${reviewLaneLabel(decision.lane, bt)} · ${reviewDecisionLabel(decision.value, bt)}`}
                      </ProductionPill>
                      {revCtx.isSuperseded ? (
                        <ProductionPill tone="warning">
                          {bt(
                            `최신 ${revCtx.currentRevisionNumber ? `${revCtx.currentRevisionNumber}차 ` : ""}승인 아님`,
                            `Not latest${revCtx.currentRevisionNumber ? ` rev. ${revCtx.currentRevisionNumber}` : ""} approval`,
                          )}
                        </ProductionPill>
                      ) : revCtx.revisionNumber != null ? (
                        <ProductionPill tone="neutral">
                          {bt(`현재 ${revCtx.revisionNumber}차`, `Current rev. ${revCtx.revisionNumber}`)}
                        </ProductionPill>
                      ) : null}
                      <span className="text-fg-3">{formatProductionRelative(decision.createdAt, now, bt)}</span>
                    </p>
                    {decision.conditions.length ? (
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-fg-2">
                        {decision.conditions.map((condition) => <li key={condition}>{condition}</li>)}
                      </ul>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-fg-3">{bt("아직 기록된 결정이 없어요.", "No decisions yet.")}</p>
        )}
      </ProductionSectionCard>

      {isDemo ? <details className="rounded-2xl border border-dashed border-line bg-panel p-4" onToggle={(event) => setPreviewOpen(event.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent">{bt("기능 체험 · 서버에 적용되지 않음", "Feature preview · no server changes")}</summary>
        <p className="mt-2 text-xs leading-5 text-fg-2">{bt("예시 자료로 합의 검수와 작업 안내를 체험해요. 실제 원고, 검수 결정, 서버 상태에는 적용되지 않아요.", "Try consensus review and walkthroughs with example data. This does not change real manuscripts, review decisions or server state.")}</p>
        {previewOpen ? <Suspense fallback={<p role="status" className="mt-3 text-sm text-fg-2">{bt("체험 도구를 여는 중…", "Opening preview tools…")}</p>}><div className="mt-4 space-y-4"><ConsensusPreview /><WalkthroughPreview aggregate={aggregate} /></div></Suspense> : null}
      </details> : null}
    </div>
  );
}
