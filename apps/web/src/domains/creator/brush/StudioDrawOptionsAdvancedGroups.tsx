/**
 * StudioDrawOptionsAdvancedGroups — 그리기 옵션 바의 역할별 접기 그룹과 스탬프 미세 조절 컴포넌트.
 */

import { ChevronRight } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { cn } from "@/shared/lib/utils";

export interface StudioDrawAdvancedDisclosureProps {
  readonly testId: string;
  readonly heading: string;
  readonly summaryBadge?: string;
  readonly children: ReactNode;
}

/** 세부 옵션 안의 역할별 접기 섹션(<details>) — 기본 접힘으로 초기 시선 부담을 줄인다. */
export function StudioDrawAdvancedDisclosure({
  testId,
  heading,
  summaryBadge,
  children,
}: StudioDrawAdvancedDisclosureProps): ReactElement {
  return (
    <details data-testid={testId} className="group rounded-xl border border-line/80 bg-card/85">
      <summary
        className={cn(
          "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs font-bold text-fg-2 select-none hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
          STUDIO_FOCUS_RING,
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5 [word-break:keep-all]">
          <ChevronRight
            size={14}
            aria-hidden
            className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
          />
          <span className="truncate">{heading}</span>
        </span>
        {summaryBadge ? (
          <span className="shrink-0 rounded-md border border-line/70 bg-canvas/80 px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-3">
            {summaryBadge}
          </span>
        ) : null}
      </summary>
      <div className="flex flex-wrap items-center gap-2 border-t border-line/60 px-3 py-2">
        {children}
      </div>
    </details>
  );
}

const STAMP_TUNING_FIELDS = [
  { key: "flow", label: "칠 농도", hint: "한 번 지날 때 쌓이는 색 진하기예요" },
  { key: "hardness", label: "테두리 선명도", hint: "낮을수록 가장자리가 부드럽게 퍼져요" },
  { key: "minSize", label: "최소 굵기", hint: "힘을 빼고 그을 때 가장 얇아지는 한계예요" },
] as const;

export interface StudioDrawStampTuningControlsProps {
  readonly stampTuning: { flow: number; hardness: number; minSize: number };
  readonly onChange: (tuning: { flow: number; hardness: number; minSize: number }) => void;
}

/** 스탬프 계열 브러시의 칠 농도·테두리 선명도·최소 굵기를 쉬운 한국어 라벨과 44px 행으로 제공한다. */
export function StudioDrawStampTuningControls({
  stampTuning,
  onChange,
}: StudioDrawStampTuningControlsProps): ReactElement {
  return (
    <div
      className="studio-opt-cluster flex shrink-0 flex-wrap items-center gap-2 px-2"
      role="group"
      aria-label="스탬프 브러시 세부 조절"
      data-studio-stamp-tuning="true"
    >
      {STAMP_TUNING_FIELDS.map((item) => (
        <label
          key={item.key}
          title={item.hint}
          className="flex min-h-11 items-center gap-1.5 text-xs font-semibold text-fg-3 [word-break:keep-all]"
        >
          <span className="shrink-0">{item.label}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(stampTuning[item.key] * 100)}
            aria-label={`브러시 ${item.label} 조절`}
            onChange={(event) =>
              onChange({
                ...stampTuning,
                [item.key]: Number(event.target.value) / 100,
              })
            }
            className="studio-range min-h-11 w-16 cursor-pointer accent-accent"
          />
          <span className="w-7 text-right tabular-nums text-fg-2">
            {Math.round(stampTuning[item.key] * 100)}
          </span>
        </label>
      ))}
    </div>
  );
}
