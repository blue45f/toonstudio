import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { ArrowRight, ClipboardCheck, Columns2, MessageSquareMore, PackageCheck } from "lucide-react";
import { Suspense, useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { ProductionReviewRequestForm } from "./ProductionReviewRequestForm";
import { ProductionReviewWorkspace } from "./ProductionReviewWorkspace";
import {
  buildProductionReviewDeepLinkSearch,
  parseProductionReviewDeepLinkParams,
  type BuildProductionReviewDeepLinkInput,
} from "./production-review-deep-link-model";
import { currentEpisodeHandoff, episodeHandoffHref } from "./handoff-next-process-model";
import { buildCompareReviewPath } from "./review-request-model";
import type { ProductionClientCommand } from "./production-api";
import {
  deriveEpisodeApprovalGate,
  describeDecisionRevisionContext,
  type EpisodeApprovalGate,
} from "./production-episode-room-model";
import {
  productionAssignmentName,
  reviewDecisionLabel,
  reviewDecisionTone,
  reviewLaneLabel,
} from "./production-labels";
import { productionEpisodeRoomPath, productionSurfacePath } from "./production-project-surfaces";
import { formatProductionRelative } from "./production-format";
import { ProductionAvatar, ProductionEmptyState, ProductionPill, ProductionSectionCard } from "./production-ui";

import type { CreatorRoleLens } from "@/shared/lib/creator-role-contract";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ReviewApprovalBoard, type ReviewApprovalCut } from "./ReviewApprovalBoard";
import {
  deriveCutReviewStatus,
  evaluateReviewStages,
} from "./review-approval-surface-model";
import { ProductionReviewPolicyEditor } from "./ProductionReviewPolicyEditor";
import { ProductionMyReviewTriageSection } from "./ProductionMyReviewTriageSection";
import { ProductionQualityToolLinks } from "./ProductionQualityToolLinks";
import type { RoleTransitionSummary } from "./production-role-transition-model";

const ConsensusPreview = lazyRetry(() => import("./ProductionCreativeReviewConsensusSuite").then((module) => ({ default: module.ProductionCreativeReviewConsensusSuite })), "ProductionReviewConsensusPreview");
const WalkthroughPreview = lazyRetry(() => import("./ProductionAsyncWalkthroughButlerSuite").then((module) => ({ default: module.ProductionAsyncWalkthroughButlerSuite })), "ProductionReviewWalkthroughPreview");
const LazyReviewPlaylistPanel = lazyRetry(() => import("./ReviewPlaylistPanel").then((module) => ({ default: module.ReviewPlaylistPanel })), "ReviewPlaylistPanel");
const LazyExternalReviewSection = lazyRetry(() => import("./ProductionExternalReviewSection").then((module) => ({ default: module.ProductionExternalReviewSection })), "ProductionExternalReviewSection");

/**
 * 회차 컷 배지 재료. 컷별 결정이 있으면 그 컷만 수정 요청으로 표시하고,
 * 회차 게이트가 승인됐으면 전 컷 승인으로 본다. 제출본이 없으면 작업 중이다.
 */
