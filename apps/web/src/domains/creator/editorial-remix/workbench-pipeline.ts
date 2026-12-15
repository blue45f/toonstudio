/**
 * Pure pipeline orchestrator for StudioFreshIdeasV2WorkbenchCard.
 * Synthesizes multi-source ingestion, thesis deconstruction, 5/6-lens generation,
 * Pre-Flight ROI recommendation, Mode B channel/spec draft, Mode C ecosystem bundle, and Unslop audit.
 */

import {
  type CoreLensId,
  type ExtendedLensId,
  type KoreanSpeechRegister,
  type TargetChannelId,
} from "./contracts";
import { expandLensToChannelDraft, type ExpandedChannelDraftV2 } from "./channel-drafts/korean-localization";
import {
  parseCrossLabFreshIdeasEnvelope,
  synthesizeCrossLabsUnifiedRemix,
  type CrossLabFreshIdeasEnvelopeV2,
} from "./pacing/cross-labs-telemetry-adapter";
import {
  buildFreshIdeasEpisodeSourceContentKo,
  type FreshIdeasEpisodeTelemetrySnapshot,
} from "./pacing/episode-cut-telemetry";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
  type FreshIdeasSourceItem,
  type MultiSourceIngestionBundle,
  type ThesisDeconstructionResult,
} from "./lenses/source-thesis-deconstruct";
import {
  applyExtendedLensSwap,
  buildExtendedLensCardById,
  generateFiveOrthogonalLenses,
  recommendExtendedLensSwap,
  recommendHighestRoiLens,
  scanFiveBlindSpotAxes,
  type BlindSpotAxisFinding,
  type BlindSpotAxisId,
  type ContrarianIntensityMode,
  type FreshIdeaLensCardV2,
  type FreshIdeasReviewFeedbackSignal,
  type FreshIdeasRoiRecommendation,
  type LensSwapRecommendation,
} from "./lenses/orthogonal-lenses";
import {
  auditFreshIdeasQualityAndSafety,
  runFreshIdeasModeCWorkflow,
  type ModeCEcosystemBundle,
  type QualitySafetyAuditReport,
  type SeriesPartCountOption,
} from "./channel-drafts/distribution-quality";
import type { StoryboardCutCountOption } from "./storyboard/cut-seed-packet";
import type { CustomSourceDraftState } from "./lenses/MultimodalSourceDeconstructDrawer";

export interface FreshIdeasWorkbenchPipelineInput {
  readonly sourceTitle: string;
  readonly sourceSummaryKo: string;
  readonly sourceMetricsSummaryKo?: string;
  readonly episodeTelemetry: FreshIdeasEpisodeTelemetrySnapshot;
  readonly customDraft: CustomSourceDraftState;
  readonly reviewFeedback?: FreshIdeasReviewFeedbackSignal | null;
  readonly contrarianMode: ContrarianIntensityMode;
  readonly preferredCoreLensId: CoreLensId;
  readonly selectedBlindSpotAxis?: BlindSpotAxisId;
  readonly includeExtendedLens: boolean;
  readonly swapCoreWithExtended: boolean;
  readonly selectedExtendedLensId: ExtendedLensId | null;
  readonly crossLabsUnified: boolean;
  readonly crossLabsEnvelope?: CrossLabFreshIdeasEnvelopeV2;
  readonly selectedLensIndex: number;
  readonly promotedHybridLens: FreshIdeaLensCardV2 | null;
  readonly selectedChannelId: TargetChannelId;
  readonly selectedRegister: KoreanSpeechRegister;
  readonly bridgeForeignToKorea: boolean;
  readonly seriesPartCount: SeriesPartCountOption;
  readonly dateIso?: string;
  readonly extraBannedPhrases: readonly string[];
  readonly personalExperienceNoteKo?: string;
}

export interface FreshIdeasWorkbenchPipelineResult {
  readonly effectiveTitle: string;
  readonly bundle: MultiSourceIngestionBundle;
  readonly deconstruction: ThesisDeconstructionResult;
  readonly blindSpotAxes: readonly BlindSpotAxisFinding[];
  readonly effectiveKoreaBridge: boolean;
  readonly targetPersonaKo: string;
  readonly activeLenses: readonly FreshIdeaLensCardV2[];
  readonly activeLens: FreshIdeaLensCardV2;
  readonly roiRecommendation: FreshIdeasRoiRecommendation;
  readonly swapRecommendation: LensSwapRecommendation;
  readonly swapLabel: ExtendedLensId;
  readonly modeBDraft: ExpandedChannelDraftV2;
  readonly modeC: ModeCEcosystemBundle;
  readonly audit: QualitySafetyAuditReport;
  readonly crossLabsBadgeKo: string;
  readonly crossLabsTelemetryState: "live" | "missing" | "off";
}

