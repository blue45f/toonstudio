/**
 * 플랫폼 출고 마스터 PKZIP 보조 분석·기획·오디오·연출 산출물 카탈로그 빌더.
 *
 * `story-platform-submission-zip.ts`를 450줄 상한 아래로 깔끔하게 유지하면서
 * 서사·연출·음향·정산·글로벌 로컬라이제이션 부속 산출물 엔트리를 직렬화한다.
 */
import { exportAllenAlibiProofTableTsv, verifyEpisodeAllenAlibiTimeline } from "./story-allen-alibi-timeline-verifier";
import { exportBalloonTailAttributionSvg } from "./story-balloon-tail-pointer-collision-solver";
import type { PlotrDocumentState, StoryThreeDBlockingState } from "./story-beat-types";
import { compileEpisodeC2paJumbfManifestBytes } from "./story-c2pa-jumbf-manifest-packager";
import { buildEpisodeFountainScreenplay } from "./story-character-dialogue-network";
import { analyzeCharacterIdiolectAndTriads, exportCastIdiolectAndTriadTsv } from "./story-character-idiolect-triad-balance";
import { buildVoiceActorDubbingCueSheetTsv } from "./story-character-prosody-tableread";
import { auditChekhovForeshadowingLedger, exportChekhovForeshadowLedgerMarkdown } from "./story-chekhov-foreshadow-payoff-ledger";
import { exportOverheadFloorplanCameraPlotSvg } from "./story-cinematography-axis-jumpcut-director";
import { exportCvdDichromacyProofSheetSvg } from "./story-colorblind-cvd-accessibility-auditor";
import { exportPublicPreviewSpoilerAuditJson } from "./story-compliance-platform-badge-spoiler-auditor";
import { exportEpisodeIpClearanceLedgerJson } from "./story-copyright-ip-bible-clearance-ledger";
import { exportCoverTitleSafezoneBlueprintSvg } from "./story-cover-title-typography-safezone-planner";
import { exportStudioCallSheetCsv, exportStudioCpmGanttSvg, scheduleStudioCpmPipeline } from "./story-cpm-gantt-pipeline-scheduler";
import { exportCrossFormatSafeReticleSvg } from "./story-cross-format-safe-aspect-adapter";
import { exportEpisodeGoldenSpiralArmaturesSvg } from "./story-cut-golden-spiral-armature-composer";
import { analyzePanelTransitionTaxonomy, exportPanelTransitionTaxonomySvg } from "./story-cut-transition-taxonomy-balancer";
import { exportDialogueCadenceOverlapSvg } from "./story-dialogue-interruption-overlap-orchestrator";
import { analyzeDialoguePageRankSociogram, exportCharacterSociogramSvg } from "./story-dialogue-pagerank-sociogram";
import { analyzeScriptTurnTakingCadence, exportDialogueTurnCadenceChartSvg } from "./story-dialogue-stichomythia-turntaking-solver";
import { analyzeDialogueSubtextAndConflict, exportDialogueConflictSpectrumSvg } from "./story-dialogue-subtext-conflict-analyzer";
import { analyzeEnsemblePresenceAndColdStreaks, exportEnsemblePresenceTimelineMatrixSvg } from "./story-ensemble-presence-coldstreak-analyzer";
import { auditEpistemicKnowledgeAndIrony, exportEpistemicKnowledgeMatrixSvg } from "./story-epistemic-knowledge-auditor";
import { analyzeZeigarnikBingeOpenLoops, exportZeigarnikOpenLoopChartSvg } from "./story-episode-binge-cliffhanger-entropy";
import { exportEpisodeShotVarietyMatrixTsv } from "./story-episode-shot-rhythm-variety-director";
import { exportEyelineShotReverseDiagramSvg } from "./story-eyeline-screen-direction-auditor";
import { analyzeBiomechanicalThumbAndFoldableBreakpoints, exportMultiFormFactorViewportMatrixSvg } from "./story-fitts-thumb-ergonomics-and-svg-slices";
import { exportFoaAmbixSoundfieldRadarSvg, synthesizeFoaAmbixTimelineWav } from "./story-foa-ambix-spatial-audio-synthesizer";
import { exportFoleySpottingSheetTsv, extractFoleySpottingCues } from "./story-foley-footstep-cloth-cue-synthesizer";
import { exportPlatformUploadSlicePlanJson } from "./story-format-platform-upload-slice-planner";
import { exportFormatDwellMonetizationJson } from "./story-format-reading-dwell-slot-planner";
import { exportFourierDramaturgySpectrumSvg } from "./story-fourier-dramaturgy-harmonizer";
import { exportGenreTropeFreshnessJson } from "./story-genre-trope-subversion-freshness-planner";
import { compileGlobalSimulpubXliff12 } from "./story-global-localization-xliff-exporter";
import { analyzeBayesianSuspenseAndSurpriseArc, exportBayesianSuspenseSurpriseChartSvg } from "./story-information-surprise-bayesian-arc";
import { analyzeAndAutoDuckTimelineDialogueMix, exportSidechainDuckingEnvelopeSvg } from "./story-itu-bs1770-dialogue-autoducker";
import { exportKoreanHonorificMatrixTsv } from "./story-korean-honorific-register-matrix";
import { buildGlobalLetteringLocalizationTsv } from "./story-localization-vtt-exporter";
import { exportEditorialPitchSynopsisMarkdown } from "./story-logline-beat-architecture-planner";
import { exportMindmapToGraphvizDot } from "./story-mindmap-betweenness-articulation-dot";
import { exportMindmapMysteryFairPlayMarkdown } from "./story-mindmap-mystery-clue-fairplay-auditor";
import { exportMindmapBranchBalanceJson } from "./story-mindmap-narrative-entropy-pacing-balancer";
import { compileMindmapOpml20Xml } from "./story-mindmap-opml-archetype-synthesizer";
import { exportMindmapSmallWorldJson } from "./story-mindmap-smallworld-watts-strogatz";
import { exportMindmapToGraphMlXml } from "./story-mindmap-spectral-laplacian";
import { exportMindmapToJsonCanvas10 } from "./story-mindmap-tutte-barycentric-embedder";
import { analyzeMobileSaccadeEyeFlow } from "./story-mobile-saccade-heatmap";
import { MAX_MOVIE_AUDIO_SECONDS } from "./story-movie-audio-wav";
import { compileMovieAudioCueIndexSheet } from "./story-movie-breath-pause-cue-master";
import { exportHaasStereoStageJson } from "./story-movie-haas-precedence-stereo-stage";
import { exportEarFatigueSafetyJson } from "./story-movie-headphone-ear-fatigue-limiter";
import { compileMovieLeitmotifMidiBytes } from "./story-movie-leitmotif-midi-composer";
import { exportSabineRoomAcousticsJson } from "./story-movie-room-impulse-reverb-convolver";
import { exportShutterSakugaTimingJson } from "./story-movie-shutter-sakuga-impact-director";
import { type StoryMovieTimelineState, totalMovieTimelineDurationSec } from "./story-movie-timeline";
import { exportFourEpisodeMiniArcBlueprintJson } from "./story-multi-episode-arc-cliffhanger-planner";
import { exportEpisodeColorScriptDtcgTokensJson } from "./story-oklch-color-script-bible-exporter";
import { exportVendorHandoffSlaJson } from "./story-outsourcing-vendor-sla-qc-scorecard";
import { exportPanelHeightHierarchySvg } from "./story-panel-aspect-dramatic-weight-composer";
import { exportPertRiskSCurveSvg, simulateStudioPertDeadlineRisk } from "./story-pert-deadline-monte-carlo";
import { exportAntagonistMirrorFoilJson } from "./story-premise-antagonist-mirror-foil-architect";
import { exportPremiseKishotenketsuBlueprintJson } from "./story-premise-kishotenketsu-hook-expander";
import { exportDramaticIronySubtextJson } from "./story-premise-subtext-irony-hook-composer";
import { exportTickingClockStakesJson } from "./story-premise-ticking-clock-stakes-architect";
import { auditEpisodePlatformCompliance } from "./story-platform-compliance-auditor";
import type { ZipArchiveInputEntry } from "./story-platform-submission-zip";
import { estimateEpisodeProductionWorkload } from "./story-production-workload-estimator";
import { exportStudioRcpspAndEvmDashboardSvg, solveStudioRcpspAndEarnedValue } from "./story-rcpsp-budget-evm-optimizer";
import { exportCreatorPostscriptAndPollCardSvg } from "./story-reader-engagement-comment-predictor";
import { auditIntraSceneKelvinContinuity, exportSceneKelvinContinuityTsv } from "./story-scene-lighting-continuity-kelvin-auditor";
import { exportScenesShowDontTellMarkdown } from "./story-scene-show-dont-tell-externalizer";
import { exportScriveningsInMediasResMarkdown } from "./story-scrivenings-in-medias-res-trimmer";
import { exportScriveningsMruAuditMarkdown } from "./story-scrivenings-mru-stimulus-reaction-fixer";
import { exportVerticalScrollPacingStripSvg, simulateWebtoonThumbScrollKinematics } from "./story-scroll-velocity-gutter-director";
import { exportSeasonBufferRunwaySvg, simulateSeasonBufferAndErgonomics } from "./story-season-manuscript-buffer-ergonomics";
import { auditScriptSensoryModalities, exportSensoryModalityRadarSvg } from "./story-sensory-modality-cinematic-enricher";
import { exportCatharsisStressValveSvg } from "./story-serial-binge-fatigue-catharsis-simulator";
import { exportEpisodeVectorSfxDecalSheetSvg } from "./story-sfx-vector-lettering-composer";
import { exportShortsFirst3SecLoopJson } from "./story-shorts-hook-retention-first3sec-director";
import { exportMovieSplitEditScheduleJson } from "./story-shorts-jcut-lcut-transition-planner";
import { auditSpatialPropAndChronologyState, exportSceneStateContinuityTableTsv } from "./story-spatial-continuity-prop-tracker";
import { analyzeCreatorErgonomicSprints, exportCreatorErgonomicSprintTsv } from "./story-studio-ergonomic-rsi-pomodoro-planner";
import { exportStudioMgRsSettlementTsv, simulateStudioMgRsSettlement } from "./story-studio-mg-rs-settlement-simulator";
import { exportSubwayTimelineToIcs } from "./story-subway-causality-solver";
import { exportGenetteAnachronyBraidSvg } from "./story-subway-crossing-minimization-optimizer";
import { exportSubwayEpisodeCurtainDropsSvg } from "./story-subway-episode-curtain-cliffhanger-planner";
import { exportSubwayPowerShiftSvg } from "./story-subway-faction-power-shift-ledger";
import { exportSubwayTrackPresenceHeatmapSvg } from "./story-subway-track-absence-gap-reweaver";
import { exportSubwayWorldAtlasGeoJson } from "./story-subway-geodesic-world-atlas";
import { exportSubwayMermaidTimelineMd } from "./story-subway-bplot-convergence-analyzer";
import { exportTankobonCoverSpineWrapSvg, exportTankobonImpositionBlueprintJson } from "./story-tankobon-imposition-spine-planner";
import { exportThreeDHeadroomLeadRoomGuideSvg } from "./story-three-d-headroom-leadroom-composer";
import { exportBalloonApcaContrastJson } from "./story-wcag-apca-balloon-contrast-auditor";
import { exportWebnovelAdaptationDiffReportMd } from "./story-webnovel-monologue-externalizer";
import { optimizeWeibullPaywallCohortAb } from "./story-weibull-paywall-ab-optimizer";

