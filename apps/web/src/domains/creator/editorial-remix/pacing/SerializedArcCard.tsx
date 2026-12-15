/**
 * Mode C Serialized Curriculum (3 · 4 · 5-Part), Full-Season Arc Bible (.md / UTF-8 CSV / Continuous Script),
 * Full-Season Motion Webtoon Staging / JSON Pack & @skill Handoff Card (REQ-091 ~ REQ-099).
 */

import { memo, useMemo, useState } from "react";
import { BookOpen, CheckCircle2, Clapperboard, Copy, Download, FileSpreadsheet, FileText, Film, Layers, Network, ShieldCheck } from "lucide-react";

import type { KoreanSpeechRegister } from "../contracts";
import type { FreshIdeaLensCardV2 } from "../lenses/orthogonal-lenses";
import {
  buildMotionSeasonFromArcBiblePack,
  stagePendingMotionSeasonArcSeed,
} from "./motion-season-arc-bridge";
import { stagePendingScenarioGraphFromSeasonArc } from "../storyboard/scenario-node-bridge";
import type {
  ChainedSkillHandoffPacket,
  ModeCEcosystemBundle,
  SeriesPartCountOption,
} from "../channel-drafts/distribution-quality";
import { buildSerializedArcBiblePack, type SerializedArcBiblePack } from "./season-arc-bible";
import type { StoryboardCutCountOption } from "../storyboard/cut-seed-packet";
import { stagePendingSeasonScenarioBundle } from "./season-arc-scenario-bridge";
import { downloadTextFileSafe } from "../storyboard/preview-layout";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioFreshIdeasSeriesCardProps {
  readonly disabled?: boolean;
  readonly modeC: ModeCEcosystemBundle;
  readonly lenses?: readonly FreshIdeaLensCardV2[];
  readonly sourceTitle?: string;
  readonly register?: KoreanSpeechRegister;
  readonly cutCountOption?: StoryboardCutCountOption;
  readonly privacyMaskEnabled?: boolean;
  readonly seriesPartCount: SeriesPartCountOption;
  readonly applyMask: (text: string) => string;
  readonly onChangeSeriesPartCount?: (count: SeriesPartCountOption) => void;
  readonly onSelectSeriesEpisodeToModeB?: (lensIndex: number) => void;
  readonly onPromoteSeriesEpisodeToStoryboard?: (lensIndex: number) => void;
  readonly onExportSeriesArcBible?: (arcPack: SerializedArcBiblePack) => void;
  readonly onCopySkillHandoff?: (packet: ChainedSkillHandoffPacket) => void;
  readonly onCopySnippet?: (text: string, labelKo: string) => void;
}