export function buildFreshIdeasStoryboardKey(params: {
  readonly lens: FreshIdeaLensCardV2;
  readonly cutCount: StoryboardCutCountOption;
  readonly effectiveTitle: string;
  readonly selectedRegister: KoreanSpeechRegister;
  readonly episodeTelemetry: FreshIdeasEpisodeTelemetrySnapshot;
}): string {
  const { lens, cutCount, effectiveTitle, selectedRegister, episodeTelemetry } = params;
  return [
    lens.id,
    lens.secondaryLensId ?? "",
    lens.indexTag,
    lens.boundExperienceKo ?? "",
    effectiveTitle,
    selectedRegister,
    String(cutCount),
    episodeTelemetry.mode,
    String(episodeTelemetry.cutCount),
    String(episodeTelemetry.totalDialogueChars),
    String(episodeTelemetry.bg3dCutCount),
  ].join("|");
}

interface PipelineMemoEntry {
  readonly input: FreshIdeasWorkbenchPipelineInput;
  readonly result: FreshIdeasWorkbenchPipelineResult;
}

const PIPELINE_CACHE_LIMIT = 24;
const pipelineMemoRing: PipelineMemoEntry[] = [];

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areCustomDraftsEqual(a: CustomSourceDraftState, b: CustomSourceDraftState): boolean {
  if (a === b) return true;
  return (
    a.enabled === b.enabled &&
    a.promptOrGoalKo === b.promptOrGoalKo &&
    a.kind === b.kind &&
    a.titleKo === b.titleKo &&
    a.url === b.url &&
    a.contentKo === b.contentKo &&
    a.secondDocTitleKo === b.secondDocTitleKo &&
    a.secondDocContentKo === b.secondDocContentKo
  );
}

function isSamePipelineInput(
  a: FreshIdeasWorkbenchPipelineInput,
  b: FreshIdeasWorkbenchPipelineInput,
): boolean {
  if (a === b) return true;
  return (
    a.sourceTitle === b.sourceTitle &&
    a.sourceSummaryKo === b.sourceSummaryKo &&
    a.sourceMetricsSummaryKo === b.sourceMetricsSummaryKo &&
    a.episodeTelemetry === b.episodeTelemetry &&
    areCustomDraftsEqual(a.customDraft, b.customDraft) &&
    a.reviewFeedback === b.reviewFeedback &&
    a.contrarianMode === b.contrarianMode &&
    a.preferredCoreLensId === b.preferredCoreLensId &&
    a.selectedBlindSpotAxis === b.selectedBlindSpotAxis &&
    a.includeExtendedLens === b.includeExtendedLens &&
    a.swapCoreWithExtended === b.swapCoreWithExtended &&
    a.selectedExtendedLensId === b.selectedExtendedLensId &&
    a.crossLabsUnified === b.crossLabsUnified &&
    a.crossLabsEnvelope === b.crossLabsEnvelope &&
    a.selectedLensIndex === b.selectedLensIndex &&
    a.promotedHybridLens === b.promotedHybridLens &&
    a.selectedChannelId === b.selectedChannelId &&
    a.selectedRegister === b.selectedRegister &&
    a.bridgeForeignToKorea === b.bridgeForeignToKorea &&
    a.seriesPartCount === b.seriesPartCount &&
    a.dateIso === b.dateIso &&
    a.personalExperienceNoteKo === b.personalExperienceNoteKo &&
    areStringArraysEqual(a.extraBannedPhrases, b.extraBannedPhrases)
  );
}

function cachePipelineResult(
  input: FreshIdeasWorkbenchPipelineInput,
  result: FreshIdeasWorkbenchPipelineResult,
): FreshIdeasWorkbenchPipelineResult {
  if (pipelineMemoRing.length >= PIPELINE_CACHE_LIMIT) {
    pipelineMemoRing.shift();
  }
  pipelineMemoRing.push({ input, result });
  return result;
}

