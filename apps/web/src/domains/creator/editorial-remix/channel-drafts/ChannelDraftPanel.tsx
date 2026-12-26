import { memo, useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Captions, Copy, Download, Play, Plus, Shield, Square, X } from "lucide-react";

import {
  SPEECH_REGISTER_OPTIONS,
  type KoreanSpeechRegister,
  type TargetChannelId,
} from "../contracts";
import {
  evaluateChannelDraftReadiness,
  SUPPORTED_CHANNEL_OPTIONS,
  type ExpandedChannelDraftV2,
} from "./korean-localization";
import {
  buildShortsSrtSubtitles,
  extractStandaloneChannelCards,
  HEADLINE_VARIANT_OPTIONS,
  serializeChannelDraftWithHeadline,
  type HeadlineVariantKey,
} from "./export-bundle";
import {
  buildMotionEpisodeFromChannelDraft,
  stagePendingMotionChannelSeed,
} from "./motion-bridge";
import {
  auditAndNormalizeChannelDraft,
  buildModeBToSkillChainRelayPayload,
  buildPodcastCueSheetPack,
  type ModeBSkillChainRelayRequest,
} from "./preflight-relay";
import type { ChainingTabId } from "../advisory/meeting-brief-builder";
import { deidentifyInternalDraftText } from "./distribution-quality";
import { isTechnicalSpecChannelId } from "./technical-spec-builder";
import { FreshIdeasModeBRelayToolbar } from "./ChannelDraftRelayToolbar";
import { useFreshIdeasActionAuthority } from "../use-action-authority";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function downloadTextFileSafe(filename: string, content: string, mimeType: string): void {
  try {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  } catch {
    // JSDOM 등 createObjectURL 미지원 환경 안전 폴백
  }
}

