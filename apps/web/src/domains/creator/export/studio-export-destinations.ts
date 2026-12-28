import {
  useWorkflowPackRuntimeBindings,
  getLatestWorkflowPackRuntimeBindings,
} from "../assistant/use-workflow-pack-runtime-consumer";
import { isVerifiedProceduralSvgImage, studioAssetRightsPlacements } from "../assets/asset-rights-projection";
import { studioExportPreset } from "../save-first/studio-export-presets";
import type { El } from "../studio-element-model";
import { isLicenseBlockedForCommercial, type PreflightAssetLicense, type PreflightBubbleBox } from "./studio-commercial-preflight-gate";
import type { ExportFormat } from "./studio-export";
import {
  planStudioExportPrintGeometry,
  studioExportGeometryPreset,
  type StudioExportGeometryPresetId,
} from "./studio-export-package-preflight";
import { findExportPreset, planStripSlices, recommendScale } from "./studio-export-presets";
import { resolveExportRightsReceiptPayload } from "./studio-export-rights-receipt-adapter";
import {
  evaluateCommercialExportPreflight,
  type StudioExportTargetId,
} from "./studio-unified-preflight-contract";

export type StudioExportDestinationId = "webtoon" | "sns" | "print";

interface StudioExportDestinationSpec {
  readonly id: StudioExportDestinationId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly subtitleKo: string;
  readonly subtitleEn: string;
  readonly exportTarget: StudioExportTargetId;
  readonly exportPresetId: string | null;
  readonly saveFirstPresetId: string;
  readonly recommendedFormat: ExportFormat;
  readonly verticalSlicing: boolean;
  readonly geometryPresetId: StudioExportGeometryPresetId;
  readonly targetDpi: number;
  readonly publishProfile: "webtoon" | "generic";
}

interface StudioExportDestinationPatch {
  readonly destinationId: StudioExportDestinationId;
  readonly exportFormat: ExportFormat;
  readonly exportPresetId: string | null;
  readonly exportScale: number;
  readonly geometryPresetId: StudioExportGeometryPresetId;
  readonly targetDpi: number;
  readonly enableVerticalSlice: boolean;
}

interface StudioExportDestinationRightsFinding {
  readonly assetId: string;
  readonly canonicalAssetId?: string;
  readonly name: string;
  readonly licenseCode: string;
  readonly reasonKind: "non-commercial" | "unverified";
}

interface StudioExportRightsGateState {
  readonly blocked: boolean;
  readonly blockerCount: number;
  readonly findings: readonly StudioExportDestinationRightsFinding[];
  readonly reasonKo: string | null;
  readonly reasonEn: string | null;
}

interface StudioExportDestinationReadiness {
  readonly destinationId: StudioExportDestinationId | null;
  readonly commercialBlocked: boolean;
  readonly status: "ready" | "warning" | "blocked";
  readonly rightsBlockerCount: number;
  readonly rightsReasonKo: string | null;
  readonly rightsReasonEn: string | null;
  readonly readinessLineKo: string;
  readonly readinessLineEn: string;
  readonly sliceCount: number | null;
  readonly printEffectiveDpi: number | null;
  readonly printRecommendedScale: number | null;
  readonly rightsFixHref: string;
}

const PRINT_B6_SPEC = studioExportGeometryPreset("print300-b6");
const PRINT_TRIM_SUMMARY =
  PRINT_B6_SPEC.trimWidthMm && PRINT_B6_SPEC.trimHeightMm
    ? `${PRINT_B6_SPEC.trimWidthMm}×${PRINT_B6_SPEC.trimHeightMm}mm`
    : "B6";
const PRINT_BLEED_SUMMARY = PRINT_B6_SPEC.bleedMm ?? 3;

