/**
 * 웹툰 플랫폼(네이버웹툰 690px · 카카오페이지 720px · 글로벌 800px) 출고 규격 통합 마스터 패키지
 * 순수 TypedArray PKZIP(UTF-8 · IEEE 802.3 CRC-32 · 무외부의존성) 아카이브 직렬화 & 무결성 검증 엔진.
 *
 * - 세로 통합 원고 PNG + 컷 관통 0건 스마트 슬라이스 PNG 묶음 + 오프라인 HTML5 피칭 리더 +
 *   24fps FCPXML v1.10 + CMX 3600 EDL + 통합 SRT + 한글 립싱크 X-Sheet + Rights BOM 매니페스트를
 *   단일 `.zip` 바이너리로 즉시 패키징한다.
 */
import { exportAllenAlibiProofTableTsv, verifyEpisodeAllenAlibiTimeline } from "./story-allen-alibi-timeline-verifier";
import { buildAnansiComicInfoXml } from "./story-anansi-comicinfo-xml";
import type { PlotrDocumentState } from "./story-beat-types";
import { buildEpisodeOklab3dCubeLut } from "./story-anisotropic-kuwahara-and-lut";
import { buildEpub33RegionNavXhtml } from "./story-balloon-spring-and-guided-epub";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import { buildBpmBeatMarkerCsv } from "./story-bpm-beat-sync-director";
import { compileBroadcastKaraokeWebVtt } from "./story-broadcast-cps-karaoke-vtt-master";
import { compileEpisodeC2paJumbfManifestBytes } from "./story-c2pa-jumbf-manifest-packager";
import { encodeCastPaletteAdobeAseBytes } from "./story-character-ase-and-proportion";
import { exportCharacterCraniofacialHeadGridSvg } from "./story-character-craniofacial-headgrid-svg";
import { buildEpisodeFountainScreenplay } from "./story-character-dialogue-network";
import { analyzeCharacterIdiolectAndTriads, exportCastIdiolectAndTriadTsv } from "./story-character-idiolect-triad-balance";
import { exportCharacterLightingConstancySheetSvg } from "./story-character-lighting-constancy-matrix";
import { buildVoiceActorDubbingCueSheetTsv } from "./story-character-prosody-tableread";
import { exportCvdDichromacyProofSheetSvg } from "./story-colorblind-cvd-accessibility-auditor";
import { exportCharacterOrthographicSheetSvg } from "./story-character-silhouette-turnaround-svg";
import { auditCharacterWardrobeAndPropContinuity, exportCastWardrobeContinuityMatrixSvg } from "./story-character-wardrobe-continuity-matrix";
import { exportOverheadFloorplanCameraPlotSvg } from "./story-cinematography-axis-jumpcut-director";
import { auditChekhovForeshadowingLedger, exportChekhovForeshadowLedgerMarkdown } from "./story-chekhov-foreshadow-payoff-ledger";
import { exportStudioCallSheetCsv, exportStudioCpmGanttSvg, scheduleStudioCpmPipeline } from "./story-cpm-gantt-pipeline-scheduler";
import { analyzeDialoguePageRankSociogram, exportCharacterSociogramSvg } from "./story-dialogue-pagerank-sociogram";
import { analyzeScriptTurnTakingCadence, exportDialogueTurnCadenceChartSvg } from "./story-dialogue-stichomythia-turntaking-solver";
import { analyzeDialogueSubtextAndConflict, exportDialogueConflictSpectrumSvg } from "./story-dialogue-subtext-conflict-analyzer";
import { analyzeEnsemblePresenceAndColdStreaks, exportEnsemblePresenceTimelineMatrixSvg } from "./story-ensemble-presence-coldstreak-analyzer";
import { auditEpistemicKnowledgeAndIrony, exportEpistemicKnowledgeMatrixSvg } from "./story-epistemic-knowledge-auditor";
import { exportEyelineShotReverseDiagramSvg } from "./story-eyeline-screen-direction-auditor";
import { analyzeBiomechanicalThumbAndFoldableBreakpoints, exportMultiFormFactorViewportMatrixSvg } from "./story-fitts-thumb-ergonomics-and-svg-slices";
import { exportFoaAmbixSoundfieldRadarSvg, synthesizeFoaAmbixTimelineWav } from "./story-foa-ambix-spatial-audio-synthesizer";
import { exportFourierDramaturgySpectrumSvg } from "./story-fourier-dramaturgy-harmonizer";
import { compileGlobalSimulpubXliff12 } from "./story-global-localization-xliff-exporter";
import { analyzeBayesianSuspenseAndSurpriseArc, exportBayesianSuspenseSurpriseChartSvg } from "./story-information-surprise-bayesian-arc";
import { buildStandaloneStoryPitchReaderHtml } from "./story-interactive-pitch-html-exporter";
import { analyzeAndAutoDuckTimelineDialogueMix, exportSidechainDuckingEnvelopeSvg } from "./story-itu-bs1770-dialogue-autoducker";
import { compileFacialRigMotion3Json } from "./story-facial-motion3-curve-exporter";
import { buildMovieRhubarbLipSyncJson } from "./story-korean-formant-lipsync";
import { buildGlobalLetteringLocalizationTsv, buildMovieTimelineWebVtt } from "./story-localization-vtt-exporter";
import { exportEditorialPitchSynopsisMarkdown } from "./story-logline-beat-architecture-planner";
import { buildEpisodeSpriteTextureAtlas } from "./story-maxrects-sprite-atlas-exporter";
import { exportMindmapToGraphvizDot } from "./story-mindmap-betweenness-articulation-dot";
import { compileMindmapOpml20Xml } from "./story-mindmap-opml-archetype-synthesizer";
import { exportMindmapToGraphMlXml } from "./story-mindmap-spectral-laplacian";
import { exportMindmapToJsonCanvas10 } from "./story-mindmap-tutte-barycentric-embedder";
import { analyzeMobileSaccadeEyeFlow } from "./story-mobile-saccade-heatmap";
import { compileMovieAudioCueIndexSheet } from "./story-movie-breath-pause-cue-master";
import { compileKenBurnsWaapiKeyframes } from "./story-movie-kenburns-roaming-camera";
import { compileMovieLeitmotifMidiBytes } from "./story-movie-leitmotif-midi-composer";
import { buildMovieTimelineFromDocument, buildMovieTimelineSrt } from "./story-movie-timeline";
import { exportFourEpisodeMiniArcBlueprintJson } from "./story-multi-episode-arc-cliffhanger-planner";
import { buildEpisodeMultiplaneParallaxRigJson } from "./story-multiplane-parallax-rig-exporter";
import { buildMovieTimelineCmx3600Edl, buildMovieTimelineFcpxml } from "./story-nle-fcpxml-edl-exporter";
import { buildMovieTimelineOpenTimelineIoJson } from "./story-nle-opentimelineio-exporter";
import { exportEpisodeColorScriptDtcgTokensJson } from "./story-oklch-color-script-bible-exporter";
import { buildEpisodeStoryboardPdf14Bytes } from "./story-pdf14-storyboard-exporter";
import { exportPertRiskSCurveSvg, simulateStudioPertDeadlineRisk } from "./story-pert-deadline-monte-carlo";
import { exportPlatformLaunchCtrCardJson } from "./story-pitch-title-ctr-phonetics-optimizer";
import { auditEpisodePlatformCompliance } from "./story-platform-compliance-auditor";
import { compositeEpisodePlatformThumbnails } from "./story-platform-thumbnail-compositor";
import { estimateEpisodeProductionWorkload } from "./story-production-workload-estimator";
import { exportStudioRcpspAndEvmDashboardSvg, solveStudioRcpspAndEarnedValue } from "./story-rcpsp-budget-evm-optimizer";
import { exportCreatorPostscriptAndPollCardSvg } from "./story-reader-engagement-comment-predictor";
import { exportCodexWorldbuildingCompendiumMarkdown } from "./story-scrivenings-codex-continuity-resolver";
import { analyzeScriveningsScenePacing, exportScriveningsSceneRhythmChartSvg } from "./story-scrivenings-scene-pacing-balancer";
import { exportVerticalScrollPacingStripSvg, simulateWebtoonThumbScrollKinematics } from "./story-scroll-velocity-gutter-director";
import { exportSeasonBufferRunwaySvg, simulateSeasonBufferAndErgonomics } from "./story-season-manuscript-buffer-ergonomics";
import { auditScriptSensoryModalities, exportSensoryModalityRadarSvg } from "./story-sensory-modality-cinematic-enricher";
import { exportEpisodeVectorSfxDecalSheetSvg } from "./story-sfx-vector-lettering-composer";
import { buildSmpteRp219LeaderSlateSvg, compileMovieTimelineLottieJson } from "./story-smpte-bars-and-lottie-exporter";
import { auditSpatialPropAndChronologyState, exportSceneStateContinuityTableTsv } from "./story-spatial-continuity-prop-tracker";
import { exportStudioMgRsSettlementTsv, simulateStudioMgRsSettlement } from "./story-studio-mg-rs-settlement-simulator";
import { buildSubmissionSha256ProvenanceManifest } from "./story-submission-sha256-provenance";
import { buildMovieSubStationAlphaAss } from "./story-substation-alpha-karaoke";
import { exportSubwayMermaidTimelineMd } from "./story-subway-bplot-convergence-analyzer";
import { exportSubwayTimelineToIcs } from "./story-subway-causality-solver";
import { exportGenetteAnachronyBraidSvg } from "./story-subway-crossing-minimization-optimizer";
import { exportSubwayWorldAtlasGeoJson } from "./story-subway-geodesic-world-atlas";
import { exportTankobonCoverSpineWrapSvg, exportTankobonImpositionBlueprintJson } from "./story-tankobon-imposition-spine-planner";
import { buildBlenderFourPythonStageScript } from "./story-three-d-camera-rig-blender";
import { exportThreeDBlockingStageGlbBytes } from "./story-three-d-glb-exporter";
import { exportThreeDPhotometricRigJson } from "./story-three-d-photometric-ies-rig";
import { exportThreeDStageOpenUsda } from "./story-three-d-scene-usda-exporter";
import { compositeVerticalWebtoonEpisodeStrip } from "./story-vertical-webtoon-strip-compositor";
import { exportWebnovelAdaptationDiffReportMd } from "./story-webnovel-monologue-externalizer";
import { auditWebtoonMobilePreflight } from "./story-webtoon-mobile-preflight";
import { optimizeWeibullPaywallCohortAb } from "./story-weibull-paywall-ab-optimizer";
import { buildAnimationExposureSheet24Fps, formatExposureSheetTableText } from "./story-xsheet-and-contact-sheet";