const DEFAULT_STAGE_BLOCKING: StoryThreeDBlockingState = {
  actors: [
    { id: "actor-a", labelKo: "주연 A", x: -0.6, z: 0.4 },
    { id: "actor-b", labelKo: "상대 B", x: 0.7, z: -0.3 },
  ],
  cameraAzimuthDeg: 32,
  cameraElevationDeg: 8,
  focalLengthMm: 45,
};

/** 소리를 합성해서 재는 자료. 합성은 2분까지만 되므로 그보다 긴 회차에서는 이 자료만 빠진다. */
const SOUND_MEASURED_PATHS = [
  "nle/dialogue-sidechain-autoduck.svg",
  "nle/episode-soundfield-ambix-radar.svg",
  "nle/episode-ear-fatigue-safety.json",
] as const;

export function omittedSoundPathsFor(timeline: StoryMovieTimelineState): readonly string[] {
  return totalMovieTimelineDurationSec(timeline) > MAX_MOVIE_AUDIO_SECONDS ? SOUND_MEASURED_PATHS : [];
}

export function buildSubmissionAnalyticCatalogEntries(
  doc: PlotrDocumentState,
  timeline: StoryMovieTimelineState,
): ZipArchiveInputEntry[] {
  const encoder = new TextEncoder();
  const epistemicAudit = auditEpistemicKnowledgeAndIrony(doc);
  const cpmSchedule = scheduleStudioCpmPipeline(doc);
  const stage3d = doc.cuts.find((c) => c.blocking3d)?.blocking3d ?? DEFAULT_STAGE_BLOCKING;
  const omitted = omittedSoundPathsFor(timeline);
  const measured = (path: (typeof SOUND_MEASURED_PATHS)[number], measure: () => string): ZipArchiveInputEntry[] =>
    omitted.includes(path) ? [] : [{ path, bytes: encoder.encode(measure()) }];

  return [
    { path: "mindmap/story-mindmap.graphml", bytes: encoder.encode(exportMindmapToGraphMlXml(doc.title, doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "mindmap/story-mindmap.canvas", bytes: encoder.encode(exportMindmapToJsonCanvas10(doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "mindmap/story-mindmap.dot", bytes: encoder.encode(exportMindmapToGraphvizDot(doc.title, doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "mindmap/story-mindmap-outline.opml", bytes: encoder.encode(compileMindmapOpml20Xml({ documentTitle: doc.title, nodes: doc.spatialBoard.nodes, arrows: doc.spatialBoard.arrows }).opmlXml) },
    { path: "mindmap/story-mindmap-smallworld.json", bytes: encoder.encode(exportMindmapSmallWorldJson(doc.title, doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "mindmap/story-mindmap-branch-balance.json", bytes: encoder.encode(exportMindmapBranchBalanceJson(doc.title, doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "mindmap/mystery-fairplay-audit.md", bytes: encoder.encode(exportMindmapMysteryFairPlayMarkdown(doc.title, doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "world/world-atlas.geojson", bytes: encoder.encode(exportSubwayWorldAtlasGeoJson(doc.subwayTimeline)) },
    { path: "world/subway-anachrony-braid.svg", bytes: encoder.encode(exportGenetteAnachronyBraidSvg(doc.subwayTimeline)) },
    { path: "world/subway-bplot-convergence-mermaid.md", bytes: encoder.encode(exportSubwayMermaidTimelineMd(doc.subwayTimeline)) },
    { path: "world/subway-track-power-shift.svg", bytes: encoder.encode(exportSubwayPowerShiftSvg(doc.subwayTimeline)) },
    { path: "world/subway-episode-curtain-drops.svg", bytes: encoder.encode(exportSubwayEpisodeCurtainDropsSvg(doc.subwayTimeline)) },
    { path: "world/subway-track-presence-heatmap.svg", bytes: encoder.encode(exportSubwayTrackPresenceHeatmapSvg(doc.subwayTimeline)) },
    { path: "manifest/character-pagerank-sociogram.svg", bytes: encoder.encode(exportCharacterSociogramSvg(doc.title, analyzeDialoguePageRankSociogram(doc))) },
    { path: "manifest/bayesian-suspense-surprise.svg", bytes: encoder.encode(exportBayesianSuspenseSurpriseChartSvg(doc.title, analyzeBayesianSuspenseAndSurpriseArc(doc))) },
    { path: "schedule/episode-release-calendar.ics", bytes: encoder.encode(exportSubwayTimelineToIcs(doc.subwayTimeline)) },
    { path: "director/camera-floorplan-180axis.svg", bytes: encoder.encode(exportOverheadFloorplanCameraPlotSvg(doc.title, doc)) },
    { path: "director/three-d-headroom-leadroom-guide.svg", bytes: encoder.encode(exportThreeDHeadroomLeadRoomGuideSvg(stage3d)) },
    { path: "director/episode-golden-spiral-armatures.svg", bytes: encoder.encode(exportEpisodeGoldenSpiralArmaturesSvg(doc)) },
    { path: "director/scroll-kinematics-pacing.svg", bytes: encoder.encode(exportVerticalScrollPacingStripSvg(doc.title, simulateWebtoonThumbScrollKinematics(doc))) },
    { path: "director/script-supervisor-continuity.tsv", bytes: encoder.encode(exportSceneStateContinuityTableTsv(auditSpatialPropAndChronologyState(doc))) },
    { path: "director/allen-alibi-verification.tsv", bytes: encoder.encode(exportAllenAlibiProofTableTsv(verifyEpisodeAllenAlibiTimeline(doc))) },
    { path: "pitch/kishotenketsu-4cut-seed.json", bytes: encoder.encode(exportPremiseKishotenketsuBlueprintJson(doc.helper.logline || doc.title)) },
    { path: "pitch/genre-trope-freshness-matrix.json", bytes: encoder.encode(exportGenreTropeFreshnessJson(doc)) },
    { path: "pitch/antagonist-mirror-foil-matrix.json", bytes: encoder.encode(exportAntagonistMirrorFoilJson(doc.helper.logline || doc.title)) },
    { path: "pitch/cover-title-typography-safezone.svg", bytes: encoder.encode(exportCoverTitleSafezoneBlueprintSvg(doc.format, doc.title)) },
    { path: "pitch/dramatic-irony-subtext-seed.json", bytes: encoder.encode(exportDramaticIronySubtextJson(doc.helper.logline || doc.title)) },
    { path: "pitch/ticking-clock-stakes-blueprint.json", bytes: encoder.encode(exportTickingClockStakesJson(doc.helper.logline || doc.title)) },
    { path: "director/eyeline-shot-reverse-diagram.svg", bytes: encoder.encode(exportEyelineShotReverseDiagramSvg(doc.title, doc)) },
    { path: "director/panel-transition-taxonomy.svg", bytes: encoder.encode(exportPanelTransitionTaxonomySvg(doc.title, analyzePanelTransitionTaxonomy(doc))) },
    { path: "director/panel-height-hierarchy.svg", bytes: encoder.encode(exportPanelHeightHierarchySvg(doc.title, doc)) },
    { path: "director/episode-shot-variety-matrix.tsv", bytes: encoder.encode(exportEpisodeShotVarietyMatrixTsv(doc)) },
    { path: "director/cross-format-aspect-safe-guide.svg", bytes: encoder.encode(exportCrossFormatSafeReticleSvg(doc.format)) },
    { path: "director/multiform-foldable-viewport-qa.svg", bytes: encoder.encode(exportMultiFormFactorViewportMatrixSvg(doc.title, analyzeBiomechanicalThumbAndFoldableBreakpoints(doc))) },
    { path: "lettering/episode-vector-sfx-sheet.svg", bytes: encoder.encode(exportEpisodeVectorSfxDecalSheetSvg(doc)) },
    { path: "lettering/balloon-tail-attribution.svg", bytes: encoder.encode(exportBalloonTailAttributionSvg(doc)) },
    { path: "print/tankobon-cover-spine-template.svg", bytes: encoder.encode(exportTankobonCoverSpineWrapSvg(doc)) },
    { path: "print/tankobon-imposition-plan.json", bytes: encoder.encode(exportTankobonImpositionBlueprintJson(doc)) },
    { path: "schedule/season-save-buffer-runway.svg", bytes: encoder.encode(exportSeasonBufferRunwaySvg(doc.title, simulateSeasonBufferAndErgonomics(doc))) },
    { path: "schedule/four-episode-mini-arc.json", bytes: encoder.encode(exportFourEpisodeMiniArcBlueprintJson(doc)) },
    { path: "schedule/studio-cpm-gantt.svg", bytes: encoder.encode(exportStudioCpmGanttSvg(doc.title, cpmSchedule)) },
    { path: "schedule/studio-pert-risk-scurve.svg", bytes: encoder.encode(exportPertRiskSCurveSvg(doc.title, simulateStudioPertDeadlineRisk(doc, { cpmReport: cpmSchedule }))) },
    { path: "schedule/studio-rcpsp-evm-dashboard.svg", bytes: encoder.encode(exportStudioRcpspAndEvmDashboardSvg(doc.title, solveStudioRcpspAndEarnedValue(doc, { cpmReport: cpmSchedule }))) },
    { path: "schedule/studio-callsheet.csv", bytes: encoder.encode(exportStudioCallSheetCsv(cpmSchedule)) },
    { path: "schedule/studio-mg-rs-settlement.tsv", bytes: encoder.encode(exportStudioMgRsSettlementTsv(simulateStudioMgRsSettlement(doc))) },
    { path: "schedule/vendor-handoff-sla-scorecard.json", bytes: encoder.encode(exportVendorHandoffSlaJson(doc)) },
    { path: "schedule/creator-ergonomic-sprint-plan.tsv", bytes: encoder.encode(exportCreatorErgonomicSprintTsv(analyzeCreatorErgonomicSprints(doc))) },
    { path: "script/episode-pitch-synopsis.md", bytes: encoder.encode(exportEditorialPitchSynopsisMarkdown(doc)) },
    { path: "script/scenes-show-dont-tell.md", bytes: encoder.encode(exportScenesShowDontTellMarkdown(doc.title, doc.scenes)) },
    { path: "script/scrivenings-mru-causality-audit.md", bytes: encoder.encode(exportScriveningsMruAuditMarkdown(doc.title, doc.scenes)) },
    { path: "script/scrivenings-in-medias-res-audit.md", bytes: encoder.encode(exportScriveningsInMediasResMarkdown(doc.title, doc.scenes)) },
    { path: "script/webnovel-adaptation-audit.md", bytes: encoder.encode(exportWebnovelAdaptationDiffReportMd(doc.title, doc.rawScript, doc.format)) },
    { path: "script/chekhov-foreshadow-ledger.md", bytes: encoder.encode(exportChekhovForeshadowLedgerMarkdown(doc.title, auditChekhovForeshadowingLedger(doc))) },
    { path: "script/cast-idiolect-triad-matrix.tsv", bytes: encoder.encode(exportCastIdiolectAndTriadTsv(analyzeCharacterIdiolectAndTriads(doc))) },
    { path: "script/korean-honorific-register-matrix.tsv", bytes: encoder.encode(exportKoreanHonorificMatrixTsv(doc.rawScript, doc.format)) },
    { path: "script/dialogue-conflict-spectrum.svg", bytes: encoder.encode(exportDialogueConflictSpectrumSvg(doc.title, analyzeDialogueSubtextAndConflict(doc))) },
    { path: "script/episode-screenplay.fountain", bytes: encoder.encode(buildEpisodeFountainScreenplay(doc.title, doc.cuts, doc.scenes)) },
    { path: "script/dubbing-cuesheet.tsv", bytes: encoder.encode(buildVoiceActorDubbingCueSheetTsv(doc)) },
    { path: "script/sensory-modality-radar.svg", bytes: encoder.encode(exportSensoryModalityRadarSvg(doc.title, auditScriptSensoryModalities(doc.rawScript, doc.format))) },
    { path: "script/dialogue-turntaking-cadence.svg", bytes: encoder.encode(exportDialogueTurnCadenceChartSvg(doc.title, analyzeScriptTurnTakingCadence(doc.rawScript, doc.format))) },
    { path: "script/dialogue-cadence-tension.svg", bytes: encoder.encode(exportDialogueCadenceOverlapSvg(doc.title, doc)) },
    { path: "color/episode-color-script.tokens.json", bytes: encoder.encode(exportEpisodeColorScriptDtcgTokensJson(doc)) },
    { path: "color/scene-kelvin-continuity.tsv", bytes: encoder.encode(exportSceneKelvinContinuityTsv(auditIntraSceneKelvinContinuity(doc))) },
    { path: "localization/lettering-translation-sheet.tsv", bytes: encoder.encode(buildGlobalLetteringLocalizationTsv(doc)) },
    { path: "localization/episode-simulpub.xlf", bytes: encoder.encode(compileGlobalSimulpubXliff12(doc).xliffXml) },
    ...measured("nle/dialogue-sidechain-autoduck.svg", () => exportSidechainDuckingEnvelopeSvg(doc.title, analyzeAndAutoDuckTimelineDialogueMix(timeline, { sampleRate: 11_025 }))),
    ...measured("nle/episode-soundfield-ambix-radar.svg", () => exportFoaAmbixSoundfieldRadarSvg(doc.title, synthesizeFoaAmbixTimelineWav(timeline, doc, 8_000).clipCues)),
    { path: "nle/episode-leitmotif-tempscore.mid", bytes: compileMovieLeitmotifMidiBytes(timeline, { bpm: 120, document: doc }) },
    { path: "nle/episode-dubbing-index.cue", bytes: encoder.encode(compileMovieAudioCueIndexSheet(doc.title, timeline, { audioFileName: "episode-master-mix.wav", document: doc })) },
    { path: "nle/episode-jcut-lcut-schedule.json", bytes: encoder.encode(exportMovieSplitEditScheduleJson(doc.title, timeline, doc)) },
    { path: "nle/shorts-first3sec-loop-audit.json", bytes: encoder.encode(exportShortsFirst3SecLoopJson(doc.title, timeline, doc)) },
    { path: "nle/episode-foley-spotting-sheet.tsv", bytes: encoder.encode(exportFoleySpottingSheetTsv(extractFoleySpottingCues(timeline, doc))) },
    { path: "nle/episode-sabine-room-acoustics.json", bytes: encoder.encode(exportSabineRoomAcousticsJson(doc.title, timeline, doc)) },
    { path: "nle/episode-haas-stereo-stage.json", bytes: encoder.encode(exportHaasStereoStageJson(doc.title, timeline, doc)) },
    { path: "nle/episode-shutter-sakuga-timing.json", bytes: encoder.encode(exportShutterSakugaTimingJson(doc.title, timeline, doc)) },
    ...measured("nle/episode-ear-fatigue-safety.json", () => exportEarFatigueSafetyJson(doc.title, timeline)),
    { path: "manifest/cast-ensemble-presence-matrix.svg", bytes: encoder.encode(exportEnsemblePresenceTimelineMatrixSvg(doc.title, analyzeEnsemblePresenceAndColdStreaks(doc))) },
    { path: "accessibility/cast-cvd-dichromacy-proof.svg", bytes: encoder.encode(exportCvdDichromacyProofSheetSvg(doc)) },
    { path: "accessibility/balloon-apca-contrast-audit.json", bytes: encoder.encode(exportBalloonApcaContrastJson(doc)) },
    { path: "engagement/creator-postscript-poll-card.svg", bytes: encoder.encode(exportCreatorPostscriptAndPollCardSvg(doc)) },
    { path: "engagement/zeigarnik-open-loop-curve.svg", bytes: encoder.encode(exportZeigarnikOpenLoopChartSvg(doc.title, analyzeZeigarnikBingeOpenLoops(doc))) },
    { path: "engagement/catharsis-stress-valve.svg", bytes: encoder.encode(exportCatharsisStressValveSvg(doc.title, doc)) },
    { path: "manifest/episode-provenance.c2pa.jumbf", bytes: compileEpisodeC2paJumbfManifestBytes(doc).jumbfBytes },
    { path: "manifest/fourier-dramaturgy-spectrum.svg", bytes: encoder.encode(exportFourierDramaturgySpectrumSvg(doc.title, doc)) },
    { path: "manifest/epistemic-knowledge-matrix.svg", bytes: encoder.encode(exportEpistemicKnowledgeMatrixSvg(doc.title, epistemicAudit)) },
    { path: "manifest/weibull-paywall-ab-report.json", bytes: encoder.encode(JSON.stringify(optimizeWeibullPaywallCohortAb(doc), null, 2)) },
    { path: "manifest/mobile-saccade-eye-flow.json", bytes: encoder.encode(JSON.stringify(analyzeMobileSaccadeEyeFlow(doc), null, 2)) },
    { path: "manifest/production-workload-schedule.json", bytes: encoder.encode(JSON.stringify(estimateEpisodeProductionWorkload(doc), null, 2)) },
    { path: "manifest/age-rating-compliance-audit.json", bytes: encoder.encode(JSON.stringify(auditEpisodePlatformCompliance(doc), null, 2)) },
    { path: "manifest/ip-chain-of-title-clearance.json", bytes: encoder.encode(exportEpisodeIpClearanceLedgerJson(doc)) },
    { path: "manifest/episode-spoiler-preview-audit.json", bytes: encoder.encode(exportPublicPreviewSpoilerAuditJson(doc)) },
    { path: "manifest/platform-upload-slice-budget.json", bytes: encoder.encode(exportPlatformUploadSlicePlanJson(doc.format, Math.max(1, doc.cuts.length))) },
    { path: "manifest/format-dwell-monetization-plan.json", bytes: encoder.encode(exportFormatDwellMonetizationJson(doc.format, Math.max(1, doc.cuts.length))) },
  ];
}
