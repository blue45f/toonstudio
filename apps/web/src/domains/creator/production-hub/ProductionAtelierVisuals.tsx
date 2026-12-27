import { Palette } from "lucide-react";
import { useState } from "react";

import {
  ATELIER_EDITORIAL_ASSETS,
  ATELIER_PROCESS_STAGES,
  ATELIER_WARM_STYLES,
  type AtelierProcessStageKey,
  type AtelierProcessStageSummary,
} from "./production-atelier-visuals";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/**
 * 아틀리에 공정 썸네일. 실측 width/height와 object-cover를 고정하고,
 * 이미지 로딩 실패 시 깨진 아이콘 대신 따뜻한 종이 톤 폴백을 보여 준다.
 */
export function AtelierStageThumb({
  src,
  alt,
  width,
  height,
  fallbackLabel,
  className,
  eager = false,
}: {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly fallbackLabel: string;
  readonly className?: string;
  readonly eager?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;

  return (
    <div
      className={cn("overflow-hidden rounded-xl", className)}
      style={ATELIER_WARM_STYLES.cardPaper}
    >
      {failed ? (
        <div
          role="img"
          aria-label={fallbackLabel}
          className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center text-xs font-semibold text-fg-2 [word-break:keep-all]"
        >
          <Palette className="size-5 text-accent" aria-hidden="true" />
          <span className="line-clamp-1">{fallbackLabel}</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailedSrc(src)}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}

/**
 * 콘티 · 선화 · 채색 · 마감 시각 공정 색띠.
 * 실제 작업 수를 넘기면 건수 비율대로 폭을 나누고, 작업이 없으면 가짜 숫자 없이 균등 안내 띠로 표시한다.
 */
export function AtelierProcessRibbon({
  stages,
  activeKey = null,
  showCounts = false,
  className,
}: {
  readonly stages?: readonly AtelierProcessStageSummary[];
  readonly activeKey?: AtelierProcessStageKey | null;
  readonly showCounts?: boolean;
  readonly className?: string;
}) {
  const bt = useBilingual("ProductionAtelierVisuals");
  const totalCount = stages ? stages.reduce((acc, item) => acc + item.count, 0) : 0;
  const countByKey: Readonly<Partial<Record<AtelierProcessStageKey, number>>> = Object.fromEntries(
    (stages ?? []).map((item) => [item.key, item.count]),
  );

  return (
    <div
      role="group"
      aria-label={bt("제작 공정 색띠", "Production stage ribbon")}
      data-production-process-ribbon=""
      className={cn("space-y-1.5", className)}
    >
      <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full" aria-hidden="true">
        {ATELIER_PROCESS_STAGES.map((stage) => {
          const count = countByKey[stage.key] ?? 0;
          const isActive = activeKey === stage.key;
          const flexGrow = totalCount > 0 ? (count > 0 ? count : 0.35) : 1;
          const opacity = activeKey ? (isActive ? 1 : 0.45) : (totalCount > 0 && count === 0 ? 0.32 : 0.92);
          return (
            <span
              key={stage.key}
              className="h-full rounded-full transition-opacity duration-150 motion-reduce:transition-none"
              style={{
                flexGrow,
                flexBasis: 0,
                backgroundColor: stage.pigmentVar,
                opacity,
              }}
            />
          );
        })}
      </div>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {ATELIER_PROCESS_STAGES.map((stage) => {
          const label = bt(stage.labelKo, stage.labelEn);
          const count = countByKey[stage.key];
          const isActive = activeKey === stage.key;
          return (
            <li
              key={stage.key}
              className={cn(
                "inline-flex items-center gap-1.5 [word-break:keep-all]",
                isActive ? "font-bold text-fg" : "font-medium text-fg-2",
              )}
              aria-label={
                showCounts && totalCount > 0 && typeof count === "number"
                  ? formatI18nTemplate(bt("{v0} {v1}건", "{v0} {v1}"), { v0: label, v1: count })
                  : label
              }
            >
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: stage.pigmentVar }}
                aria-hidden="true"
              />
              <span>{label}</span>
              {showCounts && totalCount > 0 && typeof count === "number" ? (
                <span className="tabular-nums text-fg-2">{count}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const TEAM_FLOW_ITEMS = Object.freeze([
  {
    key: "drawing",
    asset: ATELIER_EDITORIAL_ASSETS.teamDrawing,
    labelKo: "작화",
    labelEn: "Drawing",
    altKo: "따뜻한 원목 책상에서 펜 디스플레이로 선화를 그리는 창작자",
    altEn: "Creator drawing line art on a pen display at a warm wooden desk",
  },
  {
    key: "review",
    asset: ATELIER_EDITORIAL_ASSETS.teamReview,
    labelKo: "검토",
    labelEn: "Review",
    altKo: "두 창작자가 모니터의 콘티 장면을 함께 살펴보는 모습",
    altEn: "Two creators reviewing storyboard frames together on a monitor",
  },
  {
    key: "handoff",
    asset: ATELIER_EDITORIAL_ASSETS.teamHandoff,
    labelKo: "인계",
    labelEn: "Handoff",
    altKo: "정리한 원고 폴더를 다음 담당자에게 건네는 모습",
    altEn: "Handing off an organized manuscript folder to the next teammate",
  },
]);

/** 팀 협업 3컷 화실 흐름 썸네일(작화 · 검토 · 인계). */
export function AtelierTeamFlowStrip({ className }: { readonly className?: string }) {
  const bt = useBilingual("ProductionAtelierVisuals");
  return (
    <ul
      aria-label={bt("팀 협업 흐름", "Team studio flow")}
      data-production-team-flow=""
      className={cn("grid grid-cols-3 gap-2 sm:gap-3", className)}
    >
      {TEAM_FLOW_ITEMS.map((item) => {
        const label = bt(item.labelKo, item.labelEn);
        return (
          <li key={item.key} className="min-w-0 space-y-1.5">
            <AtelierStageThumb
              src={item.asset.src}
              alt={bt(item.altKo, item.altEn)}
              width={item.asset.width}
              height={item.asset.height}
              fallbackLabel={label}
              className="aspect-[16/9] w-full"
            />
            <span className="block truncate text-xs font-semibold text-fg-2 [word-break:keep-all]">
              {label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
