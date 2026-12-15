import { memo, useCallback, useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, Copy, Download, Flame, PenTool, Scale, Users } from "lucide-react";

import type { RelayedModeBChannelDraft } from "../channel-drafts/preflight-relay";
import type { FreshIdeaLensCardV2 } from "../lenses/orthogonal-lenses";
import type { ModeCEcosystemBundle } from "../channel-drafts/distribution-quality";
import type { ChainingTabId } from "./meeting-brief-builder";
import { FreshIdeasMeetingPrepTabPanel } from "./MeetingBriefTabPanel";
import {
  calibratePersonalVoiceDraft,
  evaluateAdvisoryPanelReview,
  triageSeedsByEnergyBandwidth,
  type AdvisorySpecialistSwapId,
  type CreatorChronotypeId,
  type EnergyBandwidthState,
  type VoicePresetId,
} from "./advisory-voice-chain";
import { downloadTextFileSafe } from "../storyboard/preview-layout";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export const FreshIdeasSkillChainingWorkbench = memo(function FreshIdeasSkillChainingWorkbench({
  disabled = false,
  lenses,
  modeC,
  sourceTitle = "",
  preservedUrls = [],
  extraBannedPhrases = [],
  privacyMaskEnabled = false,
  requestedTab = null,
  relayedChannelDraft = null,
  persistedVoicePresetId,
  persistedVoiceSampleKo,
  onClearRelayedChannelDraft,
  onPersistVoicePrefs,
  onSelectLensToModeB,
}: {
  readonly disabled?: boolean;
  readonly sourceTitle?: string;
  readonly preservedUrls?: readonly string[];
  readonly extraBannedPhrases?: readonly string[];
  readonly lenses: readonly FreshIdeaLensCardV2[];
  readonly modeC: ModeCEcosystemBundle;
  readonly privacyMaskEnabled?: boolean;
  readonly requestedTab?: { readonly tab: ChainingTabId; readonly seq: number } | null;
  readonly relayedChannelDraft?: RelayedModeBChannelDraft | null;
  readonly persistedVoicePresetId?: VoicePresetId;
  readonly persistedVoiceSampleKo?: string;
  readonly onClearRelayedChannelDraft?: () => void;
  readonly onPersistVoicePrefs?: (presetId: VoicePresetId, customSampleKo: string) => void;
  readonly onSelectLensToModeB?: (lensIndex: number) => void;
}) {
  const defaultLensIndex = useMemo(() => {
    if (relayedChannelDraft && lenses[relayedChannelDraft.lensIndex]) {
      return relayedChannelDraft.lensIndex;
    }
    const idx = lenses.findIndex((l) => l.id === modeC.recommendedLensId);
    return idx >= 0 ? idx : 0;
  }, [lenses, modeC.recommendedLensId, relayedChannelDraft]);

  const [localTabState, setLocalTabState] = useState<{ readonly tab: ChainingTabId; readonly basedOnSeq: number }>({
    tab: "perspectives",
    basedOnSeq: 0,
  });
  const activeTab: ChainingTabId =
    requestedTab && requestedTab.seq > localTabState.basedOnSeq ? requestedTab.tab : localTabState.tab;
  const setActiveTab = (tab: ChainingTabId) =>
    setLocalTabState({ tab, basedOnSeq: requestedTab?.seq ?? localTabState.basedOnSeq });
  const [advisorLensIndex, setAdvisorLensIndex] = useState<number | null>(null);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>("none");
  const [relayAdvisoryToMeeting, setRelayAdvisoryToMeeting] = useState(false);
  const [relayedMeetingMemo, setRelayedMeetingMemo] = useState<{ readonly headlineKo: string; readonly bodyKo: string } | null>(null);
  const [bandwidth, setBandwidth] = useState<EnergyBandwidthState>("steady");
  const [chronotype, setChronotype] = useState<CreatorChronotypeId>("morning");
  const [hardDeadlineToday, setHardDeadlineToday] = useState(false);
  const [localVoicePreset, setLocalVoicePreset] = useState<VoicePresetId | null>(null);
  const [voiceSampleDraft, setVoiceSampleDraft] = useState("");
  const [localCommittedVoiceSample, setLocalCommittedVoiceSample] = useState<string | null>(null);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  const effectiveVoicePreset: VoicePresetId = localVoicePreset ?? persistedVoicePresetId ?? "concise-lead";
  const effectiveCommittedVoiceSample =
    localCommittedVoiceSample !== null ? localCommittedVoiceSample : (persistedVoiceSampleKo ?? "");

  const effectiveLensIdx = advisorLensIndex !== null && lenses[advisorLensIndex] ? advisorLensIndex : defaultLensIndex;
  const primaryLens = lenses[effectiveLensIdx] ?? lenses[0]!;

  const panelReview = useMemo(
    () =>
      evaluateAdvisoryPanelReview({
        lens: primaryLens,
        specialistSwap,
        privacyMaskEnabled,
      }),
    [primaryLens, specialistSwap, privacyMaskEnabled],
  );

  const energyTriage = useMemo(
    () =>
      triageSeedsByEnergyBandwidth({
        bandwidth,
        hardDeadlineToday,
        lenses,
        chronotype,
        privacyMaskEnabled,
      }),
    [bandwidth, hardDeadlineToday, lenses, chronotype, privacyMaskEnabled],
  );

  const energyPlanMarkdownKo = useMemo(
    () =>
      [
        `# [에너지 맞춤 실행 플랜] ${sourceTitle || primaryLens.headlineKo}`,
        `- 현재 에너지 리듬: ${bandwidth} · 크로노타입: ${energyTriage.chronotypeWindowLabelKo}${hardDeadlineToday ? " · 오늘 마감 긴급" : ""}`,
        `## DO NOW (${energyTriage.doNow.tierLabelKo} · ${energyTriage.doNow.effortLabelKo})`,
        `- ${energyTriage.doNow.titleKo}`,
        `- 근거: ${energyTriage.doNow.reasonKo}`,
        ...(energyTriage.doNow.microStarterStepKo ? [`- 10분 첫 행동: ${energyTriage.doNow.microStarterStepKo}`] : []),
        `## QUICK WIN (${energyTriage.quickWin.effortLabelKo})`,
        `- ${energyTriage.quickWin.titleKo} (${energyTriage.quickWin.reasonKo})`,
        `## SAVE FOR LATER`,
        ...energyTriage.saveForLater.map((item) => `- [${item.lensIndexTag}] ${item.reasonKo}`),
      ].join("\n"),
    [bandwidth, energyTriage, hardDeadlineToday, primaryLens.headlineKo, sourceTitle],
  );

  const voiceCalibrated = useMemo(
    () =>
      calibratePersonalVoiceDraft({
        presetId: effectiveCommittedVoiceSample ? "custom-sample" : effectiveVoicePreset,
        customSampleKo: effectiveCommittedVoiceSample,
        baseHeadlineKo:
          relayedMeetingMemo?.headlineKo ??
          relayedChannelDraft?.headlineKo ??
          modeC.osmuPackage.linkedInFeedCut.headlineVariants.directThesisKo,
        baseBodyKo:
          relayedMeetingMemo?.bodyKo ??
          relayedChannelDraft?.bodyKo ??
          (modeC.osmuPackage.linkedInFeedCut.bodySectionsKo[0] ?? primaryLens.angleKo),
        extraBannedWords: extraBannedPhrases,
        privacyMaskEnabled,
      }),
    [
      effectiveVoicePreset,
      effectiveCommittedVoiceSample,
      relayedMeetingMemo,
      relayedChannelDraft,
      modeC.osmuPackage.linkedInFeedCut,
      primaryLens.angleKo,
      extraBannedPhrases,
      privacyMaskEnabled,
    ],
  );

  const copyText = useCallback(async (tag: string, text: string) => {
    let wrote = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        wrote = true;
      }
    } catch {
      wrote = false;
    }
    setCopiedTag(wrote ? tag : `${tag}-fallback`);
  }, []);

  const applyCustomVoiceSample = () => {
    const trimmed = voiceSampleDraft.trim();
    if (!trimmed) return;
    setLocalCommittedVoiceSample(trimmed);
    setLocalVoicePreset("custom-sample");
    onPersistVoicePrefs?.("custom-sample", trimmed);
  };

  return (
    <div
      data-testid="fresh-ideas-skill-chaining-workbench"
      className="flex flex-col gap-2.5 rounded-lg border border-line bg-card p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Users size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span className="font-medium text-fg">
            4대 스킬 체이닝 실행실 (5인 자문단 · 에너지 배정 · 보이스 카드 · 30초 회의 브리프)
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="스킬 체이닝 탭">
          {(
            [
              ["perspectives", "5인 자문단 투표"],
              ["energy", "에너지 맞춤 배정"],
              ["voice", "내 말투 보이스 카드"],
              ["meeting", "30초 회의·검수 브리프"],
            ] as const
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={activeTab === tabId}
              disabled={disabled}
              data-testid={`fresh-ideas-chain-tab-${tabId}`}
              onClick={() => setActiveTab(tabId)}
              className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-xs ${
                activeTab === tabId
                  ? "border-accent bg-raised font-medium text-fg"
                  : "border-line bg-panel text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "perspectives" && (
        <div data-testid="fresh-ideas-perspectives-panel" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-panel px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
              <Scale size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
              <select
                aria-label="자문단 검증 대상 렌즈 선택"
                disabled={disabled}
                data-testid="fresh-ideas-perspectives-lens-select"
                value={effectiveLensIdx}
                onChange={(e) => setAdvisorLensIndex(Number(e.target.value))}
                className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg"
              >
                {lenses.map((l, idx) => (
                  <option key={l.id} value={idx}>
                    검증 대상: {l.indexTag} {l.labelKo}
                  </option>
                ))}
              </select>
              <span data-testid="fresh-ideas-perspectives-vote-badge" className="font-medium text-fg">
                {panelReview.voteSummaryKo}
              </span>
              <span className="text-fg-3">· 가중 렌즈: {panelReview.mostWeightedLensKo}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["none", "기본 5인"],
                  ["legal-ip", "IP·저작권 자문 교체"],
                  ["editorial-pd", "연재 PD 자문 교체"],
                  ["security", "보안 자문 교체"],
                ] as const
              ).map(([swapId, label]) => (
                <button
                  key={swapId}
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-specialist-${swapId}`}
                  onClick={() => setSpecialistSwap(swapId)}
                  className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs ${
                    specialistSwap === swapId
                      ? "border-accent bg-raised font-medium text-fg"
                      : "border-line bg-card text-fg-3 hover:bg-raised"
                  } ${MOTION_BTN}`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-copy-perspectives-btn"
                onClick={() => void copyText("perspectives", panelReview.clipboardReportKo)}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                {copiedTag?.startsWith("perspectives") ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
                <span>자문 리포트 복사</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-download-perspectives-md-btn"
                onClick={() => {
                  downloadTextFileSafe(
                    `perspectives-review-${primaryLens.indexTag}.md`,
                    panelReview.clipboardReportKo,
                    "text/markdown;charset=utf-8",
                  );
                  void copyText("perspectives", panelReview.clipboardReportKo);
                }}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Download size={12} aria-hidden />
                <span>자문 .md 저장</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-relay-perspectives-to-meeting-btn"
                onClick={() => {
                  setRelayAdvisoryToMeeting(true);
                  setActiveTab("meeting");
                }}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-raised px-2.5 py-1 text-xs font-medium text-fg ${MOTION_BTN}`}
              >
                <span>자문 결론 → 30초 회의 브리프</span>
                <ArrowRight size={12} strokeWidth={1.5} aria-hidden />
              </button>
            </div>
          </div>

          <div className="space-y-1 rounded border border-line bg-panel p-2.5 text-xs">
            <p className="font-medium text-fg">합의 결론: {panelReview.consensusVerdictKo}</p>
            <p data-testid="fresh-ideas-perspectives-faultline" className="text-fg-2">
              {panelReview.faultLineRebuttalKo}
            </p>
            <p data-testid="fresh-ideas-perspectives-flip-threshold" className="font-mono text-xs text-fg-3">
              반전 임계치: {panelReview.decisionFlipThresholdKo}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-5">
            {panelReview.advisors.map((adv) => (
              <div
                key={adv.roleId}
                data-testid={`fresh-ideas-advisor-${adv.slotIndex}`}
                className="flex flex-col gap-1 rounded border border-line bg-panel p-2 text-xs"
              >
                <div className="flex items-center justify-between gap-1 font-mono tabular-nums">
                  <span className="font-medium text-fg">{adv.slotIndex} · {adv.roleLabelKo}</span>
                  <span className="text-accent">{adv.stanceLabelKo}</span>
                </div>
                <p className="leading-4 text-fg-2">{adv.rationaleKo}</p>
              </div>
            ))}
          </div>
          <p data-testid="fresh-ideas-perspectives-disclaimer" className="font-mono text-xs text-fg-3">
            {panelReview.regulatedDisclaimerKo}
          </p>
        </div>
      )}

      {activeTab === "energy" && (
        <div data-testid="fresh-ideas-energy-panel" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["sharp", "집중 최고조 (Sharp)"],
                  ["steady", "안정 리듬 (Steady)"],
                  ["fried", "에너지 방전 (Fried)"],
                ] as const
              ).map(([bwId, label]) => (
                <button
                  key={bwId}
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-energy-state-${bwId}`}
                  onClick={() => setBandwidth(bwId)}
                  className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-xs ${
                    bandwidth === bwId
                      ? "border-accent bg-raised font-medium text-fg"
                      : "border-line bg-panel text-fg-3 hover:bg-raised"
                  } ${MOTION_BTN}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["morning", "오전 집중형"],
                  ["night", "야간 몰입형"],
                  ["balanced", "밸런스형"],
                ] as const
              ).map(([chronoId, label]) => (
                <button
                  key={chronoId}
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-energy-chronotype-${chronoId}`}
                  onClick={() => setChronotype(chronoId)}
                  className={`min-h-11 rounded-lg border px-2 py-1 font-mono text-xs ${
                    chronotype === chronoId
                      ? "border-accent bg-raised font-medium text-fg"
                      : "border-line bg-panel text-fg-3 hover:bg-raised"
                  } ${MOTION_BTN}`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                disabled={disabled}
                aria-pressed={hardDeadlineToday}
                data-testid="fresh-ideas-energy-deadline-toggle"
                onClick={() => setHardDeadlineToday((prev) => !prev)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
                  hardDeadlineToday
                    ? "border-warn bg-warn/10 font-medium text-warn"
                    : "border-line bg-panel text-fg-2 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                <Flame size={13} strokeWidth={1.5} aria-hidden />
                <span>오늘 마감 긴급 (10분 쪼개기)</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-copy-energy-plan-btn"
                onClick={() => void copyText("energy", energyPlanMarkdownKo)}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                {copiedTag?.startsWith("energy") ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
                <span>플랜 복사</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-download-energy-md-btn"
                onClick={() => {
                  downloadTextFileSafe(
                    `energy-do-now-${bandwidth}.md`,
                    energyPlanMarkdownKo,
                    "text/markdown;charset=utf-8",
                  );
                  void copyText("energy", energyPlanMarkdownKo);
                }}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Download size={12} aria-hidden />
                <span>플랜 .md 저장</span>
              </button>
            </div>
          </div>

          <div
            data-testid="fresh-ideas-energy-donow-card"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/60 bg-panel p-3"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="font-medium text-accent">DO NOW · 지금 바로 실행</span>
                <span className="text-fg-3">{energyTriage.doNow.tierLabelKo} · {energyTriage.doNow.effortLabelKo}</span>
              </div>
              <p className="font-medium text-fg">{energyTriage.doNow.titleKo}</p>
              <p className="text-xs text-fg-2">{energyTriage.doNow.reasonKo}</p>
              {energyTriage.doNow.microStarterStepKo && (
                <p data-testid="fresh-ideas-energy-micro-starter" className="font-mono text-xs text-warn">
                  {energyTriage.doNow.microStarterStepKo}
                </p>
              )}
            </div>
            {onSelectLensToModeB && (
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-energy-start-donow-btn"
                onClick={() => onSelectLensToModeB(energyTriage.doNow.lensIndex)}
                className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
              >
                <span>DO NOW 초안 바로 열기</span>
                <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded border border-line bg-panel p-2.5 text-xs">
              <span className="font-mono text-xs text-good">QUICK WIN ({energyTriage.quickWin.effortLabelKo})</span>
              <p className="mt-1 font-medium text-fg">{energyTriage.quickWin.titleKo}</p>
              <p className="text-fg-3">{energyTriage.quickWin.reasonKo}</p>
            </div>
            <div className="rounded border border-line bg-panel p-2.5 text-xs">
              <span className="font-mono text-xs text-fg-3">SAVE FOR LATER ({energyTriage.chronotypeWindowLabelKo} 보호)</span>
              <ul className="mt-1 space-y-1 text-fg-2">
                {energyTriage.saveForLater.map((item) => (
                  <li key={item.lensIndexTag} className="truncate">
                    [{item.lensIndexTag}] {item.reasonKo}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {activeTab === "voice" && (
        <div data-testid="fresh-ideas-voice-panel" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["concise-lead", "담백한 실무 리드"],
                  ["warm-creator-note", "친근한 작가 노트"],
                  ["formal-partner", "파트너 제안 격식"],
                ] as const
              ).map(([presetId, label]) => (
                <button
                  key={presetId}
                  type="button"
                  disabled={disabled}
                  data-testid={`fresh-ideas-voice-preset-${presetId}`}
                  onClick={() => {
                    setLocalCommittedVoiceSample("");
                    setLocalVoicePreset(presetId);
                    onPersistVoicePrefs?.(presetId, "");
                  }}
                  className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-xs ${
                    voiceCalibrated.voiceCard.presetId === presetId
                      ? "border-accent bg-raised font-medium text-fg"
                      : "border-line bg-panel text-fg-3 hover:bg-raised"
                  } ${MOTION_BTN}`}
                >
                  {label}
                </button>
              ))}
              {effectiveCommittedVoiceSample && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-voice-sample-clear-btn"
                  onClick={() => {
                    setLocalCommittedVoiceSample("");
                    setLocalVoicePreset("concise-lead");
                    onPersistVoicePrefs?.("concise-lead", "");
                  }}
                  className={`min-h-11 rounded-lg border border-accent bg-raised px-2.5 py-1 font-mono text-xs text-fg ${MOTION_BTN}`}
                >
                  개인 문체 학습 활성 (해제)
                </button>
              )}
              {relayedMeetingMemo && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-voice-relayed-meeting-badge"
                  onClick={() => setRelayedMeetingMemo(null)}
                  className={`min-h-11 rounded-lg border border-accent bg-raised px-2.5 py-1 font-mono text-xs text-fg ${MOTION_BTN}`}
                >
                  회의 사전 메모 연동됨 (해제)
                </button>
              )}
              {!relayedMeetingMemo && relayedChannelDraft && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="fresh-ideas-voice-relayed-channel-badge"
                  onClick={onClearRelayedChannelDraft}
                  className={`min-h-11 rounded-lg border border-accent bg-raised px-2.5 py-1 font-mono text-xs text-fg ${MOTION_BTN}`}
                >
                  채널 초안 연동됨: {relayedChannelDraft.channelLabelKo} (해제)
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-copy-voice-draft-btn"
                onClick={() => void copyText("voice", voiceCalibrated.rewrittenDraftKo)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg ${MOTION_BTN}`}
              >
                {copiedTag?.startsWith("voice") ? <Check size={12} aria-hidden /> : <PenTool size={12} aria-hidden />}
                <span>내 말투 초안 복사</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-download-voice-md-btn"
                onClick={() => {
                  downloadTextFileSafe(
                    `voice-calibrated-${primaryLens.indexTag}.md`,
                    voiceCalibrated.rewrittenDraftKo,
                    "text/markdown;charset=utf-8",
                  );
                  void copyText("voice", voiceCalibrated.rewrittenDraftKo);
                }}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Download size={12} aria-hidden />
                <span>초안 .md 저장</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              disabled={disabled}
              aria-label="내 실제 문장 샘플 붙여넣기"
              data-testid="fresh-ideas-voice-sample-input"
              value={voiceSampleDraft}
              placeholder="평소 직접 쓴 메일·노트 1~2문장을 붙여 넣으면 종결어미와 호흡을 즉시 학습해요"
              onChange={(e) => setVoiceSampleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyCustomVoiceSample();
                }
              }}
              className="min-h-11 min-w-[220px] flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
            />
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-voice-sample-apply-btn"
              onClick={applyCustomVoiceSample}
              className={`min-h-11 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
            >
              샘플 문체 적용
            </button>
          </div>

          <div
            data-testid="fresh-ideas-voice-card-snapshot"
            className="grid grid-cols-1 gap-1.5 rounded border border-line bg-panel p-2.5 font-mono text-xs text-fg-3 sm:grid-cols-3"
          >
            <span>어조 잠금: {voiceCalibrated.voiceCard.registerLabelKo}</span>
            <span>문장 호흡: {voiceCalibrated.voiceCard.cadenceLabelKo}</span>
            <span>기준 소스: {voiceCalibrated.voiceCard.sourceLabelKo}</span>
            <span>도입 습관: {voiceCalibrated.voiceCard.openingHabitKo}</span>
            <span>마무리 습관: {voiceCalibrated.voiceCard.closingHabitKo}</span>
            <span>구두점 규칙: {voiceCalibrated.voiceCard.punctuationHabitKo}</span>
          </div>

          <p
            data-testid="fresh-ideas-voice-draft-output"
            className="whitespace-pre-line rounded border border-line bg-panel p-2.5 text-xs leading-5 text-fg"
          >
            {voiceCalibrated.rewrittenDraftKo}
          </p>
        </div>
      )}

      {activeTab === "meeting" && (
        <FreshIdeasMeetingPrepTabPanel
          disabled={disabled}
          sourceTitle={sourceTitle || primaryLens.headlineKo}
          lenses={lenses}
          selectedLensIndex={effectiveLensIdx}
          relayedAdvisory={relayAdvisoryToMeeting ? panelReview : null}
          relayedChannelDraft={relayedChannelDraft}
          preservedUrls={preservedUrls}
          privacyMaskEnabled={privacyMaskEnabled}
          copied={Boolean(copiedTag?.startsWith("meeting"))}
          onChangeLensIndex={setAdvisorLensIndex}
          onClearAdvisoryRelay={() => setRelayAdvisoryToMeeting(false)}
          onClearRelayedChannelDraft={onClearRelayedChannelDraft}
          onCopyBrief={(text) => void copyText("meeting", text)}
          onRelayToVoiceMemo={(memo) => setRelayedMeetingMemo(memo)}
          onJumpToTab={(targetTab, urgentWalkIn) => {
            if (targetTab === "energy" && urgentWalkIn) setHardDeadlineToday(true);
            setActiveTab(targetTab);
          }}
          onSelectLensToModeB={onSelectLensToModeB}
        />
      )}
    </div>
  );
});
