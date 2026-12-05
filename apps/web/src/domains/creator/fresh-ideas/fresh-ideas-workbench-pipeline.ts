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
} from "./fresh-ideas-contracts";
import { expandLensToChannelDraft, type ExpandedChannelDraftV2 } from "./fresh-ideas-channels-localization";
import {
  parseCrossLabFreshIdeasEnvelope,
  synthesizeCrossLabsUnifiedRemix,
  type CrossLabFreshIdeasEnvelopeV2,
} from "./fresh-ideas-cross-labs-adapter";
import {
  buildFreshIdeasEpisodeSourceContentKo,
  type FreshIdeasEpisodeTelemetrySnapshot,
} from "./fresh-ideas-episode-telemetry-adapter";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
  type FreshIdeasSourceItem,
  type MultiSourceIngestionBundle,
  type ThesisDeconstructionResult,
} from "./fresh-ideas-ingest-deconstruct";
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
} from "./fresh-ideas-lenses-engine";
import {
  auditFreshIdeasQualityAndSafety,
  runFreshIdeasModeCWorkflow,
  type ModeCEcosystemBundle,
  type QualitySafetyAuditReport,
  type SeriesPartCountOption,
} from "./fresh-ideas-quality-ecosystem";
import type { StoryboardCutCountOption } from "./fresh-ideas-storyboard-seed-packet";
import type { CustomSourceDraftState } from "./FreshIdeasSourceAndDeconstructDrawer";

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

export function computeFreshIdeasWorkbenchPipeline(
  input: FreshIdeasWorkbenchPipelineInput,
): FreshIdeasWorkbenchPipelineResult {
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
    return {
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
      crossLabsTelemetryState: "live",
    };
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
      ? [...swappedBaseLenses, buildExtendedLensCardById(effectiveExtendedId, bundle, deconstruction)]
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

  return {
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
    crossLabsTelemetryState: crossLabsUnified ? "missing" : "off",
  };
}
