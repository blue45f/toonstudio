/**
 * 웹툰 연재 원고의 단행본·굿즈(아크릴 스탠드/포토카드/엽서/단행본) 통합 인쇄 프리플라이트 번들러.
 *
 * - Wave 85(`wasm64-wave85-ip-merch-diecut-emoticon-pack`):
 *   CMYK 총잉크량(TAC 300%/320%) 검사, Rights BOM 상업 라이선스 검증, 아크릴 스탠드 탭·포토카드 기하 직접 호출
 * - Wave 127(`wasm64-wave127-book-signature-imposition-and-gutter-creep-solver`):
 *   단행본 대수 조판, 책등 두께, 크립 보정, 재단선·도련·여백 안전 감사 직접 호출
 * - Wave 162(`wasm64-wave162-600dpi-monochrome-ink-hairline-preservation-kernel`):
 *   600DPI 1비트 흑백 펜선 이진화 및 머리카락 세선 끊김 방지 감사 직접 호출
 */

import {
  MERCH_PRODUCT_TEMPLATES,
  buildAcrylicStandeeTabGeometry,
  buildCollectiblePhotocardSpec,
  buildIpMerchReleasePackManifest,
  evaluateCmykPrintReadiness,
  mmToPx,
  type CmykPrintReadinessReport,
  type IpMerchReleasePackManifest,
  type MerchRightsBomAsset,
  type PhotocardGeometrySpec,
  type StandeeTabGeometry,
} from "../wasm64-wave85-ip-merch-diecut-emoticon-pack";
import {
  BOOK_PAPER_STOCK_PRESETS,
  DEFAULT_SAFE_MARGIN_MM,
  MIN_PRINT_BLEED_MM,
  auditBookPrintSafety,
  canonicalizeImpositionJson,
  compileBookSignatureImposition,
  roundMm,
  sha256ImpositionHex,
  type BookBindingMethod,
  type BookImpositionSpec,
  type BookPageContentSpec,
  type BookPrintSafetyAuditReport,
  type BookReadingDirection,
  type BookSignatureImpositionPlan,
  type DoublePageSpreadSpec,
} from "../wasm64-wave127-book-signature-imposition-and-gutter-creep-solver";
import {
  run600DpiInkHairlinePreservation,
  type GrayscaleInkBuffer,
  type MonochromeInkPipelineOutput,
  type PrintMonochromeProfileId,
} from "../wasm64-wave162-600dpi-monochrome-ink-hairline-preservation-kernel";

export type PrintGoodsTargetKind = "tankobon-book" | "acrylic-standee" | "photocard" | "postcard";
export type PrintPreflightVerdict = "pass" | "warn" | "block";
export type CmykTacLimitPercent = 300 | 320;

export interface PrintGoodsBookOptions {
  readonly rawPageCount: number;
  readonly bindingMethod?: BookBindingMethod;
  readonly readingDirection?: BookReadingDirection;
  readonly paperStockId?: keyof typeof BOOK_PAPER_STOCK_PRESETS;
  readonly paperThicknessMm?: number;
  readonly coverBoardThicknessMm?: number;
  readonly pages?: readonly BookPageContentSpec[];
  readonly spreads?: readonly DoublePageSpreadSpec[];
  readonly applyCreepCompensation?: boolean;
}

export interface PrintGoodsBundleInput {
  readonly workSlug: string;
  readonly workTitleKo: string;
  readonly skuCode?: string;
  readonly characterName?: string;
  readonly targetKind: PrintGoodsTargetKind;
  readonly trimWidthMm?: number;
  readonly trimHeightMm?: number;
  readonly bleedMm?: number;
  readonly safeMarginMm?: number;
  readonly artworkDpi?: number;
  readonly maxTotalInkLimitPercent?: CmykTacLimitPercent;
  readonly colorArtworkRgba: Uint8ClampedArray | Uint8Array;
  readonly monochromeInkPlate?: GrayscaleInkBuffer | null;
  readonly monochromeProfileId?: PrintMonochromeProfileId;
  readonly bookOptions?: PrintGoodsBookOptions;
  readonly rightsBomAssets?: readonly MerchRightsBomAsset[];
  readonly includeBackSide?: boolean;
  readonly includeHoloFoilMask?: boolean;
}

