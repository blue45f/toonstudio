import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import {
  freshIdeasActionErrorMessage, useFreshIdeasActionAuthority, type FreshIdeasAuthoritySource,
} from "./use-action-authority";
import {
  formatFreshIdeasBankError, useFreshIdeasBankAndBridgeActions,
} from "./use-seed-archive-actions";
import {
  loadFreshIdeasUserConfig, loadPreferredSessionLensId, recordSessionLensAffinity, saveFreshIdeasUserConfig,
  type CoreLensId, type ExtendedLensId, type FreshIdeasMode, type FreshIdeasUserConfig,
  type KoreanSpeechRegister, type TargetChannelId,
} from "./contracts";
import type { HeadlineVariantKey } from "./channel-drafts/export-bundle";
import type { ModeBSkillChainRelayRequest, RelayedModeBChannelDraft } from "./channel-drafts/preflight-relay";
import type { CrossLabFreshIdeasEnvelopeV2 } from "./pacing/cross-labs-telemetry-adapter";
import { extractEpisodeTelemetryForFreshIdeas, type EpisodeTelemetrySourceInput } from "./pacing/episode-cut-telemetry";
import { freshIdeasIdeaBank } from "./seed-archive-repository";
import type {
  BlindSpotAxisId, ContrarianIntensityMode, FreshIdeaLensCardV2, FreshIdeasReviewFeedbackSignal,
} from "./lenses/orthogonal-lenses";
import type { ChainingTabId } from "./advisory/meeting-brief-builder";
import type { SeriesPartCountOption } from "./channel-drafts/distribution-quality";
import { loadFreshIdeasBridgeEnvelope, subscribeFreshIdeasBridgeSync } from "./pacing/spark-pace-motion-bridge";
import type { SerializedArcBiblePack } from "./pacing/season-arc-bible";
import type { FreshIdeasStorySeedPayload } from "./storyboard/story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket, StoryboardCutCountOption } from "./storyboard/cut-seed-packet";
import { streamFreshIdeasRemixDraft } from "./channel-drafts/draft-streaming-bridge";
import { freshIdeasUserPrefs } from "./preferences-repository";
import { buildFreshIdeasStoryboardKey, computeFreshIdeasWorkbenchPipeline } from "./workbench-pipeline";
import { resolveRovingKeyIndex, sanitizeUnslopText, type StoredIdeaBankRecord } from "./channel-drafts/archive-export-bridge";
import type { CustomSourceDraftState } from "./lenses/MultimodalSourceDeconstructDrawer";

const CORE_LENS_ID_SET = new Set<string>([
  "contrarian-take", "personal-story-hook", "data-evidence-angle", "practical-playbook", "what-they-missed",
]);

export interface FreshIdeasWorkbenchControllerParams {
  readonly targetWorkId?: string;
  readonly sourceTitle: string;
  readonly sourceSummaryKo: string;
  readonly sourceMetricsSummaryKo?: string;
  readonly disabled?: boolean;
  readonly captureSourceAuthority?: FreshIdeasAuthoritySource;
  readonly crossLabsEnvelope?: CrossLabFreshIdeasEnvelopeV2;
  readonly episodeTelemetrySource?: EpisodeTelemetrySourceInput;
  readonly reviewFeedback?: FreshIdeasReviewFeedbackSignal | null;
  readonly onExportStorySeed?: (payload: FreshIdeasStorySeedPayload) => void;
  readonly onCreateStoryboardSeedPacket?: (packet: FreshIdeasThreeCutStoryboardPacket) => void;
  readonly onExportSeriesArcBible?: (arcPack: SerializedArcBiblePack) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
}

