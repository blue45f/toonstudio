import { CheckCircle2, Copy } from "lucide-react";

import {
  deidentifyInternalDraftText,
  serializeEcosystemHandoffPrompt,
  type EcosystemSkillHandoffTarget,
  type ModeCEcosystemBundle,
  type SerializedSeriesCountOption,
} from "./fresh-ideas-quality-ecosystem";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const HANDOFF_SKILLS: readonly {
  readonly target: EcosystemSkillHandoffTarget;
  readonly labelKo: string;
}[] = [
  { target: "match-my-writing-style", labelKo: "내 문체 보정 프롬프트" },
  { target: "get-more-perspectives", labelKo: "5인 자문단 검증 프롬프트" },
  { target: "prep-for-meetings", labelKo: "30초 회의 브리프 프롬프트" },
  { target: "focus-my-energy", labelKo: "에너지 할 일 배정 프롬프트" },
];

export function StudioFreshIdeasModeCSeriesCard({
  disabled = false,
  modeC,
  seriesEpisodeCount,
  privacyMaskEnabled = false,
  onSelectSeriesEpisodeCount,
  onSelectSeriesEpisodeToModeB,
  onCopyEcosystemHandoff,
}: {
  readonly disabled?: boolean;
  readonly modeC: ModeCEcosystemBundle;
  readonly seriesEpisodeCount: SerializedSeriesCountOption;
  readonly privacyMaskEnabled?: boolean;
  readonly onSelectSeriesEpisodeCount: (count: SerializedSeriesCountOption) => void;
  readonly onSelectSeriesEpisodeToModeB?: (lensIndex: number) => void;
  readonly onCopyEcosystemHandoff: (
    target: EcosystemSkillHandoffTarget,
    serializedPrompt: string,
  ) => void;
}) {
  const applyMask = (text: string) =>
    privacyMaskEnabled ? deidentifyInternalDraftText(text) : text;

  const triggerCopy = (target: EcosystemSkillHandoffTarget) => {
    const prompt = serializeEcosystemHandoffPrompt(modeC, target, {
      deidentify: privacyMaskEnabled,
    });
    onCopyEcosystemHandoff(target, prompt);
  };

  return (
    <div className="rounded-lg border border-line bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-fg">
          연재 커리큘럼 · 스킬 체이닝 ({modeC.serializedSeries.length}부작)
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {([3, 5] as const).map((count) => {
            const active = seriesEpisodeCount === count;
            return (
              <button
                key={count}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={`fresh-ideas-series-count-${count}`}
                onClick={() => onSelectSeriesEpisodeCount(count)}
                className={`min-h-11 rounded-lg border px-2.5 py-1 font-mono text-[11px] tabular-nums ${
                  active
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                {count}부작
              </button>
            );
          })}
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-handoff-series-curriculum"
            onClick={() => triggerCopy("series-curriculum")}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Copy size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>연재안 복사</span>
          </button>
        </div>
      </div>

      <ul data-testid="fresh-ideas-series-episode-list" className="mt-2 space-y-1.5 text-fg-2">
        {modeC.serializedSeries.map((ep) => (
          <li key={ep.partNumber} className="flex items-center justify-between gap-2">
            <span className="min-w-0 flex-1 truncate text-xs">
              <strong className="font-medium text-fg">{applyMask(ep.episodeTitleKo)}</strong>
              <span className="ml-1.5 text-[11px] text-fg-3">— {applyMask(ep.cliffhangerBridgeKo)}</span>
            </span>
            {onSelectSeriesEpisodeToModeB && (
              <button
                type="button"
                disabled={disabled}
                data-testid={`fresh-ideas-promote-series-part-${ep.partNumber}`}
                onClick={() => onSelectSeriesEpisodeToModeB(ep.partNumber - 1)}
                className={`min-h-11 shrink-0 rounded-lg border border-line bg-panel px-2.5 py-1 font-mono text-[11px] text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                초안 전개
              </button>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-2.5 space-y-1 border-t border-line pt-2 font-mono text-[11px] text-fg-3">
        <p className="inline-flex items-center gap-1">
          <CheckCircle2 size={12} strokeWidth={1.5} className="shrink-0 text-good" aria-hidden />
          {modeC.voiceChainingHintKo}
        </p>
        <p>{modeC.stressTestAdvisorPromptKo}</p>
        <p>{modeC.meetingAgendaBriefKo}</p>
        <p>{modeC.energyTaggingSummaryKo}</p>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
        {HANDOFF_SKILLS.map((item) => (
          <button
            key={item.target}
            type="button"
            disabled={disabled}
            data-testid={`fresh-ideas-handoff-${item.target}`}
            onClick={() => triggerCopy(item.target)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Copy size={11} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>{item.labelKo}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