export type WebtoonSubmissionPlatformId = "naver-690" | "kakao-720" | "global-800";

export interface WebtoonSubmissionPlatformSpec {
  readonly id: WebtoonSubmissionPlatformId;
  readonly labelKo: string;
  readonly targetWidthPx: number;
  readonly targetSliceHeightPx: number;
}

export const WEBTOON_SUBMISSION_PLATFORMS: Readonly<Record<WebtoonSubmissionPlatformId, WebtoonSubmissionPlatformSpec>> = Object.freeze({
  "naver-690": Object.freeze({ id: "naver-690", labelKo: "네이버웹툰 출고 (690×1600)", targetWidthPx: 690, targetSliceHeightPx: 1600 }),
  "kakao-720": Object.freeze({ id: "kakao-720", labelKo: "카카오페이지 출고 (720×1280)", targetWidthPx: 720, targetSliceHeightPx: 1280 }),
  "global-800": Object.freeze({ id: "global-800", labelKo: "글로벌 웹툰 출고 (800×1280)", targetWidthPx: 800, targetSliceHeightPx: 1280 }),
});

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let bit = 0; bit < 8; bit += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** IEEE 802.3 표준 부호 없는 32비트 CRC-32 체크섬을 무할당 루프로 계산한다. */
export function computeIEEE8023Crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    const idx = (crc ^ (bytes[i] ?? 0)) & 0xff;
    crc = (CRC32_TABLE[idx] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngDataUrlToBinaryBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1).trim() : dataUrl.trim();
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
}

