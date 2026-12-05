/**
 * `@unslop` 9-Pass Studio Fresh Ideas v3 Workbench Card
 * (100-Capability + Multimodal Structural Anchors + 14-Lens Storyboard Inline Edit + 40/60 Splicing + 3/5-Part Series + @skill Handoffs + Bidirectional Idea Bank).
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Layers, SlidersHorizontal } from "lucide-react";

import {
  loadFreshIdeasUserConfig, loadPreferredSessionLensId,
  recordSessionLensAffinity, saveFreshIdeasUserConfig,
  type CoreLensId, type ExtendedLensId, type FreshIdeasMode, type KoreanSpeechRegister, type TargetChannelId,
} from "./fresh-ideas-contracts";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources, type FreshIdeasSourceItem } from "./fresh-ideas-ingest-deconstruct";
import {
  applyExtendedLensSwap, buildExtendedLensCardById, EXTENDED_LENS_PACK,
  generateFiveOrthogonalLenses, recommendExtendedLensSwap, scanFiveBlindSpotAxes,
  type BlindSpotAxisId, type ContrarianIntensityMode, type FreshIdeaLensCardV2, type FreshIdeasReviewFeedbackSignal,
} from "./fresh-ideas-lenses-engine";
import { expandLensToChannelDraft } from "./fresh-ideas-channels-localization";
import {
  auditFreshIdeasQualityAndSafety, deidentifyInternalDraftText, runFreshIdeasModeCWorkflow,
  type ChainedSkillHandoffPacket, type HybridAngleFusionResult,
  type IdeaBankSpreadsheetRow, type SeriesPartCountOption,
} from "./fresh-ideas-quality-ecosystem";
import { streamFreshIdeasRemixDraft } from "./fresh-ideas-streaming-cloud-bridge";
import {
  buildStructuredGoogleDocMarkdown, extractIdeaBankSourceParts, rehydrateIdeaBankRecordForModeB, resolveRovingKeyIndex,
  sanitizeUnslopText, serializeIdeaBankCsv, serializeIdeaBankCsvWithBom, type StoredIdeaBankRecord,
} from "./fresh-ideas-workspace-export-bridge";
import { parseCrossLabFreshIdeasEnvelope, synthesizeCrossLabsUnifiedRemix, type CrossLabFreshIdeasEnvelopeV2 } from "./fresh-ideas-cross-labs-adapter";
import { buildFreshIdeasStorySeedPayload, type FreshIdeasStorySeedPayload } from "./fresh-ideas-story-seed-bridge";
import {
  buildFreshIdeasEpisodeSourceContentKo, extractEpisodeTelemetryForFreshIdeas,
  type EpisodeTelemetrySourceInput,
} from "./fresh-ideas-episode-telemetry-adapter";
import {
  applyStoryboardCutDialogueOverride,
  buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket,
  type StoryboardCutCountOption,
} from "./fresh-ideas-storyboard-seed-packet";
import { studioLocalDatabaseOwnershipBusyUserMessage } from "../studio-local-database-ownership";
import { freshIdeasIdeaBank } from "./fresh-ideas-idea-bank-repository";
import { FreshIdeasCrossSurfaceBridgeBar } from "./FreshIdeasCrossSurfaceBridgeBar";
import {
  buildFreshIdeasToPaceStoryboardSync, clearFreshIdeasInboundHandoff, loadFreshIdeasBridgeEnvelope,
  publishStoryboardToPaceBoard, subscribeFreshIdeasBridgeSync,
  type PaceToFreshIdeasHandoffPacket, type SparkToFreshIdeasHandoffPacket,
} from "./fresh-ideas-spark-pace-bridge";
import { FreshIdeasModeALensAndStoryboardPanel } from "./StudioFreshIdeasModeAPanel";
import { FreshIdeasReviewFeedbackBanner } from "./StudioFreshIdeasReviewFeedbackBanner";
import { StudioFreshIdeasQualityInspector } from "./StudioFreshIdeasQualityInspector";
import { FreshIdeasModeBChannelPanel } from "./StudioFreshIdeasV2ModeBPanel";
import {
  FreshIdeasModeCEcosystemPanel, FreshIdeasSourceAndDeconstructDrawer,
  FreshIdeasWorkbenchTopChrome, type CustomSourceDraftState,
} from "./StudioFreshIdeasV2Subpanels";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const IDEA_BANK_BUSY_MESSAGE =
  "다른 Studio 탭이 로컬 저장소를 사용 중이에요. 그 탭을 닫고 다시 열어 주세요.";
const MODE_TABS: readonly (readonly [FreshIdeasMode, string])[] = [
  ["mode-a-5-lens", "Mode A · 5대 렌즈"],
  ["mode-b-channel-draft", "Mode B · 10종 채널·스트리밍"],
  ["mode-c-ecosystem", "Mode C · 결합·OSMU·내보내기"],
];
const CORE_LENS_ID_SET = new Set<string>([
  "contrarian-take", "personal-story-hook", "data-evidence-angle", "practical-playbook", "what-they-missed",
]);
function ideaBankErrorMessage(cause: unknown, fallback: string): string {
  return studioLocalDatabaseOwnershipBusyUserMessage(cause, IDEA_BANK_BUSY_MESSAGE) ?? fallback;
}

export interface StudioFreshIdeasV2WorkbenchCardProps {
  readonly sourceTitle: string;
  readonly sourceSummaryKo: string;
  readonly sourceMetricsSummaryKo?: string;
  readonly disabled?: boolean;
  readonly crossLabsEnvelope?: CrossLabFreshIdeasEnvelopeV2;
  readonly episodeTelemetrySource?: EpisodeTelemetrySourceInput;
  readonly reviewFeedback?: FreshIdeasReviewFeedbackSignal | null;
  readonly onExportStorySeed?: (payload: FreshIdeasStorySeedPayload) => void;
  readonly onCreateStoryboardSeedPacket?: (packet: FreshIdeasThreeCutStoryboardPacket) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
}

export function StudioFreshIdeasV2WorkbenchCard({
  sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, disabled = false,
  crossLabsEnvelope, episodeTelemetrySource, reviewFeedback = null, onExportStorySeed, onCreateStoryboardSeedPacket, onStatusChange,
}: StudioFreshIdeasV2WorkbenchCardProps) {
  const [userConfig, setUserConfig] = useState(() => loadFreshIdeasUserConfig());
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
  const [customDraft, setCustomDraft] = useState<CustomSourceDraftState>(() => ({
    enabled: false, promptOrGoalKo: "", kind: sourceMetricsSummaryKo ? "sheet-csv" : "article",
    titleKo: sourceTitle, contentKo: [sourceSummaryKo, sourceMetricsSummaryKo].filter(Boolean).join("\n"),
    url: "", secondDocTitleKo: "", secondDocContentKo: "",
  }));

  const [streamedText, setStreamedText] = useState<string>("");
  const [streamProgressPct, setStreamProgressPct] = useState<number>(0);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [savedRecords, setSavedRecords] = useState<readonly StoredIdeaBankRecord[]>([]);
  const [bankError, setBankError] = useState("");
  const [sourceBeforeBankRecall, setSourceBeforeBankRecall] = useState<CustomSourceDraftState | null>(null);
  const [exportNoticeKo, setExportNoticeKo] = useState<string>("");
  const [storyboardPacketState, setStoryboardPacketState] = useState<{
    readonly key: string;
    readonly packet: FreshIdeasThreeCutStoryboardPacket;
  } | null>(null);
  const [bridgeEnvelope, setBridgeEnvelope] = useState(() => loadFreshIdeasBridgeEnvelope());
  const streamAbortRef = useRef<AbortController | null>(null);
  const modeTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const lensCardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => () => { streamAbortRef.current?.abort(); }, []);
  useEffect(() => subscribeFreshIdeasBridgeSync(() => setBridgeEnvelope(loadFreshIdeasBridgeEnvelope())), []);

  useEffect(() => {
    let active = true;
    void freshIdeasIdeaBank.list().then(
      (records) => { if (active) { setSavedRecords(records); setBankError(""); } },
      (cause: unknown) => { if (active) setBankError(ideaBankErrorMessage(cause, "아이디어 뱅크를 열지 못했어요.")); },
    );
    return () => { active = false; };
  }, []);

  const episodeTelemetry = useMemo(
    () => extractEpisodeTelemetryForFreshIdeas(episodeTelemetrySource ?? { episodeTitleKo: sourceTitle, pages: [] }),
    [episodeTelemetrySource, sourceTitle],
  );
  const effectiveBlindSpotAxis = selectedBlindSpotAxis ?? reviewFeedback?.recommendedBlindSpotAxis;

  const pipeline = useMemo(() => {
    const effectiveTitle = (customDraft.enabled ? customDraft.titleKo.trim() : "") || sourceTitle || "핵심 원문";
    const baseLiveContent = buildFreshIdeasEpisodeSourceContentKo({ sourceSummaryKo, sourceMetricsSummaryKo, telemetry: episodeTelemetry });
    const mergedLiveContent = reviewFeedback?.findingDigestLinesKo.length
      ? `${baseLiveContent}\n6관점 검수 보완: ${reviewFeedback.findingDigestLinesKo.join(" / ")}`
      : baseLiveContent;

    const sources: FreshIdeasSourceItem[] = customDraft.enabled
      ? [
          {
            id: "custom-primary", title: effectiveTitle, kind: customDraft.kind,
            content: customDraft.contentKo.trim() || mergedLiveContent, url: customDraft.url.trim() || undefined,
          },
          ...(customDraft.secondDocContentKo.trim()
            ? [{
                id: "custom-secondary", title: customDraft.secondDocTitleKo.trim() || "교차 비교 보조 원문",
                kind: "multi-doc" as const, content: customDraft.secondDocContentKo.trim(),
              }]
            : []),
        ]
      : [{
          id: "studio-bg3d-live", title: effectiveTitle,
          kind: sourceMetricsSummaryKo || !episodeTelemetry.isEmptyDocument ? "sheet-csv" : "article",
          content: mergedLiveContent,
        }];

    const bundle = ingestFreshIdeasSources(sources);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const blindSpotAxes = scanFiveBlindSpotAxes(bundle, deconstruction);
    const effectiveKoreaBridge = bridgeForeignToKorea || bundle.isForeignContext;
    const validatedCrossLabsEnvelope = crossLabsEnvelope ? parseCrossLabFreshIdeasEnvelope(crossLabsEnvelope) : null;

    if (crossLabsUnified && validatedCrossLabsEnvelope) {
      const unified = synthesizeCrossLabsUnifiedRemix(validatedCrossLabsEnvelope, {
        register: selectedRegister, preferredChannel: selectedChannelId,
        bridgeForeignSourceToKorea: effectiveKoreaBridge,
        extraBannedPhrases: userConfig.extraBannedPhrases,
        personalExperienceNoteKo: userConfig.personalExperienceNoteKo,
      });
      const activeLens = promotedHybridLens ?? unified.lenses[selectedLensIndex] ?? unified.lenses[0]!;
      const crossModeBDraft = expandLensToChannelDraft(activeLens, selectedChannelId, {
        registerOverride: selectedRegister, bridgeForeignSourceToKorea: effectiveKoreaBridge,
        extraBannedPhrases: userConfig.extraBannedPhrases,
      });
      const crossModeC = runFreshIdeasModeCWorkflow({
        sourceTitle: validatedCrossLabsEnvelope.episodeTitleKo, targetPersonaKo: "3대 랩스 통합 스튜디오 제작팀",
        lenses: unified.lenses, primaryLensIndex: Math.min(selectedLensIndex, unified.lenses.length - 1),
        preferredChannel: selectedChannelId, register: selectedRegister,
        bridgeForeignSourceToKorea: effectiveKoreaBridge, seriesPartCount,
      });
      const crossAudit = auditFreshIdeasQualityAndSafety(
        unified.lenses, crossModeBDraft.bodySectionsKo.join("\n"), bundle.preservedUrls,
        { extraBannedPhrases: userConfig.extraBannedPhrases, expectedRegister: crossModeBDraft.register },
      );
      return {
        effectiveTitle, bundle, deconstruction, blindSpotAxes, effectiveKoreaBridge,
        targetPersonaKo: "3대 랩스 통합 스튜디오 제작팀", activeLenses: unified.lenses, activeLens,
        swapRecommendation: recommendExtendedLensSwap(bundle), swapLabel: "unit-economics" as ExtendedLensId,
        modeBDraft: crossModeBDraft, modeC: crossModeC, audit: crossAudit,
        crossLabsBadgeKo: unified.summaryBadgeKo, crossLabsTelemetryState: "live" as const,
      };
    }

    const rawCoreLenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
      contrarianMode, preferredLensId: reviewFeedback?.recommendedCoreLensId ?? preferredCoreLensId,
      blindSpotAxisOverride: effectiveBlindSpotAxis, personalExperienceNoteKo: userConfig.personalExperienceNoteKo,
    });
    const swapRecommendation = recommendExtendedLensSwap(bundle);
    const effectiveExtendedId = selectedExtendedLensId ?? reviewFeedback?.recommendedExtendedLensId ?? swapRecommendation.withExtendedLensId;
    const swappedBaseLenses = swapCoreWithExtended
      ? applyExtendedLensSwap(rawCoreLenses, { ...swapRecommendation, withExtendedLensId: effectiveExtendedId }, bundle, deconstruction)
      : rawCoreLenses;
    const activeLenses = includeExtendedLens && !swapCoreWithExtended
      ? [...swappedBaseLenses, buildExtendedLensCardById(effectiveExtendedId, bundle, deconstruction)]
      : swappedBaseLenses;
    const activeLens = promotedHybridLens ?? activeLenses[selectedLensIndex] ?? activeLenses[0]!;
    const modeBDraft = expandLensToChannelDraft(activeLens, selectedChannelId, {
      registerOverride: selectedRegister, bridgeForeignSourceToKorea: effectiveKoreaBridge,
      extraBannedPhrases: userConfig.extraBannedPhrases,
    });
    const modeC = runFreshIdeasModeCWorkflow({
      sourceTitle: effectiveTitle, sourceUrl: bundle.preservedUrls[0], targetPersonaKo: bundle.targetPersonaKo,
      lenses: activeLenses, primaryLensIndex: Math.min(selectedLensIndex, activeLenses.length - 1),
      secondaryLensIndex: selectedLensIndex === 2 ? 0 : Math.min(2, activeLenses.length - 1),
      preferredChannel: selectedChannelId, register: selectedRegister,
      bridgeForeignSourceToKorea: effectiveKoreaBridge, seriesPartCount, dateIso: todayIso,
    });
    const rawCustomCorpus = customDraft.enabled
      ? [customDraft.titleKo, customDraft.contentKo, customDraft.secondDocTitleKo, customDraft.secondDocContentKo].filter(Boolean).join("\n")
      : "";
    const audit = auditFreshIdeasQualityAndSafety(
      activeLenses,
      rawCustomCorpus ? `${modeBDraft.bodySectionsKo.join("\n")}\n${rawCustomCorpus}` : modeBDraft.bodySectionsKo.join("\n"),
      bundle.preservedUrls,
      {
        sourceCorpus: rawCustomCorpus ? `${bundle.normalizedBodyText}\n${rawCustomCorpus}` : bundle.normalizedBodyText,
        extraBannedPhrases: userConfig.extraBannedPhrases,
        expectedRegister: rawCustomCorpus ? undefined : modeBDraft.register,
      },
    );

    return {
      effectiveTitle, bundle, deconstruction, blindSpotAxes, effectiveKoreaBridge,
      targetPersonaKo: bundle.targetPersonaKo, activeLenses, activeLens, swapRecommendation,
      swapLabel: effectiveExtendedId, modeBDraft, modeC, audit,
      crossLabsBadgeKo: crossLabsUnified ? "3대 랩스 통합 리믹스 · [측정 필요]" : "",
      crossLabsTelemetryState: crossLabsUnified ? ("missing" as const) : ("off" as const),
    };
  }, [
    sourceTitle, sourceSummaryKo, sourceMetricsSummaryKo, episodeTelemetry, customDraft, reviewFeedback,
    contrarianMode, preferredCoreLensId, effectiveBlindSpotAxis, includeExtendedLens,
    swapCoreWithExtended, selectedExtendedLensId, crossLabsUnified, crossLabsEnvelope,
    selectedLensIndex, promotedHybridLens, selectedChannelId, selectedRegister, bridgeForeignToKorea,
    seriesPartCount, todayIso, userConfig.extraBannedPhrases, userConfig.personalExperienceNoteKo,
  ]);

  const makeStoryboardKey = (lens: FreshIdeaLensCardV2, cutCount: StoryboardCutCountOption) =>
    [
      lens.id, lens.secondaryLensId ?? "", lens.indexTag, lens.boundExperienceKo ?? "",
      pipeline.effectiveTitle, selectedRegister, String(cutCount), episodeTelemetry.mode,
      String(episodeTelemetry.cutCount), String(episodeTelemetry.totalDialogueChars), String(episodeTelemetry.bg3dCutCount),
    ].join("|");

  const currentPacketKey = makeStoryboardKey(pipeline.activeLens, storyboardCutCount);
  const activeStoryboardPacket =
    storyboardPacketState?.key === currentPacketKey ? storyboardPacketState.packet : null;

  const selectLensAt = (idx: number) => {
    const lens = pipeline.activeLenses[idx];
    if (!lens) return;
    setPromotedHybridLens(null);
    setSelectedLensIndex(idx);
    if (CORE_LENS_ID_SET.has(lens.id)) setPreferredCoreLensId(recordSessionLensAffinity(lens.id as CoreLensId));
    onStatusChange?.(`${lens.indexTag} · ${lens.labelKo}: ${lens.headlineKo}`);
  };
  const handleModeTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const nextIdx = resolveRovingKeyIndex(event.key, idx, MODE_TABS.length);
    if (nextIdx === null) return;
    event.preventDefault();
    const [nextMode, nextLabel] = MODE_TABS[nextIdx]!;
    setActiveMode(nextMode);
    onStatusChange?.(`Fresh Ideas v2.4 모드 전환: ${nextLabel}`);
    modeTabRefs.current[nextIdx]?.focus();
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
  const handleChangeRegister = (nextRegister: KoreanSpeechRegister) => {
    setSelectedRegister(nextRegister);
    setUserConfig(saveFreshIdeasUserConfig({ ...userConfig, defaultKoreanRegister: nextRegister }));
    onStatusChange?.(`한국어 종결어미 잠금 전환: ${nextRegister}`);
  };
  const handleAddBannedPhrase = (phrase: string) => {
    if (userConfig.extraBannedPhrases.includes(phrase)) return;
    const next = saveFreshIdeasUserConfig({
      ...userConfig, extraBannedPhrases: [...userConfig.extraBannedPhrases, phrase],
    });
    setUserConfig(next);
    onStatusChange?.(`팀 금칙어 추가: ${phrase}`);
  };
  const handleRemoveBannedPhrase = (phrase: string) => {
    const next = saveFreshIdeasUserConfig({
      ...userConfig, extraBannedPhrases: userConfig.extraBannedPhrases.filter((item) => item !== phrase),
    });
    setUserConfig(next);
    onStatusChange?.(`팀 금칙어 해제: ${phrase}`);
  };
  const handleApplyPersonalExperience = (experienceKo: string) => {
    setUserConfig(saveFreshIdeasUserConfig({ ...userConfig, personalExperienceNoteKo: experienceKo }));
    onStatusChange?.(`02번 실경험 슬롯 반영: ${experienceKo}`);
  };
  const handleClearPersonalExperience = () => {
    setUserConfig(saveFreshIdeasUserConfig({ ...userConfig, personalExperienceNoteKo: "" }));
    onStatusChange?.("02번 실경험 슬롯 초기화 완료");
  };
  const handleRunStream = async () => {
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setIsStreaming(true);
    setStreamedText("");
    setStreamProgressPct(0);
    try {
      const gen = streamFreshIdeasRemixDraft({
        lens: pipeline.activeLens, channelId: selectedChannelId, registerOverride: selectedRegister,
        bridgeForeignSourceToKorea: pipeline.effectiveKoreaBridge, extraBannedPhrases: userConfig.extraBannedPhrases,
        signal: controller.signal, chunkDelayMs: 0,
      });
      for await (const chunk of gen) {
        if (controller.signal.aborted) break;
        setStreamedText(chunk.accumulatedText);
        setStreamProgressPct(chunk.progressPct);
      }
      onStatusChange?.(`Fresh Ideas v2.4 스트리밍 초안 완료 (${pipeline.modeBDraft.channelLabelKo})`);
    } finally {
      setIsStreaming(false);
    }
  };
  const handleStopStream = () => { streamAbortRef.current?.abort(); setIsStreaming(false); };

  const runIdeaBankTask = async (
    task: () => Promise<{ readonly records: readonly StoredIdeaBankRecord[]; readonly notice?: string; readonly emitStatus?: boolean }>,
    fallbackError: string, clearNotice = true,
  ) => {
    if (clearNotice) setExportNoticeKo("");
    try {
      const { records, notice, emitStatus } = await task();
      setSavedRecords(records);
      setBankError("");
      if (notice) {
        setExportNoticeKo(notice);
        if (emitStatus) onStatusChange?.(notice);
      }
    } catch (cause) {
      setBankError(ideaBankErrorMessage(cause, fallbackError));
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
    const { titleKo, url } = extractIdeaBankSourceParts(record.sourceTitleAndUrl);
    const { matchedLensIndex } = rehydrateIdeaBankRecordForModeB(record, pipeline.activeLenses);
    setSourceBeforeBankRecall(customDraft);
    setCustomDraft({
      promptOrGoalKo: "",
      enabled: true,
      kind: "self-past-post",
      titleKo,
      url,
      contentKo: record.headlineKo,
      secondDocTitleKo: "",
      secondDocContentKo: "",
    });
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
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); copied = true; }
    } catch { copied = false; }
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
    const secondaryCandidate = lens.secondaryLensId
      ? pipeline.activeLenses.find((item) => item.id === lens.secondaryLensId)
      : undefined;
    const packet = buildThreeCutStoryboardSeedPacket({
      lens, secondaryLens: secondaryCandidate, telemetry: episodeTelemetry,
      sourceTitle: pipeline.effectiveTitle, register: selectedRegister,
      preservedUrls: pipeline.bundle.preservedUrls, cutCountOption: cutCount,
    });
    setStoryboardPacketState({ key: makeStoryboardKey(lens, cutCount), packet });
    publishStoryboardToPaceBoard(buildFreshIdeasToPaceStoryboardSync(packet, lens));
    onCreateStoryboardSeedPacket?.(packet);
    const mdOut = privacyMaskEnabled ? deidentifyInternalDraftText(packet.clipboardMarkdownKo) : packet.clipboardMarkdownKo;
    await publishWithClipboard(mdOut, (copied) => `${packet.summaryKo}${copied ? " · 클립보드 복사됨" : ""}`);
  };
  const handleUpdateStoryboardCutDialogue = (cutNumber: number, nextDialogueKo: string) => {
    if (!activeStoryboardPacket) return;
    const updatedPacket = applyStoryboardCutDialogueOverride(activeStoryboardPacket, cutNumber, nextDialogueKo);
    setStoryboardPacketState({ key: currentPacketKey, packet: updatedPacket });
    onCreateStoryboardSeedPacket?.(updatedPacket);
  };
  const handleImportSparkHandoff = (spark: SparkToFreshIdeasHandoffPacket) => {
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

  return (
    <section
      data-testid="studio-fresh-ideas-v2-workbench"
      className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4 text-xs text-fg [word-break:keep-all]"
    >
      <FreshIdeasWorkbenchTopChrome
        disabled={disabled}
        promotedHybridLens={promotedHybridLens}
        privacyMaskEnabled={privacyMaskEnabled}
        audit={pipeline.audit}
        savedBankCount={savedRecords.length}
        canAutoUnslop={customDraft.enabled}
        episodeTelemetry={episodeTelemetry}
        onClearHybridLens={() => setPromotedHybridLens(null)}
        onTogglePrivacyMask={handleTogglePrivacyMask}
        onAutoUnslopDraft={handleAutoUnslopDraft}
      />

      {sourceBeforeBankRecall !== null && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel p-2">
          <span role="status">저장한 출처를 불러왔어요.</span>
          <button
            type="button"
            disabled={disabled}
            className="min-h-11 rounded-md border border-line px-3 font-medium"
            onClick={() => {
              setCustomDraft(sourceBeforeBankRecall);
              setSourceBeforeBankRecall(null);
            }}
          >
            이전 출처로 돌아가기
          </button>
        </div>
      )}

      <FreshIdeasCrossSurfaceBridgeBar
        disabled={disabled} envelope={bridgeEnvelope}
        onImportSpark={handleImportSparkHandoff}
        onDismissSpark={() => setBridgeEnvelope(clearFreshIdeasInboundHandoff("spark"))}
        onImportPace={handleImportPaceHandoff}
        onDismissPace={() => setBridgeEnvelope(clearFreshIdeasInboundHandoff("pace"))}
      />

      <FreshIdeasReviewFeedbackBanner disabled={disabled} reviewFeedback={reviewFeedback} onApplyReviewFocus={(s) => {
        setPromotedHybridLens(null); setSelectedBlindSpotAxis(s.recommendedBlindSpotAxis); setSelectedExtendedLensId(s.recommendedExtendedLensId);
        setSwapCoreWithExtended(false); setIncludeExtendedLens(true); setActiveMode("mode-a-5-lens");
        const idx = pipeline.activeLenses.findIndex((l) => l.id === s.recommendedCoreLensId); if (idx >= 0) setSelectedLensIndex(idx);
        onStatusChange?.(`6관점 검수 보완 전환: ${s.recommendedBlindSpotAxis} · ${s.recommendedExtendedLensId}`);
      }} />
      <FreshIdeasSourceAndDeconstructDrawer
        disabled={disabled} draft={customDraft} bundle={pipeline.bundle}
        deconstruction={pipeline.deconstruction} blindSpotAxes={pipeline.blindSpotAxes}
        selectedBlindSpotAxis={effectiveBlindSpotAxis} onChangeDraft={setCustomDraft}
        onResetToLiveSource={() => {
          setCustomDraft((prev) => ({ ...prev, enabled: false, secondDocTitleKo: "", secondDocContentKo: "" }));
          onStatusChange?.("원본 라이브 원고 바인딩 복원 완료");
        }}
        onSelectBlindSpotAxis={(axis) => { setSelectedBlindSpotAxis(axis); onStatusChange?.(`5축 사각지대 전환: ${axis}`); }}
      />
      <StudioFreshIdeasQualityInspector
        disabled={disabled} activeLens={pipeline.activeLens} audit={pipeline.audit}
        privacyMaskEnabled={privacyMaskEnabled} onTogglePrivacyMask={handleTogglePrivacyMask}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Fresh Ideas 실행 모드">
          {MODE_TABS.map(([modeId, label], idx) => (
            <button
              key={modeId} ref={(el) => { modeTabRefs.current[idx] = el; }}
              type="button" role="tab" aria-selected={activeMode === modeId} tabIndex={activeMode === modeId ? 0 : -1}
              disabled={disabled} data-testid={`fresh-ideas-mode-${modeId}`}
              onClick={() => { setActiveMode(modeId); onStatusChange?.(`Fresh Ideas v2.4 모드 전환: ${label}`); }}
              onKeyDown={(event) => handleModeTabKeyDown(event, idx)}
              className={`min-h-11 rounded-lg border px-3 py-1.5 text-xs font-medium ${activeMode === modeId ? "border-accent bg-raised text-fg" : "border-line bg-panel text-fg-3 hover:bg-raised"} ${MOTION_BTN}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button" disabled={disabled} aria-pressed={crossLabsUnified}
            data-testid="fresh-ideas-toggle-cross-labs"
            onClick={() => setCrossLabsUnified((prev) => !prev)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${crossLabsUnified ? "border-accent bg-raised text-fg" : "border-line bg-panel text-fg-3 hover:bg-raised"} ${MOTION_BTN}`}
          >
            <Layers size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>3대 랩스 통합 리믹스</span>
            {pipeline.crossLabsTelemetryState === "missing" && (
              <span data-testid="fresh-ideas-cross-labs-status-badge" className="rounded border border-warn/40 bg-warn/10 px-1.5 py-0.5 font-mono text-xs text-warn">[측정 필요]</span>
            )}
          </button>

          <select
            aria-label="확장 렌즈 팩 선택 (06~14)" disabled={disabled || pipeline.crossLabsTelemetryState === "live"}
            data-testid="fresh-ideas-extended-lens-select" value={pipeline.swapLabel}
            onChange={(e) => setSelectedExtendedLensId(e.target.value as ExtendedLensId)}
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg-2"
          >
            {EXTENDED_LENS_PACK.map((ext) => (<option key={ext.id} value={ext.id}>{ext.indexTag} · {ext.labelKo}</option>))}
          </select>

          <button
            type="button" disabled={disabled || pipeline.crossLabsTelemetryState === "live"}
            aria-pressed={includeExtendedLens}
            data-testid="fresh-ideas-toggle-extended-lens"
            onClick={() => { setSwapCoreWithExtended(false); setIncludeExtendedLens((prev) => !prev); }}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${includeExtendedLens ? "border-accent bg-raised text-fg" : "border-line bg-panel text-fg-3 hover:bg-raised"} ${MOTION_BTN}`}
          >
            <SlidersHorizontal size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>확장 렌즈 추가 ({pipeline.swapLabel})</span>
          </button>

          <button
            type="button" disabled={disabled || pipeline.crossLabsTelemetryState === "live"}
            aria-pressed={swapCoreWithExtended}
            data-testid="fresh-ideas-swap-extended-btn"
            onClick={() => { setIncludeExtendedLens(false); setSwapCoreWithExtended((prev) => !prev); }}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${swapCoreWithExtended ? "border-accent bg-raised text-fg" : "border-line bg-panel text-fg-3 hover:bg-raised"} ${MOTION_BTN}`}
          >
            <span>추천 스왑</span>
          </button>
        </div>
      </div>
      <div role="group" aria-label="에디토리얼 리믹스 렌즈 목록" className="grid grid-cols-1 gap-2 sm:grid-cols-5">
        {pipeline.activeLenses.map((lens, idx) => {
          const active = !promotedHybridLens && idx === selectedLensIndex;
          return (
            <button
              key={lens.id} ref={(el) => { lensCardRefs.current[idx] = el; }}
              type="button" disabled={disabled} aria-pressed={active}
              data-testid={`fresh-ideas-v2-lens-${lens.indexTag}`}
              onClick={() => selectLensAt(idx)}
              onKeyDown={(event) => handleLensKeyDown(event, idx)}
              className={`flex min-h-11 flex-col items-start justify-between gap-1 rounded-lg border p-2.5 text-left ${active ? "border-accent bg-raised text-fg" : "border-line bg-panel text-fg-2 hover:bg-raised"} ${MOTION_BTN}`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="rounded bg-card px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2">{lens.indexTag}</span>
                <span className="truncate font-mono text-xs tabular-nums text-fg-3">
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
          disabled={disabled} activeLens={pipeline.activeLens} hasPromotedHybrid={Boolean(promotedHybridLens)}
          privacyMaskEnabled={privacyMaskEnabled} crossLabsBadgeKo={pipeline.crossLabsBadgeKo}
          crossLabsTelemetryState={pipeline.crossLabsTelemetryState} targetPersonaKo={pipeline.targetPersonaKo}
          storyboardCutCount={storyboardCutCount} activeStoryboardPacket={activeStoryboardPacket}
          personalExperienceNoteKo={userConfig.personalExperienceNoteKo ?? ""}
          onSelectCutCount={setStoryboardCutCount}
          onGenerateStoryboard={() => void generateStoryboardForLens(pipeline.activeLens, storyboardCutCount)}
          onUpdateStoryboardCutDialogue={handleUpdateStoryboardCutDialogue}
          onCopyStoryboardScript={(script) =>
            void publishWithClipboard(script, (copied) => `콘티 대본 복사 준비 (${script.length}자${copied ? " · 클립보드 복사됨" : ""})`)
          }
          onApplyPersonalExperience={handleApplyPersonalExperience}
          onClearPersonalExperience={handleClearPersonalExperience}
          onSelectContrarianMode={setContrarianMode}
        />
      )}
      {activeMode === "mode-b-channel-draft" && (
        <FreshIdeasModeBChannelPanel
          disabled={disabled} selectedChannelId={selectedChannelId} selectedRegister={selectedRegister}
          bridgeForeignToKorea={bridgeForeignToKorea} privacyMaskEnabled={privacyMaskEnabled}
          extraBannedPhrases={userConfig.extraBannedPhrases} copyNoticeKo={modeBCopyNoticeKo}
          isStreaming={isStreaming} streamedText={streamedText} streamProgressPct={streamProgressPct}
          modeBDraft={pipeline.modeBDraft} onSelectChannelId={setSelectedChannelId}
          onChangeRegister={handleChangeRegister} onToggleKoreaBridge={() => setBridgeForeignToKorea((prev) => !prev)}
          onTogglePrivacyMask={handleTogglePrivacyMask}
          onCopyChannelDraft={(text) =>
            void publishWithClipboard(
              text, (copied) => `${pipeline.modeBDraft.channelLabelKo} 초안 준비 완료 (${text.length}자${copied ? " · 복사됨" : ""})`, "mode-b",
            )
          }
          onAddBannedPhrase={handleAddBannedPhrase} onRemoveBannedPhrase={handleRemoveBannedPhrase}
          onRunStream={() => void handleRunStream()} onStopStream={handleStopStream}
        />
      )}
      {activeMode === "mode-c-ecosystem" && (
        <FreshIdeasModeCEcosystemPanel
          disabled={disabled} privacyMaskEnabled={privacyMaskEnabled}
          onTogglePrivacyMask={handleTogglePrivacyMask}
          seriesPartCount={seriesPartCount}
          onChangeSeriesPartCount={(cnt) => {
            setSeriesPartCount(cnt);
            onStatusChange?.(`연재 커리큘럼 ${cnt}부작 전환`);
          }}
          onCopySkillHandoff={(pkt) => void handleCopySkillHandoff(pkt)}
          lenses={pipeline.activeLenses} modeC={pipeline.modeC}
          exportNoticeKo={exportNoticeKo} bankError={bankError}
          onImportLegacyBank={() => void handleImportLegacyBank()} onReopenBank={() => void handleReopenBank()}
          savedRecords={savedRecords} onSaveToIdeaBank={() => void handleSaveToIdeaBank()}
          onCopyDocsMarkdown={(customFusion) => void handleCopyDocsMarkdown(customFusion)}
          onExportSheetsCsv={() => void handleExportSheetsCsv()}
          onDownloadSheetsCsvFile={handleDownloadSheetsCsvFile}
          onExportFilteredBankCsv={(records) => void handleExportFilteredBankCsv(records)}
          onExportStorySeed={() => void handleExportStorySeed()}
          onExportHybridStorySeed={(hybrid) => void handleExportStorySeed(hybrid)}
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
          onRecallBankSource={handleRecallBankSource}
          onDeleteRecord={(id) => void handleDeleteBankRecord(id)}
        />
      )}
    </section>
  );
}