export function computeFreshIdeasWorkbenchPipeline(
  input: FreshIdeasWorkbenchPipelineInput,
): FreshIdeasWorkbenchPipelineResult {
  for (let i = pipelineMemoRing.length - 1; i >= 0; i -= 1) {
    const entry = pipelineMemoRing[i]!;
    if (isSamePipelineInput(entry.input, input)) {
      return entry.result;
    }
  }

  const {
    sourceTitle,
    sourceSummaryKo,
    sourceMetricsSummaryKo,
    episodeTelemetry,
    customDraft,
    reviewFeedback = null,
    contrarianMode,
    preferredCoreLensId,
    selectedBlindSpotAxis,
    includeExtendedLens,
    swapCoreWithExtended,
    selectedExtendedLensId,
    crossLabsUnified,
    crossLabsEnvelope,
    selectedLensIndex,
    promotedHybridLens,
    selectedChannelId,
    selectedRegister,
    bridgeForeignToKorea,
    seriesPartCount,
    dateIso,
    extraBannedPhrases,
    personalExperienceNoteKo,
  } = input;

  const effectiveTitle = (customDraft.enabled ? customDraft.titleKo.trim() : "") || sourceTitle || "핵심 원문";
  const baseLiveContent = buildFreshIdeasEpisodeSourceContentKo({
    sourceSummaryKo,
    sourceMetricsSummaryKo,
    telemetry: episodeTelemetry,
  });
  const mergedLiveContent = reviewFeedback?.findingDigestLinesKo.length
    ? `${baseLiveContent}\n6관점 검수 보완: ${reviewFeedback.findingDigestLinesKo.join(" / ")}`
    : baseLiveContent;

  const sources: FreshIdeasSourceItem[] = customDraft.enabled
    ? [
        {
          id: "custom-primary",
          title: effectiveTitle,
          kind: customDraft.kind,
          content: customDraft.contentKo.trim() || mergedLiveContent,
          url: customDraft.url.trim() || undefined,
        },
        ...(customDraft.secondDocContentKo.trim()
          ? [
              {
                id: "custom-secondary",
                title: customDraft.secondDocTitleKo.trim() || "교차 비교 보조 원문",
                kind: "multi-doc" as const,
                content: customDraft.secondDocContentKo.trim(),
              },
            ]
          : []),
      ]
    : [
        {
          id: "studio-bg3d-live",
          title: effectiveTitle,
          kind: sourceMetricsSummaryKo || !episodeTelemetry.isEmptyDocument ? "sheet-csv" : "article",
          content: mergedLiveContent,
        },
      ];

  const bundle = ingestFreshIdeasSources(sources);
  const deconstruction = deconstructFreshIdeasThesis(bundle);
  const blindSpotAxes = scanFiveBlindSpotAxes(bundle, deconstruction);
  const effectiveKoreaBridge = bridgeForeignToKorea || bundle.isForeignContext;
  const validatedCrossLabsEnvelope = crossLabsEnvelope ? parseCrossLabFreshIdeasEnvelope(crossLabsEnvelope) : null;

  if (crossLabsUnified && validatedCrossLabsEnvelope) {
    const unified = synthesizeCrossLabsUnifiedRemix(validatedCrossLabsEnvelope, {
      register: selectedRegister,
      preferredChannel: selectedChannelId,
      bridgeForeignSourceToKorea: effectiveKoreaBridge,
      extraBannedPhrases,
      personalExperienceNoteKo,
    });
    const activeLens = promotedHybridLens ?? unified.lenses[selectedLensIndex] ?? unified.lenses[0]!;
    const crossModeBDraft = expandLensToChannelDraft(activeLens, selectedChannelId, {
      registerOverride: selectedRegister,
      bridgeForeignSourceToKorea: effectiveKoreaBridge,
      extraBannedPhrases,
    });
    const crossModeC = runFreshIdeasModeCWorkflow({
      sourceTitle: validatedCrossLabsEnvelope.episodeTitleKo,
      targetPersonaKo: "3대 랩스 통합 스튜디오 제작팀",
      lenses: unified.lenses,
      primaryLensIndex: Math.min(selectedLensIndex, unified.lenses.length - 1),
      preferredChannel: selectedChannelId,
      register: selectedRegister,
      bridgeForeignSourceToKorea: effectiveKoreaBridge,
      seriesPartCount,
      dateIso,
    });
    const crossAudit = auditFreshIdeasQualityAndSafety(
      unified.lenses,
      crossModeBDraft.bodySectionsKo.join("\n"),
      bundle.preservedUrls,
      { extraBannedPhrases, expectedRegister: crossModeBDraft.register },
    );
    const roiRecommendation = recommendHighestRoiLens(
      unified.lenses,
      deconstruction,
      bundle.structuralAnchors,
      episodeTelemetry,
    );
    return cachePipelineResult(
      input,
      Object.freeze({
        effectiveTitle,
        bundle,
        deconstruction,
        blindSpotAxes,
        effectiveKoreaBridge,
        targetPersonaKo: "3대 랩스 통합 스튜디오 제작팀",
        activeLenses: unified.lenses,
        activeLens,
        roiRecommendation,
        swapRecommendation: recommendExtendedLensSwap(bundle),
        swapLabel: "unit-economics",
        modeBDraft: crossModeBDraft,
        modeC: crossModeC,
        audit: crossAudit,
        crossLabsBadgeKo: unified.summaryBadgeKo,
        crossLabsTelemetryState: "live" as const,
      }),
    );
  }

  const effectiveBlindSpotAxis = selectedBlindSpotAxis ?? reviewFeedback?.recommendedBlindSpotAxis;
  const rawCoreLenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
    contrarianMode,
    preferredLensId: reviewFeedback?.recommendedCoreLensId ?? preferredCoreLensId,
    blindSpotAxisOverride: effectiveBlindSpotAxis,
    personalExperienceNoteKo,
  });
  const swapRecommendation = recommendExtendedLensSwap(bundle);
  const effectiveExtendedId =
    selectedExtendedLensId ?? reviewFeedback?.recommendedExtendedLensId ?? swapRecommendation.withExtendedLensId;
  const swappedBaseLenses = swapCoreWithExtended
    ? applyExtendedLensSwap(
        rawCoreLenses,
        { ...swapRecommendation, withExtendedLensId: effectiveExtendedId },
        bundle,
        deconstruction,
      )
    : rawCoreLenses;
  const activeLenses =
    includeExtendedLens && !swapCoreWithExtended
      ? Object.freeze([
          ...swappedBaseLenses,
          buildExtendedLensCardById(effectiveExtendedId, bundle, deconstruction),
        ])
      : swappedBaseLenses;
  const activeLens = promotedHybridLens ?? activeLenses[selectedLensIndex] ?? activeLenses[0]!;
  const modeBDraft = expandLensToChannelDraft(activeLens, selectedChannelId, {
    registerOverride: selectedRegister,
    bridgeForeignSourceToKorea: effectiveKoreaBridge,
    extraBannedPhrases,
  });
  const modeC = runFreshIdeasModeCWorkflow({
    sourceTitle: effectiveTitle,
    sourceUrl: bundle.preservedUrls[0],
    targetPersonaKo: bundle.targetPersonaKo,
    lenses: activeLenses,
    primaryLensIndex: Math.min(selectedLensIndex, activeLenses.length - 1),
    secondaryLensIndex: selectedLensIndex === 2 ? 0 : Math.min(2, activeLenses.length - 1),
    preferredChannel: selectedChannelId,
    register: selectedRegister,
    bridgeForeignSourceToKorea: effectiveKoreaBridge,
    seriesPartCount,
    dateIso,
  });
  const rawCustomCorpus = customDraft.enabled
    ? [customDraft.titleKo, customDraft.contentKo, customDraft.secondDocTitleKo, customDraft.secondDocContentKo]
        .filter(Boolean)
        .join("\n")
    : "";
  const audit = auditFreshIdeasQualityAndSafety(
    activeLenses,
    rawCustomCorpus ? `${modeBDraft.bodySectionsKo.join("\n")}\n${rawCustomCorpus}` : modeBDraft.bodySectionsKo.join("\n"),
    bundle.preservedUrls,
    {
      sourceCorpus: rawCustomCorpus ? `${bundle.normalizedBodyText}\n${rawCustomCorpus}` : bundle.normalizedBodyText,
      extraBannedPhrases,
      expectedRegister: rawCustomCorpus ? undefined : modeBDraft.register,
    },
  );
  const roiRecommendation = recommendHighestRoiLens(
    activeLenses,
    deconstruction,
    bundle.structuralAnchors,
    episodeTelemetry,
  );

  return cachePipelineResult(
    input,
    Object.freeze({
      effectiveTitle,
      bundle,
      deconstruction,
      blindSpotAxes,
      effectiveKoreaBridge,
      targetPersonaKo: bundle.targetPersonaKo,
      activeLenses,
      activeLens,
      roiRecommendation,
      swapRecommendation,
      swapLabel: effectiveExtendedId,
      modeBDraft,
      modeC,
      audit,
      crossLabsBadgeKo: crossLabsUnified ? "3대 랩스 통합 리믹스 · [측정 필요]" : "",
      crossLabsTelemetryState: crossLabsUnified ? ("missing" as const) : ("off" as const),
    }),
  );
}