export interface ZipArchiveInputEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
}

export interface ParsedZipDirectoryEntry {
  readonly path: string;
  readonly crc32: number;
  readonly uncompressedBytes: number;
  readonly localHeaderOffset: number;
  readonly utf8Flag: boolean;
}

// 결정론적 MS-DOS 타임스탬프 (2026-01-01 00:00:00)
const DETERMINISTIC_DOS_TIME = 0;
const DETERMINISTIC_DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
const UTF8_GP_FLAG = 0x0800;

/**
 * 파일 엔트리 배열을 단일 선할당 `Uint8Array` 버퍼 위의 표준 PKZIP v2.0(STORE · UTF-8 bit 11) 바이너리로 직렬화한다.
 */
export function encodePkzipStoreArchive(entries: readonly ZipArchiveInputEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared = entries.map((entry) => {
    const cleanPath = entry.path.replace(/^\/+/u, "");
    const nameBytes = encoder.encode(cleanPath);
    const crc32 = computeIEEE8023Crc32(entry.bytes);
    return { nameBytes, data: entry.bytes, crc32 };
  });

  let localSectionBytes = 0;
  let centralDirBytes = 0;
  for (const item of prepared) {
    localSectionBytes += 30 + item.nameBytes.length + item.data.length;
    centralDirBytes += 46 + item.nameBytes.length;
  }
  const totalBytes = localSectionBytes + centralDirBytes + 22;

  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  const localOffsets = new Uint32Array(prepared.length);

  let cursor = 0;
  prepared.forEach((item, idx) => {
    localOffsets[idx] = cursor;
    view.setUint32(cursor, 0x04034b50, true);
    view.setUint16(cursor + 4, 20, true);
    view.setUint16(cursor + 6, UTF8_GP_FLAG, true);
    view.setUint16(cursor + 8, 0, true);
    view.setUint16(cursor + 10, DETERMINISTIC_DOS_TIME, true);
    view.setUint16(cursor + 12, DETERMINISTIC_DOS_DATE, true);
    view.setUint32(cursor + 14, item.crc32, true);
    view.setUint32(cursor + 18, item.data.length, true);
    view.setUint32(cursor + 22, item.data.length, true);
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true);
    cursor += 30;
    out.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
    out.set(item.data, cursor);
    cursor += item.data.length;
  });

  const cdStartOffset = cursor;
  prepared.forEach((item, idx) => {
    view.setUint32(cursor, 0x02014b50, true);
    view.setUint16(cursor + 4, 20, true);
    view.setUint16(cursor + 6, 20, true);
    view.setUint16(cursor + 8, UTF8_GP_FLAG, true);
    view.setUint16(cursor + 10, 0, true);
    view.setUint16(cursor + 12, DETERMINISTIC_DOS_TIME, true);
    view.setUint16(cursor + 14, DETERMINISTIC_DOS_DATE, true);
    view.setUint32(cursor + 16, item.crc32, true);
    view.setUint32(cursor + 20, item.data.length, true);
    view.setUint32(cursor + 24, item.data.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true);
    view.setUint16(cursor + 32, 0, true);
    view.setUint16(cursor + 34, 0, true);
    view.setUint16(cursor + 36, 0, true);
    view.setUint32(cursor + 38, 0, true);
    view.setUint32(cursor + 42, localOffsets[idx] ?? 0, true);
    cursor += 46;
    out.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
  });

  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, prepared.length, true);
  view.setUint16(cursor + 10, prepared.length, true);
  view.setUint32(cursor + 12, centralDirBytes, true);
  view.setUint32(cursor + 16, cdStartOffset, true);
  view.setUint16(cursor + 20, 0, true);

  return out;
}