export interface PrintPreflightCheckItem {
  readonly checkId: string;
  readonly engine: "wave85-cmyk-merch" | "wave127-book-imposition" | "wave162-600dpi-ink" | "bundler-spec";
  readonly labelKo: string;
  readonly status: PrintPreflightVerdict;
  readonly detailKo: string;
}

export interface PrintGoodsNamingSpec {
  readonly packagePrefix: string;
  readonly cmykArtworkFilename: string;
  readonly monochromeInk600DpiFilename: string | null;
  readonly cutContourSvgFilename: string | null;
  readonly coverWithSpineFilename: string | null;
  readonly manifestFilename: string;
}

export interface PrintGoodsSpecificationManifest {
  readonly schema: "toonstudio.print-goods-cmyk-600dpi-bundle.v1";
  readonly targetKind: PrintGoodsTargetKind;
  readonly targetLabelKo: string;
  readonly workSlug: string;
  readonly workTitleKo: string;
  readonly skuCode: string;
  readonly trimWidthMm: number;
  readonly trimHeightMm: number;
  readonly bleedMm: number;
  readonly totalWithBleedWidthMm: number;
  readonly totalWithBleedHeightMm: number;
  readonly safeMarginMm: number;
  readonly estimatedSpineWidthMm: number | null;
  readonly maxCreepCompensationMm: number | null;
  readonly requiredColorDpi: number;
  readonly actualColorDpi: number;
  readonly requiredInkLineDpi: number;
  readonly maxTotalInkLimitPercent: CmykTacLimitPercent;
  readonly colorProfileName: string;
  readonly requiresWhiteUnderbase: boolean;
  readonly namingConvention: PrintGoodsNamingSpec;
  readonly manifestSha256Hex: string;
}

export interface PrintGoodsBundleResult {
  readonly verdict: PrintPreflightVerdict;
  readonly releaseApproved: boolean;
  readonly specification: PrintGoodsSpecificationManifest;
  readonly checks: readonly PrintPreflightCheckItem[];
  readonly blockingReasonsKo: readonly string[];
  readonly warningsKo: readonly string[];
  readonly cmykReport: CmykPrintReadinessReport;
  readonly merchReleaseManifest: IpMerchReleasePackManifest | null;
  readonly standeeTabGeometry: StandeeTabGeometry | null;
  readonly photocardGeometry: PhotocardGeometrySpec | null;
  readonly bookImpositionPlan: BookSignatureImpositionPlan | null;
  readonly bookSafetyAudit: BookPrintSafetyAuditReport | null;
  readonly monochromeInkOutput: MonochromeInkPipelineOutput | null;
  readonly summaryKo: string;
}

interface TargetDefaultGeometry {
  readonly labelKo: string;
  readonly trimWidthMm: number;
  readonly trimHeightMm: number;
  readonly bleedMm: number;
  readonly safeMarginMm: number;
  readonly requiredColorDpi: number;
  readonly requiresWhiteUnderbase: boolean;
}

