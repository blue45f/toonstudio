/**
 * Mode C Serialized Curriculum (3 · 4 · 5-Part) & @skill Handoff Card (REQ-091 ~ REQ-099).
 */

import { CheckCircle2, Clapperboard, Copy } from "lucide-react";

import type {
  ChainedSkillHandoffPacket,
  ModeCEcosystemBundle,
  SeriesPartCountOption,
} from "./fresh-ideas-quality-ecosystem";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioFreshIdeasSeriesCardProps {
  readonly disabled?: boolean;
  readonly modeC: ModeCEcosystemBundle;
  readonly seriesPartCount: SeriesPartCountOption;
  readonly applyMask: (text: string) => string;
  readonly onChangeSeriesPartCount?: (count: SeriesPartCountOption) => void;
  readonly onSelectSeriesEpisodeToModeB?: (lensIndex: number) => void;
  readonly onPromoteSeriesEpisodeToStoryboard?: (lensIndex: number) => void;
  readonly onCopySkillHandoff?: (packet: ChainedSkillHandoffPacket) => void;
}

export function StudioFreshIdeasSeriesCard({
  disabled = false,
  modeC,
  seriesPartCount,
  applyMask,
  onChangeSeriesPartCount,
  onSelectSeriesEpisodeToModeB,
  onPromoteSeriesEpisodeToStoryboard,
  onCopySkillHandoff,
}: StudioFreshIdeasSeriesCardProps) {
  return (
    <div data-testid="studio-fresh-ideas-series-card" className="rounded-lg border border-line bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span data-testid="fresh-ideas-series-heading" className="font-medium text-fg">
          연재 커리큘럼 · 스킬 체이닝 ({modeC.serializedSeries.length}부작)
        </span>
        {onChangeSeriesPartCount && (
          <div className="flex items-center gap-1" role="group" aria-label="연재 편수 선택">
            {([3, 4, 5] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                disabled={disabled}
                aria-pressed={seriesPartCount === cnt}
                data-testid={`fresh-ideas-series-count-${cnt}`}
                onClick={() => onChangeSeriesPartCount(cnt)}
                className={`min-h-11 rounded-lg border px-2.5 py-1 font-mono text-[11px] tabular-nums ${
                  seriesPartCount === cnt
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                {cnt}부작
              </button>
            ))}
          </div>
        )}
      </div>

      <ul className="mt-2 space-y-1.5 text-fg-2">
        {modeC.serializedSeries.map((ep) => (
          <li key={ep.partNumber} className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-line/60 bg-panel/60 px-2.5 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-fg">{applyMask(ep.episodeTitleKo)}</p>
              <p className="truncate text-[11px] text-fg-3">{applyMask(ep.cliffhangerBridgeKo)}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {onSelectSeriesEpisodeToModeB && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-promote-series-part-${ep.partNumber}`}
                  onClick={() => onSelectSeriesEpisodeToModeB(ep.lensIndex)}
                  className={`min-h-11 rounded-lg border border-line bg-card px-2.5 py-1 font-mono text-[11px] text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  초안 전개
                </button>
              )}
              {onPromoteSeriesEpisodeToStoryboard && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-series-storyboard-part-${ep.partNumber}`}
                  onClick={() => onPromoteSeriesEpisodeToStoryboard(ep.lensIndex)}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/60 bg-card px-2.5 py-1 font-mono text-[11px] text-fg hover:bg-raised ${MOTION_BTN}`}
                >
                  <Clapperboard size={11} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  <span>콘티 시드</span>
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-2.5 space-y-1.5 border-t border-line pt-2.5">
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-fg-2">
          <CheckCircle2 size={12} strokeWidth={1.5} className="shrink-0 text-good" aria-hidden />
          <span>@skill 핸드오프 프롬프트 1클릭 복사 (REQ-091~094)</span>
        </span>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {modeC.skillHandoffPackets.map((pkt) => (
            <button
              key={pkt.skillId}
              type="button"
              disabled={disabled}
              data-testid={`fresh-ideas-handoff-${pkt.skillId}`}
              onClick={() => onCopySkillHandoff?.(pkt)}
              className={`flex min-h-11 flex-col items-start justify-center rounded-lg border border-line bg-panel px-2.5 py-1.5 text-left hover:border-accent hover:bg-raised ${MOTION_BTN}`}
            >
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-fg">
                <Copy size={11} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>{pkt.badgeLabelKo}</span>
              </span>
              <span className="line-clamp-1 text-[11px] text-fg-3">{applyMask(pkt.summaryKo)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