/** 생성된 PKZIP 바이너리의 EOCD 및 Central Directory를 역파싱하고 로컬 파일 CRC-32 일치 여부를 검증한다. */
export function inspectPkzipCentralDirectory(zipBytes: Uint8Array): readonly ParsedZipDirectoryEntry[] {
  if (zipBytes.length < 22) throw new Error("유효한 PKZIP 아카이브 크기가 아니에요.");
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = zipBytes.length - 22;
  if (view.getUint32(eocdOffset, true) !== 0x06054b50) {
    throw new Error("PKZIP EOCD(0x06054b50) 시그니처를 찾지 못했어요.");
  }
  const entryCount = view.getUint16(eocdOffset + 8, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();
  const entries: ParsedZipDirectoryEntry[] = [];

  for (let i = 0; i < entryCount; i += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("PKZIP Central Directory(0x02014b50) 헤더가 손상됐어요.");
    }
    const gpFlag = view.getUint16(cursor + 8, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const uncompressedBytes = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const path = decoder.decode(zipBytes.subarray(cursor + 46, cursor + 46 + nameLen));

    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`로컬 파일 헤더(0x04034b50) 누락: ${path}`);
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const payload = zipBytes.subarray(dataStart, dataStart + uncompressedBytes);
    if (computeIEEE8023Crc32(payload) !== crc32) {
      throw new Error(`CRC-32 무결성 불일치: ${path}`);
    }

    entries.push({ path, crc32, uncompressedBytes, localHeaderOffset, utf8Flag: (gpFlag & UTF8_GP_FLAG) !== 0 });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export interface EpisodeSubmissionMasterZipResult {
  readonly platform: WebtoonSubmissionPlatformSpec;
  readonly zipBytes: Uint8Array;
  readonly entries: readonly ParsedZipDirectoryEntry[];
  readonly sliceCount: number;
}

/**
 * 회차 원고 전체를 선택된 플랫폼 출고 규격(네이버·카카오·글로벌)에 맞춘 마스터 `.zip` 번들로 빌드한다.
 */
export function buildEpisodeSubmissionMasterZip(
  doc: PlotrDocumentState,
  options?: { readonly platformId?: WebtoonSubmissionPlatformId; readonly previewScaleFactor?: number },
): EpisodeSubmissionMasterZipResult {
  const platform = WEBTOON_SUBMISSION_PLATFORMS[options?.platformId ?? "naver-690"];
  const scaleFactor = options?.previewScaleFactor ?? Math.min(1, platform.targetWidthPx / 800) * 0.45;
  const strip = compositeVerticalWebtoonEpisodeStrip(doc, { scaleFactor, targetSliceHeightPx: platform.targetSliceHeightPx });
  const preflight = auditWebtoonMobilePreflight(doc);
  const thumbPack = compositeEpisodePlatformThumbnails(doc);
  const timeline = buildMovieTimelineFromDocument(doc, 4);
  const xsheet = buildAnimationExposureSheet24Fps(doc.title, timeline);
  const spriteAtlas = buildEpisodeSpriteTextureAtlas(doc, { maxSpriteSidePx: 96, imageFileName: "episode-sprite-atlas.png" });
  const epistemicAudit = auditEpistemicKnowledgeAndIrony(doc);
  const cpmSchedule = scheduleStudioCpmPipeline(doc);
  const defaultStage3d = doc.cuts.find((c) => c.blocking3d)?.blocking3d ?? {
    actors: [{ id: "actor-a" as const, labelKo: doc.assets[0]?.name ?? "주인공", x: 118, z: 74 }, { id: "actor-b" as const, labelKo: doc.assets[1]?.name ?? "상대역", x: 242, z: 74 }],
    cameraAzimuthDeg: -28, cameraElevationDeg: 8, focalLengthMm: 50, roomPreset: "room-studio" as const, hiddenSurfaces: ["south" as const],
  };
  const encoder = new TextEncoder();

  const files: ZipArchiveInputEntry[] = [
    { path: "00-pitch-reader.html", bytes: encoder.encode(buildStandaloneStoryPitchReaderHtml(doc)) },
    { path: "pitch/episode-storyboard-book.pdf", bytes: buildEpisodeStoryboardPdf14Bytes(doc) },
    { path: "pitch/platform-launch-ctr-card.json", bytes: encoder.encode(exportPlatformLaunchCtrCardJson(doc)) },
    { path: "01-full-vertical-strip.png", bytes: pngDataUrlToBinaryBytes(strip.compositePngDataUrl) },
    ...thumbPack.thumbnails.map((th) => ({ path: `thumbnails/thumb-${th.formatId}.png`, bytes: pngDataUrlToBinaryBytes(th.dataUrl) })),
    ...strip.slices.map((sl) => ({ path: `slices/slice-${String(sl.sliceIndex).padStart(2, "0")}.png`, bytes: pngDataUrlToBinaryBytes(sl.dataUrl) })),
    { path: "nle/episode-24fps.fcpxml", bytes: encoder.encode(buildMovieTimelineFcpxml(doc.title, timeline)) },
    { path: "nle/episode-24fps.otio", bytes: encoder.encode(buildMovieTimelineOpenTimelineIoJson(doc.title, timeline, doc)) },
    { path: "nle/episode-cmx3600.edl", bytes: encoder.encode(buildMovieTimelineCmx3600Edl(doc.title, timeline)) },
    { path: "nle/episode.srt", bytes: encoder.encode(buildMovieTimelineSrt(timeline)) },
    { path: "nle/episode.vtt", bytes: encoder.encode(buildMovieTimelineWebVtt(doc.title, timeline, doc)) },
    { path: "nle/episode-broadcast.karaoke.vtt", bytes: encoder.encode(compileBroadcastKaraokeWebVtt(doc.title, timeline, doc).karaokeVtt) },
    { path: "nle/episode-karaoke.ass", bytes: encoder.encode(buildMovieSubStationAlphaAss(doc.title, timeline, doc)) },
    { path: "nle/episode-24fps-xsheet.txt", bytes: encoder.encode(formatExposureSheetTableText(xsheet)) },
    { path: "nle/episode-lipsync-cues.json", bytes: encoder.encode(buildMovieRhubarbLipSyncJson(doc.title, timeline, doc)) },
    { path: "rig2d/episode-facial-performance.motion3.json", bytes: encoder.encode(compileFacialRigMotion3Json(doc.title, timeline, doc)) },
    { path: "nle/episode-look-17x17x17.cube", bytes: encoder.encode(buildEpisodeOklab3dCubeLut(doc)) },
    { path: "nle/episode-bpm-beat-markers.csv", bytes: encoder.encode(buildBpmBeatMarkerCsv(timeline, 120)) },
    { path: "nle/episode-2.5d-multiplane-rig.json", bytes: encoder.encode(buildEpisodeMultiplaneParallaxRigJson(doc, timeline)) },
    { path: "nle/smpte-rp219-leader-slate.svg", bytes: encoder.encode(buildSmpteRp219LeaderSlateSvg(doc.title, timeline, doc)) },
    { path: "web-motion/episode-animatic.lottie.json", bytes: encoder.encode(compileMovieTimelineLottieJson(doc.title, timeline, doc)) },
    { path: "web-motion/episode-kenburns-waapi.json", bytes: encoder.encode(compileKenBurnsWaapiKeyframes(doc.title, timeline, doc).waapiJson) },
    { path: "swatches/cast-palette.ase", bytes: encodeCastPaletteAdobeAseBytes(doc) },
    { path: "bible/cast-wardrobe-continuity.svg", bytes: encoder.encode(exportCastWardrobeContinuityMatrixSvg(doc.title, auditCharacterWardrobeAndPropContinuity(doc))) },
    { path: "bible/worldbuilding-codex-compendium.md", bytes: encoder.encode(exportCodexWorldbuildingCompendiumMarkdown(doc.title, doc.scenes, doc.codexEntries)) },
    { path: "script/scrivenings-valence-arousal-rhythm.svg", bytes: encoder.encode(exportScriveningsSceneRhythmChartSvg(doc.title, analyzeScriveningsScenePacing(doc.scenes))) },
    ...auditCharacterConsistencyAcrossCuts(doc.assets, doc.cuts, doc.codexEntries).profiles.slice(0, 1).flatMap((prof) => [{ path: "bible/lead-orthographic-sheet.svg", bytes: encoder.encode(exportCharacterOrthographicSheetSvg(prof)) }, { path: "bible/lead-lighting-constancy.svg", bytes: encoder.encode(exportCharacterLightingConstancySheetSvg(prof)) }, { path: "bible/lead-craniofacial-head-grid.svg", bytes: encoder.encode(exportCharacterCraniofacialHeadGridSvg(prof)) }]),
    { path: "mindmap/story-mindmap.graphml", bytes: encoder.encode(exportMindmapToGraphMlXml(doc.title, doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "mindmap/story-mindmap.canvas", bytes: encoder.encode(exportMindmapToJsonCanvas10(doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "mindmap/story-mindmap.dot", bytes: encoder.encode(exportMindmapToGraphvizDot(doc.title, doc.spatialBoard.nodes, doc.spatialBoard.arrows)) },
    { path: "world/world-atlas.geojson", bytes: encoder.encode(exportSubwayWorldAtlasGeoJson(doc.subwayTimeline)) },
    { path: "world/subway-anachrony-braid.svg", bytes: encoder.encode(exportGenetteAnachronyBraidSvg(doc.subwayTimeline)) },
    { path: "world/subway-bplot-convergence-mermaid.md", bytes: encoder.encode(exportSubwayMermaidTimelineMd(doc.subwayTimeline)) },
    { path: "manifest/character-pagerank-sociogram.svg", bytes: encoder.encode(exportCharacterSociogramSvg(doc.title, analyzeDialoguePageRankSociogram(doc))) },
    { path: "manifest/bayesian-suspense-surprise.svg", bytes: encoder.encode(exportBayesianSuspenseSurpriseChartSvg(doc.title, analyzeBayesianSuspenseAndSurpriseArc(doc))) },
    { path: "schedule/episode-release-calendar.ics", bytes: encoder.encode(exportSubwayTimelineToIcs(doc.subwayTimeline)) },
    { path: "director/camera-floorplan-180axis.svg", bytes: encoder.encode(exportOverheadFloorplanCameraPlotSvg(doc.title, doc)) },
    { path: "director/scroll-kinematics-pacing.svg", bytes: encoder.encode(exportVerticalScrollPacingStripSvg(doc.title, simulateWebtoonThumbScrollKinematics(doc))) },
    { path: "director/script-supervisor-continuity.tsv", bytes: encoder.encode(exportSceneStateContinuityTableTsv(auditSpatialPropAndChronologyState(doc))) },
    { path: "director/allen-alibi-verification.tsv", bytes: encoder.encode(exportAllenAlibiProofTableTsv(verifyEpisodeAllenAlibiTimeline(doc))) },
    { path: "director/eyeline-shot-reverse-diagram.svg", bytes: encoder.encode(exportEyelineShotReverseDiagramSvg(doc.title, doc)) },
    { path: "director/multiform-foldable-viewport-qa.svg", bytes: encoder.encode(exportMultiFormFactorViewportMatrixSvg(doc.title, analyzeBiomechanicalThumbAndFoldableBreakpoints(doc))) },
    { path: "lettering/episode-vector-sfx-sheet.svg", bytes: encoder.encode(exportEpisodeVectorSfxDecalSheetSvg(doc)) },
    { path: "print/tankobon-cover-spine-template.svg", bytes: encoder.encode(exportTankobonCoverSpineWrapSvg(doc)) },
    { path: "print/tankobon-imposition-plan.json", bytes: encoder.encode(exportTankobonImpositionBlueprintJson(doc)) },
    { path: "schedule/season-save-buffer-runway.svg", bytes: encoder.encode(exportSeasonBufferRunwaySvg(doc.title, simulateSeasonBufferAndErgonomics(doc))) },
    { path: "schedule/four-episode-mini-arc.json", bytes: encoder.encode(exportFourEpisodeMiniArcBlueprintJson(doc)) },
    { path: "schedule/studio-cpm-gantt.svg", bytes: encoder.encode(exportStudioCpmGanttSvg(doc.title, cpmSchedule)) },
    { path: "schedule/studio-pert-risk-scurve.svg", bytes: encoder.encode(exportPertRiskSCurveSvg(doc.title, simulateStudioPertDeadlineRisk(doc, { cpmReport: cpmSchedule }))) },
    { path: "schedule/studio-rcpsp-evm-dashboard.svg", bytes: encoder.encode(exportStudioRcpspAndEvmDashboardSvg(doc.title, solveStudioRcpspAndEarnedValue(doc, { cpmReport: cpmSchedule }))) },
    { path: "schedule/studio-callsheet.csv", bytes: encoder.encode(exportStudioCallSheetCsv(cpmSchedule)) },
    { path: "schedule/studio-mg-rs-settlement.tsv", bytes: encoder.encode(exportStudioMgRsSettlementTsv(simulateStudioMgRsSettlement(doc))) },
    { path: "script/episode-pitch-synopsis.md", bytes: encoder.encode(exportEditorialPitchSynopsisMarkdown(doc)) },
    { path: "script/webnovel-adaptation-audit.md", bytes: encoder.encode(exportWebnovelAdaptationDiffReportMd(doc.title, doc.rawScript, doc.format)) },
    { path: "script/chekhov-foreshadow-ledger.md", bytes: encoder.encode(exportChekhovForeshadowLedgerMarkdown(doc.title, auditChekhovForeshadowingLedger(doc))) },
    { path: "script/cast-idiolect-triad-matrix.tsv", bytes: encoder.encode(exportCastIdiolectAndTriadTsv(analyzeCharacterIdiolectAndTriads(doc))) },
    { path: "script/dialogue-conflict-spectrum.svg", bytes: encoder.encode(exportDialogueConflictSpectrumSvg(doc.title, analyzeDialogueSubtextAndConflict(doc))) },
    { path: "script/episode-screenplay.fountain", bytes: encoder.encode(buildEpisodeFountainScreenplay(doc.title, doc.cuts, doc.scenes)) },
    { path: "script/dubbing-cuesheet.tsv", bytes: encoder.encode(buildVoiceActorDubbingCueSheetTsv(doc)) },
    { path: "color/episode-color-script.tokens.json", bytes: encoder.encode(exportEpisodeColorScriptDtcgTokensJson(doc)) },
    { path: "ebook/ComicInfo.xml", bytes: encoder.encode(buildAnansiComicInfoXml(doc, { readingDirection: "ltr", pages: strip.slices.map((sl, idx) => ({ imageIndex: idx, isCover: idx === 0, widthPx: sl.widthPx, heightPx: sl.heightPx, byteLength: sl.dataUrl.length })), provenanceSignatureHex: computeIEEE8023Crc32(encoder.encode(`${doc.projectId}:${doc.title}`)).toString(16).padStart(8, "0") })) },
    { path: "localization/lettering-translation-sheet.tsv", bytes: encoder.encode(buildGlobalLetteringLocalizationTsv(doc)) },
    { path: "localization/episode-simulpub.xlf", bytes: encoder.encode(compileGlobalSimulpubXliff12(doc).xliffXml) },
    { path: "stage3d/blocking-stage.glb", bytes: exportThreeDBlockingStageGlbBytes(defaultStage3d, { sceneName: doc.title || "EpisodeStage", lightingMood: doc.cuts[0]?.lightingMood ?? "sunset" }) },
    { path: "stage3d/blocking-stage.usda", bytes: encoder.encode(exportThreeDStageOpenUsda(defaultStage3d, { stageName: doc.title || "EpisodeStage", lightingMood: doc.cuts[0]?.lightingMood ?? "sunset" })) },
    { path: "stage3d/photometric-3point-rig.json", bytes: encoder.encode(exportThreeDPhotometricRigJson(defaultStage3d, doc.cuts[0]?.lightingMood ?? "sunset")) },
    { path: "epub3/region-nav.xhtml", bytes: encoder.encode(buildEpub33RegionNavXhtml(doc)) },
    { path: "stage3d/blender4-camera-rig.py", bytes: encoder.encode(buildBlenderFourPythonStageScript(defaultStage3d, { document: doc })) },
    { path: "atlas/episode-sprite-atlas.png", bytes: pngDataUrlToBinaryBytes(spriteAtlas.atlasPngDataUrl) },
    { path: "atlas/episode-sprite-atlas.json", bytes: encoder.encode(spriteAtlas.atlasJson) },
    { path: "script/sensory-modality-radar.svg", bytes: encoder.encode(exportSensoryModalityRadarSvg(doc.title, auditScriptSensoryModalities(doc.rawScript, doc.format))) },
    { path: "nle/dialogue-sidechain-autoduck.svg", bytes: encoder.encode(exportSidechainDuckingEnvelopeSvg(doc.title, analyzeAndAutoDuckTimelineDialogueMix(timeline, { sampleRate: 11_025 }))) },
    { path: "nle/episode-soundfield-ambix-radar.svg", bytes: encoder.encode(exportFoaAmbixSoundfieldRadarSvg(doc.title, synthesizeFoaAmbixTimelineWav(timeline, doc, 8_000).clipCues)) },
    { path: "nle/episode-leitmotif-tempscore.mid", bytes: compileMovieLeitmotifMidiBytes(timeline, { bpm: 120, document: doc }) },
    { path: "nle/episode-dubbing-index.cue", bytes: encoder.encode(compileMovieAudioCueIndexSheet(doc.title, timeline, { audioFileName: "episode-master-mix.wav", document: doc })) },
    { path: "script/dialogue-turntaking-cadence.svg", bytes: encoder.encode(exportDialogueTurnCadenceChartSvg(doc.title, analyzeScriptTurnTakingCadence(doc.rawScript, doc.format))) },
    { path: "mindmap/story-mindmap-outline.opml", bytes: encoder.encode(compileMindmapOpml20Xml({ documentTitle: doc.title, nodes: doc.spatialBoard.nodes, arrows: doc.spatialBoard.arrows }).opmlXml) },
    { path: "manifest/cast-ensemble-presence-matrix.svg", bytes: encoder.encode(exportEnsemblePresenceTimelineMatrixSvg(doc.title, analyzeEnsemblePresenceAndColdStreaks(doc))) },
    { path: "accessibility/cast-cvd-dichromacy-proof.svg", bytes: encoder.encode(exportCvdDichromacyProofSheetSvg(doc)) },
    { path: "engagement/creator-postscript-poll-card.svg", bytes: encoder.encode(exportCreatorPostscriptAndPollCardSvg(doc)) },
    { path: "manifest/episode-provenance.c2pa.jumbf", bytes: compileEpisodeC2paJumbfManifestBytes(doc).jumbfBytes },
    { path: "manifest/fourier-dramaturgy-spectrum.svg", bytes: encoder.encode(exportFourierDramaturgySpectrumSvg(doc.title, doc)) },
    { path: "manifest/epistemic-knowledge-matrix.svg", bytes: encoder.encode(exportEpistemicKnowledgeMatrixSvg(doc.title, epistemicAudit)) },
    { path: "manifest/weibull-paywall-ab-report.json", bytes: encoder.encode(JSON.stringify(optimizeWeibullPaywallCohortAb(doc), null, 2)) },
    { path: "manifest/mobile-saccade-eye-flow.json", bytes: encoder.encode(JSON.stringify(analyzeMobileSaccadeEyeFlow(doc), null, 2)) },
    { path: "manifest/production-workload-schedule.json", bytes: encoder.encode(JSON.stringify(estimateEpisodeProductionWorkload(doc), null, 2)) },
    { path: "manifest/age-rating-compliance-audit.json", bytes: encoder.encode(JSON.stringify(auditEpisodePlatformCompliance(doc), null, 2)) },
    { path: "manifest/submission-preflight-bom.json", bytes: encoder.encode(JSON.stringify({ schemaVersion: 1, platform, projectId: doc.projectId, title: doc.title, cutCount: doc.cuts.length, sliceCount: strip.slices.length, midPanelViolationCount: strip.midPanelViolationCount, bubbleContrastRatio: preflight.bubbleContrastRatio, wcagAaaPassed: preflight.wcagAaaPassed, rightsBomClean: preflight.rightsBomClean }, null, 2)) },
  ];
  files.push({ path: "manifest/sha256-provenance-checksums.json", bytes: encoder.encode(JSON.stringify(buildSubmissionSha256ProvenanceManifest(doc, files), null, 2)) });
  const zipBytes = encodePkzipStoreArchive(files);
  return { platform, zipBytes, entries: inspectPkzipCentralDirectory(zipBytes), sliceCount: strip.slices.length };
}

export function triggerStoryZipDownload(filename: string, zipBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const safeBuffer = new Uint8Array(zipBytes.byteLength);
    safeBuffer.set(zipBytes);
    const blob = new Blob([safeBuffer.buffer], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