export const StudioFreshIdeasSeriesCard = memo(function StudioFreshIdeasSeriesCard({
  disabled = false,
  modeC,
  lenses,
  sourceTitle = "",
  register = "haeyo",
  cutCountOption = 3,
  privacyMaskEnabled = false,
  seriesPartCount,
  applyMask,
  onChangeSeriesPartCount,
  onSelectSeriesEpisodeToModeB,
  onPromoteSeriesEpisodeToStoryboard,
  onExportSeriesArcBible,
  onCopySkillHandoff,
  onCopySnippet,
}: StudioFreshIdeasSeriesCardProps) {
  const [stagedMotionNoticeKo, setStagedMotionNoticeKo] = useState<string | null>(null);

  const arcPack = useMemo(
    () =>
      lenses && lenses.length > 0
        ? buildSerializedArcBiblePack({
            modeC,
            lenses,
            sourceTitle: sourceTitle || modeC.googleDocExportPayload.titleKo,
            register,
            cutCountOption,
            maskConfidential: privacyMaskEnabled,
          })
        : null,
    [modeC, lenses, sourceTitle, register, cutCountOption, privacyMaskEnabled],
  );

  return (
    <div data-testid="studio-fresh-ideas-series-card" className="rounded-lg border border-line bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="fresh-ideas-series-heading" className="font-medium text-fg">
            연재 커리큘럼 · 스킬 체이닝 ({modeC.serializedSeries.length}부작)
          </span>
          {arcPack && (
            <span
              data-testid="fresh-ideas-series-arc-summary-badge"
              className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2"
            >
              {arcPack.summaryBadgeKo}
            </span>
          )}
        </div>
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
                className={`min-h-11 rounded-lg border px-2.5 py-1 font-mono text-xs tabular-nums ${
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

      {arcPack && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded border border-line bg-panel px-2.5 py-1.5">
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-copy-series-bible-btn"
            onClick={() =>
              onCopySnippet?.(
                arcPack.arcBibleMarkdownKo,
                `${arcPack.partCount}부작 연재 아크 바이블`,
              )
            }
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-card px-2.5 py-1 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
          >
            <BookOpen size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>연재 바이블 복사</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-download-series-bible-btn"
            onClick={() => {
              downloadTextFileSafe(
                `series-arc-bible-${arcPack.partCount}ep.md`,
                arcPack.arcBibleMarkdownKo,
                "text/markdown;charset=utf-8",
              );
              onCopySnippet?.(
                arcPack.arcBibleMarkdownKo,
                `${arcPack.partCount}부작 연재 아크 바이블 .md`,
              );
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Download size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>바이블 .md 저장</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-download-series-csv-btn"
            onClick={() => {
              downloadTextFileSafe(
                `series-schedule-${arcPack.partCount}ep.csv`,
                arcPack.arcScheduleCsvWithBom,
                "text/csv;charset=utf-8",
              );
              onCopySnippet?.(
                arcPack.arcScheduleCsvKo,
                `${arcPack.partCount}부작 연재 편성표 CSV`,
              );
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <FileSpreadsheet size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>편성표 CSV 저장</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-copy-series-script-btn"
            onClick={() =>
              onCopySnippet?.(
                arcPack.combinedScriptTextKo,
                `${arcPack.partCount}부작 통합 콘티 대본`,
              )
            }
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <FileText size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>전 회차 통합 대본 복사</span>
          </button>
          {onExportSeriesArcBible && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-export-series-arc-btn"
              onClick={() => onExportSeriesArcBible(arcPack)}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-raised px-2.5 py-1 text-xs font-medium text-fg ${MOTION_BTN}`}
            >
              <Layers size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
              <span>스토리·성장 작업대에 전 회차 반영</span>
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-stage-motion-season-arc-btn"
            onClick={() => {
              const staged = stagePendingMotionSeasonArcSeed(arcPack);
              setStagedMotionNoticeKo(
                `${staged.partCount}부작 모션 시즌(${staged.totalCuts}컷 · ${staged.totalDurationSeconds}초 · 평균 견인력 ${staged.averagePullScore}점)을 모션 웹툰 작업대에 예약했어요.`,
              );
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-card px-2.5 py-1 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
          >
            <Film size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>모션 시즌(전 회차) 예약</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-stage-scenario-season-arc-btn"
            onClick={() => {
              const staged = stagePendingScenarioGraphFromSeasonArc(arcPack);
              setStagedMotionNoticeKo(
                `${arcPack.partCount}부작 시즌 아크(${staged.sceneCount}개 씬 · ${staged.totalCutCount}컷 · 평균 견인력 ${staged.averagePullScore}점)를 5단계 시나리오 노드·ComfyUI 스튜디오에 예약했어요.`,
              );
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/60 bg-card px-2.5 py-1 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
          >
            <Network size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>시나리오 노드(전 회차) 예약</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-stage-season-bundle-btn"
            onClick={() => {
              const bundle = stagePendingSeasonScenarioBundle(arcPack);
              setStagedMotionNoticeKo(
                `${bundle.partCount}부작 회차별 분리 시나리오·고정 레시피 번들(${bundle.baselineProvenance.checkpointName} · 총 ${bundle.totalCutCount}컷)을 시나리오 스튜디오에 예약했어요.`,
              );
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-raised px-2.5 py-1 text-xs font-medium text-fg ${MOTION_BTN}`}
          >
            <ShieldCheck size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>다회차 시나리오+고정 레시피 번들 예약</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-download-motion-season-json-btn"
            onClick={() => {
              const built = buildMotionSeasonFromArcBiblePack(arcPack);
              downloadTextFileSafe(
                `motion-season-arc-${built.partCount}ep.json`,
                built.seasonArchiveJson,
                "application/json;charset=utf-8",
              );
              setStagedMotionNoticeKo(
                `${built.partCount}부작 모션 시즌 아카이브(.json)를 저장했어요.`,
              );
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Download size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>모션 시즌 .json 저장</span>
          </button>
        </div>
      )}

      {stagedMotionNoticeKo && (
        <p
          role="status"
          data-testid="fresh-ideas-motion-season-staged-notice"
          className="mt-1.5 text-xs font-semibold text-accent"
        >
          {stagedMotionNoticeKo}
        </p>
      )}

      <ul className="mt-2 space-y-1.5 text-fg-2">
        {modeC.serializedSeries.map((ep, idx) => {
          const arcEp = arcPack?.episodes[idx];
          return (
            <li
              key={ep.partNumber}
              className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-line/60 bg-panel/60 px-2.5 py-1.5"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-fg">{applyMask(ep.episodeTitleKo)}</p>
                <p className="truncate text-xs text-fg-3">
                  {arcEp ? arcEp.continuityBridgeKo : applyMask(ep.cliffhangerBridgeKo)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {arcEp && (
                  <span className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-3">
                    {arcEp.durationSeconds}s · {arcEp.cliffhangerPullScore}점
                  </span>
                )}
                {onSelectSeriesEpisodeToModeB && (
                  <button
                    type="button"
                    disabled={disabled}
                    data-testid={`fresh-ideas-promote-series-part-${ep.partNumber}`}
                    onClick={() => onSelectSeriesEpisodeToModeB(ep.lensIndex)}
                    className={`min-h-11 rounded-lg border border-line bg-card px-2.5 py-1 font-mono text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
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
                    className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/60 bg-card px-2.5 py-1 font-mono text-xs text-fg hover:bg-raised ${MOTION_BTN}`}
                  >
                    <Clapperboard size={11} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                    <span>콘티 시드</span>
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-2.5 space-y-1.5 border-t border-line pt-2.5">
        <span className="inline-flex items-center gap-1 font-mono text-xs text-fg-2">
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
              <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-fg">
                <Copy size={11} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>{pkt.badgeLabelKo}</span>
              </span>
              <span className="line-clamp-1 text-xs text-fg-3">{applyMask(pkt.summaryKo)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});