const TARGET_DEFAULTS: Readonly<Record<PrintGoodsTargetKind, TargetDefaultGeometry>> = {
  "tankobon-book": {
    labelKo: "웹툰 단행본 (A5 표준)",
    trimWidthMm: 148,
    trimHeightMm: 210,
    bleedMm: MIN_PRINT_BLEED_MM,
    safeMarginMm: DEFAULT_SAFE_MARGIN_MM,
    requiredColorDpi: 300,
    requiresWhiteUnderbase: false,
  },
  "acrylic-standee": {
    labelKo: "아크릴 스탠드 세트",
    trimWidthMm: MERCH_PRODUCT_TEMPLATES["acrylic-standee-set"].maxWidthMm,
    trimHeightMm: MERCH_PRODUCT_TEMPLATES["acrylic-standee-set"].maxHeightMm,
    bleedMm: MIN_PRINT_BLEED_MM,
    safeMarginMm: 4.0,
    requiredColorDpi: 300,
    requiresWhiteUnderbase: true,
  },
  photocard: {
    labelKo: "컬렉터블 포토카드 (55×85mm)",
    trimWidthMm: MERCH_PRODUCT_TEMPLATES["collectible-photocard"].maxWidthMm,
    trimHeightMm: MERCH_PRODUCT_TEMPLATES["collectible-photocard"].maxHeightMm,
    bleedMm: MIN_PRINT_BLEED_MM,
    safeMarginMm: 3.0,
    requiredColorDpi: 300,
    requiresWhiteUnderbase: false,
  },
  postcard: {
    labelKo: "아트 엽서 (100×148mm)",
    trimWidthMm: 100,
    trimHeightMm: 148,
    bleedMm: MIN_PRINT_BLEED_MM,
    safeMarginMm: 5.0,
    requiredColorDpi: 300,
    requiresWhiteUnderbase: false,
  },
};

