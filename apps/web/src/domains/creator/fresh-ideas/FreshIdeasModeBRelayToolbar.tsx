/**
 * FreshIdeasModeBRelayToolbar.tsx
 *
 * Mode B 채널·스펙 초안 하단에 장착되는:
 * 1) 실시간 용어·조사 일관성 진단 및 팀 고유명사 사전(`오표기->표준어`) 정규화 복사 바,
 * 2) `podcast-sheet` 전용 방송 큐시트(.md) 복사 및 SubRip(.srt) 타임코드 자막 저장 버튼,
 * 3) Mode B -> 모션 웹툰(`MotionEpisode`) 1클릭 예약 및 `.json` 회차 저장 버튼,
 * 4) Mode B -> Mode C 스킬 체이닝 실행실(`내 말투 보이스 카드` / `5인 자문단` / `30초 회의 브리프`) 및
 *    `3/4컷 콘티 패킷` 1클릭 폐루프 인계 바.
 */

import { type KeyboardEvent } from "react";
import {
  ArrowUpRight,
  Captions,
  CheckCheck,
  Clapperboard,
  Download,
  FileAudio,
  Film,
  PenTool,
  Scale,
  Users,
} from "lucide-react";

import type { TargetChannelId } from "./fresh-ideas-contracts";
import type {
  ChannelContinuityPreflightResult,
  PodcastCueSheetPack,
} from "./fresh-ideas-channel-preflight-relay";
import type { ChainingTabId } from "./fresh-ideas-meeting-prep-engine";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export interface FreshIdeasModeBRelayToolbarProps {
  readonly disabled?: boolean;
  readonly selectedChannelId: TargetChannelId;
  readonly continuityPreflight: ChannelContinuityPreflightResult;
  readonly customGlossarySpec: string;
  readonly podcastPack: PodcastCueSheetPack | null;
  readonly onChangeCustomGlossarySpec: (spec: string) => void;
  readonly onCopyNormalizedDraft: () => void;
  readonly onCopyPodcastCueSheet?: () => void;
  readonly onDownloadPodcastSrt?: () => void;
  readonly onStageMotionEpisodeFromModeB?: () => void;
  readonly onDownloadMotionEpisodeJsonFromModeB?: () => void;
  readonly onRelayToSkillChain?: (targetTab: ChainingTabId) => void;
  readonly onGenerateStoryboardFromModeB?: () => void;
}

export function FreshIdeasModeBRelayToolbar({
  disabled = false,
  selectedChannelId,
  continuityPreflight,
  customGlossarySpec,
  podcastPack,
  onChangeCustomGlossarySpec,
  onCopyNormalizedDraft,
  onCopyPodcastCueSheet,
  onDownloadPodcastSrt,
  onStageMotionEpisodeFromModeB,
  onDownloadMotionEpisodeJsonFromModeB,
  onRelayToSkillChain,
  onGenerateStoryboardFromModeB,
}: FreshIdeasModeBRelayToolbarProps) {
  const handleGlossaryKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      onCopyNormalizedDraft();
    }
  };

  const hasNextActions = Boolean(
    onRelayToSkillChain ||
      onGenerateStoryboardFromModeB ||
      onStageMotionEpisodeFromModeB ||
      onDownloadMotionEpisodeJsonFromModeB,
  );

  return (
    <div
      data-testid="fresh-ideas-mode-b-relay-toolbar"
      className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums">
          <span
            data-testid="fresh-ideas-mode-b-continuity-badge"
            className={`rounded border px-2 py-1 ${
              continuityPreflight.report.cleanPassed
                ? "border-line bg-panel text-fg-2"
                : "border-warn/40 bg-warn/10 text-warn"
            }`}
          >
            {continuityPreflight.report.summaryBadgeKo}
          </span>
          <span className="text-fg-3">
            규칙 {continuityPreflight.activeRulesCount}종 활성
            {continuityPreflight.customRulesCount > 0
              ? ` (팀 사전 ${continuityPreflight.customRulesCount}종)`
              : ""}
          </span>
          {selectedChannelId === "podcast-sheet" && podcastPack && (
            <span
              data-testid="fresh-ideas-mode-b-podcast-breath-badge"
              className="rounded border border-line bg-panel px-2 py-1 text-fg-2"
            >
              {podcastPack.voiceRehearsal.summaryBadgeKo}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            disabled={disabled}
            aria-label="팀 고유명사 정규화 규칙 입력"
            data-testid="fresh-ideas-mode-b-glossary-input"
            value={customGlossarySpec}
            placeholder="고유명사 규칙 (예: 황태자비->황녀, 판넬->패널)"
            onChange={(e) => onChangeCustomGlossarySpec(e.target.value)}
            onKeyDown={handleGlossaryKeyDown}
            className="min-h-11 min-w-[220px] rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
          />
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-copy-normalized-mode-b-btn"
            onClick={onCopyNormalizedDraft}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2 hover:border-accent hover:bg-raised hover:text-fg ${MOTION_BTN}`}
          >
            <CheckCheck size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>용어·조사 교정본 복사</span>
          </button>

          {selectedChannelId === "podcast-sheet" && podcastPack && (
            <>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-copy-podcast-cuesheet-btn"
                onClick={onCopyPodcastCueSheet}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-panel px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
              >
                <FileAudio size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>팟캐스트 큐시트 복사</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-download-podcast-srt-btn"
                onClick={onDownloadPodcastSrt}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Captions size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <Download size={11} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span>팟캐스트 .srt 저장</span>
              </button>
            </>
          )}
        </div>
      </div>

      {hasNextActions && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
          <span className="font-mono text-xs text-fg-3">
            다음 작업 이어가기 (현재 선택한 대표 제목·어조·비식별 설정 유지)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {onStageMotionEpisodeFromModeB && (
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-mode-b-stage-motion-btn"
                onClick={onStageMotionEpisodeFromModeB}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-2.5 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
              >
                <Film size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>모션 웹툰 컷·오디오 예약</span>
              </button>
            )}
            {onDownloadMotionEpisodeJsonFromModeB && (
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-mode-b-download-motion-json-btn"
                onClick={onDownloadMotionEpisodeJsonFromModeB}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Download size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>모션 회차 .json 저장</span>
              </button>
            )}
            {onRelayToSkillChain && (
              <>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-relay-mode-b-to-voice-btn"
                  onClick={() => onRelayToSkillChain("voice")}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-2.5 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
                >
                  <PenTool size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  <span>내 말투 보이스 카드로 다듬기</span>
                  <ArrowUpRight size={11} strokeWidth={1.5} aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-relay-mode-b-to-perspectives-btn"
                  onClick={() => onRelayToSkillChain("perspectives")}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  <Scale size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  <span>5인 자문단 검증</span>
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-relay-mode-b-to-meeting-btn"
                  onClick={() => onRelayToSkillChain("meeting")}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  <Users size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  <span>30초 회의 브리프</span>
                </button>
              </>
            )}
            {onGenerateStoryboardFromModeB && (
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-relay-mode-b-to-storyboard-btn"
                onClick={onGenerateStoryboardFromModeB}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Clapperboard size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>이 초안으로 콘티 패킷 생성</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