export const FreshIdeasModeBChannelPanel = memo(function FreshIdeasModeBChannelPanel({
  disabled = false,
  selectedLensIndex = 0,
  selectedChannelId,
  selectedRegister,
  bridgeForeignToKorea,
  privacyMaskEnabled = false,
  extraBannedPhrases = [],
  persistedGlossarySpec,
  copyNoticeKo = "",
  isStreaming,
  streamedText,
  streamProgressPct,
  modeBDraft,
  onSelectChannelId,
  onChangeRegister,
  onToggleKoreaBridge,
  onTogglePrivacyMask,
  onCopyChannelDraft,
  onNotifyStatus,
  onRelayToSkillChain,
  onGenerateStoryboardFromModeB,
  onChangePersistedGlossarySpec,
  onAddBannedPhrase,
  onRemoveBannedPhrase,
  onRunStream,
  onStopStream,
}: {
  readonly disabled?: boolean;
  readonly selectedLensIndex?: number;
  readonly selectedChannelId: TargetChannelId;
  readonly selectedRegister: KoreanSpeechRegister;
  readonly bridgeForeignToKorea: boolean;
  readonly privacyMaskEnabled?: boolean;
  readonly extraBannedPhrases?: readonly string[];
  readonly persistedGlossarySpec?: string;
  readonly copyNoticeKo?: string;
  readonly isStreaming: boolean;
  readonly streamedText: string;
  readonly streamProgressPct: number;
  readonly modeBDraft: ExpandedChannelDraftV2;
  readonly onSelectChannelId: (channelId: TargetChannelId) => void;
  readonly onChangeRegister: (register: KoreanSpeechRegister) => void;
  readonly onToggleKoreaBridge: () => void;
  readonly onTogglePrivacyMask?: () => void;
  readonly onCopyChannelDraft?: (serializedText: string) => void;
  readonly onNotifyStatus?: (noticeKo: string) => void;
  readonly onRelayToSkillChain?: (request: ModeBSkillChainRelayRequest) => void;
  readonly onGenerateStoryboardFromModeB?: () => void;
  readonly onChangePersistedGlossarySpec?: (nextSpec: string) => void;
  readonly onAddBannedPhrase?: (phrase: string) => void;
  readonly onRemoveBannedPhrase?: (phrase: string) => void;
  readonly onRunStream: (selectedHeadlineKey?: HeadlineVariantKey) => void;
  readonly onStopStream: () => void;
}) {
  const captureAction = useFreshIdeasActionAuthority({ disabled });
  const [bannedDraft, setBannedDraft] = useState("");
  const [localGlossarySpec, setLocalGlossarySpec] = useState("");
  const [localMotionNoticeKo, setLocalMotionNoticeKo] = useState("");
  const customGlossarySpec = persistedGlossarySpec !== undefined ? persistedGlossarySpec : localGlossarySpec;
  const handleChangeGlossarySpec = (nextSpec: string) => {
    if (!captureAction()) return;
    setLocalGlossarySpec(nextSpec);
    onChangePersistedGlossarySpec?.(nextSpec);
  };
  const [selectedHeadlineKey, setSelectedHeadlineKey] = useState<HeadlineVariantKey>("directThesisKo");
  const channelBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const headlineBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const readiness = useMemo(() => evaluateChannelDraftReadiness(modeBDraft), [modeBDraft]);
  const applyMask = useCallback(
    (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text),
    [privacyMaskEnabled],
  );

  const continuityPreflight = useMemo(
    () =>
      auditAndNormalizeChannelDraft(modeBDraft, {
        selectedHeadlineKey,
        maskConfidential: privacyMaskEnabled,
        customGlossarySpec,
      }),
    [modeBDraft, selectedHeadlineKey, privacyMaskEnabled, customGlossarySpec],
  );

  const podcastPack = useMemo(
    () =>
      selectedChannelId === "podcast-sheet"
        ? buildPodcastCueSheetPack(modeBDraft, {
            selectedHeadlineKey,
            maskConfidential: privacyMaskEnabled,
            customGlossarySpec,
          })
        : null,
    [selectedChannelId, modeBDraft, selectedHeadlineKey, privacyMaskEnabled, customGlossarySpec],
  );

  const handleChannelKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const total = SUPPORTED_CHANNEL_OPTIONS.length;
    if (total === 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % total;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + total) % total;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = total - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextChannel = SUPPORTED_CHANNEL_OPTIONS[nextIndex];
    if (!nextChannel) return;
    onSelectChannelId(nextChannel.id);
    channelBtnRefs.current[nextIndex]?.focus();
  };

  const handleHeadlineKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const total = HEADLINE_VARIANT_OPTIONS.length;
    if (total === 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % total;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + total) % total;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = total - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextOpt = HEADLINE_VARIANT_OPTIONS[nextIndex];
    if (!nextOpt) return;
    setSelectedHeadlineKey(nextOpt.key);
    headlineBtnRefs.current[nextIndex]?.focus();
  };

  const standaloneCards = useMemo(
    () => extractStandaloneChannelCards(modeBDraft, { maskConfidential: privacyMaskEnabled }),
    [modeBDraft, privacyMaskEnabled],
  );

  const handleSubmitBannedPhrase = () => {
    if (!captureAction()) return;
    const trimmed = bannedDraft.trim();
    if (!trimmed) return;
    onAddBannedPhrase?.(trimmed);
    setBannedDraft("");
  };

  const handleBannedInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") {
      e.preventDefault();
      handleSubmitBannedPhrase();
    }
  };

  const buildCurrentDraftMarkdown = () =>
    serializeChannelDraftWithHeadline(modeBDraft, selectedHeadlineKey, {
      maskConfidential: privacyMaskEnabled,
    });

  const handleCopyDraft = () => {
    if (!captureAction()) return;
    setLocalMotionNoticeKo("");
    onCopyChannelDraft?.(buildCurrentDraftMarkdown());
  };

  const handleDownloadDraftMd = () => {
    if (!captureAction()) return;
    setLocalMotionNoticeKo("");
    const md = continuityPreflight.normalizedMarkdown;
    downloadTextFileSafe(
      `fresh-ideas-${modeBDraft.channelId}-${modeBDraft.indexTag}.md`,
      md,
      "text/markdown;charset=utf-8",
    );
    onCopyChannelDraft?.(md);
  };

  const handleExportShortsSrt = (downloadFile: boolean) => {
    if (!captureAction()) return;
    setLocalMotionNoticeKo("");
    const srt = buildShortsSrtSubtitles(modeBDraft, { maskConfidential: privacyMaskEnabled });
    if (downloadFile) {
      downloadTextFileSafe(
        `fresh-ideas-shorts-${modeBDraft.indexTag}.srt`,
        srt,
        "application/x-subrip;charset=utf-8",
      );
    }
    onCopyChannelDraft?.(srt);
  };

  const handleStageMotionEpisode = () => {
    if (!captureAction()) return;
    const staged = stagePendingMotionChannelSeed(modeBDraft, {
      selectedHeadlineKey,
      maskConfidential: privacyMaskEnabled,
      customGlossarySpec,
    });
    const notice = `${modeBDraft.channelLabelKo} 초안을 모션 웹툰(${staged.episode.cuts.length}컷 · ${staged.totalDurationSeconds}초 · 화자 ${staged.episode.characters.length}명 · ${staged.recommendedAspectRatio ?? "3:4"})으로 예약했어요.`;
    setLocalMotionNoticeKo(notice);
    onNotifyStatus?.(notice);
  };

  const handleDownloadMotionEpisodeJson = () => {
    if (!captureAction()) return;
    const built = buildMotionEpisodeFromChannelDraft(modeBDraft, {
      selectedHeadlineKey,
      maskConfidential: privacyMaskEnabled,
      customGlossarySpec,
    });
    downloadTextFileSafe(
      `motion-episode-${modeBDraft.channelId}-${modeBDraft.indexTag}.json`,
      built.episodeJson,
      "application/json;charset=utf-8",
    );
    const notice = `${modeBDraft.channelLabelKo} 모션 회차 .json(${built.episode.cuts.length}컷 · ${built.recommendedAspectRatio})을 저장했어요.`;
    setLocalMotionNoticeKo(notice);
    onNotifyStatus?.(notice);
  };

  const handleRelayTab = (targetTab: ChainingTabId) => {
    if (!captureAction() || !onRelayToSkillChain) return;
    const relayedDraft = buildModeBToSkillChainRelayPayload({
      draft: modeBDraft,
      selectedHeadlineKey,
      lensIndex: selectedLensIndex,
      maskConfidential: privacyMaskEnabled,
      customGlossarySpec,
    });
    onRelayToSkillChain({ targetTab, relayedDraft });
  };

  const displayedNoticeKo = localMotionNoticeKo || copyNoticeKo;

  return (
    <div
      data-testid="fresh-ideas-mode-b-panel"
      className="flex flex-col gap-2.5 rounded-lg border border-line bg-panel p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="배포 채널 12종 선택"
          className="flex flex-wrap items-center gap-1.5"
        >
          {SUPPORTED_CHANNEL_OPTIONS.map((ch, index) => {
            const active = selectedChannelId === ch.id;
            const isTechSpec = isTechnicalSpecChannelId(ch.id);
            return (
              <button
                key={ch.id}
                ref={(el) => {
                  channelBtnRefs.current[index] = el;
                }}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={`fresh-ideas-channel-${ch.id}`}
                onClick={() => {
                  setLocalMotionNoticeKo("");
                  onSelectChannelId(ch.id);
                }}
                onKeyDown={(event) => handleChannelKeyDown(event, index)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                  active
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-card text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <span>{ch.labelKo}</span>
                {isTechSpec && (
                  <span className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs text-fg-3">
                    스펙
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="한국어 종결어미 잠금"
            disabled={disabled}
            data-testid="fresh-ideas-register-select"
            value={selectedRegister}
            onChange={(e) => onChangeRegister(e.target.value as KoreanSpeechRegister)}
            className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
          >
            {SPEECH_REGISTER_OPTIONS.map((reg) => (
              <option key={reg.id} value={reg.id}>
                {reg.labelKo}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={disabled}
            aria-pressed={bridgeForeignToKorea}
            data-testid="fresh-ideas-korea-bridge-btn"
            onClick={onToggleKoreaBridge}
            className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-xs ${
              bridgeForeignToKorea
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-card text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            국내 시장 브리지
          </button>

          {onTogglePrivacyMask && (
            <button
              type="button"
              disabled={disabled}
              aria-pressed={privacyMaskEnabled}
              data-testid="fresh-ideas-privacy-mask-toggle"
              onClick={onTogglePrivacyMask}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                privacyMaskEnabled
                  ? "border-accent bg-raised font-medium text-fg"
                  : "border-line bg-card text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              <Shield size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>비식별 마스킹</span>
            </button>
          )}

          {onCopyChannelDraft && (
            <>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-copy-mode-b-btn"
                onClick={handleCopyDraft}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Copy size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span>채널 초안 복사</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-download-mode-b-md-btn"
                onClick={handleDownloadDraftMd}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Download size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span>초안 .md 저장</span>
              </button>
            </>
          )}

          {selectedChannelId === "shorts-reels-60s" && onCopyChannelDraft && (
            <>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-copy-shorts-srt-btn"
                onClick={() => handleExportShortsSrt(false)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-card px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
              >
                <Captions size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                <span>60초 .srt 자막 복사</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-download-shorts-srt-btn"
                onClick={() => handleExportShortsSrt(true)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Download size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span>.srt 저장</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={disabled || isStreaming}
            data-testid="fresh-ideas-stream-btn"
            onClick={() => onRunStream(selectedHeadlineKey)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
          >
            <Play size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>실시간 스트리밍 생성</span>
          </button>
          {isStreaming && (
            <button
              type="button"
              onClick={onStopStream}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-fg-2 ${MOTION_BTN}`}
            >
              <Square size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>중지</span>
            </button>
          )}
        </div>
      </div>

      <div
        data-testid="fresh-ideas-mode-b-readiness-bar"
        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-card px-3 py-2 font-mono text-xs tabular-nums"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={
              readiness.budgetStatus === "optimal"
                ? "text-good"
                : readiness.budgetStatus === "tight"
                  ? "text-warn"
                  : "text-bad"
            }
          >
            {readiness.budgetLabelKo}
          </span>
          <span data-testid="fresh-ideas-mode-b-pacing-badge" className="text-fg-2">
            {modeBDraft.pacingTelemetry.budgetStatusKo}
          </span>
          <span className="text-fg-3">
            검수 {readiness.passedChecksCount}/{readiness.totalChecksCount} 통과 · 종결 {modeBDraft.register}
          </span>
        </div>
        {displayedNoticeKo && (
          <span data-testid="fresh-ideas-mode-b-copy-notice" className="text-fg-2">
            {displayedNoticeKo}
          </span>
        )}
      </div>

      {onAddBannedPhrase && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-card px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs text-fg-3">팀 금칙어 (REQ-071):</span>
            {extraBannedPhrases.length === 0 ? (
              <span className="text-xs text-fg-3">기본 AI 상투어 12종 자동 차단 중</span>
            ) : (
              extraBannedPhrases.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-remove-banned-${phrase}`}
                  onClick={() => onRemoveBannedPhrase?.(phrase)}
                  className={`inline-flex min-h-11 items-center gap-1 rounded border border-line bg-panel px-2.5 py-1 font-mono text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  <span>{phrase}</span>
                  <X size={11} strokeWidth={1.5} aria-hidden />
                </button>
              ))
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              disabled={disabled}
              aria-label="팀 사용자 지정 금칙어 추가"
              data-testid="fresh-ideas-banned-phrase-input"
              value={bannedDraft}
              placeholder="추가 차단할 상투어 입력"
              onChange={(e) => setBannedDraft(e.target.value)}
              onKeyDown={handleBannedInputKeyDown}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
            />
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-add-banned-phrase-btn"
              onClick={handleSubmitBannedPhrase}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
            >
              <Plus size={12} strokeWidth={1.5} aria-hidden />
              <span>금칙어 추가</span>
            </button>
          </div>
        </div>
      )}

      {streamedText && (
        <div
          data-testid="fresh-ideas-stream-output"
          className="rounded border border-accent/60 bg-card p-2.5"
        >
          <span className="block font-mono text-xs tabular-nums text-fg-3">
            스트리밍 출력 ({streamProgressPct}%) · Unslop 실시간 정제 적용
          </span>
          <p className="mt-1 whitespace-pre-line leading-5 text-fg-2">{applyMask(streamedText)}</p>
        </div>
      )}

      <div className="space-y-1.5 rounded border border-line bg-card p-2.5">
        <span className="block font-mono text-xs text-fg-3">
          대표 제목 선택 (복사·저장 시 선택한 제목이 1순위 대표 헤드라인으로 배치돼요)
        </span>
        <div role="group" aria-label="대표 제목 3종 선택" className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          {HEADLINE_VARIANT_OPTIONS.map((opt, idx) => {
            const active = selectedHeadlineKey === opt.key;
            return (
              <button
                key={opt.key}
                ref={(el) => {
                  headlineBtnRefs.current[idx] = el;
                }}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={`fresh-ideas-headline-variant-${opt.key}`}
                onClick={() => setSelectedHeadlineKey(opt.key)}
                onKeyDown={(event) => handleHeadlineKeyDown(event, idx)}
                className={`flex min-h-11 flex-col items-start justify-between gap-1 rounded-lg border p-2 text-left ${
                  active
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <span className="font-mono text-xs text-fg-3">{opt.labelKo}</span>
                <span className="text-xs leading-4">{applyMask(modeBDraft.headlineVariants[opt.key])}</span>
              </button>
            );
          })}
        </div>
      </div>

      {standaloneCards.length > 0 ? (
        <div data-testid="fresh-ideas-standalone-slice-cards" className="grid grid-cols-1 gap-1.5">
          {standaloneCards.map((card) => (
            <div
              key={card.index}
              className="flex flex-wrap items-start justify-between gap-2 rounded border border-line bg-card px-3 py-2"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <span className="inline-flex items-center gap-2 font-mono text-xs tabular-nums text-fg-3">
                  <strong className="text-fg">{card.badgeKo}</strong>
                  <span>{card.nonSpaceChars}자</span>
                </span>
                <p className="whitespace-pre-line text-xs leading-5 text-fg-2">{card.bodyKo}</p>
              </div>
              {onCopyChannelDraft && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-copy-card-${card.index}`}
                  onClick={() => {
                    setLocalMotionNoticeKo("");
                    onCopyChannelDraft(card.bodyKo);
                  }}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                >
                  <Copy size={11} strokeWidth={1.5} aria-hidden />
                  <span>카드 복사</span>
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-1.5 leading-5 text-fg-2">
          {modeBDraft.bodySectionsKo.map((sec, idx) => (
            <p key={idx} className="whitespace-pre-line">
              {applyMask(sec)}
            </p>
          ))}
        </div>
      )}

      <div className="space-y-1.5 leading-5 text-fg-2">
        <p className="rounded border border-line bg-card px-2.5 py-2 text-fg-2">
          예상 반박 선제 대응: {applyMask(modeBDraft.preemptiveObjectionKo)}
        </p>
        <p className="rounded border border-line bg-card px-2.5 py-2 font-medium text-fg">
          마무리 제안 (CTA): {applyMask(modeBDraft.closingCtaKo)}
        </p>
        {modeBDraft.socialThreeLineCutKo && (
          <div
            data-testid="fresh-ideas-dual-three-line-cut"
            className="rounded border border-line bg-card p-2.5 font-mono text-xs text-fg-2"
          >
            <span className="block text-fg-3">SNS 3줄 요약 컷:</span>
            {modeBDraft.socialThreeLineCutKo.map((line, i) => (
              <p key={i}>{applyMask(line)}</p>
            ))}
          </div>
        )}
      </div>

      <FreshIdeasModeBRelayToolbar
        disabled={disabled}
        selectedChannelId={selectedChannelId}
        continuityPreflight={continuityPreflight}
        customGlossarySpec={customGlossarySpec}
        podcastPack={podcastPack}
        onChangeCustomGlossarySpec={handleChangeGlossarySpec}
        onCopyNormalizedDraft={() => {
          if (!captureAction()) return;
          setLocalMotionNoticeKo("");
          onCopyChannelDraft?.(continuityPreflight.normalizedMarkdown);
        }}
        onCopyPodcastCueSheet={() => {
          if (!captureAction()) return;
          setLocalMotionNoticeKo("");
          if (podcastPack) onCopyChannelDraft?.(podcastPack.cueSheetMarkdownKo);
        }}
        onDownloadPodcastSrt={() => {
          if (!captureAction() || !podcastPack) return;
          setLocalMotionNoticeKo("");
          downloadTextFileSafe(
            `fresh-ideas-podcast-${modeBDraft.indexTag}.srt`,
            podcastPack.srtSubtitlesKo,
            "application/x-subrip;charset=utf-8",
          );
          onCopyChannelDraft?.(podcastPack.srtSubtitlesKo);
        }}
        onStageMotionEpisodeFromModeB={handleStageMotionEpisode}
        onDownloadMotionEpisodeJsonFromModeB={handleDownloadMotionEpisodeJson}
        onRelayToSkillChain={onRelayToSkillChain ? handleRelayTab : undefined}
        onGenerateStoryboardFromModeB={onGenerateStoryboardFromModeB}
      />
    </div>
  );
});
