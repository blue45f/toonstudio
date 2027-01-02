import { ArrowRight, CheckCircle2, MinusCircle, Send, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { formatProductionDay } from "./production-format";
import { hubLabelText } from "./production-hub-text";
import { deriveEpisodeQcChecklist, type EpisodeQcItem } from "./production-episode-qc";
import type { StageGateStageId } from "./stage-consensus-gate-model";
import {
  productionEpisodeRoomPath,
  productionSurfacePath,
  type ProductionSurfaceTarget,
} from "./production-project-surfaces";
import { buildStudioPublishHrefFromChecklist } from "./production-publish-qc-link";
import { PRODUCTION_SAMPLE_PROJECT_ID } from "./production-sample-journey";
import { ProductionPill, ProductionSectionCard } from "./production-ui";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

function targetPath(projectId: string, episodeId: string, target: ProductionSurfaceTarget): string {
  if (target.kind === "episode-room") return productionEpisodeRoomPath(projectId, episodeId);
  if (target.kind !== "surface") return target.path;
  const query = new URLSearchParams(target.query);
  if (target.surface === "production") query.set("boardEpisode", episodeId);
  if (target.surface === "review" || target.surface === "manuscripts") query.set("episode", episodeId);
  return productionSurfacePath(projectId, target.surface, query.toString());
}

function QcItemRow({
  aggregate,
  episodeId,
  item,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeId: string;
  readonly item: EpisodeQcItem;
}) {
  const bt = useBilingual("ProductionEpisodeQcChecklist");
  const Icon = item.status === "pass" ? CheckCircle2 : item.status === "blocked" ? XCircle : MinusCircle;
  const label = bt(item.label.ko, item.label.en);
  const surface = item.target?.kind === "surface" ? item.target.surface : null;
  const destination = surface === "production" ? bt("제작 보드", "Board")
    : surface === "manuscripts" ? bt("원고 보기", "Pages")
      : surface === "review" ? bt("검수하기", "Review")
        : surface === "schedule" ? bt("일정 보기", "Schedule")
          : surface === "rights" ? bt("권리 확인", "Rights") : bt("확인하기", "Check");
  const openClass = buttonClass({ variant: "outline", size: "sm", className: "min-h-11 shrink-0 gap-1" });
  return (
    <li className={cn("flex items-start gap-2.5 rounded-xl border p-3", item.status === "blocked" ? "border-bad/35 bg-bad/10" : "border-line bg-panel")}>
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", item.status === "pass" ? "text-good" : item.status === "blocked" ? "text-bad" : "text-fg-3")}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-5 text-fg">
          <span className="sr-only">{item.status === "pass" ? bt("통과", "Passed")
            : item.status === "blocked" ? bt("확인 필요", "Needs review") : bt("해당 없음", "Not applicable")} · </span>
          {label}
        </p>
        <p className="mt-1 text-xs leading-5 text-fg-2">{hubLabelText(bt, item.detail)}</p>
      </div>
      {item.status === "blocked" && item.target ? (
        item.id === "blockers" ? (
          <a href="#production-episode-questions" className={openClass}>
            {bt("질문 보기", "Questions")} <ArrowRight className="size-3.5" aria-hidden="true" />
          </a>
        ) : (
          <Link
            className={openClass}
            aria-label={`${destination} · ${label}`}
            to={targetPath(aggregate.projectId, episodeId, item.target)}
          >
            {destination}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        )
      ) : null}
    </li>
  );
}

/** 회차를 공개하기 전에 손볼 항목을 먼저 보여 주고, 확인이 끝난 내용은 따로 펼친다. */
export function ProductionEpisodeQcChecklist({
  aggregate,
  episodeId,
  stageGateSummary = null,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeId: string;
  /** 단계 합의 게이트 게시 차단 요약. null이면 아직 읽지 못했거나 읽기에 실패한 상태로, 통과로 치지 않는다. */
  readonly stageGateSummary?: { readonly publishBlockedBy: readonly StageGateStageId[] } | null;
}) {
  const bt = useBilingual("ProductionEpisodeQcChecklist");
  const [now] = useState(() => new Date());
  const checklist = useMemo(
    () => deriveEpisodeQcChecklist(aggregate, episodeId, now, {
      stageGate: stageGateSummary
        ? { publishBlockedBy: stageGateSummary.publishBlockedBy }
        : null,
    }),
    [aggregate, episodeId, now, stageGateSummary],
  );
  if (!checklist) return null;

  const releaseDay = formatProductionDay(checklist.releaseAt, "");
  const blocked = checklist.items.filter((item) => item.status === "blocked");
  const checked = checklist.items.filter((item) => item.status !== "blocked");
  const skipped = checklist.items.length - checklist.applicableCount;
  return (
    <ProductionSectionCard
      title={bt("공개 전 점검", "Before release")}
      description={checklist.published
        ? bt("이미 공개한 회차예요. 아래에서 점검 내역을 확인하세요.", "This episode has been released. Review its checks below.")
        : bt("남은 항목을 눌러 같은 회차에서 이어가세요.", "Open a remaining check to continue with this episode.")}
      action={(
        <span className="flex flex-wrap items-center gap-1.5">
          {releaseDay ? <ProductionPill>{checklist.published
            ? formatI18nTemplate(bt("공개 일정 {v0}", "Release date {v0}"), { v0: releaseDay })
            : formatI18nTemplate(bt("공개 예정 {v0}", "Planned release {v0}"), { v0: releaseDay })}</ProductionPill> : null}
          <ProductionPill tone={checklist.published || checklist.ready ? "success" : "danger"}>
            {checklist.published
              ? bt("게시 완료", "Published")
              : checklist.ready
                ? bt("게시 준비 완료", "Ready to publish")
                : formatI18nTemplate(bt("막힌 항목 {v0}개", "{v0} blocked"), { v0: checklist.blockedCount })}
          </ProductionPill>
        </span>
      )}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-fg-2">
        <span className="tabular-nums">
          {formatI18nTemplate(bt("점검 {v0}개 중 {v1}개 통과", "{v1} of {v0} check(s) passed"), { v0: checklist.applicableCount, v1: checklist.passedCount })}
        </span>
        {checklist.applicableCount > 0 && (
          <div className="flex min-w-[7rem] flex-1 gap-1" aria-hidden="true">
            {Array.from({ length: checklist.applicableCount }, (_, index) => (
              <span key={index} className={cn("h-1.5 min-w-0 flex-1 rounded-sm", index < checklist.passedCount ? "bg-accent" : "border border-line-strong")} />
            ))}
          </div>
        )}
      </div>
      {blocked.length > 0 && (
        <ul aria-label={bt("남은 점검", "Remaining checks")} className="mt-3 grid gap-2 lg:grid-cols-2">
          {blocked.map((item) => <QcItemRow key={item.id} aggregate={aggregate} episodeId={episodeId} item={item} />)}
        </ul>
      )}
      {checked.length > 0 && (
        <details key={episodeId} className="mt-2">
          <summary className="min-h-11 cursor-pointer py-3 text-sm text-fg-2">
            {formatI18nTemplate(bt("통과 {v0}개 · 해당 없음 {v1}개", "{v0} passed · {v1} not applicable"), { v0: checklist.passedCount, v1: String(skipped) })}
          </summary>
          <ul className="grid gap-2 lg:grid-cols-2">
            {checked.map((item) => <QcItemRow key={item.id} aggregate={aggregate} episodeId={episodeId} item={item} />)}
          </ul>
        </details>
      )}
      {checklist.ready && !checklist.published ? (
        <div className="mt-3 rounded-xl border border-good/30 bg-good/10 p-3">
          <p className="text-xs font-semibold leading-5 text-fg">
            {bt("제작·검수 기준은 모두 통과했어요.", "All production and review checks passed.")}
          </p>
          <p className="mt-1 text-xs leading-4 text-fg-2">
            {bt(
              "파일을 전달하려면 납품 파일을 준비하세요. 게시하거나 예약하려면 원고와 공개 범위를 다시 확인하세요.",
              "Prepare files for delivery, or check the artwork and audience before publishing or scheduling.",
            )}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Link
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
              to={productionSurfacePath(aggregate.projectId, "manuscripts", `manuscriptView=delivery&episode=${encodeURIComponent(episodeId)}`)}
            >
              <Send className="size-3.5" aria-hidden="true" />
              {bt("납품 파일 준비", "Prepare delivery files")}
            </Link>
            <Link
              className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
              to={buildStudioPublishHrefFromChecklist(
                aggregate.projectId,
                checklist,
                // 샘플 작업은 실제 작품을 열지 않고 신규 게시 체험으로 이어 간다.
                aggregate.projectId === PRODUCTION_SAMPLE_PROJECT_ID ? undefined : aggregate.workId,
              )}
            >
              {bt("회차 게시 설정", "Episode publishing settings")}
            </Link>
          </div>
        </div>
      ) : null}
    </ProductionSectionCard>
  );
}