export const STUDIO_EXPORT_DESTINATIONS: readonly StudioExportDestinationSpec[] = Object.freeze([
  {
    id: "webtoon",
    labelKo: "웹툰 연재 투고",
    labelEn: "Webtoon serialization",
    subtitleKo: "세로 800px · 1280px 분할 · JPG",
    subtitleEn: "800px vertical · 1280px slices · JPG",
    exportTarget: "webtoon-platform",
    exportPresetId: "webtoon-canvas",
    saveFirstPresetId: "generic-webtoon",
    recommendedFormat: "jpg",
    verticalSlicing: true,
    geometryPresetId: "webtoon72",
    targetDpi: 72,
    publishProfile: "webtoon",
  },
  {
    id: "sns",
    labelKo: "SNS 카드",
    labelEn: "SNS card",
    subtitleKo: "가로 1080px 피드 · sRGB PNG/JPG",
    subtitleEn: "1080px-wide feed · sRGB PNG/JPG",
    exportTarget: "social",
    exportPresetId: "instagram-square",
    saveFirstPresetId: "sns-card",
    recommendedFormat: "png",
    verticalSlicing: false,
    geometryPresetId: "webtoon72",
    targetDpi: 72,
    publishProfile: "generic",
  },
  {
    id: "print",
    labelKo: "단행본 인쇄",
    labelEn: "Print edition",
    subtitleKo: `300 DPI · ${PRINT_TRIM_SUMMARY} 도련 ${PRINT_BLEED_SUMMARY}mm`,
    subtitleEn: `300 DPI · ${PRINT_TRIM_SUMMARY} bleed ${PRINT_BLEED_SUMMARY}mm`,
    exportTarget: "print",
    exportPresetId: null,
    saveFirstPresetId: "print-edition",
    recommendedFormat: "png",
    verticalSlicing: false,
    geometryPresetId: "print300-b6",
    targetDpi: 300,
    publishProfile: "generic",
  },
]);

const UNVERIFIED_LICENSE_RE = /^(?:unknown|unverified|restricted|prohibited|pending|미확인|확인\s*필요)$/iu;
const WEBTOON_PRESET_IDS = new Set(["webtoon-canvas", "naver-challenge", "kakaopage", "lezhin"]);
const SNS_PRESET_IDS = new Set(["instagram-square", "instagram-portrait"]);

function destinationSpec(id: StudioExportDestinationId): StudioExportDestinationSpec {
  return STUDIO_EXPORT_DESTINATIONS.find((item) => item.id === id) ?? STUDIO_EXPORT_DESTINATIONS[0]!;
}

export function inferStudioExportDestination(input: {
  readonly exportPresetId: string | null;
  readonly exportFormat: ExportFormat;
  readonly geometryPresetId?: StudioExportGeometryPresetId | null;
  readonly geometryDpi?: number;
}): StudioExportDestinationId | null {
  if (input.exportPresetId && WEBTOON_PRESET_IDS.has(input.exportPresetId)) return "webtoon";
  if (input.exportPresetId && SNS_PRESET_IDS.has(input.exportPresetId)) return "sns";
  if (
    input.geometryPresetId === "print300-b6"
    || input.geometryPresetId === "print300-a4"
    || (input.geometryDpi !== undefined && input.geometryDpi >= 300)
  ) {
    return input.exportFormat === "webp" ? null : "print";
  }
  return null;
}

export function resolveStudioExportDestinationPatch(
  destinationId: StudioExportDestinationId,
  canvasWidth: number,
  canvasHeight: number,
): StudioExportDestinationPatch {
  const spec = destinationSpec(destinationId);
  const savePreset = studioExportPreset(spec.saveFirstPresetId);
  const targetDpi = savePreset?.recommendedDpi ?? spec.targetDpi;

  if (destinationId === "print") {
    const geometry = studioExportGeometryPreset(spec.geometryPresetId);
    const printPlan =
      geometry.trimWidthMm && geometry.trimHeightMm
        ? planStudioExportPrintGeometry({
            canvasWidthPx: Math.max(1, canvasWidth),
            canvasHeightPx: Math.max(1, canvasHeight),
            dpi: targetDpi,
            trimWidthMm: geometry.trimWidthMm,
            trimHeightMm: geometry.trimHeightMm,
            ...(geometry.bleedMm !== undefined ? { bleedMm: geometry.bleedMm } : {}),
            exportScale: 1,
          })
        : null;
    return {
      destinationId,
      exportFormat: spec.recommendedFormat,
      exportPresetId: null,
      exportScale: printPlan?.recommendedScale ?? 2,
      geometryPresetId: spec.geometryPresetId,
      targetDpi,
      enableVerticalSlice: false,
    };
  }

  const preset = spec.exportPresetId ? findExportPreset(spec.exportPresetId) : undefined;
  const exportScale = preset ? recommendScale(canvasWidth, preset) : 1;
  return {
    destinationId,
    exportFormat: spec.recommendedFormat,
    exportPresetId: spec.exportPresetId,
    exportScale,
    geometryPresetId: spec.geometryPresetId,
    targetDpi,
    enableVerticalSlice: savePreset?.verticalSlicing ?? spec.verticalSlicing,
  };
}

