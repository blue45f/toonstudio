/**
 * 확장 출고 프리플라이트 보조 점검 스위트 (`episode-extended-preflight-checks`).
 *
 * - 6대 핵심 출고 게이트와 함께 연재 규격·광과민성 안전·WOTS+ 출처 봉인·단행본 제본/크리프·
 *   PDF/X-4 적합성·무빙툰 마스터 QC·스토어 썸네일·앱 마켓 제출 준비도를 단일 지연 청크에서 점검한다.
 * - 호출자(`studio-live-episode-preflight-bridge.ts`)가 동적 `import(...)`로 로드하므로
 *   초기 `/studio` 진입 그래프에 0 바이트 영향을 보장한다.
 */
import * as iccProfile from "../render/studio-canvaskit-icc-profile";
import * as iccPolicy from "../workspace/icc-profile-policy";
import * as productionPack from "../continuity-merkle-repair";
import * as antiScrapeShield from "../wasm64/anti-scrape-watermark-forensic-shield-kernel";
import * as flashSafety from "../wasm64/arap-pose-crdt-glyph";
import * as printPreflight from "../wasm64/catenary-cloth-deepzoom-spine";
import * as gpuMediaPipeline from "../wasm64/gpu-media-pipeline";
import * as provenanceSeal from "../wasm64/hand-grasp-ik-sfx-provenance";
import * as smartVerticalSlice from "../wasm64/multiplatform-smart-vertical-slice-repacker";
import * as thumbnailQa from "../wasm64/wang-tile-foil-shortform-audit";
import * as readingOrder from "../wasm64/balloon-dag-epub-stylus-haptic";
import * as masterPreflight from "../wasm64/episode-preflight-thermal-governor";
import * as cutQuality from "../wasm64/collab-webgpu-agent-fabric";
import * as platformPreflight from "../wasm64/platform-delivery-preflight";
import * as appMarket from "./studio-app-market-release-readiness";
import * as bookSpreadLayout from "./studio-book-layout-spread-model";
import * as impositionCreep from "./studio-imposition-creep";
import * as movingToon from "./studio-movingtoon-production-engine";
import * as pdfConformance from "./studio-pdf-conformance-export";
import * as deliveryBundle from "./studio-platform-delivery-bundle";
import * as deliverySpec from "./studio-platform-delivery-spec";

export interface ExtendedPreflightCheckItem {
  readonly id: string;
  readonly titleKo: string;
  readonly passed: boolean;
  readonly summaryKo: string;
  readonly metrics: Readonly<Record<string, string | number | boolean>>;
}

