import {
  CalendarDays,
  ClipboardCheck,
  Inbox,
  Kanban,
  LayoutList,
  MessageSquareMore,
  OctagonAlert,
  PanelTopOpen,
  ShieldCheck,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import {
  clarificationStatusLabel,
  episodeStateLabel,
  productionAssignmentName,
  reviewDecisionLabel,
  reviewDecisionTone,
  reviewLaneLabel,
  type ProductionLocalize,
} from "./production-labels";
import {
  deriveProductionDashboard,
  type ProductionDashboardFeedback,
} from "./production-project-dashboard-model";
import { productionEpisodeRoomPath, productionSurfacePath } from "./production-project-surfaces";
import { formatProductionDday, formatProductionRelative, productionDaysUntil } from "./production-format";
import { ProductionAvatar, ProductionPill } from "./production-ui";
import { ProductionFold } from "./ProductionFold";
import { ProductionRing } from "./ProductionRing";
import { ProductionMyReviewTriageSection } from "./ProductionMyReviewTriageSection";
import { ProductionTaskQueue } from "./ProductionTaskQueue";

import type { CreatorRoleLens } from "@/shared/lib/creator-role-contract";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const LENS_LABELS: Readonly<Record<CreatorRoleLens, { readonly ko: string; readonly en: string }>> = Object.freeze({
  story: { ko: "스토리 작가", en: "Story writer" },
  art: { ko: "그림 작가", en: "Artist" },
  producer: { ko: "PD·편집자", en: "Producer" },
});

function FeedbackRow({
  aggregate,
  entry,
  now,
  bt,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly entry: ProductionDashboardFeedback;
  readonly now: number;
  readonly bt: ProductionLocalize;
}) {
  const author = productionAssignmentName(aggregate, entry.authorAssignmentId);
  const href = entry.kind === "question" && entry.episodeId
    ? productionEpisodeRoomPath(aggregate.projectId, entry.episodeId)
    : productionSurfacePath(aggregate.projectId, "review");
  const urgent = entry.kind === "question" && entry.blocking && entry.status === "open";
  return (
    <li>
      <Link
        to={href}
        className={cn(
          "flex gap-3 rounded-xl border p-3 outline-none transition-colors hover:border-accent/40 focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
          urgent ? "border-bad/35 bg-bad/10" : "border-line bg-panel",
        )}
      >
        <ProductionAvatar name={author} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-fg">{author}</span>
            {entry.kind === "question" ? (
              <ProductionPill tone={urgent ? "danger" : entry.status === "open" ? "warning" : "success"}>
                {urgent ? <OctagonAlert className="size-3" aria-hidden="true" /> : null}
                {urgent ? bt("진행 막힘", "Blocking") : clarificationStatusLabel(entry.status, bt)}
              </ProductionPill>
            ) : (
              <ProductionPill tone={reviewDecisionTone(entry.value)}>
                {reviewLaneLabel(entry.lane, bt)} · {reviewDecisionLabel(entry.value, bt)}
              </ProductionPill>
            )}
            <span className="text-xs text-fg-3">{formatProductionRelative(entry.at, now, bt)}</span>
          </span>
          <span className="mt-1 line-clamp-2 block text-xs leading-5 text-fg-2">
            {entry.kind === "question" ? entry.text : entry.conditions[0] ?? bt("조건 없이 기록된 결정이에요.", "Recorded without conditions.")}
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * 개요의 목록. 마감 임박 회차를 한 줄씩 보이고, 내 할 일·검수·피드백·보조 패널은 단일 깊이 접기로 둔다.
 * 진행률과 다음 할 일 하나는 상단 "지금 할 일" 카드가 맡는다.
 */
export function ProductionProjectDashboard({
  aggregate,
  roleLens,
  viewerAssignmentIds,
  now: nowProp,
  section = "all",
  children,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly roleLens: CreatorRoleLens;
  readonly viewerAssignmentIds: readonly string[];
  readonly now?: Date;
  /** 개요 첫 화면(마감 임박 회차)과 하단 단일 깊이 접기를 나눠 배치할 때 사용한다. */
  readonly section?: "all" | "episodes" | "disclosures";
  /** 하단 접기 목록에 단일 깊이 형제로 이어 붙일 접기들. */
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("ProductionProjectDashboard");
  const nowTime = nowProp?.getTime();
  const now = useMemo(() => (nowTime === undefined ? new Date() : new Date(nowTime)), [nowTime]);
  // 부모가 매번 새 배열을 넘겨도 같은 참여자면 다시 계산하지 않는다.
  const viewerKey = viewerAssignmentIds.join("\u0000");
  const dashboard = useMemo(
    () => deriveProductionDashboard(aggregate, { now, roleLens, viewerAssignmentIds: viewerKey ? viewerKey.split("\u0000") : [] }),
    [aggregate, now, roleLens, viewerKey],
  );
  const lens = LENS_LABELS[roleLens];
  const showEpisodes = section === "all" || section === "episodes";
  const showDisclosures = section === "all" || section === "disclosures";
  return (
    <div data-production-dashboard={section === "all" ? "true" : section}>
      {showEpisodes ? (
        <section aria-labelledby="production-dashboard-episodes">
          <h3 id="production-dashboard-episodes" className="py-2 text-base font-bold text-fg [word-break:keep-all]">{bt("마감 임박 회차", "Upcoming episodes")}</h3>
          {dashboard.episodes.length ? (
            <ul>
              {dashboard.episodes.map((episode) => {
                const days = productionDaysUntil(episode.releaseAt, now.getTime());
                const late = days !== null && days < 0;
                return (
                  <li key={episode.episodeId}>
                    <Link to={productionEpisodeRoomPath(aggregate.projectId, episode.episodeId)} className="production-row">
                      <ProductionRing percent={episode.progressPercent}>{episode.episodeNumber ?? "EP"}</ProductionRing>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">
                          <span className="sr-only">{episode.episodeNumber ? formatI18nTemplate(bt("{v0}화 · ", "Ep. {v0} · "), { v0: episode.episodeNumber }) : null}</span>
                          {episode.title}
                        </span>
                        <span className="block truncate text-xs text-fg-3">
                          {episodeStateLabel(episode.state, bt)}
                          {episode.openTaskCount ? ` · ${formatI18nTemplate(bt("할 일 {v0}", "{v0} open"), { v0: episode.openTaskCount })}` : null}
                          {episode.overdueCount ? <span className="font-semibold text-bad"> · {formatI18nTemplate(bt("기한 지남 {v0}", "{v0} overdue"), { v0: episode.overdueCount })}</span> : null}
                        </span>
                      </span>
                      <span className={cn("text-sm font-bold tabular-nums", late ? "text-bad" : days !== null && days <= 3 ? "text-warn" : "text-fg-2")}>
                        {formatProductionDday(days, bt)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-fg-3">{bt("공개 전 회차가 없어요", "No upcoming episodes")}</p>
          )}
        </section>
      ) : null}

      {showDisclosures ? (
        <div className={cn(showEpisodes && "mt-6 border-t border-line")}>
          <ProductionFold icon={Inbox} label={bt("내 할 일", "My tasks")} count={dashboard.todoQueue.length} testId="production-dashboard-todos">
            <p className="mb-2 text-xs text-fg-3">
              {dashboard.todoScope === "role"
                ? formatI18nTemplate(bt("{v0} 관점", "{v0} view"), { v0: bt(lens.ko, lens.en) })
                : bt("내가 담당하거나 검수할 작업", "Assigned to me or waiting for my review")}
            </p>
            <ProductionTaskQueue aggregate={aggregate} todos={dashboard.todoQueue} now={now.getTime()} />
          </ProductionFold>
          <ProductionFold icon={ClipboardCheck} label={bt("내 검수", "My reviews")} testId="production-dashboard-reviews">
            <ProductionMyReviewTriageSection
              aggregates={[aggregate]}
              roleLens={roleLens}
              viewerAssignmentIds={viewerAssignmentIds.length > 0 ? viewerAssignmentIds : undefined}
            />
          </ProductionFold>
          <ProductionFold icon={MessageSquareMore} label={bt("최근 피드백", "Recent feedback")} count={dashboard.feedback.length} testId="production-dashboard-feedback">
            {dashboard.feedback.length ? (
              <ul className="space-y-2">
                {dashboard.feedback.map((entry) => (
                  <FeedbackRow key={`${entry.kind}:${entry.id}`} aggregate={aggregate} entry={entry} now={now.getTime()} bt={bt} />
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-xs text-fg-3">{bt("아직 질문이나 검수 결정이 없어요.", "No questions or review decisions yet.")}</p>
            )}
          </ProductionFold>
          {children}
          <ProductionFold icon={LayoutList} label={bt("더 보기", "More")} testId="production-dashboard-more">
            <nav aria-label={bt("보조 화면 바로가기", "More project screens")} className="grid gap-1 sm:grid-cols-2">
              <Link
                className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm font-semibold text-fg outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent [word-break:keep-all]"
                to={productionSurfacePath(aggregate.projectId, "episodes", "episodeView=all")}
              >
                <PanelTopOpen className="size-5 shrink-0 text-fg-2" aria-hidden="true" />
                {bt("전체 회차", "All episodes")}
              </Link>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm font-semibold text-fg outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent [word-break:keep-all]"
                to={productionSurfacePath(aggregate.projectId, "production")}
              >
                <Kanban className="size-5 shrink-0 text-fg-2" aria-hidden="true" />
                {bt("제작 보드", "Production board")}
              </Link>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm font-semibold text-fg outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent [word-break:keep-all]"
                to={productionSurfacePath(aggregate.projectId, "schedule")}
              >
                <CalendarDays className="size-5 shrink-0 text-fg-2" aria-hidden="true" />
                {bt("일정", "Schedule")}
              </Link>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm font-semibold text-fg outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent [word-break:keep-all]"
                to={productionSurfacePath(aggregate.projectId, "rights")}
              >
                <ShieldCheck className="size-5 shrink-0 text-fg-2" aria-hidden="true" />
                {bt("계약·정산", "Rights & billing")}
              </Link>
            </nav>
          </ProductionFold>
        </div>
      ) : null}
    </div>
  );
}
