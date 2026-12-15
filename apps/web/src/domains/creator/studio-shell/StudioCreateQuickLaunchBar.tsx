import { ArrowRight } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioProjectFormat } from "../project/project-definition";
import { studioFormatPigmentDomain } from "../project/project-format-catalog";
import { StudioCreateStepActions } from "./StudioCreateStepFlow";
import type { StudioCreateStep } from "./useStudioCreateStepFlow";

const SAMPLE_TITLES = [
  ["1화 초안", "Episode 1 Draft"],
  ["비 오는 날의 만남", "Rainy Day Encounter"],
  ["일상 4컷 기록", "4-Panel Daily Note"],
] as const;

/** 제목 입력 아래에 1행으로 놓는 빠른 임시 제목 칩 (별도 접기 제거). */
export function StudioCreateSampleTitleRow({
  onSelectTitle,
}: {
  readonly onSelectTitle: (sample: string) => void;
}) {
  const bt = useBilingual("StudioModeProjectCreatePage");
  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-1.5"
      aria-label={bt("임시 제목 예시", "Working title examples")}
    >
      <span className="text-xs text-fg-3">{bt("임시 제목:", "Quick title:")}</span>
      {SAMPLE_TITLES.map(([koTitle, enTitle]) => {
        const sample = bt(koTitle, enTitle);
        return (
          <button
            key={koTitle}
            type="button"
            onClick={() => onSelectTitle(sample)}
            className="min-h-11 rounded-full border border-line bg-panel/70 px-3 py-1 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            {sample}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Step 1·2 하단 요약 및 진행 바.
 * 선택한 형식의 도메인 안료·크기·다음 화면을 한눈에 보여 주고,
 * Step 1에서도 최소 클릭으로 시작 확인(Step 3)으로 바로 건너뛸 수 있게 안내한다.
 */
export function StudioCreateQuickLaunchBar({
  step,
  formatId,
  targetTitle,
  width,
  height,
  nextStepLabel,
  ready = true,
  onStep,
  onJumpToReview,
}: {
  readonly step: 1 | 2;
  readonly formatId: StudioProjectFormat | null;
  readonly targetTitle: string;
  readonly width: number;
  readonly height: number;
  readonly nextStepLabel: string;
  readonly ready?: boolean;
  readonly onStep: (step: StudioCreateStep) => void;
  readonly onJumpToReview?: () => void;
}) {
  const bt = useBilingual("StudioModeProjectCreatePage");
  const pigment = studioFormatPigmentDomain(formatId);

  return (
    <div
      className="studio-create-quick-launch-bar"
      data-studio-create-quick-launch-bar={step}
      data-format-pigment={pigment}
    >
      <div className="studio-create-quick-launch-meta">
        <span className="studio-create-quick-launch-dot" aria-hidden="true" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-fg [word-break:keep-all]">
            {targetTitle}
            <span className="ml-2 text-xs font-medium tabular-nums text-fg-2">
              {width} × {height}px
            </span>
          </p>
          <p className="truncate text-xs text-fg-2 [word-break:keep-all]">{nextStepLabel}</p>
        </div>
      </div>
      <div className="studio-create-quick-launch-actions">
        {step === 1 && onJumpToReview && ready ? (
          <button
            type="button"
            data-studio-create-fast-review="true"
            onClick={onJumpToReview}
            className="studio-create-fast-review-btn"
          >
            <span>{bt("바로 시작 확인", "Skip to review")}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        ) : null}
        <StudioCreateStepActions step={step} onStep={onStep} ready={ready} />
      </div>
    </div>
  );
}