function sanitizeToken(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

function resolveVerdict(checks: readonly PrintPreflightCheckItem[]): PrintPreflightVerdict {
  let hasWarn = false;
  for (let i = 0; i < checks.length; i += 1) {
    const status = checks[i]?.status;
    if (status === "block") return "block";
    if (status === "warn") hasWarn = true;
  }
  return hasWarn ? "warn" : "pass";
}

/**
 * Wave 85(CMYK TAC·굿즈 규격·Rights BOM), Wave 127(단행본 조판·크립·책등),
 * Wave 162(600DPI 펜선 보존)를 일괄 호출해 통합 인쇄 프리플라이트 판정과 사양 매니페스트를 생성한다.
 */
export function bundlePrintGoodsWithPreflight(
  input: PrintGoodsBundleInput,
): PrintGoodsBundleResult {
  const defaults = TARGET_DEFAULTS[input.targetKind];
  const trimWidthMm = roundMm(input.trimWidthMm ?? defaults.trimWidthMm);
  const trimHeightMm = roundMm(input.trimHeightMm ?? defaults.trimHeightMm);
  const bleedMm = roundMm(input.bleedMm ?? defaults.bleedMm);
  const safeMarginMm = roundMm(input.safeMarginMm ?? defaults.safeMarginMm);
  const actualColorDpi = Math.round(input.artworkDpi ?? defaults.requiredColorDpi);
  const maxTotalInkLimitPercent: CmykTacLimitPercent = input.maxTotalInkLimitPercent ?? 300;
  const workSlug = sanitizeToken(input.workSlug, "toonstudio-print");
  const skuCode = sanitizeToken(input.skuCode ?? `${workSlug}-${input.targetKind}`, "sku-001").toUpperCase();

  const checks: PrintPreflightCheckItem[] = [];
  const blockingReasonsKo: string[] = [];
  const warningsKo: string[] = [];

  const pushCheck = (item: PrintPreflightCheckItem): void => {
    checks.push(item);
    if (item.status === "block") blockingReasonsKo.push(item.detailKo);
    else if (item.status === "warn") warningsKo.push(item.detailKo);
  };

  // 1) 기본 규격(도련 3mm · 컬러 해상도 300DPI) 검사
  if (bleedMm < MIN_PRINT_BLEED_MM) {
    pushCheck({
      checkId: "spec-bleed-min-3mm",
      engine: "bundler-spec",
      labelKo: "인쇄 도련 3mm 기준",
      status: "block",
      detailKo: `도련이 ${String(bleedMm)}mm로 인쇄소 표준 최소 도련(${String(MIN_PRINT_BLEED_MM)}mm)보다 부족해요.`,
    });
  } else {
    pushCheck({
      checkId: "spec-bleed-min-3mm",
      engine: "bundler-spec",
      labelKo: "인쇄 도련 3mm 기준",
      status: "pass",
      detailKo: `사방 도련 ${String(bleedMm)}mm 확보(표준 ${String(MIN_PRINT_BLEED_MM)}mm 이상).`,
    });
  }

  if (actualColorDpi < defaults.requiredColorDpi) {
    pushCheck({
      checkId: "spec-color-dpi",
      engine: "bundler-spec",
      labelKo: "CMYK 아트워크 해상도",
      status: "block",
      detailKo: `컬러 원고 해상도가 ${String(actualColorDpi)}DPI로 인쇄 기준(${String(defaults.requiredColorDpi)}DPI)에 미달해요.`,
    });
  } else {
    pushCheck({
      checkId: "spec-color-dpi",
      engine: "bundler-spec",
      labelKo: "CMYK 아트워크 해상도",
      status: "pass",
      detailKo: `컬러 아트워크 ${String(actualColorDpi)}DPI 충족.`,
    });
  }

  // 2) Wave 85: CMYK 총잉크량(TAC 300%/320%) 및 굿즈 기하·Rights BOM 점검
  const cmykReport = evaluateCmykPrintReadiness(input.colorArtworkRgba, maxTotalInkLimitPercent);
  const severeOverInk =
    !cmykReport.passed ||
    (cmykReport.peakOriginalTacPercent > maxTotalInkLimitPercent + 60 &&
      cmykReport.tacExceededPixelRatio > 0.35);

  if (severeOverInk) {
    pushCheck({
      checkId: "wave85-cmyk-tac",
      engine: "wave85-cmyk-merch",
      labelKo: `CMYK 총잉크량(TAC ${String(maxTotalInkLimitPercent)}%)`,
      status: "block",
      detailKo:
        `원본 최대 잉크량 ${String(cmykReport.peakOriginalTacPercent)}%가 상한(${String(maxTotalInkLimitPercent)}%)을 ` +
        `과도하게 초과해(초과 화소 ${String(Math.round(cmykReport.tacExceededPixelRatio * 100))}%) 뒤비침 위험이 커요.`,
    });
  } else if (cmykReport.warningsKo.length > 0) {
    pushCheck({
      checkId: "wave85-cmyk-tac",
      engine: "wave85-cmyk-merch",
      labelKo: `CMYK 총잉크량(TAC ${String(maxTotalInkLimitPercent)}%)`,
      status: "warn",
      detailKo: cmykReport.warningsKo.join(" "),
    });
  } else {
    pushCheck({
      checkId: "wave85-cmyk-tac",
      engine: "wave85-cmyk-merch",
      labelKo: `CMYK 총잉크량(TAC ${String(maxTotalInkLimitPercent)}%)`,
      status: "pass",
      detailKo:
        `GCR 클램핑 후 최대 TAC ${String(cmykReport.peakClampedTacPercent)}%` +
        `(상한 ${String(maxTotalInkLimitPercent)}% 이내).`,
    });
  }

  let standeeTabGeometry: StandeeTabGeometry | null = null;
  let photocardGeometry: PhotocardGeometrySpec | null = null;
  let merchReleaseManifest: IpMerchReleasePackManifest | null = null;

  if (input.targetKind === "acrylic-standee") {
    const widthPx = Math.round(mmToPx(trimWidthMm, actualColorDpi));
    const heightPx = Math.round(mmToPx(trimHeightMm, actualColorDpi));
    standeeTabGeometry = buildAcrylicStandeeTabGeometry(
      { minX: 0, minY: 0, maxX: widthPx, maxY: heightPx, width: widthPx, height: heightPx },
      actualColorDpi,
    );
  } else if (input.targetKind === "photocard") {
    photocardGeometry = buildCollectiblePhotocardSpec({
      dpi: actualColorDpi,
      includeBackSide: input.includeBackSide ?? true,
      includeHoloFoilMask: input.includeHoloFoilMask ?? true,
    });
  }

  if (input.rightsBomAssets !== undefined && input.rightsBomAssets.length > 0) {
    const wave85Type =
      input.targetKind === "acrylic-standee"
        ? "acrylic-standee-set"
        : input.targetKind === "photocard"
          ? "collectible-photocard"
          : "diecut-vinyl-sticker";
    merchReleaseManifest = buildIpMerchReleasePackManifest({
      ipTitle: input.workTitleKo,
      characterName: input.characterName ?? input.workTitleKo,
      skuCode,
      productType: wave85Type,
      rightsBomAssets: input.rightsBomAssets,
      cmykReport,
    });

    if (!merchReleaseManifest.rightsBomAudit.passed) {
      pushCheck({
        checkId: "wave85-rights-bom",
        engine: "wave85-cmyk-merch",
        labelKo: "Rights BOM 상업 라이선스 검수",
        status: "block",
        detailKo:
          merchReleaseManifest.rightsBomAudit.blockedReasonsKo.join(" ") ||
          "상업 인쇄 라이선스가 확인되지 않은 자산이 포함되어 출고가 차단됐어요.",
      });
    } else {
      pushCheck({
        checkId: "wave85-rights-bom",
        engine: "wave85-cmyk-merch",
        labelKo: "Rights BOM 상업 라이선스 검수",
        status: "pass",
        detailKo: `상업 자산 ${String(merchReleaseManifest.rightsBomAudit.verifiedCount)}/${String(merchReleaseManifest.rightsBomAudit.totalAssets)}건 라이선스 검증 완료.`,
      });
    }
  }

  // 3) Wave 127: 단행본 조판·책등 두께·제본 크립·재단 안전 여백 검사
  let bookImpositionPlan: BookSignatureImpositionPlan | null = null;
  let bookSafetyAudit: BookPrintSafetyAuditReport | null = null;
  let estimatedSpineWidthMm: number | null = null;
  let maxCreepCompensationMm: number | null = null;

  if (input.targetKind === "tankobon-book" || input.bookOptions !== undefined) {
    const bookOpts = input.bookOptions ?? { rawPageCount: 192 };
    const paperPreset =
      bookOpts.paperStockId !== undefined
        ? BOOK_PAPER_STOCK_PRESETS[bookOpts.paperStockId]
        : BOOK_PAPER_STOCK_PRESETS["snow-white-120g"];
    const spec: BookImpositionSpec = {
      bookId: workSlug,
      bookTitle: input.workTitleKo,
      rawPageCount: bookOpts.rawPageCount,
      bindingMethod: bookOpts.bindingMethod ?? "perfect-bound-pur",
      readingDirection: bookOpts.readingDirection ?? "ltr-korean-western",
      trimWidthMm,
      trimHeightMm,
      paperThicknessMm: bookOpts.paperThicknessMm ?? paperPreset?.paperThicknessMm ?? 0.115,
      coverBoardThicknessMm: bookOpts.coverBoardThicknessMm,
      bleedMm,
      safeMarginMm,
      applyCreepCompensation: bookOpts.applyCreepCompensation ?? true,
    };

    bookImpositionPlan = compileBookSignatureImposition(spec);
    estimatedSpineWidthMm = bookImpositionPlan.spineWidthMm;
    maxCreepCompensationMm = bookImpositionPlan.maxCreepShiftTowardSpineMm;

    bookSafetyAudit = auditBookPrintSafety(bookImpositionPlan, {
      pages: bookOpts.pages ?? [],
      spreads: bookOpts.spreads ?? [],
      minBleedMm: MIN_PRINT_BLEED_MM,
      safeMarginMmOverride: safeMarginMm,
    });

    if (!bookSafetyAudit.releaseReady) {
      pushCheck({
        checkId: "wave127-book-safety",
        engine: "wave127-book-imposition",
        labelKo: "단행본 크립·책등·재단선 감사",
        status: "block",
        detailKo:
          `단행본 인쇄 차단 요소 ${String(bookSafetyAudit.blockerCount)}건 적발 ` +
          `(책등 먹힘 ${String(bookSafetyAudit.spineGutterBlockerCount)}건 · 도련 부족 ${String(bookSafetyAudit.insufficientBleedBlockerCount)}건).`,
      });
    } else if (bookSafetyAudit.warningCount > 0) {
      pushCheck({
        checkId: "wave127-book-safety",
        engine: "wave127-book-imposition",
        labelKo: "단행본 크립·책등·재단선 감사",
        status: "warn",
        detailKo:
          `책등 ${String(estimatedSpineWidthMm)}mm · 크립 보정 ${String(maxCreepCompensationMm)}mm 계산 완료, ` +
          `외곽 여백 주의 ${String(bookSafetyAudit.warningCount)}건 확인 필요.`,
      });
    } else {
      pushCheck({
        checkId: "wave127-book-safety",
        engine: "wave127-book-imposition",
        labelKo: "단행본 크립·책등·재단선 감사",
        status: "pass",
        detailKo:
          `대수 ${String(bookImpositionPlan.signatureCount)}대(${String(bookImpositionPlan.paddedPageCount)}p) · ` +
          `책등 ${String(estimatedSpineWidthMm)}mm · 최대 크립 보정 ${String(maxCreepCompensationMm)}mm 검증 통과.`,
      });
    }
  }

  // 4) Wave 162: 600DPI 1비트 흑백 펜선 보존 검사
  let monochromeInkOutput: MonochromeInkPipelineOutput | null = null;
  if (input.monochromeInkPlate !== undefined && input.monochromeInkPlate !== null) {
    const profileId: PrintMonochromeProfileId = input.monochromeProfileId ?? "600dpi-tankobon-offset";
    monochromeInkOutput = run600DpiInkHairlinePreservation({
      title: `${input.workTitleKo} 600DPI 먹선 검수`,
      profileId,
      grayscale: input.monochromeInkPlate,
    });
    const audit = monochromeInkOutput.comparison.preservedAudit;

    if (input.monochromeInkPlate.dpi < 600) {
      pushCheck({
        checkId: "wave162-ink-dpi",
        engine: "wave162-600dpi-ink",
        labelKo: "먹선 판하 600DPI 기준",
        status: "block",
        detailKo: `흑백 펜선 판하 해상도가 ${String(input.monochromeInkPlate.dpi)}DPI로 600DPI 기준에 미달해요.`,
      });
    } else if (audit.status === "FAIL" || (audit.belowPrintMinimum && audit.hairlineDropoutCount > 0)) {
      pushCheck({
        checkId: "wave162-ink-hairline",
        engine: "wave162-600dpi-ink",
        labelKo: "600DPI 머리카락 세선 보존",
        status: "block",
        detailKo:
          `600DPI 먹선 판하에서 세선 끊김(${String(audit.hairlineDropoutCount)}건) 또는 ` +
          `제판 최소 선폭 미달(${String(roundMm(audit.minPhysicalWidthMm))}mm < ${String(audit.minSafeStrokeWidthMm)}mm)이 발견됐어요.`,
      });
    } else if (audit.status === "WARN" || audit.belowPrintMinimum) {
      pushCheck({
        checkId: "wave162-ink-hairline",
        engine: "wave162-600dpi-ink",
        labelKo: "600DPI 머리카락 세선 보존",
        status: "warn",
        detailKo:
          `세선 보존 처리 완료(연속성 ${String(monochromeInkOutput.comparison.continuityScoreAfter)}점), ` +
          `최소 선폭 ${String(roundMm(audit.minPhysicalWidthMm))}mm 구간을 확인하세요.`,
      });
    } else {
      pushCheck({
        checkId: "wave162-ink-hairline",
        engine: "wave162-600dpi-ink",
        labelKo: "600DPI 머리카락 세선 보존",
        status: "pass",
        detailKo:
          `600DPI 1비트 먹선 보존 통과(복구 잉크 +${String(monochromeInkOutput.comparison.recoveredInkPixels)}px · ` +
          `평행 세선 유착 없음).`,
      });
    }
  }

  const totalWithBleedWidthMm = roundMm(trimWidthMm + bleedMm * 2);
  const totalWithBleedHeightMm = roundMm(trimHeightMm + bleedMm * 2);
  const packagePrefix = `${workSlug}_${input.targetKind}_${String(Math.round(trimWidthMm))}x${String(Math.round(trimHeightMm))}mm`;
  const namingConvention: PrintGoodsNamingSpec = {
    packagePrefix,
    cmykArtworkFilename: `${packagePrefix}_cmyk_tac${String(maxTotalInkLimitPercent)}_${String(actualColorDpi)}dpi.pdf`,
    monochromeInk600DpiFilename:
      monochromeInkOutput !== null ? `${packagePrefix}_k100_1bit_600dpi.tiff` : null,
    cutContourSvgFilename:
      input.targetKind === "acrylic-standee" || input.targetKind === "photocard"
        ? `${packagePrefix}_cutcontour_spotwhite.svg`
        : null,
    coverWithSpineFilename:
      estimatedSpineWidthMm !== null
        ? `${packagePrefix}_cover_spine-${String(estimatedSpineWidthMm)}mm_bleed${String(bleedMm)}mm.pdf`
        : null,
    manifestFilename: `${packagePrefix}_preflight-manifest.json`,
  };

  const verdict = resolveVerdict(checks);
  const manifestSeed = {
    schema: "toonstudio.print-goods-cmyk-600dpi-bundle.v1",
    targetKind: input.targetKind,
    workSlug,
    skuCode,
    trimWidthMm,
    trimHeightMm,
    bleedMm,
    safeMarginMm,
    estimatedSpineWidthMm,
    maxCreepCompensationMm,
    actualColorDpi,
    maxTotalInkLimitPercent,
    verdict,
    cmykPeakClampedTac: cmykReport.peakClampedTacPercent,
    bookManifestSha: bookSafetyAudit?.impositionManifestSha256Hex ?? null,
    inkBinarySha: monochromeInkOutput?.binaryFingerprintSha256 ?? null,
    namingConvention,
  };
  const manifestSha256Hex = sha256ImpositionHex(canonicalizeImpositionJson(manifestSeed));

  const specification: PrintGoodsSpecificationManifest = {
    schema: "toonstudio.print-goods-cmyk-600dpi-bundle.v1",
    targetKind: input.targetKind,
    targetLabelKo: defaults.labelKo,
    workSlug,
    workTitleKo: input.workTitleKo,
    skuCode,
    trimWidthMm,
    trimHeightMm,
    bleedMm,
    totalWithBleedWidthMm,
    totalWithBleedHeightMm,
    safeMarginMm,
    estimatedSpineWidthMm,
    maxCreepCompensationMm,
    requiredColorDpi: defaults.requiredColorDpi,
    actualColorDpi,
    requiredInkLineDpi: 600,
    maxTotalInkLimitPercent,
    colorProfileName: cmykReport.colorProfileName,
    requiresWhiteUnderbase: defaults.requiresWhiteUnderbase,
    namingConvention,
    manifestSha256Hex,
  };

  const verdictLabelKo = verdict === "pass" ? "출고 가능" : verdict === "warn" ? "주의 확인" : "출고 차단";
  const spineText = estimatedSpineWidthMm !== null ? ` · 책등 ${String(estimatedSpineWidthMm)}mm` : "";
  const summaryKo =
    `[${input.workTitleKo} · ${defaults.labelKo}] 프리플라이트 ${verdictLabelKo} ` +
    `(재단 ${String(trimWidthMm)}×${String(trimHeightMm)}mm · 도련 ${String(bleedMm)}mm${spineText} · ` +
    `TAC ${String(cmykReport.peakClampedTacPercent)}%/${String(maxTotalInkLimitPercent)}%).`;

  return {
    verdict,
    releaseApproved: verdict !== "block",
    specification,
    checks,
    blockingReasonsKo,
    warningsKo,
    cmykReport,
    merchReleaseManifest,
    standeeTabGeometry,
    photocardGeometry,
    bookImpositionPlan,
    bookSafetyAudit,
    monochromeInkOutput,
    summaryKo,
  };
}
