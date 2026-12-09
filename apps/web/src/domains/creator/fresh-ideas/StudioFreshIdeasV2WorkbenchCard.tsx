/**
 * `@unslop` 9-Pass Studio Fresh Ideas v3 Workbench Card
 * (100-Capability + Multimodal Structural Anchors + 14-Lens Storyboard Inline Edit + 40/60 Splicing + 3/5-Part Series + Mode B/C Skill Relay + Bidirectional Idea Bank + SQLite/OPFS Prefs Durability).
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { FreshIdeasSourceRecallNotice } from "./FreshIdeasSourceRecallNotice";
import { FreshIdeasActionAuthorityContext, freshIdeasActionErrorMessage, useFreshIdeasActionAuthority, type FreshIdeasAuthoritySource } from "./use-fresh-ideas-action-authority";

import {
  loadFreshIdeasUserConfig, loadPreferredSessionLensId, recordSessionLensAffinity, saveFreshIdeasUserConfig,
  type CoreLensId, type ExtendedLensId, type FreshIdeasMode, type FreshIdeasUserConfig, type KoreanSpeechRegister, type TargetChannelId,
} from "./fresh-ideas-contracts";
import type { HeadlineVariantKey } from "./fresh-ideas-channel-export-pack";
import type { ModeBSkillChainRelayRequest, RelayedModeBChannelDraft } from "./fresh-ideas-channel-preflight-relay";
import type { CrossLabFreshIdeasEnvelopeV2 } from "./fresh-ideas-cross-labs-adapter";
import { extractEpisodeTelemetryForFreshIdeas, type EpisodeTelemetrySourceInput } from "./fresh-ideas-episode-telemetry-adapter";
import { freshIdeasIdeaBank } from "./fresh-ideas-idea-bank-repository";
import type {
  BlindSpotAxisId, ContrarianIntensityMode, FreshIdeaLensCardV2, FreshIdeasReviewFeedbackSignal,
} from "./fresh-ideas-lenses-engine";
import type { ChainingTabId } from "./fresh-ideas-meeting-prep-engine";
import {
  deidentifyInternalDraftText,
  type ChainedSkillHandoffPacket, type HybridAngleFusionResult,
  type IdeaBankSpreadsheetRow, type SeriesPartCountOption,
} from "./fresh-ideas-quality-ecosystem";
import {
  buildFreshIdeasToPaceStoryboardSync, clearFreshIdeasInboundHandoff, loadFreshIdeasBridgeEnvelope,
  publishStoryboardToPaceBoard, subscribeFreshIdeasBridgeSync,
  type MotionToFreshIdeasHandoffPacket, type PaceToFreshIdeasHandoffPacket, type SparkToFreshIdeasHandoffPacket,
} from "./fresh-ideas-spark-pace-bridge";
import type { SerializedArcBiblePack } from "./fresh-ideas-series-arc-and-sharpen";
import { buildFreshIdeasStorySeedPayload, type FreshIdeasStorySeedPayload } from "./fresh-ideas-story-seed-bridge";
import {
  applyStoryboardCutDialogueOverride, buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket, type StoryboardCutCountOption,
} from "./fresh-ideas-storyboard-seed-packet";
import { streamFreshIdeasRemixDraft } from "./fresh-ideas-streaming-cloud-bridge";
import { freshIdeasUserPrefs } from "./fresh-ideas-user-prefs-repository";
import { buildFreshIdeasStoryboardKey, computeFreshIdeasWorkbenchPipeline } from "./fresh-ideas-workbench-pipeline";
import {
  buildIdeaBankSourceDraft, buildStructuredGoogleDocMarkdown, rehydrateIdeaBankRecordForModeB, resolveRovingKeyIndex,
  sanitizeUnslopText, serializeIdeaBankCsv, serializeIdeaBankCsvWithBom, type StoredIdeaBankRecord,
} from "./fresh-ideas-workspace-export-bridge";
import { studioLocalDatabaseOwnershipBusyUserMessage } from "../studio-local-database-ownership";
import { FreshIdeasCrossSurfaceBridgeBar } from "./FreshIdeasCrossSurfaceBridgeBar";
import { FreshIdeasModeCEcosystemPanel } from "./FreshIdeasModeCEcosystemPanel";
import { FreshIdeasSourceAndDeconstructDrawer, type CustomSourceDraftState } from "./FreshIdeasSourceAndDeconstructDrawer";
import { FreshIdeasModeALensAndStoryboardPanel } from "./StudioFreshIdeasModeAPanel";
import { FreshIdeasReviewFeedbackBanner } from "./StudioFreshIdeasReviewFeedbackBanner";
import { StudioFreshIdeasQualityInspector } from "./StudioFreshIdeasQualityInspector";
import { StudioFreshIdeasTelemetryBar } from "./StudioFreshIdeasTelemetryBar";
import { StudioFreshIdeasToolbar } from "./StudioFreshIdeasToolbar";
import { FreshIdeasModeBChannelPanel } from "./StudioFreshIdeasV2ModeBPanel";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const IDEA_BANK_BUSY_MESSAGE =
  "다른 Studio 탭이 로컬 저장소를 사용 중이에요. 그 탭을 닫고 다시 열어 주세요.";
const CORE_LENS_ID_SET = new Set<string>([
  "contrarian-take", "personal-story-hook", "data-evidence-angle", "practical-playbook", "what-they-missed",
]);
function ideaBankErrorMessage(cause: unknown, fallback: string): string {
  return studioLocalDatabaseOwnershipBusyUserMessage(cause, IDEA_BANK_BUSY_MESSAGE) ?? fallback;
}

export interface StudioFreshIdeasV2WorkbenchCardProps {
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

export function StudioFreshIdeasV2WorkbenchCard({
  sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, disabled = false,
  crossLabsEnvelope, episodeTelemetrySource, targetWorkId, reviewFeedback = null,
  onExportStorySeed, onCreateStoryboardSeedPacket, onExportSeriesArcBible, onStatusChange: notifyStatus, captureSourceAuthority,
}: StudioFreshIdeasV2WorkbenchCardProps) {
  const captureAction = useFreshIdeasActionAuthority({ projectId: targetWorkId, disabled, captureSourceAuthority });
  const onStatusChange = (notice: string) => { if (captureAction()) notifyStatus?.(notice); };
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
  const [inboundMotionFeedback, setInboundMotionFeedback] = useState<FreshIdeasReviewFeedbackSignal | null | undefined>(undefined);
  const streamAbortRef = useRef<AbortController | null>(null);
  const userTouchedPrefsRef = useRef<boolean>(false);
  const lensCardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => { if (disabled) { streamAbortRef.current?.abort(); setIsStreaming(false); } return () => { streamAbortRef.current?.abort(); }; }, [disabled, targetWorkId]);
  useEffect(() => subscribeFreshIdeasBridgeSync(() => setBridgeEnvelope(loadFreshIdeasBridgeEnvelope())), []);

  useEffect(() => {
    let active = true;
    void freshIdeasIdeaBank.list().then(
      (records) => { if (active) { setSavedRecords(records); setBankError(""); } },
      (cause: unknown) => { if (active) setBankError(ideaBankErrorMessage(cause, "아이디어 뱅크를 열지 못했어요.")); },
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

  const persistUserConfig = (nextDraft: FreshIdeasUserConfig): FreshIdeasUserConfig => {
    if (!captureAction()) return userConfig;
    userTouchedPrefsRef.current = true;
    const saved = saveFreshIdeasUserConfig(nextDraft);
    setUserConfig(saved);
    void freshIdeasUserPrefs.saveConfig(saved).catch(() => undefined);
    return saved;
  };

  const requestChainTab = (tab: ChainingTabId) => {
    setChainTabRequest((prev) => ({ tab, seq: (prev?.seq ?? 0) + 1 }));
  };

  const episodeTelemetry = useMemo(
    () => extractEpisodeTelemetryForFreshIdeas(episodeTelemetrySource ?? { episodeTitleKo: sourceTitle, pages: [] }),
    [episodeTelemetrySource, sourceTitle],
  );
  // undefined는 라이브 원고, null은 가져온 모션 회차의 검수 통과를 뜻한다.
  const effectiveReviewFeedback = inboundMotionFeedback === undefined ? reviewFeedback : inboundMotionFeedback;
  const effectiveBlindSpotAxis = selectedBlindSpotAxis ?? effectiveReviewFeedback?.recommendedBlindSpotAxis;

  const pipeline = useMemo(
    () => computeFreshIdeasWorkbenchPipeline({
      sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, episodeTelemetry, customDraft, reviewFeedback: effectiveReviewFeedback,
      contrarianMode, preferredCoreLensId, selectedBlindSpotAxis, includeExtendedLens,
      swapCoreWithExtended, selectedExtendedLensId, crossLabsUnified, crossLabsEnvelope,
      selectedLensIndex, promotedHybridLens, selectedChannelId, selectedRegister, bridgeForeignToKorea,
      seriesPartCount, dateIso: todayIso, extraBannedPhrases: userConfig.extraBannedPhrases,
      personalExperienceNoteKo: userConfig.personalExperienceNoteKo,
    }),
    [
      sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, episodeTelemetry, customDraft, effectiveReviewFeedback,
      contrarianMode, preferredCoreLensId, selectedBlindSpotAxis, includeExtendedLens,
      swapCoreWithExtended, selectedExtendedLensId, crossLabsUnified, crossLabsEnvelope,
      selectedLensIndex, promotedHybridLens, selectedChannelId, selectedRegister, bridgeForeignToKorea,
      seriesPartCount, todayIso, userConfig.extraBannedPhrases, userConfig.personalExperienceNoteKo,
    ],
  );

  const currentPacketKey = buildFreshIdeasStoryboardKey({
    lens: pipeline.activeLens, cutCount: storyboardCutCount,
    effectiveTitle: pipeline.effectiveTitle, selectedRegister, episodeTelemetry,
  });
  const activeStoryboardPacket = storyboardPacketState?.key === currentPacketKey ? storyboardPacketState.packet : null;

  const selectLensAt = (idx: number) => {
    if (!captureAction()) return;
    const lens = pipeline.activeLenses[idx];
    if (!lens) return;
    setPromotedHybridLens(null);
    setSelectedLensIndex(idx);
    if (CORE_LENS_ID_SET.has(lens.id)) {
      userTouchedPrefsRef.current = true;
      const coreId = lens.id as CoreLensId;
      setPreferredCoreLensId(recordSessionLensAffinity(coreId));
      void freshIdeasUserPrefs.recordLensAffinity(coreId).catch(() => undefined);
    }
    onStatusChange?.(`${lens.indexTag} · ${lens.labelKo}: ${lens.headlineKo}`);
  };
  const handleLensKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const nextIdx = resolveRovingKeyIndex(event.key, idx, pipeline.activeLenses.length);
    if (nextIdx === null) return;
    event.preventDefault();
    selectLensAt(nextIdx);
    lensCardRefs.current[nextIdx]?.focus();
  };
  const handleAutoUnslopDraft = () => {
    setCustomDraft((prev) => ({
      ...prev,
      titleKo: sanitizeUnslopText(prev.titleKo),
      contentKo: sanitizeUnslopText(prev.contentKo),
      secondDocTitleKo: sanitizeUnslopText(prev.secondDocTitleKo),
      secondDocContentKo: sanitizeUnslopText(prev.secondDocContentKo),
    }));
    onStatusChange?.("원문 초안의 금칙 부호·장식 이모지·상투어를 자동 정제했어요.");
  };
  const handleTogglePrivacyMask = () => {
    setPrivacyMaskEnabled((prev) => {
      const next = !prev;
      onStatusChange?.(`전역 비식별 마스킹 ${next ? "활성화" : "해제"}`);
      return next;
    });
  };
  const handleSelectChannelId = (nextChannelId: TargetChannelId) => {
    setSelectedChannelId(nextChannelId);
    const deduped = [nextChannelId, ...userConfig.preferredChannels.filter((ch) => ch !== nextChannelId)].slice(0, 4);
    persistUserConfig({ ...userConfig, preferredChannels: deduped });
  };
  const handleChangeRegister = (nextRegister: KoreanSpeechRegister) => {
    setSelectedRegister(nextRegister);
    persistUserConfig({ ...userConfig, defaultKoreanRegister: nextRegister });
    onStatusChange?.(`한국어 종결어미 잠금 전환: ${nextRegister}`);
  };
  const handleAddBannedPhrase = (phrase: string) => {
    if (userConfig.extraBannedPhrases.includes(phrase)) return;
    persistUserConfig({ ...userConfig, extraBannedPhrases: [...userConfig.extraBannedPhrases, phrase] });
    onStatusChange?.(`팀 금칙어 추가: ${phrase}`);
  };
  const handleRemoveBannedPhrase = (phrase: string) => {
    persistUserConfig({ ...userConfig, extraBannedPhrases: userConfig.extraBannedPhrases.filter((item) => item !== phrase) });
    onStatusChange?.(`팀 금칙어 해제: ${phrase}`);
  };
  const handleApplyPersonalExperience = (experienceKo: string) => {
    persistUserConfig({ ...userConfig, personalExperienceNoteKo: experienceKo });
    onStatusChange?.(`02번 실경험 슬롯 반영: ${experienceKo}`);
  };
  const handleClearPersonalExperience = () => {
    persistUserConfig({ ...userConfig, personalExperienceNoteKo: "" });
    onStatusChange?.("02번 실경험 슬롯 초기화 완료");
  };
  const handleRunStream = async (selectedHeadlineKey?: HeadlineVariantKey) => {
    const allowed = captureAction(); if (!allowed) return;
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setIsStreaming(true);
    setStreamError(null);
    setStreamProgressPct(0);
    try {
      const gen = streamFreshIdeasRemixDraft({
        lens: pipeline.activeLens, channelId: selectedChannelId, registerOverride: selectedRegister,
        bridgeForeignSourceToKorea: pipeline.effectiveKoreaBridge, extraBannedPhrases: userConfig.extraBannedPhrases,
        selectedHeadlineKey, signal: controller.signal, chunkDelayMs: 0,
      });
      for await (const chunk of gen) {
        if (controller.signal.aborted || !allowed()) { controller.abort(); return; }
        setStreamedText(chunk.accumulatedText);
        setStreamProgressPct(chunk.progressPct);
      }
      if (allowed() && !controller.signal.aborted) onStatusChange?.(`Fresh Ideas v2.4 스트리밍 초안 완료 (${pipeline.modeBDraft.channelLabelKo})`);
    } catch (cause) {
      if (allowed() && !controller.signal.aborted) setStreamError({ message: freshIdeasActionErrorMessage(cause), current: allowed });
    } finally {
      if (streamAbortRef.current === controller) { streamAbortRef.current = null; setIsStreaming(false); }
    }
  };
  const handleStopStream = () => { streamAbortRef.current?.abort(); setIsStreaming(false); };

  const runIdeaBankTask = async (
    task: () => Promise<{ readonly records: readonly StoredIdeaBankRecord[]; readonly notice?: string; readonly emitStatus?: boolean }>,
    fallbackError: string, clearNotice = true,
  ) => {
    const allowed = captureAction(); if (!allowed) return;
    if (clearNotice) setExportNoticeKo("");
    try {
      const { records, notice, emitStatus } = await task();
      if (!allowed()) return;
      setSavedRecords(records);
      setBankError("");
      if (notice) {
        setExportNoticeKo(notice);
        if (emitStatus) onStatusChange?.(notice);
      }
    } catch (cause) {
      if (allowed()) setBankError(ideaBankErrorMessage(cause, fallbackError));
    }
  };
  const handleSaveToIdeaBank = () =>
    runIdeaBankTask(async () => {
      const records = await freshIdeasIdeaBank.append(pipeline.modeC.ideaBankRows);
      return { records, notice: `로컬 아이디어 뱅크 저장 완료 (누적 ${records.length}건)`, emitStatus: true };
    }, "아이디어 뱅크에 저장하지 못했어요. 필요하면 CSV로 복사하세요.");
  const handleChangeBankStatus = (recordId: string, status: IdeaBankSpreadsheetRow["draftStatus"]) =>
    runIdeaBankTask(async () => {
      const records = await freshIdeasIdeaBank.updateStatus(recordId, status);
      return { records, notice: `아이디어 뱅크 상태 변경: ${status}`, emitStatus: true };
    }, "아이디어 뱅크 상태를 바꾸지 못했어요. 다시 시도해 주세요.");
  const handleDeleteBankRecord = (recordId: string) =>
    runIdeaBankTask(async () => {
      const records = await freshIdeasIdeaBank.remove(recordId);
      return { records, notice: `아이디어 뱅크 시드 삭제 완료 (잔여 ${records.length}건)`, emitStatus: true };
    }, "아이디어 뱅크 시드를 삭제하지 못했어요.");
  const handleRecallBankSource = (record: StoredIdeaBankRecord) => {
    const { matchedLensIndex } = rehydrateIdeaBankRecordForModeB(record, pipeline.activeLenses);
    setSourceBeforeBankRecall({ draft: customDraft, motionFeedback: inboundMotionFeedback });
    setInboundMotionFeedback(undefined);
    setCustomDraft(buildIdeaBankSourceDraft(record));
    if (matchedLensIndex !== null) setSelectedLensIndex(matchedLensIndex);
    setPromotedHybridLens(null);
    setActiveMode("mode-a-5-lens");
    onStatusChange?.("저장한 출처를 렌즈 작업으로 불러왔어요.");
  };

  const handleReopenBankRecordToModeB = (record: StoredIdeaBankRecord) => {
    const resolved = rehydrateIdeaBankRecordForModeB(record, pipeline.activeLenses);
    if (resolved.channelId) setSelectedChannelId(resolved.channelId);
    if (resolved.matchedLensIndex !== null) {
      setPromotedHybridLens(null);
      setSelectedLensIndex(resolved.matchedLensIndex);
    } else {
      setPromotedHybridLens(resolved.lens);
    }
    setActiveMode("mode-b-channel-draft");
    onStatusChange?.(`아이디어 뱅크 시드 복원 완료: ${record.lensId}`);
  };
  const handleReopenBankRecordToStoryboard = async (record: StoredIdeaBankRecord) => {
    const resolved = rehydrateIdeaBankRecordForModeB(record, pipeline.activeLenses);
    if (resolved.matchedLensIndex !== null) {
      setPromotedHybridLens(null);
      setSelectedLensIndex(resolved.matchedLensIndex);
    } else {
      setPromotedHybridLens(resolved.lens);
    }
    setActiveMode("mode-a-5-lens");
    await generateStoryboardForLens(resolved.lens, storyboardCutCount);
  };
  const handleImportLegacyBank = () =>
    runIdeaBankTask(async () => {
      const { records, imported } = await freshIdeasIdeaBank.importLegacy();
      return { records, notice: imported > 0 ? `기존 아이디어 뱅크에서 ${imported}건을 가져왔어요.` : "가져올 새 브라우저 기록이 없어요." };
    }, "기존 기록을 가져오지 못했어요. 브라우저 원본은 바뀌지 않았어요.");
  const handleReopenBank = () =>
    runIdeaBankTask(async () => {
      const { retryFailedStudioLocalDatabaseOpen } = await import("../studio-local-database-runtime");
      await retryFailedStudioLocalDatabaseOpen();
      return { records: await freshIdeasIdeaBank.list() };
    }, "아이디어 뱅크를 다시 열지 못했어요.", false);

  const publishWithClipboard = async (
    text: string, formatMessage: (copied: boolean) => string, target: "mode-c" | "mode-b" = "mode-c",
  ) => {
    const allowed = captureAction(); if (!allowed) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); copied = true; }
    } catch { copied = false; }
    if (!allowed()) return;
    const msg = formatMessage(copied);
    if (target === "mode-b") setModeBCopyNoticeKo(msg);
    else setExportNoticeKo(msg);
    onStatusChange?.(msg);
  };
  const handleCopyDocsMarkdown = async (customFusion?: HybridAngleFusionResult) => {
    const md = buildStructuredGoogleDocMarkdown(pipeline.modeC, { deidentify: privacyMaskEnabled, customFusion });
    await publishWithClipboard(
      md,
      (copied) => `Google Docs 마크다운+${pipeline.modeC.serializedSeries.length}부작 준비 (${md.length}자${privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""})`,
    );
  };
  const handleExportSheetsCsv = async () => {
    const csv = serializeIdeaBankCsv(pipeline.modeC.ideaBankRows, { deidentify: privacyMaskEnabled });
    await publishWithClipboard(csv, (copied) => `Google Sheets 7열 CSV 직렬화 완료 (${pipeline.modeC.ideaBankRows.length}행${copied ? " · 클립보드 복사됨" : ""})`);
  };
  const handleExportFilteredBankCsv = async (records: readonly StoredIdeaBankRecord[]) => {
    const csv = serializeIdeaBankCsv(records, { deidentify: privacyMaskEnabled });
    await publishWithClipboard(
      csv,
      (copied) => `필터된 아이디어 뱅크 CSV 준비 완료 (${records.length}행${privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""})`,
    );
  };
  const handleCopySkillHandoff = async (pkt: ChainedSkillHandoffPacket) => {
    const out = privacyMaskEnabled ? deidentifyInternalDraftText(pkt.promptTextKo) : pkt.promptTextKo;
    await publishWithClipboard(
      out,
      (copied) => `${pkt.badgeLabelKo} 프롬프트 준비 (${out.length}자${privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""})`,
    );
  };
  const handleDownloadSheetsCsvFile = () => {
    if (!captureAction()) return;
    const bomCsv = serializeIdeaBankCsvWithBom(pipeline.modeC.ideaBankRows, { deidentify: privacyMaskEnabled });
    try {
      const blob = new Blob([bomCsv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `fresh-ideas-bank-${pipeline.modeC.ideaBankRows[0]?.dateIso ?? "export"}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch { /* JSDOM 안전 폴백 */ }
    const msg = `UTF-8 BOM 7열 CSV 파일 준비 완료 (${pipeline.modeC.ideaBankRows.length}행)`;
    setExportNoticeKo(msg);
    onStatusChange?.(msg);
  };
  const handleExportStorySeed = async (lensOverride?: FreshIdeaLensCardV2) => {
    if (!captureAction()) return;
    const payload = buildFreshIdeasStorySeedPayload({
      sourceTitle: privacyMaskEnabled ? deidentifyInternalDraftText(pipeline.effectiveTitle) : pipeline.effectiveTitle,
      lens: lensOverride ?? pipeline.activeLens, modeC: lensOverride ? undefined : pipeline.modeC,
      lenses: pipeline.activeLenses, targetPersonaKo: pipeline.targetPersonaKo,
      register: selectedRegister, preservedUrls: pipeline.bundle.preservedUrls,
    });
    onExportStorySeed?.(payload);
    const serialized = privacyMaskEnabled ? deidentifyInternalDraftText(payload.clipboardTextKo) : payload.clipboardTextKo;
    await publishWithClipboard(serialized, (copied) => `${payload.summaryKo}${privacyMaskEnabled ? " · 비식별" : ""}${copied ? " · 클립보드 복사됨" : ""}`);
  };

  const generateStoryboardForLens = async (lens: FreshIdeaLensCardV2, cutCount: StoryboardCutCountOption) => {
    if (!captureAction()) return;
    const secondaryCandidate = lens.secondaryLensId
      ? pipeline.activeLenses.find((item) => item.id === lens.secondaryLensId)
      : undefined;
    const packet = buildThreeCutStoryboardSeedPacket({
      lens, secondaryLens: secondaryCandidate, telemetry: episodeTelemetry,
      sourceTitle: pipeline.effectiveTitle, register: selectedRegister,
      preservedUrls: pipeline.bundle.preservedUrls, cutCountOption: cutCount,
    });
    setStoryboardPacketState({
      key: buildFreshIdeasStoryboardKey({
        lens, cutCount, effectiveTitle: pipeline.effectiveTitle, selectedRegister, episodeTelemetry,
      }),
      packet,
    });
    publishStoryboardToPaceBoard(buildFreshIdeasToPaceStoryboardSync(packet, lens));
    onCreateStoryboardSeedPacket?.(packet);
    const mdOut = privacyMaskEnabled ? deidentifyInternalDraftText(packet.clipboardMarkdownKo) : packet.clipboardMarkdownKo;
    await publishWithClipboard(mdOut, (copied) => `${packet.summaryKo}${copied ? " · 클립보드 복사됨" : ""}`);
  };
  const handleUpdateStoryboardCutDialogue = (cutNumber: number, nextDialogueKo: string) => {
    if (!captureAction() || !activeStoryboardPacket) return;
    const updatedPacket = applyStoryboardCutDialogueOverride(activeStoryboardPacket, cutNumber, nextDialogueKo);
    setStoryboardPacketState({ key: currentPacketKey, packet: updatedPacket });
    onCreateStoryboardSeedPacket?.(updatedPacket);
  };
  const handleReplaceStoryboardPacket = (nextPacket: FreshIdeasThreeCutStoryboardPacket, noticeKo?: string) => {
    if (!captureAction()) return;
    setStoryboardPacketState({ key: currentPacketKey, packet: nextPacket });
    publishStoryboardToPaceBoard(buildFreshIdeasToPaceStoryboardSync(nextPacket, pipeline.activeLens));
    onCreateStoryboardSeedPacket?.(nextPacket);
    if (noticeKo) onStatusChange?.(noticeKo);
  };
  const handleImportSparkHandoff = (spark: SparkToFreshIdeasHandoffPacket) => {
    if (!captureAction()) return;
    setInboundMotionFeedback(undefined);
    setPromotedHybridLens(null);
    setCustomDraft((prev) => ({
      ...prev, enabled: true, kind: "visual-diagram",
      titleKo: spark.sourceTitleKo, contentKo: spark.sourceContentKo,
      secondDocTitleKo: "", secondDocContentKo: "",
    }));
    setSelectedLensIndex(spark.recommendedLensIndex);
    setStoryboardCutCount(spark.recommendedCutCount);
    setActiveMode("mode-a-5-lens");
    setBridgeEnvelope(clearFreshIdeasInboundHandoff("spark"));
    onStatusChange?.(`챌린지 3컷 스파크 연동 완료: ${spark.challengeTitle}`);
  };
  const handleImportPaceHandoff = (pace: PaceToFreshIdeasHandoffPacket) => {
    if (!captureAction()) return;
    setInboundMotionFeedback(undefined);
    setPromotedHybridLens(null);
    setCustomDraft((prev) => ({
      ...prev, enabled: true, kind: "sheet-csv",
      titleKo: pace.sourceTitleKo, contentKo: pace.sourceContentKo,
      secondDocTitleKo: "", secondDocContentKo: "",
    }));
    setSelectedLensIndex(pace.recommendedLensIndex);
    setStoryboardCutCount(pace.recommendedCutCount);
    setActiveMode("mode-a-5-lens");
    setBridgeEnvelope(clearFreshIdeasInboundHandoff("pace"));
    onStatusChange?.(`연재 마감 페이스 시드 연동 완료: ${pace.episodeLabel}`);
  };
  const handleImportMotionHandoff = (motion: MotionToFreshIdeasHandoffPacket) => {
    if (!captureAction()) return;
    setSourceBeforeBankRecall({ draft: customDraft, motionFeedback: inboundMotionFeedback });
    setPromotedHybridLens(null);
    setInboundMotionFeedback(motion.reviewFeedback);
    setCustomDraft((prev) => ({
      ...prev, enabled: true, kind: "youtube-transcript",
      titleKo: motion.sourceTitleKo, contentKo: motion.sourceContentKo,
      secondDocTitleKo: "", secondDocContentKo: "",
    }));
    setSelectedLensIndex(motion.recommendedLensIndex);
    setStoryboardCutCount(motion.recommendedCutCount);
    setSelectedChannelId(motion.recommendedChannelId);
    setActiveMode("mode-a-5-lens");
    setBridgeEnvelope(clearFreshIdeasInboundHandoff("motion"));
    onStatusChange?.(`모션 웹툰 회차 리믹스·홍보 시드 연동 완료: ${motion.episodeTitleKo}`);
  };
  const handlePromoteHybridToModeB = (hybridLens: FreshIdeaLensCardV2) => {
    setPromotedHybridLens(hybridLens);
    setActiveMode("mode-b-channel-draft");
    onStatusChange?.(`40/60 하이브리드 승격 완료: ${hybridLens.indexTag} ${hybridLens.labelKo}`);
  };
  const handlePromoteHybridToStoryboard = async (hybridLens: FreshIdeaLensCardV2) => {
    setPromotedHybridLens(hybridLens);
    setActiveMode("mode-a-5-lens");
    await generateStoryboardForLens(hybridLens, storyboardCutCount);
  };
  const handleRelayModeBToSkillChain = (req: ModeBSkillChainRelayRequest) => {
    setRelayedChannelDraft(req.relayedDraft);
    requestChainTab(req.targetTab);
    setActiveMode("mode-c-ecosystem");
    onStatusChange?.(`${req.relayedDraft.channelLabelKo} 초안을 스킬 체이닝 실행실(${req.targetTab})로 인계했어요.`);
  };

  return (
    <FreshIdeasActionAuthorityContext.Provider value={captureAction}>
    <section
      data-testid="studio-fresh-ideas-v2-workbench"
      className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4 text-xs text-fg [word-break:keep-all]"
    >
      {streamError?.current() ? <p role="alert" className="rounded-lg border border-line bg-panel p-3 text-sm text-fg [overflow-wrap:anywhere]">{streamError.message}</p> : null}
      <StudioFreshIdeasToolbar
        disabled={disabled} activeMode={activeMode} promotedHybridLens={promotedHybridLens}
        privacyMaskEnabled={privacyMaskEnabled} audit={pipeline.audit} savedRecordsCount={savedRecords.length}
        canAutoUnslop={customDraft.enabled} crossLabsUnified={crossLabsUnified}
        crossLabsTelemetryState={pipeline.crossLabsTelemetryState}
        includeExtendedLens={includeExtendedLens} swapCoreWithExtended={swapCoreWithExtended} swapLabel={pipeline.swapLabel}
        onClearPromotedHybrid={() => setPromotedHybridLens(null)}
        onTogglePrivacyMask={handleTogglePrivacyMask}
        onAutoUnslopDraft={handleAutoUnslopDraft}
        onSelectMode={(modeId, label) => { setActiveMode(modeId); onStatusChange?.(`Fresh Ideas v2.4 모드 전환: ${label}`); }}
        onToggleCrossLabs={() => setCrossLabsUnified((prev) => !prev)}
        onSelectExtendedLensId={setSelectedExtendedLensId}
        onToggleIncludeExtendedLens={() => { setSwapCoreWithExtended(false); setIncludeExtendedLens((prev) => !prev); }}
        onToggleSwapExtendedLens={() => { setIncludeExtendedLens(false); setSwapCoreWithExtended((prev) => !prev); }}
      >
        <StudioFreshIdeasTelemetryBar telemetry={episodeTelemetry} />
        <FreshIdeasCrossSurfaceBridgeBar
          disabled={disabled} envelope={bridgeEnvelope}
          onImportSpark={handleImportSparkHandoff}
          onDismissSpark={() => { if (captureAction()) setBridgeEnvelope(clearFreshIdeasInboundHandoff("spark")); }}
          onImportPace={handleImportPaceHandoff}
          onDismissPace={() => { if (captureAction()) setBridgeEnvelope(clearFreshIdeasInboundHandoff("pace")); }}
          onImportMotion={handleImportMotionHandoff}
          onDismissMotion={() => { if (captureAction()) setBridgeEnvelope(clearFreshIdeasInboundHandoff("motion")); }}
        />
        <FreshIdeasReviewFeedbackBanner
          disabled={disabled}
          reviewFeedback={effectiveReviewFeedback}
          onApplyReviewFocus={(s) => {
            setPromotedHybridLens(null);
            setSelectedBlindSpotAxis(s.recommendedBlindSpotAxis);
            setSelectedExtendedLensId(s.recommendedExtendedLensId);
            setSwapCoreWithExtended(false);
            setIncludeExtendedLens(true);
            setActiveMode("mode-a-5-lens");
            const idx = pipeline.activeLenses.findIndex((l) => l.id === s.recommendedCoreLensId);
            if (idx >= 0) setSelectedLensIndex(idx);
            onStatusChange?.(`6관점 검수 보완 전환: ${s.recommendedBlindSpotAxis} · ${s.recommendedExtendedLensId}`);
          }}
        />
        <FreshIdeasSourceAndDeconstructDrawer
          disabled={disabled} draft={customDraft} bundle={pipeline.bundle}
          privacyMaskEnabled={privacyMaskEnabled}
          onApplyReviewCutCount={(count) => {
            setPromotedHybridLens(null); setSelectedLensIndex(0); setSwapCoreWithExtended(false);
            setActiveMode("mode-a-5-lens"); setStoryboardCutCount(count);
          }}
          deconstruction={pipeline.deconstruction} blindSpotAxes={pipeline.blindSpotAxes}
          selectedBlindSpotAxis={effectiveBlindSpotAxis} onChangeDraft={setCustomDraft}
          onResetToLiveSource={() => {
            setInboundMotionFeedback(undefined);
            setCustomDraft((prev) => ({ ...prev, enabled: false, secondDocTitleKo: "", secondDocContentKo: "" }));
            onStatusChange?.("원본 라이브 원고 바인딩 복원 완료");
          }}
          onSelectBlindSpotAxis={(axis) => { setSelectedBlindSpotAxis(axis); onStatusChange?.(`5축 사각지대 전환: ${axis}`); }}
          onJumpToSkillChain={(tab, route) => {
            requestChainTab(tab);
            setActiveMode("mode-c-ecosystem");
            onStatusChange?.(`${route} 스킬 체인 실행실로 바로 이동했어요.`);
          }}
        />
        <StudioFreshIdeasQualityInspector
          disabled={disabled} activeLens={pipeline.activeLens} audit={pipeline.audit}
          privacyMaskEnabled={privacyMaskEnabled} onTogglePrivacyMask={handleTogglePrivacyMask}
        />
        <FreshIdeasSourceRecallNotice
          disabled={disabled}
          onUndo={sourceBeforeBankRecall === null ? undefined : () => {
            setInboundMotionFeedback(sourceBeforeBankRecall.motionFeedback);
            setCustomDraft(sourceBeforeBankRecall.draft);
            setSourceBeforeBankRecall(null);
          }}
        />
      </StudioFreshIdeasToolbar>

      <div
        role="group"
        aria-label="에디토리얼 리믹스 렌즈 목록"
        data-testid="fresh-ideas-lens-grid"
        className={`grid grid-cols-1 gap-2 ${pipeline.activeLenses.length >= 6 ? "sm:grid-cols-3 lg:grid-cols-6" : "sm:grid-cols-5"}`}
      >
        {pipeline.activeLenses.map((lens, idx) => {
          const active = !promotedHybridLens && idx === selectedLensIndex;
          return (
            <button
              key={lens.id}
              ref={(el) => { lensCardRefs.current[idx] = el; }}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`fresh-ideas-v2-lens-${lens.indexTag}`}
              onClick={() => selectLensAt(idx)}
              onKeyDown={(event) => handleLensKeyDown(event, idx)}
              className={`flex min-h-11 flex-col items-start justify-between gap-1 rounded-lg border p-2.5 text-left ${active ? "border-accent bg-raised text-fg" : "border-line bg-panel text-fg-2 hover:bg-raised"} ${MOTION_BTN}`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="shrink-0 whitespace-nowrap rounded bg-card px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2">{lens.indexTag}</span>
                <span className="min-w-0 truncate font-mono text-xs tabular-nums text-fg-3">
                  {lens.recommendedForUser ? `선호 · ${lens.effortTagKo}` : lens.effortTagKo}
                </span>
              </div>
              <span className="text-xs font-medium text-fg">{lens.labelKo}</span>
              <span className="line-clamp-1 text-xs text-fg-3">
                {privacyMaskEnabled ? deidentifyInternalDraftText(lens.headlineKo) : lens.headlineKo}
              </span>
            </button>
          );
        })}
      </div>
      {activeMode === "mode-a-5-lens" && (
        <FreshIdeasModeALensAndStoryboardPanel
          targetWorkId={targetWorkId}
          disabled={disabled} activeLens={pipeline.activeLens} hasPromotedHybrid={Boolean(promotedHybridLens)}
          privacyMaskEnabled={privacyMaskEnabled} crossLabsBadgeKo={pipeline.crossLabsBadgeKo}
          crossLabsTelemetryState={pipeline.crossLabsTelemetryState} targetPersonaKo={pipeline.targetPersonaKo}
          storyboardCutCount={storyboardCutCount} activeStoryboardPacket={activeStoryboardPacket}
          personalExperienceNoteKo={userConfig.personalExperienceNoteKo ?? ""}
          roiRecommendation={pipeline.roiRecommendation}
          onSelectCutCount={setStoryboardCutCount}
          onGenerateStoryboard={() => void generateStoryboardForLens(pipeline.activeLens, storyboardCutCount)}
          onUpdateStoryboardCutDialogue={handleUpdateStoryboardCutDialogue}
          onReplaceStoryboardPacket={handleReplaceStoryboardPacket}
          onCopyStoryboardScript={(script) =>
            void publishWithClipboard(script, (copied) => `콘티 대본 복사 준비 (${script.length}자${copied ? " · 클립보드 복사됨" : ""})`)
          }
          onApplyPersonalExperience={handleApplyPersonalExperience}
          onClearPersonalExperience={handleClearPersonalExperience}
          onSelectContrarianMode={setContrarianMode}
          onJumpToRecommendedLensModeB={(lensIdx) => {
            const safeIdx = Math.max(0, Math.min(lensIdx, pipeline.activeLenses.length - 1));
            setPromotedHybridLens(null);
            setSelectedLensIndex(safeIdx);
            setActiveMode("mode-b-channel-draft");
            onStatusChange?.(`추천 ROI 렌즈(${pipeline.roiRecommendation.indexTag})로 바로 확장해요.`);
          }}
        />
      )}
      {activeMode === "mode-b-channel-draft" && (
        <FreshIdeasModeBChannelPanel
          disabled={disabled} selectedLensIndex={selectedLensIndex}
          selectedChannelId={selectedChannelId} selectedRegister={selectedRegister}
          bridgeForeignToKorea={bridgeForeignToKorea} privacyMaskEnabled={privacyMaskEnabled}
          extraBannedPhrases={userConfig.extraBannedPhrases}
          persistedGlossarySpec={userConfig.customGlossarySpec ?? ""}
          copyNoticeKo={modeBCopyNoticeKo}
          isStreaming={isStreaming} streamedText={streamedText} streamProgressPct={streamProgressPct}
          modeBDraft={pipeline.modeBDraft} onSelectChannelId={handleSelectChannelId}
          onChangeRegister={handleChangeRegister} onToggleKoreaBridge={() => setBridgeForeignToKorea((prev) => !prev)}
          onTogglePrivacyMask={handleTogglePrivacyMask}
          onCopyChannelDraft={(text) =>
            void publishWithClipboard(
              text, (copied) => `${pipeline.modeBDraft.channelLabelKo} 초안 준비 완료 (${text.length}자${copied ? " · 복사됨" : ""})`, "mode-b",
            )
          }
          onNotifyStatus={(noticeKo) => { setModeBCopyNoticeKo(noticeKo); onStatusChange?.(noticeKo); }}
          onRelayToSkillChain={handleRelayModeBToSkillChain}
          onGenerateStoryboardFromModeB={() => {
            setActiveMode("mode-a-5-lens");
            void generateStoryboardForLens(pipeline.activeLens, storyboardCutCount);
          }}
          onChangePersistedGlossarySpec={(nextSpec) => {
            persistUserConfig({ ...userConfig, customGlossarySpec: nextSpec });
          }}
          onAddBannedPhrase={handleAddBannedPhrase} onRemoveBannedPhrase={handleRemoveBannedPhrase}
          onRunStream={(headlineKey) => void handleRunStream(headlineKey)} onStopStream={handleStopStream}
        />
      )}
      <div className={activeMode === "mode-c-ecosystem" ? "" : "hidden"} aria-hidden={activeMode !== "mode-c-ecosystem"}>
        <FreshIdeasModeCEcosystemPanel
          disabled={disabled} sourceTitle={pipeline.effectiveTitle} register={selectedRegister} storyboardCutCount={storyboardCutCount} preservedUrls={pipeline.bundle.preservedUrls}
          extraBannedPhrases={userConfig.extraBannedPhrases} requestedChainTab={chainTabRequest}
          relayedChannelDraft={relayedChannelDraft}
          persistedVoicePresetId={userConfig.voicePresetId ?? "concise-lead"}
          persistedVoiceSampleKo={userConfig.customVoiceSampleKo ?? ""}
          onClearRelayedChannelDraft={() => setRelayedChannelDraft(null)}
          onPersistVoicePrefs={(presetId, sampleKo) => {
            persistUserConfig({ ...userConfig, voicePresetId: presetId, customVoiceSampleKo: sampleKo });
            onStatusChange?.(sampleKo ? "개인 문체 샘플을 로컬 설정에 저장했어요." : `보이스 프리셋 잠금 저장: ${presetId}`);
          }}
          onRequestChainTab={requestChainTab} privacyMaskEnabled={privacyMaskEnabled}
          onTogglePrivacyMask={handleTogglePrivacyMask} seriesPartCount={seriesPartCount}
          onChangeSeriesPartCount={(cnt) => { setSeriesPartCount(cnt); onStatusChange?.(`연재 커리큘럼 ${cnt}부작 전환`); }}
          onCopySkillHandoff={(pkt) => void handleCopySkillHandoff(pkt)}
          lenses={pipeline.activeLenses} modeC={pipeline.modeC} exportNoticeKo={exportNoticeKo} bankError={bankError}
          onImportLegacyBank={() => void handleImportLegacyBank()} onReopenBank={() => void handleReopenBank()}
          savedRecords={savedRecords} onSaveToIdeaBank={() => void handleSaveToIdeaBank()}
          onCopyDocsMarkdown={(customFusion) => void handleCopyDocsMarkdown(customFusion)}
          onExportSheetsCsv={() => void handleExportSheetsCsv()}
          onDownloadSheetsCsvFile={handleDownloadSheetsCsvFile}
          onExportFilteredBankCsv={(records) => void handleExportFilteredBankCsv(records)}
          onExportStorySeed={() => void handleExportStorySeed()}
          onExportHybridStorySeed={(hybrid) => void handleExportStorySeed(hybrid)}
          onExportSeriesArcBible={onExportSeriesArcBible ? (arcPack) => {
            if (!captureAction()) return;
            onExportSeriesArcBible(arcPack);
            void publishWithClipboard(
              arcPack.arcBibleMarkdownKo,
              (copied) => `${arcPack.partCount}부작 연재 아크(${arcPack.totalArcCuts}컷) 작업대 전달 준비${copied ? " · 클립보드 복사됨" : ""}`,
            );
          } : undefined}
          onCopySnippet={(text, labelKo) =>
            void publishWithClipboard(text, (copied) => `${labelKo} 준비 완료${copied ? " · 클립보드 복사됨" : ""}`)
          }
          onPromoteHybridToModeB={handlePromoteHybridToModeB}
          onPromoteHybridToStoryboard={(hybrid) => void handlePromoteHybridToStoryboard(hybrid)}
          onSelectSeriesEpisodeToModeB={(lensIdx) => {
            const safeIdx = Math.max(0, Math.min(lensIdx, pipeline.activeLenses.length - 1));
            setPromotedHybridLens(null);
            setSelectedLensIndex(safeIdx);
            setActiveMode("mode-b-channel-draft");
            onStatusChange?.(`${pipeline.modeC.serializedSeries.length}부작 연재 초안 전개 전환`);
          }}
          onPromoteSeriesEpisodeToStoryboard={(lensIdx) => {
            const safeIdx = Math.max(0, Math.min(lensIdx, pipeline.activeLenses.length - 1));
            const targetLens = pipeline.activeLenses[safeIdx]!;
            setPromotedHybridLens(null);
            setSelectedLensIndex(safeIdx);
            setActiveMode("mode-a-5-lens");
            void generateStoryboardForLens(targetLens, storyboardCutCount);
          }}
          onChangeRecordStatus={(id, status) => void handleChangeBankStatus(id, status)}
          onReopenRecordToModeB={handleReopenBankRecordToModeB}
          onReopenRecordToStoryboard={(rec) => void handleReopenBankRecordToStoryboard(rec)}
          onRecallBankSource={handleRecallBankSource}
          onDeleteRecord={(id) => void handleDeleteBankRecord(id)}
        />
      </div>
    </section>
    </FreshIdeasActionAuthorityContext.Provider>
  );
}
