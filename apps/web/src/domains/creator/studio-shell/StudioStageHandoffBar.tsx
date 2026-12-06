import { ArrowRight, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { preloadRouteChunkForHref } from "@/shared/lib/route-chunk-preload";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  STUDIO_PRODUCTION_HANDOFF_STAGES,
  buildProductionStageHref,
  getNextProductionStage,
  getProductionStageSpec,
  inferProductionStageFromPath,
  readProductionHandoffContext,
  recordProductionStageJump,
  type StudioProductionSessionContext,
  type StudioProductionStageId,
} from "./studio-production-handoff";

export interface StudioStageHandoffBarProps {
  readonly currentStageId?: StudioProductionStageId;
  readonly projectId?: string | null;
  readonly projectTitle?: string | null;
  readonly ideaSummary?: string | null;
  readonly cutCount?: number | null;
  readonly compact?: boolean;
  readonly className?: string;
}

/**
 * 1. 기획·콘티 → 2. 쉬운 컷·3D 무대 → 3. 본편 작화 → 4. 모션·더빙 → 5. 홍보·카드뉴스 → 6. 연재 발행
 * 전 공정 6단계 원클릭 이동 및 이전 단계 복귀 바.
 */
export function StudioStageHandoffBar({
  currentStageId,
  projectId,
  projectTitle,
  ideaSummary,
  cutCount,
  compact = false,
  className,
}: StudioStageHandoffBarProps) {
  const bt = useBilingual("StudioStageHandoffBar");
  const location = useLocation();
  const resolvedStageId =
    currentStageId ?? inferProductionStageFromPath(location.pathname, location.search);

  const [sessionContext, setSessionContext] = useState<StudioProductionSessionContext | null>(() =>
    readProductionHandoffContext(),
  );

  const mergedContext = useMemo<StudioProductionSessionContext>(
    () => ({
      activeStageId: resolvedStageId,
      previousStageId: sessionContext?.previousStageId ?? null,
      returnHref: sessionContext?.returnHref ?? null,
      projectId: projectId ?? sessionContext?.projectId ?? null,
      projectTitle: projectTitle ?? sessionContext?.projectTitle ?? null,
      ideaSummary: ideaSummary ?? sessionContext?.ideaSummary ?? null,
      cutCount: cutCount ?? sessionContext?.cutCount ?? null,
      updatedAtIso: sessionContext?.updatedAtIso ?? "",
    }),
    [cutCount, ideaSummary, projectId, projectTitle, resolvedStageId, sessionContext],
  );

  const nextStage = getNextProductionStage(resolvedStageId);
  const previousStage =
    mergedContext.previousStageId && mergedContext.previousStageId !== resolvedStageId
      ? getProductionStageSpec(mergedContext.previousStageId)
      : null;
  const currentHref = `${location.pathname}${location.search}${location.hash}`;

  const handleStageNavigate = (targetStageId: StudioProductionStageId) => {
    const next = recordProductionStageJump({
      fromStageId: resolvedStageId,
      toStageId: targetStageId,
      returnHref: currentHref,
      projectId: mergedContext.projectId,
      projectTitle: mergedContext.projectTitle,
      ideaSummary: mergedContext.ideaSummary,
      cutCount: mergedContext.cutCount,
    });
    setSessionContext(next);
  };

  return (
    <nav
      aria-label={bt("전 공정 6단계 원클릭 동선", "6-stage production flow")}
      data-studio-stage-handoff-bar="true"
      data-handoff-active-stage={resolvedStageId}
      className={cn(
        "atelier-surface-card ink-frame min-w-0 rounded-xl border border-line bg-panel/70 p-3 sm:p-4",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-fg [word-break:keep-all]">
            {bt("전 공정 6단계 원클릭 이동", "6-Stage One-Click Workflow")}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {mergedContext.projectTitle || mergedContext.ideaSummary
              ? bt(
                  `현재 작업 맥락 유지: ${mergedContext.projectTitle ?? mergedContext.ideaSummary}${mergedContext.cutCount ? ` · ${mergedContext.cutCount}컷` : ""}`,
                  `Session context: ${mergedContext.projectTitle ?? mergedContext.ideaSummary}${mergedContext.cutCount ? ` · ${mergedContext.cutCount} cuts` : ""}`,
                )
              : bt(
                  "기획·콘티부터 3D·작화·모션·홍보·발행까지 작업 맥락을 이어서 이동해요.",
                  "Move between planning, 3D staging, drawing, motion, promo, and publishing.",
                )}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {previousStage && mergedContext.returnHref ? (
            <Link
              href={mergedContext.returnHref}
              data-handoff-return-link="true"
              onMouseEnter={() => preloadRouteChunkForHref(mergedContext.returnHref ?? previousStage.primaryHref)}
              onClick={() => handleStageNavigate(previousStage.id)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-[background-color,border-color,color] duration-150 hover:border-line-strong hover:bg-raised motion-reduce:transition-none [word-break:keep-all]"
            >
              <RotateCcw size={13} strokeWidth={1.7} aria-hidden="true" />
              <span>
                {bt(
                  `${previousStage.shortKo} 복귀`,
                  `Back to ${previousStage.shortEn}`,
                )}
              </span>
            </Link>
          ) : null}

          {nextStage ? (
            <Link
              href={buildProductionStageHref(nextStage.id, mergedContext)}
              data-handoff-next-link="true"
              onMouseEnter={() => preloadRouteChunkForHref(nextStage.primaryHref)}
              onClick={() => handleStageNavigate(nextStage.id)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-semibold text-fg transition-[background-color,border-color,color] duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all]"
            >
              <span>
                {bt(
                  `다음: ${nextStage.shortKo}`,
                  `Next: ${nextStage.shortEn}`,
                )}
              </span>
              <ArrowRight size={13} strokeWidth={1.8} aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>

      <ol
        aria-label={bt("6단계 제작 공정 목록", "Six production stages")}
        className={cn(
          "mt-3 grid min-w-0 gap-2",
          compact
            ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
            : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6",
        )}
      >
        {STUDIO_PRODUCTION_HANDOFF_STAGES.map((stage) => {
          const active = stage.id === resolvedStageId;
          const primaryHref = buildProductionStageHref(stage.id, mergedContext);
          const secondaryHref = stage.secondaryHref
            ? buildProductionStageHref(stage.id, mergedContext, { useSecondary: true })
            : null;
          return (
            <li
              key={stage.id}
              data-handoff-stage={stage.id}
              data-handoff-step={stage.stepNumber}
              data-spectrum-domain={stage.tone}
              className={cn(
                "flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border p-2.5 transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none",
                active
                  ? "border-accent bg-accent-soft/35"
                  : "border-line bg-card/90 hover:border-line-strong",
              )}
            >
              <Link
                href={primaryHref}
                aria-current={active ? "step" : undefined}
                data-handoff-stage-link={stage.id}
                onMouseEnter={() => preloadRouteChunkForHref(stage.primaryHref)}
                onClick={() => handleStageNavigate(stage.id)}
                className="flex min-h-11 min-w-0 flex-col justify-center rounded-lg px-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 [word-break:keep-all]"
              >
                <span className="flex items-center justify-between gap-1 text-xs font-semibold text-fg tabular-nums">
                  <span>{bt(stage.titleKo, stage.titleEn)}</span>
                  <ArrowRight size={12} strokeWidth={1.7} aria-hidden="true" className="shrink-0 text-fg-3" />
                </span>
                {!compact ? (
                  <span className="mt-0.5 block text-xs leading-4 text-fg-2 [word-break:keep-all]">
                    {bt(stage.summaryKo, stage.summaryEn)}
                  </span>
                ) : null}
              </Link>

              {secondaryHref && stage.secondaryLabelKo && stage.secondaryLabelEn ? (
                <Link
                  href={secondaryHref}
                  data-handoff-stage-secondary={stage.id}
                  onMouseEnter={() => preloadRouteChunkForHref(stage.secondaryHref ?? secondaryHref)}
                  onClick={() => handleStageNavigate(stage.id)}
                  className="inline-flex min-h-11 w-full items-center justify-between gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 transition-[background-color,border-color,color] duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transition-none [word-break:keep-all]"
                >
                  <span>{bt(stage.secondaryLabelKo, stage.secondaryLabelEn)}</span>
                  <ArrowRight size={12} strokeWidth={1.7} aria-hidden="true" className="shrink-0" />
                </Link>
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