export function useFreshIdeasWorkbenchController({
  sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, disabled = false,
  crossLabsEnvelope, episodeTelemetrySource, targetWorkId, reviewFeedback = null,
  onExportStorySeed, onCreateStoryboardSeedPacket, onExportSeriesArcBible,
  onStatusChange: notifyStatus, captureSourceAuthority,
}: FreshIdeasWorkbenchControllerParams) {
  const captureAction = useFreshIdeasActionAuthority({ projectId: targetWorkId, disabled, captureSourceAuthority });
  const [userConfig, setUserConfig] = useState<FreshIdeasUserConfig>(() => loadFreshIdeasUserConfig());
  const [preferredCoreLensId, setPreferredCoreLensId] = useState<CoreLensId>(
    () => loadPreferredSessionLensId() ?? "contrarian-take",
  );
  const [activeMode, setActiveMode] = useState<FreshIdeasMode>("mode-a-5-lens");
  const [selectedLensIndex, setSelectedLensIndex] = useState<number>(0);
  const [promotedHybridLens, setPromotedHybridLens] = useState<FreshIdeaLensCardV2 | null>(null);
  const [storyboardCutCount, setStoryboardCutCount] = useState<StoryboardCutCountOption>(3);
  const [seriesPartCount, setSeriesPartCount] = useState<SeriesPartCountOption>(5);
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState<boolean>(false);
  const [modeBCopyNoticeKo, setModeBCopyNoticeKo] = useState<string>("");
  const [selectedChannelId, setSelectedChannelId] = useState<TargetChannelId>(
    () => userConfig.preferredChannels[0] ?? "linkedin-kr",
  );
  const [selectedRegister, setSelectedRegister] = useState<KoreanSpeechRegister>(
    () => userConfig.defaultKoreanRegister,
  );
  const [bridgeForeignToKorea, setBridgeForeignToKorea] = useState<boolean>(false);
  const [contrarianMode, setContrarianMode] = useState<ContrarianIntensityMode>("root-cause-flip");
  const [selectedBlindSpotAxis, setSelectedBlindSpotAxis] = useState<BlindSpotAxisId | undefined>(undefined);
  const [includeExtendedLens, setIncludeExtendedLens] = useState<boolean>(false);
  const [swapCoreWithExtended, setSwapCoreWithExtended] = useState<boolean>(false);
  const [selectedExtendedLensId, setSelectedExtendedLensId] = useState<ExtendedLensId | null>(null);
  const [crossLabsUnified, setCrossLabsUnified] = useState<boolean>(false);
  const [chainTabRequest, setChainTabRequest] = useState<{ readonly tab: ChainingTabId; readonly seq: number } | null>(null);
  const [relayedChannelDraft, setRelayedChannelDraft] = useState<RelayedModeBChannelDraft | null>(null);
  const [customDraft, setCustomDraft] = useState<CustomSourceDraftState>(() => ({
    enabled: false, promptOrGoalKo: "", kind: sourceMetricsSummaryKo ? "sheet-csv" : "article",
    titleKo: sourceTitle, contentKo: [sourceSummaryKo, sourceMetricsSummaryKo].filter(Boolean).join("\n"),
    url: "", secondDocTitleKo: "", secondDocContentKo: "",
  }));

  const [streamedText, setStreamedText] = useState<string>("");
  const [streamError, setStreamError] = useState<{ message: string; current: () => boolean } | null>(null);
  const [streamProgressPct, setStreamProgressPct] = useState<number>(0);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [savedRecords, setSavedRecords] = useState<readonly StoredIdeaBankRecord[]>([]);
  const [bankError, setBankError] = useState("");
  const [sourceBeforeBankRecall, setSourceBeforeBankRecall] = useState<{
    readonly draft: CustomSourceDraftState;
    readonly motionFeedback: FreshIdeasReviewFeedbackSignal | null | undefined;
  } | null>(null);
  const [exportNoticeKo, setExportNoticeKo] = useState<string>("");
  const [storyboardPacketState, setStoryboardPacketState] = useState<{
    readonly key: string;
    readonly packet: FreshIdeasThreeCutStoryboardPacket;
  } | null>(null);
  const [bridgeEnvelope, setBridgeEnvelope] = useState(() => loadFreshIdeasBridgeEnvelope());
  const [inboundMotionFeedback, setInboundMotionFeedback] = useState<
    FreshIdeasReviewFeedbackSignal | null | undefined
  >(undefined);
  const streamAbortRef = useRef<AbortController | null>(null);
  const userTouchedPrefsRef = useRef<boolean>(false);
  const lensCardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => {
    if (disabled) { streamAbortRef.current?.abort(); setIsStreaming(false); }
    return () => { streamAbortRef.current?.abort(); };
  }, [disabled, targetWorkId]);

  useEffect(() => subscribeFreshIdeasBridgeSync(() => setBridgeEnvelope(loadFreshIdeasBridgeEnvelope())), []);

  useEffect(() => {
    let active = true;
    void freshIdeasIdeaBank.list().then(
      (records) => { if (active) { setSavedRecords(records); setBankError(""); } },
      (cause: unknown) => { if (active) setBankError(formatFreshIdeasBankError(cause, "아이디어 뱅크를 열지 못했어요.")); },
    );
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void freshIdeasUserPrefs.load().then(
      (loaded) => {
        if (!active || userTouchedPrefsRef.current || !loaded.hydratedFromStore) return;
        setUserConfig(loaded.record.config);
        setSelectedRegister(loaded.record.config.defaultKoreanRegister);
        if (loaded.record.config.preferredChannels[0]) setSelectedChannelId(loaded.record.config.preferredChannels[0]);
        if (loaded.preferredLensId) setPreferredCoreLensId(loaded.preferredLensId);
      },
      () => undefined,
    );
    return () => { active = false; };
  }, []);

  const episodeTelemetry = useMemo(
    () => extractEpisodeTelemetryForFreshIdeas(episodeTelemetrySource ?? { episodeTitleKo: sourceTitle, pages: [] }),
    [episodeTelemetrySource, sourceTitle],
  );
  const effectiveReviewFeedback = inboundMotionFeedback === undefined ? reviewFeedback : inboundMotionFeedback;
  const effectiveBlindSpotAxis = selectedBlindSpotAxis ?? effectiveReviewFeedback?.recommendedBlindSpotAxis;

  const pipeline = useMemo(
    () => computeFreshIdeasWorkbenchPipeline({
      sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, episodeTelemetry, customDraft,
      reviewFeedback: effectiveReviewFeedback, contrarianMode, preferredCoreLensId, selectedBlindSpotAxis,
      includeExtendedLens, swapCoreWithExtended, selectedExtendedLensId, crossLabsUnified, crossLabsEnvelope,
      selectedLensIndex, promotedHybridLens, selectedChannelId, selectedRegister, bridgeForeignToKorea,
      seriesPartCount, dateIso: todayIso, extraBannedPhrases: userConfig.extraBannedPhrases,
      personalExperienceNoteKo: userConfig.personalExperienceNoteKo,
    }),
    [
      sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, episodeTelemetry, customDraft, effectiveReviewFeedback,
      contrarianMode, preferredCoreLensId, selectedBlindSpotAxis, includeExtendedLens, swapCoreWithExtended,
      selectedExtendedLensId, crossLabsUnified, crossLabsEnvelope, selectedLensIndex, promotedHybridLens,
      selectedChannelId, selectedRegister, bridgeForeignToKorea, seriesPartCount, todayIso,
      userConfig.extraBannedPhrases, userConfig.personalExperienceNoteKo,
    ],
  );

  const currentPacketKey = buildFreshIdeasStoryboardKey({
    lens: pipeline.activeLens, cutCount: storyboardCutCount,
    effectiveTitle: pipeline.effectiveTitle, selectedRegister, episodeTelemetry,
  });
  const activeStoryboardPacket = storyboardPacketState?.key === currentPacketKey ? storyboardPacketState.packet : null;

  const latestRef = useRef({
    captureAction, notifyStatus, userConfig, pipeline, selectedChannelId, selectedRegister,
    storyboardCutCount, privacyMaskEnabled, episodeTelemetry, activeStoryboardPacket, currentPacketKey,
    customDraft, inboundMotionFeedback, sourceBeforeBankRecall,
    onExportStorySeed, onCreateStoryboardSeedPacket, onExportSeriesArcBible,
  });
  latestRef.current = {
    captureAction, notifyStatus, userConfig, pipeline, selectedChannelId, selectedRegister,
    storyboardCutCount, privacyMaskEnabled, episodeTelemetry, activeStoryboardPacket, currentPacketKey,
    customDraft, inboundMotionFeedback, sourceBeforeBankRecall,
    onExportStorySeed, onCreateStoryboardSeedPacket, onExportSeriesArcBible,
  };

  const emitStatus = useCallback((notice: string) => {
    const cur = latestRef.current;
    if (cur.captureAction()) cur.notifyStatus?.(notice);
  }, []);

  const persistUserConfig = useCallback((nextDraft: FreshIdeasUserConfig): FreshIdeasUserConfig => {
    const cur = latestRef.current;
    if (!cur.captureAction()) return cur.userConfig;
    userTouchedPrefsRef.current = true;
    const saved = saveFreshIdeasUserConfig(nextDraft);
    setUserConfig(saved);
    void freshIdeasUserPrefs.saveConfig(saved).catch(() => undefined);
    return saved;
  }, []);

  const requestChainTab = useCallback((tab: ChainingTabId) => {
    setChainTabRequest((prev) => ({ tab, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const publishWithClipboard = useCallback(async (
    text: string, formatMessage: (copied: boolean) => string, target: "mode-c" | "mode-b" = "mode-c",
  ) => {
    const allowed = latestRef.current.captureAction();
    if (!allowed) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); copied = true; }
    } catch { copied = false; }
    if (!allowed()) return;
    const msg = formatMessage(copied);
    if (target === "mode-b") setModeBCopyNoticeKo(msg);
    else setExportNoticeKo(msg);
    emitStatus(msg);
  }, [emitStatus]);

  const bankAndBridge = useFreshIdeasBankAndBridgeActions({
    latestRef, hasExportSeriesArcBible: Boolean(onExportSeriesArcBible), emitStatus, publishWithClipboard,
    setActiveMode, setSelectedLensIndex, setPromotedHybridLens, setStoryboardCutCount, setSelectedChannelId,
    setCustomDraft, setSavedRecords, setBankError, setExportNoticeKo, setSourceBeforeBankRecall,
    setInboundMotionFeedback, setBridgeEnvelope, setStoryboardPacketState,
  });

  const selectLensAt = useCallback((idx: number) => {
    const cur = latestRef.current;
    if (!cur.captureAction()) return;
    const lens = cur.pipeline.activeLenses[idx];
    if (!lens) return;
    setPromotedHybridLens(null);
    setSelectedLensIndex(idx);
    if (CORE_LENS_ID_SET.has(lens.id)) {
      userTouchedPrefsRef.current = true;
      const coreId = lens.id as CoreLensId;
      setPreferredCoreLensId(recordSessionLensAffinity(coreId));
      void freshIdeasUserPrefs.recordLensAffinity(coreId).catch(() => undefined);
    }
    emitStatus(`${lens.indexTag} · ${lens.labelKo}: ${lens.headlineKo}`);
  }, [emitStatus]);

  const handleLensKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const nextIdx = resolveRovingKeyIndex(event.key, idx, latestRef.current.pipeline.activeLenses.length);
    if (nextIdx === null) return;
    event.preventDefault();
    selectLensAt(nextIdx);
    lensCardRefs.current[nextIdx]?.focus();
  }, [selectLensAt]);

  const handleClearPromotedHybrid = useCallback(() => setPromotedHybridLens(null), []);
  const handleSelectMode = useCallback((modeId: FreshIdeasMode, label: string) => {
    setActiveMode(modeId);
    emitStatus(`Fresh Ideas v2.4 모드 전환: ${label}`);
  }, [emitStatus]);
  const handleToggleCrossLabs = useCallback(() => setCrossLabsUnified((prev) => !prev), []);
  const handleToggleIncludeExtended = useCallback(() => {
    setSwapCoreWithExtended(false);
    setIncludeExtendedLens((prev) => !prev);
  }, []);
  const handleToggleSwapExtended = useCallback(() => {
    setIncludeExtendedLens(false);
    setSwapCoreWithExtended((prev) => !prev);
  }, []);

  const handleAutoUnslopDraft = useCallback(() => {
    setCustomDraft((prev) => ({
      ...prev,
      titleKo: sanitizeUnslopText(prev.titleKo),
      contentKo: sanitizeUnslopText(prev.contentKo),
      secondDocTitleKo: sanitizeUnslopText(prev.secondDocTitleKo),
      secondDocContentKo: sanitizeUnslopText(prev.secondDocContentKo),
    }));
    emitStatus("원문 초안의 금칙 부호·장식 이모지·상투어를 자동 정제했어요.");
  }, [emitStatus]);

  const handleTogglePrivacyMask = useCallback(() => {
    setPrivacyMaskEnabled((prev) => {
      const next = !prev;
      emitStatus(`전역 비식별 마스킹 ${next ? "활성화" : "해제"}`);
      return next;
    });
  }, [emitStatus]);

  const handleSelectChannelId = useCallback((nextChannelId: TargetChannelId) => {
    const cfg = latestRef.current.userConfig;
    setSelectedChannelId(nextChannelId);
    const deduped = [nextChannelId, ...cfg.preferredChannels.filter((ch) => ch !== nextChannelId)].slice(0, 4);
    persistUserConfig({ ...cfg, preferredChannels: deduped });
  }, [persistUserConfig]);

  const handleChangeRegister = useCallback((nextRegister: KoreanSpeechRegister) => {
    setSelectedRegister(nextRegister);
    persistUserConfig({ ...latestRef.current.userConfig, defaultKoreanRegister: nextRegister });
    emitStatus(`한국어 종결어미 잠금 전환: ${nextRegister}`);
  }, [emitStatus, persistUserConfig]);

  const handleToggleKoreaBridge = useCallback(() => setBridgeForeignToKorea((prev) => !prev), []);

  const handleAddBannedPhrase = useCallback((phrase: string) => {
    const cfg = latestRef.current.userConfig;
    if (cfg.extraBannedPhrases.includes(phrase)) return;
    persistUserConfig({ ...cfg, extraBannedPhrases: [...cfg.extraBannedPhrases, phrase] });
    emitStatus(`팀 금칙어 추가: ${phrase}`);
  }, [emitStatus, persistUserConfig]);

  const handleRemoveBannedPhrase = useCallback((phrase: string) => {
    const cfg = latestRef.current.userConfig;
    persistUserConfig({ ...cfg, extraBannedPhrases: cfg.extraBannedPhrases.filter((item) => item !== phrase) });
    emitStatus(`팀 금칙어 해제: ${phrase}`);
  }, [emitStatus, persistUserConfig]);

  const handleApplyPersonalExperience = useCallback((experienceKo: string) => {
    persistUserConfig({ ...latestRef.current.userConfig, personalExperienceNoteKo: experienceKo });
    emitStatus(`02번 실경험 슬롯 반영: ${experienceKo}`);
  }, [emitStatus, persistUserConfig]);

  const handleClearPersonalExperience = useCallback(() => {
    persistUserConfig({ ...latestRef.current.userConfig, personalExperienceNoteKo: "" });
    emitStatus("02번 실경험 슬롯 초기화 완료");
  }, [emitStatus, persistUserConfig]);

  const handleRunStream = useCallback(async (selectedHeadlineKey?: HeadlineVariantKey) => {
    const cur = latestRef.current;
    const allowed = cur.captureAction();
    if (!allowed) return;
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setIsStreaming(true);
    setStreamError(null);
    setStreamProgressPct(0);
    try {
      const gen = streamFreshIdeasRemixDraft({
        lens: cur.pipeline.activeLens, channelId: cur.selectedChannelId, registerOverride: cur.selectedRegister,
        bridgeForeignSourceToKorea: cur.pipeline.effectiveKoreaBridge, extraBannedPhrases: cur.userConfig.extraBannedPhrases,
        selectedHeadlineKey, signal: controller.signal, chunkDelayMs: 0,
      });
      for await (const chunk of gen) {
        if (controller.signal.aborted || !allowed()) { controller.abort(); return; }
        setStreamedText(chunk.accumulatedText);
        setStreamProgressPct(chunk.progressPct);
      }
      if (allowed() && !controller.signal.aborted) {
        emitStatus(`Fresh Ideas v2.4 스트리밍 초안 완료 (${latestRef.current.pipeline.modeBDraft.channelLabelKo})`);
      }
    } catch (cause) {
      if (allowed() && !controller.signal.aborted) setStreamError({ message: freshIdeasActionErrorMessage(cause), current: allowed });
    } finally {
      if (streamAbortRef.current === controller) { streamAbortRef.current = null; setIsStreaming(false); }
    }
  }, [emitStatus]);

  const handleStopStream = useCallback(() => { streamAbortRef.current?.abort(); setIsStreaming(false); }, []);

  const handleJumpToRecommendedLensModeB = useCallback((lensIdx: number) => {
    const cur = latestRef.current;
    const safeIdx = Math.max(0, Math.min(lensIdx, cur.pipeline.activeLenses.length - 1));
    setPromotedHybridLens(null);
    setSelectedLensIndex(safeIdx);
    setActiveMode("mode-b-channel-draft");
    emitStatus(`추천 ROI 렌즈(${cur.pipeline.roiRecommendation.indexTag})로 바로 확장해요.`);
  }, [emitStatus]);

  const handleApplyReviewFocus = useCallback((s: FreshIdeasReviewFeedbackSignal) => {
    setPromotedHybridLens(null);
    setSelectedBlindSpotAxis(s.recommendedBlindSpotAxis);
    setSelectedExtendedLensId(s.recommendedExtendedLensId);
    setSwapCoreWithExtended(false);
    setIncludeExtendedLens(true);
    setActiveMode("mode-a-5-lens");
    const idx = latestRef.current.pipeline.activeLenses.findIndex((l) => l.id === s.recommendedCoreLensId);
    if (idx >= 0) setSelectedLensIndex(idx);
    emitStatus(`6관점 검수 보완 전환: ${s.recommendedBlindSpotAxis} · ${s.recommendedExtendedLensId}`);
  }, [emitStatus]);

  const handleApplyReviewCutCount = useCallback((count: 3 | 4) => {
    setPromotedHybridLens(null);
    setSelectedLensIndex(0);
    setSwapCoreWithExtended(false);
    setActiveMode("mode-a-5-lens");
    setStoryboardCutCount(count);
  }, []);

  const handleResetToLiveSource = useCallback(() => {
    setInboundMotionFeedback(undefined);
    setCustomDraft((prev) => ({ ...prev, enabled: false, secondDocTitleKo: "", secondDocContentKo: "" }));
    emitStatus("원본 라이브 원고 바인딩 복원 완료");
  }, [emitStatus]);

  const handleSelectBlindSpotAxis = useCallback((axis: BlindSpotAxisId) => {
    setSelectedBlindSpotAxis(axis);
    emitStatus(`5축 사각지대 전환: ${axis}`);
  }, [emitStatus]);

  const handleJumpToSkillChain = useCallback((tab: ChainingTabId, route: string) => {
    requestChainTab(tab);
    setActiveMode("mode-c-ecosystem");
    emitStatus(`${route} 스킬 체인 실행실로 바로 이동했어요.`);
  }, [emitStatus, requestChainTab]);

  const handleCopyChannelDraft = useCallback((text: string) => {
    const label = latestRef.current.pipeline.modeBDraft.channelLabelKo;
    void publishWithClipboard(text, (copied) => `${label} 초안 준비 완료 (${text.length}자${copied ? " · 복사됨" : ""})`, "mode-b");
  }, [publishWithClipboard]);

  const handleNotifyModeBStatus = useCallback((noticeKo: string) => {
    setModeBCopyNoticeKo(noticeKo);
    emitStatus(noticeKo);
  }, [emitStatus]);

  const handleGenerateStoryboardFromModeB = useCallback(() => {
    const cur = latestRef.current;
    setActiveMode("mode-a-5-lens");
    void bankAndBridge.generateStoryboardForLens(cur.pipeline.activeLens, cur.storyboardCutCount);
  }, [bankAndBridge]);

  const handleChangePersistedGlossarySpec = useCallback((nextSpec: string) => {
    persistUserConfig({ ...latestRef.current.userConfig, customGlossarySpec: nextSpec });
  }, [persistUserConfig]);

  const handleRunStreamCallback = useCallback((headlineKey?: HeadlineVariantKey) => {
    void handleRunStream(headlineKey);
  }, [handleRunStream]);

  const handleClearRelayedChannelDraft = useCallback(() => setRelayedChannelDraft(null), []);

  const handlePersistVoicePrefs = useCallback((presetId: NonNullable<FreshIdeasUserConfig["voicePresetId"]>, sampleKo: string) => {
    persistUserConfig({ ...latestRef.current.userConfig, voicePresetId: presetId, customVoiceSampleKo: sampleKo });
    emitStatus(sampleKo ? "개인 문체 샘플을 로컬 설정에 저장했어요." : `보이스 프리셋 잠금 저장: ${presetId}`);
  }, [emitStatus, persistUserConfig]);

  const handleChangeSeriesPartCount = useCallback((cnt: SeriesPartCountOption) => {
    setSeriesPartCount(cnt);
    emitStatus(`연재 커리큘럼 ${cnt}부작 전환`);
  }, [emitStatus]);

  const handlePromoteHybridToModeB = useCallback((hybridLens: FreshIdeaLensCardV2) => {
    setPromotedHybridLens(hybridLens);
    setActiveMode("mode-b-channel-draft");
    emitStatus(`40/60 하이브리드 승격 완료: ${hybridLens.indexTag} ${hybridLens.labelKo}`);
  }, [emitStatus]);

  const handlePromoteHybridToStoryboard = useCallback((hybridLens: FreshIdeaLensCardV2) => {
    setPromotedHybridLens(hybridLens);
    setActiveMode("mode-a-5-lens");
    void bankAndBridge.generateStoryboardForLens(hybridLens, latestRef.current.storyboardCutCount);
  }, [bankAndBridge]);

  const handleRelayModeBToSkillChain = useCallback((req: ModeBSkillChainRelayRequest) => {
    setRelayedChannelDraft(req.relayedDraft);
    requestChainTab(req.targetTab);
    setActiveMode("mode-c-ecosystem");
    emitStatus(`${req.relayedDraft.channelLabelKo} 초안을 스킬 체이닝 실행실(${req.targetTab})로 인계했어요.`);
  }, [emitStatus, requestChainTab]);

  const handleCopySnippet = useCallback((text: string, labelKo: string) => {
    void publishWithClipboard(text, (copied) => `${labelKo} 준비 완료${copied ? " · 클립보드 복사됨" : ""}`);
  }, [publishWithClipboard]);

  const handleSelectSeriesEpisodeToModeB = useCallback((lensIdx: number) => {
    const cur = latestRef.current;
    const safeIdx = Math.max(0, Math.min(lensIdx, cur.pipeline.activeLenses.length - 1));
    setPromotedHybridLens(null);
    setSelectedLensIndex(safeIdx);
    setActiveMode("mode-b-channel-draft");
    emitStatus(`${cur.pipeline.modeC.serializedSeries.length}부작 연재 초안 전개 전환`);
  }, [emitStatus]);

  const handlePromoteSeriesEpisodeToStoryboard = useCallback((lensIdx: number) => {
    const cur = latestRef.current;
    const safeIdx = Math.max(0, Math.min(lensIdx, cur.pipeline.activeLenses.length - 1));
    const targetLens = cur.pipeline.activeLenses[safeIdx]!;
    setPromotedHybridLens(null);
    setSelectedLensIndex(safeIdx);
    setActiveMode("mode-a-5-lens");
    void bankAndBridge.generateStoryboardForLens(targetLens, cur.storyboardCutCount);
  }, [bankAndBridge]);

  return {
    captureAction, userConfig, activeMode, selectedLensIndex, promotedHybridLens, storyboardCutCount,
    seriesPartCount, privacyMaskEnabled, modeBCopyNoticeKo, selectedChannelId, selectedRegister,
    bridgeForeignToKorea, includeExtendedLens, swapCoreWithExtended, crossLabsUnified, chainTabRequest,
    relayedChannelDraft, customDraft, streamedText, streamError, streamProgressPct, isStreaming,
    savedRecords, bankError, sourceBeforeBankRecall, exportNoticeKo, bridgeEnvelope, lensCardRefs,
    episodeTelemetry, effectiveReviewFeedback, effectiveBlindSpotAxis, pipeline, activeStoryboardPacket,
    setStoryboardCutCount, setContrarianMode, setSelectedExtendedLensId, setCustomDraft, requestChainTab,
    selectLensAt, handleLensKeyDown, handleClearPromotedHybrid, handleSelectMode, handleToggleCrossLabs,
    handleToggleIncludeExtended, handleToggleSwapExtended, handleAutoUnslopDraft, handleTogglePrivacyMask,
    handleSelectChannelId, handleChangeRegister, handleToggleKoreaBridge, handleAddBannedPhrase,
    handleRemoveBannedPhrase, handleApplyPersonalExperience, handleClearPersonalExperience, handleStopStream,
    handleJumpToRecommendedLensModeB, handleApplyReviewFocus, handleApplyReviewCutCount, handleResetToLiveSource,
    handleSelectBlindSpotAxis, handleJumpToSkillChain, handleCopyChannelDraft, handleNotifyModeBStatus,
    handleGenerateStoryboardFromModeB, handleChangePersistedGlossarySpec, handleRunStreamCallback,
    handleClearRelayedChannelDraft, handlePersistVoicePrefs, handleChangeSeriesPartCount,
    handlePromoteHybridToModeB, handlePromoteHybridToStoryboard, handleRelayModeBToSkillChain,
    handleCopySnippet, handleSelectSeriesEpisodeToModeB, handlePromoteSeriesEpisodeToStoryboard,
    ...bankAndBridge,
  };
}