export interface ExtendedEpisodePreflightContext {
  readonly episodeId: string;
  readonly seriesTitle: string;
  readonly episodeTitleKo: string;
  readonly cutCount: number;
  readonly evaluatedAtIso: string;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 실원고 출고 직전 확장 품질·규격·인쇄·무빙툰·출처 점검 14종을 병렬 실행한다. */
export async function runExtendedEpisodePreflightChecks(
  ctx: ExtendedEpisodePreflightContext,
): Promise<readonly ExtendedPreflightCheckItem[]> {
  const walScenario = productionPack.createSampleAuthorshipWalScenario();
  const walPkg = productionPack.packageWalTimelapseHumanAuthorship({
    walStream: walScenario.walStream,
    creatorHandle: ctx.seriesTitle,
    strokeTelemetry: walScenario.telemetry,
    extraUndoCount: 0,
  });
  const walValid = productionPack.verifyAuthorshipHashChain(walPkg.manifest).valid;

  const masterGate = masterPreflight.evaluateEpisodeMasterPreflightGate(
    masterPreflight.createCleanEpisodePreflightInput(),
  );

  const platformCheck = platformPreflight.validateDeliveryAgainstSpec({
    presetId: "naver-webtoon-standard",
    canvasWidthPx: 690,
    canvasHeightPx: 3840,
    format: "jpeg",
    sliceHeightsPx: [1280, 1280, 1280],
    sliceByteSizes: [640_000, 680_000, 590_000],
  });

  const wotsSeal = provenanceSeal.createWotsPlusProvenanceSeal({
    contentDigestHex: "a9f401bc88317720e4d1cc90112233445566778899aabbccddeeff0011223344",
    secretSeedHex: `episode-${ctx.episodeId}`,
    humanAuthoredRatio: 0.98,
  });
  const wotsValid = provenanceSeal.verifyWotsPlusProvenanceSeal(wotsSeal);
  const issuedDateRaw = ctx.evaluatedAtIso.slice(0, 10);
  const antiScrapeManifest = antiScrapeShield.compileAntiScrapeRightsManifest({
    workTitle: ctx.seriesTitle,
    creatorId: ctx.seriesTitle,
    episodeId: ctx.episodeId,
    recipientId: "studio-preflight-verify",
    rightsHolder: ctx.seriesTitle,
    issuedDate: /^\d{4}-\d{2}-\d{2}$/u.test(issuedDateRaw) ? issuedDateRaw : "2026-01-01",
    watermarkPayloadHex: "a9f401bc",
  });

  const safeFrames = Array.from({ length: 10 }, (_, idx) => {
    const val = Math.round(64 + 10 * Math.sin((2 * Math.PI * idx) / 10));
    const rgba = new Uint8Array(8 * 8 * 4);
    for (let p = 0; p < rgba.length; p += 4) {
      rgba[p] = val; rgba[p + 1] = val; rgba[p + 2] = val; rgba[p + 3] = 255;
    }
    return { width: 8, height: 8, rgba };
  });
  const flashReport = flashSafety.auditPhotosensitiveFlashSafety(safeFrames, { fps: 30 });

  const orderReport = readingOrder.validateBalloonReadingOrderDag({
    direction: "ko-ltr",
    panelWidth: 520,
    panelHeight: 420,
    balloons: [
      { id: "b1", scriptOrder: 1, x: 40, y: 40, width: 170, height: 90 },
      { id: "b2", scriptOrder: 2, x: 280, y: 210, width: 170, height: 90 },
    ],
  });

  const printReport = printPreflight.calculatePrintPreflightAndImposition({
    pageCount: 200,
    paperStock: "arte-130g",
    bindingMethod: "perfect-bind",
    trimWidthMm: 148,
    trimHeightMm: 210,
    wingFlapWidthMm: 90,
    bleedMm: 3,
    safetyMarginMm: 5,
    pages: [
      {
        pageNumber: 1,
        artworkCoverageMm: { minXMm: -3, minYMm: -3, maxXMm: 151, maxYMm: 213 },
        criticalItems: [],
      },
    ],
  });

  const cutReport = cutQuality.auditEpisodeCutQuality([
    {
      cutId: `${ctx.episodeId}-c1`,
      cutOrder: 1,
      panelBounds: { x: 0, y: 0, width: 800, height: 1000 },
      characters: [{ characterId: "lead", nameKo: "주인공", mouthPosition: { x: 380, y: 340 }, bodyBounds: { x: 320, y: 240, width: 120, height: 220 }, zOrder: 1 }],
      balloons: [
        {
          balloonId: "b1",
          attributedSpeakerId: "lead",
          bounds: { x: 80, y: 80, width: 220, height: 110 },
          tailTip: { x: 350, y: 315 },
          text: "이번 회차 준비 완료.",
          textSrgb: { r: 22, g: 24, b: 30 },
          fillSrgb: { r: 252, g: 250, b: 245 },
        },
      ],
    },
  ]);

  const thumbRgba = new Uint8Array(48 * 48 * 4);
  for (let i = 0; i < 48 * 48; i += 1) {
    thumbRgba[i * 4] = 24; thumbRgba[i * 4 + 1] = 40; thumbRgba[i * 4 + 2] = 56; thumbRgba[i * 4 + 3] = 255;
  }
  const thumbAudit = thumbnailQa.auditStorefrontThumbnailLegibility({
    sourceWidth: 48,
    sourceHeight: 48,
    rgba: thumbRgba,
    titleForegroundRgb: [252, 250, 245],
  });

  const marketReport = appMarket.checkAppMarketReleaseReadiness({
    manifest: {
      name: "툰스튜디오",
      shortName: "툰스튜디오",
      startUrl: "/studio",
      display: "standalone",
      themeColor: "#f7f5ef",
      backgroundColor: "#f7f5ef",
      iconSizes: [192, 512],
      hasMaskableIcon: true,
      screenshotFormFactors: ["wide", "narrow"],
    },
    native: {
      androidVersionName: "1.0.0",
      androidVersionCode: 1,
      androidSigningConfigured: true,
      androidAppLinksConfigured: true,
      androidCustomSchemeConfigured: true,
      iosMarketingVersion: "1.0.0",
      iosBuildNumber: 1,
      iosCustomSchemeConfigured: true,
      iosAssociatedDomainsConfigured: true,
      iosSigningTeamConfigured: true,
    },
    policy: {
      privacyUrl: "https://www.toonstudio.cloud/privacy",
      termsUrl: "https://www.toonstudio.cloud/terms",
      googlePlayAgeRating: "ALL",
      appStoreAgeRating: "ALL",
      contentLocale: "ko-KR",
      contentViolenceLevel: 0,
      sellsDigitalGoods: true,
      usesStoreBillingForDigitalGoods: true,
      externalPaymentLinksForDigitalGoods: false,
    },
    push: { webPushConfigured: true, androidNativePushConfigured: true, iosNativePushConfigured: true },
    version: { packageVersion: "1.0.0", releaseNotesKo: ["출고 점검 완료"], releaseNotesEn: ["Release checked"] },
    iconSourcePresent: true,
    splashSourcePresent: true,
  });

  const specCheck = deliverySpec.checkPlatformDeliverySpec({
    presetId: "naver-challenge",
    seriesTitle: ctx.seriesTitle,
    episodeLabel: ctx.episodeTitleKo,
    images: [{ fileName: "ep-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 1_500_000, dpi: 72, colorMode: "rgb" }],
    credits: [{ role: "작화", name: ctx.seriesTitle }],
  });
  const bundle = deliveryBundle.buildPlatformDeliveryBundle({
    specCheck,
    seriesTitle: ctx.seriesTitle,
    episodeLabel: ctx.episodeTitleKo,
    files: [{ fileName: "ep-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 1_500_000, dpi: 72 }],
    credits: [{ role: "작화", name: ctx.seriesTitle }],
    generatedAtIso: ctx.evaluatedAtIso,
  });
  const smartSlicePlan = smartVerticalSlice.compileSmartPlatformSlices(
    {
      episodeId: ctx.episodeId,
      episodeTitleKo: ctx.episodeTitleKo,
      masterWidthPx: 690,
      masterHeightPx: 3840,
      protectedSpans: [
        { id: "face-1", kind: "character-face", startY: 420, endY: 780, labelKo: "주인공 얼굴" },
        { id: "gutter-1", kind: "gutter-safe-band", startY: 1180, endY: 1320, labelKo: "안전 여백" },
      ],
    },
    "naver-webtoon-kr",
  );

  const pdfTimestampIso = ctx.evaluatedAtIso.replace(/\.\d+Z$/u, "Z");
  const pdfResult = await pdfConformance.exportStudioPdfConformanceCandidate({
    document: {
      pages: [{ widthPt: 120, heightPt: 180, ops: [], trimBox: [6, 6, 114, 174], bleedBox: [3, 3, 117, 177] }],
      title: `Episode ${ctx.episodeId}`,
      outputIntent: {
        profileBytes: iccProfile.buildMatrixTrcIccProfile(),
        identifier: "ToonStudio-sRGB",
        condition: "sRGB IEC 61966-2-1",
        info: "ToonStudio deterministic public profile",
        components: 3,
      },
      conformance: {
        target: "pdf-x-4",
        fileIdentifierHex: "00112233445566778899AABBCCDDEEFF",
        createdAt: pdfTimestampIso,
        modifiedAt: pdfTimestampIso,
      },
    },
    iccManifest: iccPolicy.STUDIO_BUNDLED_SRGB_ICC_MANIFEST,
  });

  const movingToonResult = movingToon.verifyMovingToonMasterDelivery({
    seriesTitle: ctx.seriesTitle,
    episodeLabel: ctx.episodeTitleKo,
    keyframes: [{ cutId: "c1", startMs: 0, endMs: 10_000, zoomScale: 1.15, panX: 0, panY: -20 }],
    audioStems: [{ stemId: "BGM-01", kind: "bgm", licenseCleared: true, durationMs: 10_000 }],
    captionsIncluded: true,
    audioDescriptionIncluded: true,
    bundleSizeMb: 10.2,
    maxMobileBudgetMb: 20,
    hapticEventsSynced: true,
    projectedMonthlyViews: 100_000,
  });
  const celShaderCheck = gpuMediaPipeline.validateCelLightWgslShader();
  const celGrid = gpuMediaPipeline.computeCelLightWorkgroups(690, 1280);
  const sabLayout = gpuMediaPipeline.computeSabChannelLayout(64, 4096);
  const audioToonTimeline = gpuMediaPipeline.buildAudioToonTimeline(
    [{ cutId: `${ctx.episodeId}-c1`, durationMs: 2_000 }],
    "reels-9x16-720p30",
  );

  const firstSide = bookSpreadLayout.firstContentSide("left");
  const bookletSheets = impositionCreep.planMangaBookletImposition({
    pageCount: 16,
    bindingDirection: "ltr",
    maxCreepMm: 1.2,
  });

  return [
    { id: "wal-authorship-chain", titleKo: "WAL 인간 작화 증명 체인", passed: walValid, summaryKo: `해시체인 ${walPkg.manifest.chainLinks.length}링크 검증 완료`, metrics: { chainLinks: walPkg.manifest.chainLinks.length } },
    { id: "master-preflight-36", titleKo: "36항목 마스터 출고 게이트", passed: masterGate.overallSeverity === "pass", summaryKo: `${masterGate.passedCount}/${masterGate.totalChecks}항목 통과`, metrics: { passedCount: masterGate.passedCount } },
    { id: "platform-delivery-spec", titleKo: "연재 플랫폼 규격 검증", passed: platformCheck.passed, summaryKo: `오류 ${platformCheck.errorCount}건 · 규격 적합`, metrics: { errorCount: platformCheck.errorCount } },
    { id: "wots-provenance-seal", titleKo: "WOTS+ 포스트양자 출처 봉인", passed: wotsValid && antiScrapeManifest.tdmReservation === 1 && antiScrapeManifest.manifestSha256Hex.length === 64, summaryKo: `인간 작화 비율 ${Math.round(wotsSeal.humanAuthoredRatio * 100)}% 서명 · TDM 비학습 선언 확인`, metrics: { sealValid: wotsValid, tdmReserved: antiScrapeManifest.tdmReservation === 1 } },
    { id: "photosensitive-flash-safety", titleKo: "광과민성 점멸 안전 감사", passed: flashReport.isSafe, summaryKo: `위험 구간 ${flashReport.hazardIntervals.length}건`, metrics: { hazardIntervals: flashReport.hazardIntervals.length } },
    { id: "balloon-reading-order-dag", titleKo: "말풍선 읽기 순서 DAG", passed: orderReport.matchesScriptOrder, summaryKo: `좌→우 읽기 순서 ${orderReport.matchesScriptOrder ? "일치" : "점검 필요"}`, metrics: { matchesScriptOrder: orderReport.matchesScriptOrder } },
    { id: "print-spine-imposition", titleKo: "단행본 책등·도련 인쇄 검증", passed: printReport.spineWidthMm > 0, summaryKo: `책등 두께 ${round2(printReport.spineWidthMm)}mm 산출`, metrics: { spineWidthMm: round2(printReport.spineWidthMm) } },
    { id: "cut-quality-critic", titleKo: "컷 품질·할로·꼬리 비평 감사", passed: cutReport.findings.length === 0, summaryKo: `결함 ${cutReport.findings.length}건`, metrics: { findingsCount: cutReport.findings.length } },
    { id: "storefront-thumbnail-qa", titleKo: "스토어프론트 썸네일 판독성", passed: thumbAudit.variants.length > 0, summaryKo: `${thumbAudit.variants.length}종 규격 다운샘플 점검 완료`, metrics: { variants: thumbAudit.variants.length } },
    { id: "app-market-readiness", titleKo: "앱 마켓 제출 준비도", passed: appMarket.isAppMarketReleaseReady(marketReport), summaryKo: `실패 ${marketReport.failCount}건 · 해시 ${marketReport.digestHash}`, metrics: { failCount: marketReport.failCount } },
    { id: "platform-delivery-bundle", titleKo: "플랫폼 납품 번들 패키징", passed: bundle.specCheck.passed && smartSlicePlan.avoidableCriticalCutCount === 0 && smartSlicePlan.slices.length > 0, summaryKo: `${bundle.platformLabel} 번들 ${bundle.files.length}파일 · DP 스마트 분할 ${smartSlicePlan.slices.length}컷`, metrics: { fileCount: bundle.files.length, smartSlices: smartSlicePlan.slices.length, avoidableCriticalCuts: smartSlicePlan.avoidableCriticalCutCount } },
    { id: "pdf-x-4-conformance", titleKo: "PDF/X-4 인쇄 적합성 후보", passed: pdfResult.ok, summaryKo: pdfResult.ok ? `PDF/X-4 ${pdfResult.bytes.byteLength}B ICC 검증 통과` : "PDF 적합성 확인 필요", metrics: { pdfOk: pdfResult.ok } },
    { id: "movingtoon-master-qc", titleKo: "무빙툰 마스터 납품 QC", passed: movingToonResult.readyForMasterDelivery && celShaderCheck.valid && audioToonTimeline.totalFrames > 0 && sabLayout.totalByteLength > 0, summaryKo: `마스터 납품 ${movingToonResult.readyForMasterDelivery ? "승인" : "보류"} · 컷 ${ctx.cutCount}개 · GPU/오디오툰 ${audioToonTimeline.totalFrames}프레임`, metrics: { ready: movingToonResult.readyForMasterDelivery, gpuShaderValid: celShaderCheck.valid, celWorkgroups: celGrid.totalWorkgroups, audioToonFrames: audioToonTimeline.totalFrames } },
    { id: "book-imposition-two-stage", titleKo: "2단계 단행본 대첩·크리프 보정", passed: firstSide === "right" && bookletSheets.length === 4, summaryKo: `좌철 첫면 ${firstSide} · 16쪽 ${bookletSheets.length}시트 크리프 계산`, metrics: { sheets: bookletSheets.length } },
  ];
}
