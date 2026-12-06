import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Download,
  MessageSquareShare,
  PenTool,
  Scale,
  X,
} from "lucide-react";

import type { RelayedModeBChannelDraft } from "./fresh-ideas-channel-preflight-relay";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import { buildMeetingMessengerPreReadKo } from "./fresh-ideas-series-arc-and-sharpen";
import type { AdvisoryPanelReviewResult } from "./fresh-ideas-skill-chaining-engine";
import {
  buildMeetingPrepBrief,
  type MeetingSyncTypeId,
  type MeetingTimeHorizonId,
} from "./fresh-ideas-meeting-prep-engine";
import { downloadTextFileSafe } from "./storyboard-preview-helpers";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export function FreshIdeasMeetingPrepTabPanel({
  disabled = false,
  sourceTitle,
  lenses,
  selectedLensIndex,
  relayedAdvisory = null,
  relayedChannelDraft = null,
  preservedUrls = [],
  privacyMaskEnabled = false,
  copied,
  onChangeLensIndex,
  onClearAdvisoryRelay,
  onClearRelayedChannelDraft,
  onCopyBrief,
  onJumpToTab,
  onRelayToVoiceMemo,
  onSelectLensToModeB,
}: {
  readonly disabled?: boolean;
  readonly sourceTitle: string;
  readonly lenses: readonly FreshIdeaLensCardV2[];
  readonly selectedLensIndex: number;
  readonly relayedAdvisory?: AdvisoryPanelReviewResult | null;
  readonly relayedChannelDraft?: RelayedModeBChannelDraft | null;
  readonly preservedUrls?: readonly string[];
  readonly privacyMaskEnabled?: boolean;
  readonly copied: boolean;
  readonly onChangeLensIndex: (idx: number) => void;
  readonly onClearAdvisoryRelay?: () => void;
  readonly onClearRelayedChannelDraft?: () => void;
  readonly onCopyBrief: (text: string) => void;
  readonly onJumpToTab: (tab: "perspectives" | "voice" | "energy", urgentWalkIn?: boolean) => void;
  readonly onRelayToVoiceMemo?: (memo: { readonly headlineKo: string; readonly bodyKo: string }) => void;
  readonly onSelectLensToModeB?: (lensIndex: number) => void;
}) {
  const [syncType, setSyncType] = useState<MeetingSyncTypeId>("editorial-review");
  const [horizon, setHorizon] = useState<MeetingTimeHorizonId>("standard-30m");
  const [commitmentDraft, setCommitmentDraft] = useState("");
  const [committedNote, setCommittedNote] = useState("");

  const activeLens = lenses[selectedLensIndex] ?? lenses[0]!;
  const effectiveSourceTitle = relayedChannelDraft
    ? `${sourceTitle} (${relayedChannelDraft.channelLabelKo}: ${relayedChannelDraft.headlineKo})`
    : sourceTitle;

  const brief = useMemo(
    () =>
      buildMeetingPrepBrief({
        sourceTitle: effectiveSourceTitle,
        lens: activeLens,
        syncType,
        horizon,
        customCommitmentKo: committedNote,
        relayedAdvisory,
        preservedUrls,
        privacyMaskEnabled,
      }),
    [effectiveSourceTitle, activeLens, syncType, horizon, committedNote, relayedAdvisory, preservedUrls, privacyMaskEnabled],
  );

  const messengerPreReadKo = useMemo(
    () =>
      buildMeetingMessengerPreReadKo({
        brief,
        relayedChannelDraft,
        privacyMaskEnabled,
      }),
    [brief, relayedChannelDraft, privacyMaskEnabled],
  );

  const commitInput = () => {
    setCommittedNote(commitmentDraft.trim());
  };

  return (
    <div data-testid="fresh-ideas-meeting-panel" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-panel px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <CalendarClock size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <select
            aria-label="회의 브리프 기준 렌즈 선택"
            disabled={disabled}
            data-testid="fresh-ideas-meeting-lens-select"
            value={selectedLensIndex}
            onChange={(e) => onChangeLensIndex(Number(e.target.value))}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg"
          >
            {lenses.map((l, idx) => (
              <option key={l.id} value={idx}>
                안건 렌즈: {l.indexTag} {l.labelKo}
              </option>
            ))}
          </select>
          {(
            [
              ["editorial-review", "편집·검수 미팅"],
              ["episode-deadline", "주간 마감 싱크"],
              ["partner-ip-pitch", "파트너·IP 피칭"],
            ] as const
          ).map(([typeId, label]) => (
            <button
              key={typeId}
              type="button"
              disabled={disabled}
              data-testid={`fresh-ideas-meeting-type-${typeId}`}
              onClick={() => setSyncType(typeId)}
              className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs ${
                syncType === typeId
                  ? "border-accent bg-raised font-medium text-fg"
                  : "border-line bg-card text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={brief.walkInEscapeHatchActive}
            data-testid="fresh-ideas-meeting-walkin-toggle"
            onClick={() => setHorizon((prev) => (prev === "walk-in-15m" ? "standard-30m" : "walk-in-15m"))}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs ${
              brief.walkInEscapeHatchActive
                ? "border-warn bg-warn/10 font-medium text-warn"
                : "border-line bg-card text-fg-2 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <Clock size={12} strokeWidth={1.5} aria-hidden />
            <span>15분 직전 입실 긴급</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-copy-meeting-preread-btn"
            onClick={() => onCopyBrief(messengerPreReadKo)}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <MessageSquareShare size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
            <span>메신저 사전 공유문 복사</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-download-meeting-brief-md-btn"
            onClick={() => {
              downloadTextFileSafe(
                `meeting-brief-${activeLens.indexTag}-${syncType}.md`,
                brief.clipboardBriefKo,
                "text/markdown;charset=utf-8",
              );
              onCopyBrief(brief.clipboardBriefKo);
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Download size={12} strokeWidth={1.5} aria-hidden />
            <span>브리프 .md 저장</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-copy-meeting-brief-btn"
            onClick={() => onCopyBrief(brief.clipboardBriefKo)}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-raised px-2.5 py-1 text-xs font-medium text-fg ${MOTION_BTN}`}
          >
            {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
            <span>30초 브리프 복사</span>
          </button>
        </div>
      </div>

      {relayedChannelDraft && (
        <div
          data-testid="fresh-ideas-meeting-relayed-channel-badge"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/50 bg-card px-2.5 py-1.5 text-xs text-fg-2"
        >
          <span className="font-mono text-xs text-fg">
            채널 초안 안건 연동됨 · {relayedChannelDraft.channelLabelKo} ({relayedChannelDraft.lensIndexTag})
          </span>
          {onClearRelayedChannelDraft && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-meeting-clear-channel-relay-btn"
              onClick={onClearRelayedChannelDraft}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2 py-1 text-xs text-fg-3 hover:bg-raised ${MOTION_BTN}`}
            >
              <X size={11} strokeWidth={1.5} aria-hidden />
              <span>초안 연동 해제</span>
            </button>
          )}
        </div>
      )}

      {relayedAdvisory && (
        <div
          data-testid="fresh-ideas-meeting-relayed-advisory-badge"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/50 bg-card px-2.5 py-1.5 text-xs text-fg-2"
        >
          <span className="font-mono text-xs tabular-nums text-fg">
            5인 자문단 인계 반영 · {relayedAdvisory.voteSummaryKo} · 반전 임계치 {relayedAdvisory.decisionFlipThresholdKo}
          </span>
          {onClearAdvisoryRelay && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-meeting-clear-advisory-relay-btn"
              onClick={onClearAdvisoryRelay}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2 py-1 text-xs text-fg-3 hover:bg-raised ${MOTION_BTN}`}
            >
              <X size={11} strokeWidth={1.5} aria-hidden />
              <span>인계 해제</span>
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          disabled={disabled}
          aria-label="내가 약속한 항목 또는 미회신 코멘트 입력"
          data-testid="fresh-ideas-meeting-commitment-input"
          value={commitmentDraft}
          placeholder="지난 회의에서 내가 약속한 수치·샘플이나 미회신 코멘트가 있다면 한 줄로 적어주세요"
          onChange={(e) => setCommitmentDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") {
              e.preventDefault();
              commitInput();
            }
          }}
          className="min-h-11 min-w-[220px] flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
        />
        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-meeting-commitment-apply-btn"
          onClick={commitInput}
          className={`min-h-11 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
        >
          약속 항목 반영
        </button>
      </div>

      <div
        data-testid="fresh-ideas-meeting-glance-card"
        className="space-y-1 rounded-lg border border-accent/60 bg-panel p-2.5 text-xs"
      >
        <p className="font-mono text-xs text-fg-3">{brief.headerLineKo}</p>
        <p className="font-medium text-fg">Context &amp; Goal: {brief.glanceCard.contextAndGoalKo}</p>
        <p className="text-fg-2">Your Core Move: {brief.glanceCard.yourCoreMoveKo}</p>
        <p className="text-warn">Top Risk: {brief.glanceCard.topRiskKo}</p>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div data-testid="fresh-ideas-meeting-must-do" className="rounded border border-line bg-panel p-2.5 text-xs">
          <span className="font-mono text-xs font-medium text-accent">
            [01 Must Do] {brief.walkInEscapeHatchActive ? "· 입실 직전 구두 핵심 1건" : "· 내가 챙길 필수 준비"}
          </span>
          <ul className="mt-1 space-y-1 text-fg">
            {brief.mustDoItemsKo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div data-testid="fresh-ideas-meeting-must-know" className="rounded border border-line bg-panel p-2.5 text-xs">
          <span className="font-mono text-xs font-medium text-good">[02 Must Know] · 확정 전제·핵심 수치</span>
          <ul className="mt-1 space-y-1 text-fg-2">
            {brief.mustKnowItemsKo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div data-testid="fresh-ideas-meeting-watch-out" className="rounded border border-line bg-panel p-2.5 text-xs">
          <span className="font-mono text-xs font-medium text-warn">[03 Watch Out] · 검수·권리·일정 지뢰</span>
          <ul className="mt-1 space-y-1 text-fg-2">
            {brief.watchOutItemsKo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div data-testid="fresh-ideas-meeting-opening-move" className="rounded border border-line bg-panel p-2.5 text-xs">
          <span className="font-mono text-xs font-medium text-fg">[04 Opening Move] · 첫 30초 아젠다 잠금 멘트</span>
          <p className="mt-1 font-medium leading-5 text-fg">{brief.openingMoveKo}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-meeting-chain-perspectives-btn"
          onClick={() => onJumpToTab("perspectives")}
          className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
        >
          <Scale size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span>쟁점 5인 자문단 표결로 넘기기</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-meeting-chain-voice-btn"
          onClick={() => {
            onRelayToVoiceMemo?.({
              headlineKo: brief.preMeetingMemoHeadlineKo,
              bodyKo: brief.preMeetingMemoBodyKo,
            });
            onJumpToTab("voice");
          }}
          className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
        >
          <PenTool size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span>내 말투 사전 공유 메모로 다듬기</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-meeting-chain-energy-btn"
          onClick={() => onJumpToTab("energy", brief.walkInEscapeHatchActive)}
          className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
        >
          <Clock size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span>에너지 DO NOW 배정</span>
        </button>
        {onSelectLensToModeB && (
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-meeting-open-mode-b-btn"
            onClick={() => onSelectLensToModeB(selectedLensIndex)}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-card px-2.5 py-1 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
          >
            <span>사전 공유 채널 초안 열기</span>
            <ArrowUpRight size={12} strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
