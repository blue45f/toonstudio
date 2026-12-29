import { ArrowRight, ChevronDown, RotateCcw } from "lucide-react";
import { useEffect, useId, useState, type MouseEvent } from "react";
import { useLocation } from "react-router-dom";

import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { WEBTOON_STAGES } from "@/shared/navigation/webtoon-stages";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { preloadRouteChunkForHref } from "@/shared/lib/route-chunk-preload";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  STUDIO_PRODUCTION_HANDOFF_STAGES,
  STUDIO_PRODUCTION_OPTIONAL_TOOLS,
  buildProductionStageHref,
  getNextProductionStage,
  getProductionStageSpec,
  inferProductionStageFromPath,
  readProductionHandoffContext,
  recordProductionStageJump,
  type StudioProductionSessionContext,
  type StudioProductionStageId,
} from "./studio-production-handoff";

import "./studio-stage-handoff.css";

export interface StudioStageHandoffBarProps {
  readonly currentStageId?: StudioProductionStageId;
  readonly projectId?: string | null;
  readonly projectTitle?: string | null;
  readonly ideaSummary?: string | null;
  readonly cutCount?: number | null;
  readonly compact?: boolean;
  readonly className?: string;
}

/** 현재 화면에 해당하는 단계와 다음 작업을 보이고, 영상 제작은 별도로 둔다. */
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
  const noteId = useId();
  const stageId = currentStageId ?? inferProductionStageFromPath(location.pathname);
  const [last, setLast] = useState(() => readProductionHandoffContext());
  const [hasPrimaryChrome, setHasPrimaryChrome] = useState(false);
  useEffect(() => {
    if (!compact || typeof document === "undefined") return undefined;
    const selector = '[data-studio-canvas-focus-bar="true"], [data-studio-cinematic-canvas-welcome="true"]';
    const check = () => {
      const found = Array.from(document.querySelectorAll<HTMLElement>(selector)).some(
        (element) => element.getClientRects().length > 0,
      );
      setHasPrimaryChrome(found);
    };
    check();
    if (typeof MutationObserver !== "function" || !document.body) return undefined;
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-studio-canvas-focus-bar", "data-studio-cinematic-canvas-welcome"],
    });
    return () => observer.disconnect();
  }, [compact]);
  const sameProject = (projectId ?? null) === (last?.projectId ?? null);
  const saved = last?.activeStageId === stageId && sameProject ? last : null;
  // 복귀 링크 외에는 화면에서 확인된 원고만 쓴다. 탭에 남아 있는 다른 사람의 제목을 보여 주지 않는다.
  const context: StudioProductionSessionContext = {
    activeStageId: stageId,
    previousStageId: saved?.previousStageId ?? null,
    returnHref: saved?.returnHref ?? null,
    projectId: projectId ?? null,
    projectTitle: projectTitle ?? null,
    ideaSummary: ideaSummary ?? null,
    cutCount: cutCount ?? null,
    updatedAtIso: saved?.updatedAtIso ?? "",
  };
  const previous = context.previousStageId && context.previousStageId !== stageId
    ? getProductionStageSpec(context.previousStageId)
    : null;
  const next = getNextProductionStage(stageId);
  const suppressCompactHeading = compact && hasPrimaryChrome;
  const navigateTo = (target: StudioProductionStageId) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.altKey || event.metaKey || event.shiftKey || event.ctrlKey) return;
    setLast(recordProductionStageJump({
      fromStageId: stageId,
      toStageId: target,
      returnHref: location.pathname + location.search + location.hash,
      projectId: context.projectId,
      projectTitle: context.projectTitle,
      ideaSummary: context.ideaSummary,
      cutCount: context.cutCount,
    }));
  };

  return (
    <nav
      aria-label={bt("웹툰 제작과 연재 관리", "Create and manage a webtoon")}
      data-studio-stage-handoff-bar="true"
      data-handoff-active-stage={stageId}
      data-handoff-compact-quiet={suppressCompactHeading ? "true" : undefined}
      className={cn("webtoon-route min-w-0 [word-break:keep-all]", className)}
    >
      {!suppressCompactHeading ? (
        <div className="webtoon-route__heading">
          <div className="min-w-0">
            <h2>{bt("제작 순서", "Production steps")}</h2>
            {projectTitle ? (
              <p className="tabular-nums">{projectTitle}{cutCount ? bt(` · ${cutCount}컷`, ` · ${cutCount} panels`) : ""}</p>
            ) : null}
          </div>
          <div className="webtoon-route__moves">
            {previous && context.returnHref ? (
              <Link href={context.returnHref} data-handoff-return-link="true"
                onClick={navigateTo(previous.id)} className="min-h-11">
                <RotateCcw size={15} aria-hidden="true" />
                {bt(`${previous.shortKo} 돌아가기`, `Back to ${previous.shortEn}`)}
              </Link>
            ) : null}
            {next ? (
              <Link href={buildProductionStageHref(next.id, context)} data-handoff-next-link="true"
                onClick={navigateTo(next.id)} className="min-h-11">
                {bt(`다음은 ${next.shortKo}`, `Next · ${next.shortEn}`)}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <ol aria-label={bt("제작 순서", "Production steps")} className="webtoon-route__stages">
        {STUDIO_PRODUCTION_HANDOFF_STAGES.map((stage) => {
          if (!stage.stageKey || !stage.stepNumber) return null;
          const useBlank = stage.id === "main-studio" && !context.projectId && stageId === "plan-conti";
          const href = buildProductionStageHref(stage.id, context, { useSecondary: useBlank });
          const title = bt(stage.titleKo, stage.titleEn);
          const action = useBlank
            ? bt("새 원고 설정", "Set up a page")
            : stage.id === "team-review" && href.startsWith("/studio/p/")
                ? bt("이 작품 검수하기", "Review this work")
                : bt(stage.primaryLabelKo, stage.primaryLabelEn);
          return (
            <li key={stage.id} data-handoff-stage={stage.id} data-handoff-step={stage.stepNumber}>
              <Link
                href={href}
                aria-label={`${title} · ${action}`}
                aria-current={stage.id === stageId ? "step" : undefined}
                aria-describedby={stage.id === "publish-release" && !suppressCompactHeading ? noteId : undefined}
                data-handoff-stage-link={stage.id}
                className="webtoon-route__step min-h-11"
                onMouseEnter={() => preloadRouteChunkForHref(href)}
                onClick={navigateTo(stage.id)}
              >
                <span className="webtoon-route__panel" aria-hidden="true">
                  <WorkflowIllustration kind={WEBTOON_STAGES[stage.stageKey].art} decorative />
                  <span className="webtoon-route__number tabular-nums">{String(stage.stepNumber).padStart(2, "0")}</span>
                </span>
                <span className="webtoon-route__words">
                  <strong>{title}</strong>
                  <span>{action}</span>
                </span>
                <svg className="webtoon-route__arrow" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M2 8h12m-5-5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </li>
          );
        })}
      </ol>
      {!suppressCompactHeading ? (
        <p className="webtoon-route__note" id={noteId}>
          {bt("파일 준비만으로 외부에 게시되지 않아요. 업로드·예약은 해당 채널에서 해요.",
            "Preparing files does not publish them externally. Upload and schedule in the destination channel.")}
        </p>
      ) : null}

      <details className="webtoon-route__more" data-testid={compact ? undefined : "create-production-stages-disclosure"}>
        <summary className="min-h-11">
          {bt("다른 도구", "More tools")}
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div className="webtoon-route__alternatives">
          {STUDIO_PRODUCTION_HANDOFF_STAGES.map((stage) => {
            if (!stage.secondaryHref || !stage.secondaryLabelKo || !stage.secondaryLabelEn) return null;
            const library = stage.id === "main-studio" && !context.projectId && stageId === "plan-conti";
            return (
              <Link key={stage.id} data-handoff-stage-secondary={stage.id}
                href={buildProductionStageHref(stage.id, context, { useSecondary: !library })}
                className="min-h-11" onClick={navigateTo(stage.id)}>
                {library ? bt("내 작업", "My work") : bt(stage.secondaryLabelKo, stage.secondaryLabelEn)}
              </Link>
            );
          })}
          <Link href="/studio/bg3d" data-handoff-stage-secondary="bg3d" onClick={navigateTo("easy-stage-3d")} className="min-h-11">
            {bt("3D 배경", "3D backgrounds")}
          </Link>
          <Link href="/create#ai-composer" className="min-h-11">{bt("한 줄 콘티", "One-line storyboard")}</Link>
          <Link href="/studio/ai-lab" className="min-h-11">{bt("AI 창작 도우미", "AI creative helper")}</Link>
        </div>
        <div className="webtoon-route__optional">
          <span>{bt("영상으로 만들 때", "For video")}</span>
          {STUDIO_PRODUCTION_OPTIONAL_TOOLS.map((tool) => (
            <Link key={tool.id} href={buildProductionStageHref(tool.id, context)}
              data-handoff-optional={tool.id} aria-current={stageId === tool.id ? "page" : undefined}
              className="min-h-11" onClick={navigateTo(tool.id)}>
              {bt(tool.titleKo, tool.titleEn)}<ArrowRight size={15} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </details>
    </nav>
  );
}