function episodeReviewCuts(
  aggregate: ProductionProjectAggregate,
  episodeId: string,
  gate: EpisodeApprovalGate,
  cutLabel: (order: number) => string,
): ReviewApprovalCut[] {
  const latestByCutId = new Map<string, (typeof aggregate.cutPlans)[number]>();
  for (const cut of aggregate.cutPlans) {
    if (cut.episodeId !== episodeId) continue;
    const current = latestByCutId.get(cut.cutId);
    if (!current || cut.revision > current.revision) latestByCutId.set(cut.cutId, cut);
  }
  const deliverableIds = new Set(
    aggregate.deliverables
      .filter(
        (deliverable) =>
          deliverable.scope.id === episodeId ||
          deliverable.scope.ancestors.some((ancestor) => ancestor.id === episodeId),
      )
      .map((deliverable) => deliverable.id),
  );
  const submitted = aggregate.submissions.some(
    (submission) =>
      deliverableIds.has(submission.deliverableId) && submission.status !== "superseded",
  );
  const latestDecisionByCutId = new Map<string, (typeof aggregate.reviewDecisions)[number]>();
  for (const decision of aggregate.reviewDecisions) {
    for (const scope of decision.evidenceScopeRefs) {
      if (scope.kind !== "cut") continue;
      const current = latestDecisionByCutId.get(scope.id);
      if (!current || Date.parse(decision.createdAt) >= Date.parse(current.createdAt)) {
        latestDecisionByCutId.set(scope.id, decision);
      }
    }
  }
  return [...latestByCutId.values()]
    .sort((a, b) => a.order - b.order)
    .map((cut) => {
      const decision = latestDecisionByCutId.get(cut.cutId);
      return {
        id: cut.cutId,
        label: cutLabel(cut.order),
        status: deriveCutReviewStatus({
          submitted,
          approved: gate.approved,
          changeRequested:
            decision?.value === "request-changes" || decision?.value === "veto",
        }),
      };
    });
}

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
    .filter((episode) => episode.state !== "published" && episode.state !== "cancelled")
    .map((episode) => {
      const gate = deriveEpisodeApprovalGate(aggregate, episode.episodeId);
      const plan = aggregate.episodePlans
        .filter((entry) => entry.episodeId === episode.episodeId)
        .sort((left, right) => right.revision - left.revision)[0];
      const handoff = currentEpisodeHandoff(aggregate, episode);
      const openQuestions = handoff
        ? aggregate.clarifications.filter((thread) => thread.handoffId === handoff.id && thread.status === "open").length
        : null;
      const changeRequested = gate.lanes.some((lane) => lane.blocksPublication && !lane.approved && lane.changeRequested);
      const priority = gate.approved ? 2 : changeRequested ? 0 : 1;
      return { episode, gate, plan, openQuestions, changeRequested, priority };
    })
    .filter((entry) => entry.gate.policyId !== null)
    .sort((left, right) => left.priority - right.priority);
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
        description={bt("수정 요청과 승인 대기부터 보여요. 게시에 필요한 검수 조건과 인계 상태는 따로 확인할 수 있어요.", "Changes requested and pending approval come first. Check required reviews and handoff separately.")}
      >
        {queue.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {queue.map(({ episode, gate, plan, openQuestions, changeRequested }) => {
              const approvedCount = gate.lanes.filter((lane) => lane.approved).length;
              const roomHref = productionEpisodeRoomPath(aggregate.projectId, episode.episodeId);
              const comparisonHref = buildCompareReviewPath(aggregate.projectId, episode.episodeId);
              const handoffHref = episodeHandoffHref(aggregate.projectId, episode.episodeId);
              const canActOnReview = canReview ?? canEdit;
              const nextAction = gate.approved
                ? { href: handoffHref, label: bt("이 회차 인계 확인", "Check this episode’s handoff"), Icon: PackageCheck }
                : changeRequested || !canActOnReview
                  ? { href: roomHref, label: changeRequested ? bt("수정 요청 확인", "View requested changes") : bt("회차 검수 현황 보기", "View episode review status"), Icon: ArrowRight }
                  : { href: comparisonHref, label: bt("비교 검수 열기", "Open comparison review"), Icon: Columns2 };
              const episodeHeading = plan
                ? formatI18nTemplate(bt("{v0}화 · {v1}", "Ep. {v0} · {v1}"), { v0: plan.episodeNumber, v1: plan.title })
                : episode.episodeId;
              return (
                <li key={episode.episodeId}>
                  <article aria-label={episodeHeading} className="flex h-full min-w-0 flex-col rounded-2xl border border-line bg-panel p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <h3 className="min-w-0 break-words text-base font-bold text-fg">{episodeHeading}</h3>
                      <ProductionPill tone={gate.approved ? "success" : changeRequested ? "danger" : "warning"}>
                        <ClipboardCheck className="size-3.5" aria-hidden="true" />
                        {gate.approved ? bt("필수 검수 충족", "Required reviews met")
                          : changeRequested ? bt("수정 요청 있음", "Changes requested")
                            : bt("필수 승인 대기", "Required approvals pending")}
                      </ProductionPill>
                    </div>
                    <p className="mt-2 text-xs text-fg-2">{formatI18nTemplate(bt("검수 항목 {v0}/{v1} 승인", "{v0}/{v1} review lane(s) approved"), { v0: approvedCount, v1: gate.lanes.length })}</p>
                    <div className="mt-3">
                      <ReviewApprovalBoard
                        cuts={episodeReviewCuts(aggregate, episode.episodeId, gate, (order) =>
                          formatI18nTemplate(bt("{v0}컷", "Cut {v0}"), { v0: order }),
                        )}
                        stages={evaluateReviewStages(
                          "parallel",
                          gate.lanes.map((lane) => ({
                            id: lane.lane,
                            label: reviewLaneLabel(lane.lane, bt),
                            reviewerCount: lane.requiredApprovals,
                            quorum: lane.requiredApprovals,
                            approvals: lane.approvals,
                            changeRequests: lane.changeRequested ? 1 : 0,
                          })),
                        )}
                      />
                    </div>
                    <p className="my-3 flex items-center gap-1 text-xs text-fg-2">
                      <MessageSquareMore className="size-3.5 shrink-0" aria-hidden="true" />
                      {openQuestions === null ? bt("현재 인계 패키지 확인 안 됨", "Current handoff package not confirmed")
                        : openQuestions ? formatI18nTemplate(bt("현재 인계에 답변할 질문 {v0}개", "{v0} open questions on the current handoff"), { v0: String(openQuestions) })
                          : bt("현재 인계에 열린 질문 없음", "No open questions on the current handoff")}
                    </p>
                    <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-xs">
                      <Link to={nextAction.href} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent/10 px-3 font-bold text-accent outline-none hover:bg-accent/15 focus-visible:ring-2 focus-visible:ring-accent">
                        <nextAction.Icon className="size-4 shrink-0" aria-hidden="true" />
                        {nextAction.label}
                      </Link>
                      {nextAction.href !== roomHref ? (
                        <Link to={roomHref} className="inline-flex min-h-11 items-center font-semibold text-fg-2 outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent">
                          {bt("회차 룸 보기", "View episode room")}
                        </Link>
                      ) : null}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        ) : (
          <ProductionEmptyState
            title={bt("검수 기준이 있는 회차가 없어요", "No episodes with review rules")}
            description={canManage
              ? bt("스토리, 그림, 제작, 권리별 검수 항목과 필수 승인 수를 정하면 여기에 모여요.", "Set review lanes and required approvals to see episodes here.")
              : bt("검수 기준은 프로젝트 관리자가 정해요. 기준이 생기면 검수할 회차가 여기에 모여요.", "A project manager sets the review rules. Episodes to review appear here once rules exist.")}
            action={canManage ? (
              <a
                href="#production-review-policy"
                onClick={() => document.getElementById("production-review-policy")?.focus({ preventScroll: true })}
                className="inline-flex min-h-11 items-center rounded-lg bg-accent/10 px-3 text-xs font-bold text-accent outline-none hover:bg-accent/15 focus-visible:ring-2 focus-visible:ring-accent"
              >
                {bt("검수 기준 정하러 가기", "Set review rules")}
              </a>
            ) : (
              <Link
                to={productionSurfacePath(aggregate.projectId, "settings")}
                className="inline-flex min-h-11 items-center rounded-lg bg-accent/10 px-3 text-xs font-bold text-accent outline-none hover:bg-accent/15 focus-visible:ring-2 focus-visible:ring-accent"
              >
                {bt("팀 설정에서 참여자 확인", "See members in team settings")}
              </Link>
            )}
          />
        )}
      </ProductionSectionCard>

      <ProductionQualityToolLinks tools={["comment-triage", "cut-alt-text"]} />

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
          <span className="font-mono text-xs tabular-nums text-fg-3">{formatI18nTemplate(bt("{v0}개 회차", "{v0} episode(s)"), { v0: queue.length })}</span>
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
          <span className="font-mono text-xs tabular-nums text-fg-3">{formatI18nTemplate(bt("제출본 {v0}건", "{v0} submission(s)"), { v0: aggregate.submissions.length })}</span>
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
                            ? formatI18nTemplate(bt("{v0} · 구버전({v1}차) 승인", "{v0} · Older rev. {v1} approval"), { v0: String(reviewLaneLabel(decision.lane, bt)), v1: String((revCtx.revisionNumber ?? bt("이전", "prev"))) })
                            : formatI18nTemplate(bt("{v0} · 구버전({v1}차) {v2}", "{v0} · Older rev. {v1} {v2}"), { v0: String(reviewLaneLabel(decision.lane, bt)), v1: String((revCtx.revisionNumber ?? bt("이전", "prev"))), v2: String(reviewDecisionLabel(decision.value, bt)) })
                          : `${reviewLaneLabel(decision.lane, bt)} · ${reviewDecisionLabel(decision.value, bt)}`}
                      </ProductionPill>
                      {revCtx.isSuperseded ? (
                        <ProductionPill tone="warning">
                          {formatI18nTemplate(bt("최신 {v0}승인 아님", "Not latest{v0} approval"), { v0: String(revCtx.currentRevisionNumber ? formatI18nTemplate(bt("{v0}차 ", " rev. {v0}"), { v0: String(revCtx.currentRevisionNumber) }) : "") })}
                        </ProductionPill>
                      ) : revCtx.revisionNumber != null ? (
                        <ProductionPill tone="neutral">
                          {formatI18nTemplate(bt("현재 {v0}차", "Current rev. {v0}"), { v0: revCtx.revisionNumber })}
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