interface PageLike {
  readonly id?: unknown;
  readonly elements?: unknown;
}

function toProjectionPages(
  documentPages?: readonly object[] | null,
  activePage?: object | null,
): readonly { readonly id: string; readonly elements: readonly El[] }[] {
  const raw = documentPages && documentPages.length > 0 ? documentPages : activePage ? [activePage] : [];
  const pages: { readonly id: string; readonly elements: readonly El[] }[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const candidate = raw[index] as PageLike | null | undefined;
    if (!candidate || !Array.isArray(candidate.elements)) continue;
    pages.push({
      id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id : `page-${index + 1}`,
      elements: candidate.elements as readonly El[],
    });
  }
  return pages;
}

function extractBubbleBoxes(
  pages: readonly { readonly id: string; readonly elements: readonly El[] }[],
): readonly PreflightBubbleBox[] {
  const bubbles: PreflightBubbleBox[] = [];
  for (const page of pages) {
    for (const element of page.elements) {
      if (element.type !== "bubble" && element.type !== "text") continue;
      const text = typeof element.text === "string" ? element.text.trim() : "";
      if (!text) continue;
      const fontSizePx = typeof element.fontSize === "number" && element.fontSize > 0 ? element.fontSize : 16;
      const topY = typeof element.y === "number" && Number.isFinite(element.y) ? element.y : 0;
      const height =
        typeof (element as { height?: unknown }).height === "number"
        && Number.isFinite((element as { height: number }).height)
          ? Math.max(16, (element as { height: number }).height)
          : Math.max(24, fontSizePx * 2);
      bubbles.push({ id: element.id, text, fontSizePx, topY, bottomY: topY + height });
    }
  }
  return bubbles;
}

function classifyLicenseFailure(licenseCode: string): "non-commercial" | "unverified" | null {
  const normalized = licenseCode.trim();
  if (!normalized || UNVERIFIED_LICENSE_RE.test(normalized)) return "unverified";
  if (isLicenseBlockedForCommercial(normalized)) return "non-commercial";
  return null;
}

function isLocalWorkImage(element: El): boolean {
  if (element.type !== "image" || element.bg3dScene || element.vrmScene || element.bundleSourceCredit) return false;
  if (isVerifiedProceduralSvgImage(element)) return true;
  return typeof element.src === "string" && /^(?:data:image\/[^;,\s]+(?:;[^,]*)?,.|blob:\S)/iu.test(element.src.trimStart());
}

function collectRightsFindings(input: {
  readonly documentPages?: readonly object[] | null;
  readonly activePage?: object | null;
  readonly rightsAssets?: readonly PreflightAssetLicense[];
}): readonly StudioExportDestinationRightsFinding[] {
  const findings: StudioExportDestinationRightsFinding[] = [];
  const seen = new Set<string>();
  const push = (finding: StudioExportDestinationRightsFinding) => {
    const key = `${finding.canonicalAssetId ?? finding.assetId}:${finding.reasonKind}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(finding);
  };

  // 1. Active Workflow Pack Rights BOM receipt (fail-closed)
  const bindings = getLatestWorkflowPackRuntimeBindings();
  const receipt = bindings?.exportReceiptAttachment?.receipt ?? null;
  if (receipt) {
    for (let index = 0; index < receipt.assets.length; index += 1) {
      const asset = receipt.assets[index]!;
      const failure = classifyLicenseFailure(asset.license);
      if (asset.commercialStatus === "blocked" || failure !== null) {
        push({
          assetId: `${receipt.packId}-asset-${index + 1}`,
          name: asset.assetLabel,
          licenseCode: asset.license || "UNKNOWN",
          reasonKind: failure ?? "non-commercial",
        });
      }
    }
    if (!receipt.clearedForCommercialExport && findings.length === 0) {
      push({
        assetId: `workflow-pack-${receipt.packId}`,
        name: receipt.packName,
        licenseCode: receipt.blockedLicenses[0] ?? "NON-COMMERCIAL",
        reasonKind: "non-commercial",
      });
    }
  } else {
    const payload = resolveExportRightsReceiptPayload();
    if (payload.attached && !payload.clearedForCommercialExport) {
      push({
        assetId: "workflow-pack-rights-receipt",
        name: payload.filename ?? "Rights BOM",
        licenseCode: "NON-COMMERCIAL",
        reasonKind: "non-commercial",
      });
    }
  }

  // 2. Explicit Rights BOM asset licenses (fail-closed)
  for (const asset of input.rightsAssets ?? []) {
    const failure = classifyLicenseFailure(asset.licenseCode);
    if (failure) {
      push({
        assetId: asset.assetId,
        name: asset.name,
        licenseCode: asset.licenseCode.trim() || "UNKNOWN",
        reasonKind: failure,
      });
    }
  }

  // 3. Placed raster / external / AI / 3D assets on document pages (fail-closed)
  const pages = toProjectionPages(input.documentPages, input.activePage);
  let placement = 0;
  for (const { usage, element } of studioAssetRightsPlacements(pages)) {
    placement += 1;
    const assetId = typeof usage.assetId === "string" && usage.assetId ? usage.assetId : `placed-asset-${placement}`;
    const licenseId = typeof usage.licenseId === "string" ? usage.licenseId : "unknown";
    const licenseLabel = typeof usage.licenseLabel === "string" ? usage.licenseLabel : "";
    const commercial = usage.commercialUse;
    const canonicalAssetId = usage.source?.kind === "community" && usage.source.id === assetId
      ? `community:${assetId}`
      : usage.source?.kind === "ai-generated" && element.type === "image" && element.aiProvenance && assetId === `ai:${element.id}`
        ? `ai-provenance:${element.id}`
        : undefined;

    if (
      commercial === false
      || commercial === "prohibited"
      || isLicenseBlockedForCommercial(licenseId)
      || isLicenseBlockedForCommercial(licenseLabel)
    ) {
      push({
        assetId,
        ...(canonicalAssetId ? { canonicalAssetId } : {}),
        name: licenseLabel || assetId,
        licenseCode: licenseId !== "unknown" ? licenseId : "NON-COMMERCIAL",
        reasonKind: "non-commercial",
      });
    } else if (commercial !== true && commercial !== "allowed") {
      const sourceKind = usage.source?.kind;
      // 작가가 직접 가져온 로컬 작업 이미지(data:/blob:)와 스튜디오 내부 AI 보정 레이어는
      // 권리 미확인 외부 URL 소재로 오탐해 로컬 출고·레이어 저장을 막지 않는다.
      if ((sourceKind === "local-upload" || sourceKind === "ai-generated") && isLocalWorkImage(element)) {
        continue;
      }
      push({
        assetId,
        ...(canonicalAssetId ? { canonicalAssetId } : {}),
        name: licenseLabel || assetId,
        licenseCode: licenseId,
        reasonKind: "unverified",
      });
    }
  }

  return Object.freeze(findings);
}

function buildRightsBlockReasons(
  findings: readonly StudioExportDestinationRightsFinding[],
): { readonly reasonKo: string | null; readonly reasonEn: string | null } {
  if (findings.length === 0) return { reasonKo: null, reasonEn: null };
  const nonCommercial = findings.filter((item) => item.reasonKind === "non-commercial");
  const unverified = findings.filter((item) => item.reasonKind === "unverified");
  const count = findings.length;
  if (nonCommercial.length > 0 && unverified.length > 0) {
    return {
      reasonKo: `상업 출고 불가: 비상업·미확인 외부 소재 ${count}건이 있어 권리 확인 전에는 내보낼 수 없어요.`,
      reasonEn: `Commercial export blocked: ${count} non-commercial or unverified external assets require rights clearance.`,
    };
  }
  if (nonCommercial.length > 0) {
    const code = nonCommercial[0]!.licenseCode;
    return {
      reasonKo: `상업 출고 불가: 비상업 라이선스(${code}) 소재 ${count}건을 교체하거나 권리를 확인해 주세요.`,
      reasonEn: `Commercial export blocked: replace or clear ${count} non-commercial (${code}) asset(s).`,
    };
  }
  return {
    reasonKo: `상업 출고 불가: 권리 미확인 외부 소재 ${count}건을 확인하거나 교체해 주세요.`,
    reasonEn: `Commercial export blocked: verify or replace ${count} unverified external asset(s).`,
  };
}

function evaluateStudioExportRightsGate(input: {
  readonly documentPages?: readonly object[] | null;
  readonly activePage?: object | null;
  readonly rightsAssets?: readonly PreflightAssetLicense[];
}): StudioExportRightsGateState {
  const findings = collectRightsFindings(input);
  const { reasonKo, reasonEn } = buildRightsBlockReasons(findings);
  return Object.freeze({
    blocked: findings.length > 0,
    blockerCount: findings.length,
    findings,
    reasonKo,
    reasonEn,
  });
}

export function useStudioExportRightsGate(
  documentPages?: readonly object[] | null,
  activePage?: object | null,
  rightsAssets?: readonly PreflightAssetLicense[],
): StudioExportRightsGateState {
  // Re-evaluate automatically when Workflow Pack runtime bindings update.
  useWorkflowPackRuntimeBindings();
  return evaluateStudioExportRightsGate({ documentPages, activePage, rightsAssets });
}

export function evaluateStudioExportDestinationReadiness(input: {
  readonly destinationId: StudioExportDestinationId | null;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportScale: number;
  readonly exportFormat: ExportFormat;
  readonly geometryDpi?: number;
  readonly documentPages?: readonly object[] | null;
  readonly activePage?: object | null;
  readonly rightsAssets?: readonly PreflightAssetLicense[];
  readonly sourceWorkId?: string | null;
}): StudioExportDestinationReadiness {
  const spec = input.destinationId ? destinationSpec(input.destinationId) : STUDIO_EXPORT_DESTINATIONS[0]!;
  const outW = Math.max(1, Math.round(input.canvasWidth * input.exportScale));
  const outH = Math.max(1, Math.round(input.canvasHeight * input.exportScale));
  const pages = toProjectionPages(input.documentPages, input.activePage);
  const bubbles = extractBubbleBoxes(pages);
  const rightsGate = evaluateStudioExportRightsGate({
    documentPages: input.documentPages,
    activePage: input.activePage,
    rightsAssets: input.rightsAssets,
  });
  const gateAssets: PreflightAssetLicense[] = rightsGate.findings.map((item) => ({
    assetId: item.assetId,
    name: item.name,
    licenseCode: item.reasonKind === "unverified" ? "NON-COMMERCIAL" : item.licenseCode,
  }));
  const preflight = evaluateCommercialExportPreflight({
    exportTarget: spec.exportTarget,
    publishProfile: spec.publishProfile,
    documentWidthPx: outW,
    documentHeightPx: outH,
    bubbles,
    assets: gateAssets,
  });

  const commercialBlocked = rightsGate.blocked || preflight.rightsBom.status === "blocked";
  const rightsBlockerCount = Math.max(rightsGate.blockerCount, preflight.rightsBom.blockerCount);
  const rightsReasonKo =
    rightsGate.reasonKo
    ?? (commercialBlocked ? "상업 출고 불가: Rights BOM 권리 차단을 먼저 해결해 주세요." : null);
  const rightsReasonEn =
    rightsGate.reasonEn
    ?? (commercialBlocked ? "Commercial export blocked: resolve Rights BOM issues first." : null);
  const rightsFixHref = input.sourceWorkId
    ? `/studio/work/${encodeURIComponent(input.sourceWorkId)}/publish`
    : "/studio/publish";

  const webtoonPreset = findExportPreset("webtoon-canvas");
  const sliceCount =
    input.destinationId === "webtoon" && webtoonPreset?.maxImageHeight
      ? Math.max(1, planStripSlices(outH, webtoonPreset.maxImageHeight).length)
      : null;

  const printPlan =
    input.destinationId === "print" && PRINT_B6_SPEC.trimWidthMm && PRINT_B6_SPEC.trimHeightMm
      ? planStudioExportPrintGeometry({
          canvasWidthPx: Math.max(1, input.canvasWidth),
          canvasHeightPx: Math.max(1, input.canvasHeight),
          dpi: Math.max(300, input.geometryDpi ?? 300),
          trimWidthMm: PRINT_B6_SPEC.trimWidthMm,
          trimHeightMm: PRINT_B6_SPEC.trimHeightMm,
          ...(PRINT_B6_SPEC.bleedMm !== undefined ? { bleedMm: PRINT_B6_SPEC.bleedMm } : {}),
          exportScale: Math.max(0.01, input.exportScale),
        })
      : null;

  const printEffectiveDpi = printPlan ? Math.round(printPlan.currentDpi) : null;
  const printRecommendedScale = printPlan?.recommendedScale ?? null;

  let status: "ready" | "warning" | "blocked" = "ready";
  if (commercialBlocked) {
    status = "blocked";
  } else if (
    (printPlan && printPlan.issue !== null)
    || preflight.warningCount > 0
  ) {
    status = "warning";
  }

  let readinessLineKo = "상업 권리 점검 통과 · 출고할 수 있어요.";
  let readinessLineEn = "Rights BOM cleared · Ready to export.";
  if (commercialBlocked) {
    readinessLineKo = rightsReasonKo ?? "상업 출고 불가: 권리 확인이 필요해요.";
    readinessLineEn = rightsReasonEn ?? "Commercial export blocked: rights clearance required.";
  } else if (input.destinationId === "webtoon") {
    const slicesLabel = sliceCount ?? 1;
    readinessLineKo = `세로 1280px 분할(${slicesLabel}장) · 상업 권리 확인됨`;
    readinessLineEn = `1280px vertical slicing (${slicesLabel} slices) · Commercial rights cleared`;
  } else if (input.destinationId === "sns") {
    const formatText = input.exportFormat.toUpperCase();
    readinessLineKo = `${outW}×${outH} sRGB ${formatText} · 상업 권리 확인됨`;
    readinessLineEn = `${outW}×${outH} sRGB ${formatText} · Commercial rights cleared`;
  } else if (input.destinationId === "print") {
    const dpiText = printEffectiveDpi ?? 300;
    readinessLineKo =
      printPlan?.issue
        ? `B6(${PRINT_TRIM_SUMMARY} · 도련 ${PRINT_BLEED_SUMMARY}mm) 현재 ${dpiText} DPI · 300 DPI 권장 · 상업 권리 확인됨`
        : `300 DPI · B6(${PRINT_TRIM_SUMMARY} · 도련 ${PRINT_BLEED_SUMMARY}mm) · 상업 권리 확인됨`;
    readinessLineEn =
      printPlan?.issue
        ? `B6 (${PRINT_TRIM_SUMMARY}, bleed ${PRINT_BLEED_SUMMARY}mm) at ${dpiText} DPI · 300 DPI recommended · Rights cleared`
        : `300 DPI · B6 (${PRINT_TRIM_SUMMARY}, bleed ${PRINT_BLEED_SUMMARY}mm) · Commercial rights cleared`;
  }

  return Object.freeze({
    destinationId: input.destinationId,
    commercialBlocked,
    status,
    rightsBlockerCount,
    rightsReasonKo,
    rightsReasonEn,
    readinessLineKo,
    readinessLineEn,
    sliceCount,
    printEffectiveDpi,
    printRecommendedScale,
    rightsFixHref,
  });
}
