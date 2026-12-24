/**
 * 1원고 4포맷 동시 분할 프리뷰 & Rights BOM 저작권 X-Ray 순수 계산 엔진.
 *
 * - 하나의 원고 JSON에서 네이버 세로(690px) · 카카오 · X/인스타 4컷(1:1 / 4:5) · 인쇄(A4)
 *   4개 규격의 세이프존·말풍선 가독성·컷 분할 결과를 동시에 검증한다.
 * - 사용된 3D/브러시/폰트/소재의 Rights BOM을 X-Ray 신호등(CC0 / 상업 가능 / 저작자 표기 / NC·GPL 충돌)으로
 *   판정하고 복사용 출고 크레딧 시트(TXT/JSON)를 생성한다.
 */

import {
  computeSafeSliceYs,
  isLicenseBlockedForCommercial,
  type PreflightBubbleBox,
} from "../export/studio-commercial-preflight-gate";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type MultiFormatTargetId = "naver-vertical" | "kakao-page" | "social-4cut" | "print-a4";
export type SocialAspectVariant = "1:1" | "4:5";
export type TrafficLightStatus = "pass" | "warn" | "blocked";
export type RightsAssetCategory = "3d" | "brush" | "font" | "texture" | "audio" | "ai";
export type RightsXRayTier = "cc0" | "commercial" | "attribution" | "conflict";

export interface ManuscriptCutBubble {
  readonly id: string;
  readonly text: string;
  readonly fontSizePx: number;
  readonly xRatio: number;
  readonly yRatio: number;
  readonly widthRatio: number;
  readonly heightRatio: number;
}

export interface ManuscriptCutSpec {
  readonly id: string;
  readonly label: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly safeMarginPct: number;
  readonly minimumTextPx: number;
  readonly readingOrderComplete: boolean;
  readonly approved: boolean;
  readonly bubbles: readonly ManuscriptCutBubble[];
}

export interface RightsBomEntryInput {
  readonly id: string;
  readonly name: string;
  readonly category: RightsAssetCategory;
  readonly author: string;
  readonly license: string;
  readonly sourceUrl?: string;
}

export interface ParsedMultiFormatManuscript {
  readonly title: string;
  readonly author: string;
  readonly validJson: boolean;
  readonly parseError: string | null;
  readonly cuts: readonly ManuscriptCutSpec[];
  readonly assets: readonly RightsBomEntryInput[];
}

export interface FormatPreviewCutLayout {
  readonly cutId: string;
  readonly label: string;
  readonly yStartPx: number;
  readonly yEndPx: number;
  readonly renderedHeightPx: number;
  readonly minBubbleFontPx: number;
  readonly safeZoneOk: boolean;
  readonly legibilityOk: boolean;
  readonly splitCrossed: boolean;
}

export interface FormatSplitEvaluation {
  readonly formatId: MultiFormatTargetId;
  readonly labelKo: string;
  readonly specBadgeKo: string;
  readonly targetWidthPx: number;
  readonly sliceHeightPx: number;
  readonly totalHeightPx: number;
  readonly sliceCount: number;
  readonly safeSliceYs: readonly number[];
  readonly safeMarginPct: number;
  readonly minRequiredFontPx: number;
  readonly measuredMinFontPx: number;
  readonly mobile375FontPx: number;
  readonly safeZoneStatus: TrafficLightStatus;
  readonly legibilityStatus: TrafficLightStatus;
  readonly splitStatus: TrafficLightStatus;
  readonly overallStatus: TrafficLightStatus;
  readonly cutLayouts: readonly FormatPreviewCutLayout[];
  readonly issuesKo: readonly string[];
}

export interface RightsXRayItemResult {
  readonly id: string;
  readonly name: string;
  readonly category: RightsAssetCategory;
  readonly categoryLabelKo: string;
  readonly author: string;
  readonly license: string;
  readonly sourceUrl: string;
  readonly tier: RightsXRayTier;
  readonly signal: "green" | "amber" | "red";
  readonly statusLabelKo: string;
  readonly commercialAllowed: boolean;
  readonly attributionRequired: boolean;
  readonly conflictReasonKo: string | null;
}

export interface RightsBomXRayReport {
  readonly overallSignal: "green" | "amber" | "red";
  readonly commercialExportAllowed: boolean;
  readonly totalAssets: number;
  readonly counts: {
    readonly cc0: number;
    readonly commercial: number;
    readonly attribution: number;
    readonly conflict: number;
  };
  readonly items: readonly RightsXRayItemResult[];
}

export interface MultiFormatAndRightsEvaluation {
  readonly manuscript: ParsedMultiFormatManuscript;
  readonly socialAspect: SocialAspectVariant;
  readonly formats: readonly FormatSplitEvaluation[];
  readonly rightsXRay: RightsBomXRayReport;
  readonly creditSheetText: string;
  readonly creditSheetJson: string;
}

const CATEGORY_LABELS: Readonly<Record<RightsAssetCategory, string>> = Object.freeze({
  "3d": "3D 배경·모델",
  brush: "브러시",
  font: "폰트",
  texture: "텍스처·소재",
  audio: "음원·효과음",
  ai: "AI 보조",
});

export { MULTIFORMAT_SAMPLE_MANUSCRIPTS } from "./creator-multiformat-samples";

function inferCategory(name: string): RightsAssetCategory {
  if (/3d|bg|room|stage|gltf|glb|vrm|옥상|교실|카페/iu.test(name)) return "3d";
  if (/brush|pen|ink|브러시|펜|잉크/iu.test(name)) return "brush";
  if (/font|폰트|서체|글꼴/iu.test(name)) return "font";
  if (/audio|bgm|sfx|sound|음원|효과음/iu.test(name)) return "audio";
  if (/ai|gen|생성/iu.test(name)) return "ai";
  return "texture";
}

function normalizeCategory(raw: unknown, fallbackName: string): RightsAssetCategory {
  if (raw === "3d" || raw === "brush" || raw === "font" || raw === "texture" || raw === "audio" || raw === "ai") {
    return raw;
  }
  return inferCategory(fallbackName);
}

/**
 * 기존 원고 점검 JSON(`pages`)과 확장 컷·권리 JSON(`cuts`, `assets`)을 모두 호환 파싱한다.
 */
export function parseMultiFormatManuscript(rawJson: string): ParsedMultiFormatManuscript {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        title: "제목 없음",
        author: "작가 미상",
        validJson: false,
        parseError: "원고 JSON 루트는 객체여야 해요.",
        cuts: [],
        assets: [],
      };
    }

    const doc = parsed as Record<string, unknown>;
    const title = typeof doc.title === "string" && doc.title.trim() ? doc.title.trim() : "제목 없는 원고";
    const author = typeof doc.author === "string" && doc.author.trim() ? doc.author.trim() : "작가 미지정";

    const cuts: ManuscriptCutSpec[] = [];
    const assets: RightsBomEntryInput[] = [];
    const seenAssetIds = new Set<string>();

    if (Array.isArray(doc.cuts)) {
      doc.cuts.forEach((rawCut, idx) => {
        if (!rawCut || typeof rawCut !== "object" || Array.isArray(rawCut)) return;
        const c = rawCut as Record<string, unknown>;
        const id = typeof c.id === "string" && c.id.trim() ? c.id.trim() : `cut-${idx + 1}`;
        const label = typeof c.label === "string" && c.label.trim() ? c.label.trim() : `${idx + 1}컷`;
        const widthPx = typeof c.widthPx === "number" && Number.isFinite(c.widthPx) && c.widthPx >= 200 ? c.widthPx : 800;
        const heightPx = typeof c.heightPx === "number" && Number.isFinite(c.heightPx) && c.heightPx >= 200 ? c.heightPx : 1120;
        const safeMarginPct = typeof c.safeMarginPct === "number" && Number.isFinite(c.safeMarginPct) ? Math.max(0, Math.min(30, c.safeMarginPct)) : 7;
        const minimumTextPx = typeof c.minimumTextPx === "number" && Number.isFinite(c.minimumTextPx) ? c.minimumTextPx : 20;
        const rawBubbles = Array.isArray(c.bubbles) ? c.bubbles : [];
        const bubbles: ManuscriptCutBubble[] = rawBubbles.flatMap((rb, bIdx) => {
          if (!rb || typeof rb !== "object" || Array.isArray(rb)) return [];
          const b = rb as Record<string, unknown>;
          return [{
            id: typeof b.id === "string" && b.id.trim() ? b.id.trim() : `${id}-b-${bIdx + 1}`,
            text: typeof b.text === "string" ? b.text : "대사",
            fontSizePx: typeof b.fontSizePx === "number" && Number.isFinite(b.fontSizePx) ? b.fontSizePx : minimumTextPx,
            xRatio: typeof b.xRatio === "number" && Number.isFinite(b.xRatio) ? b.xRatio : 0.16,
            yRatio: typeof b.yRatio === "number" && Number.isFinite(b.yRatio) ? b.yRatio : 0.2,
            widthRatio: typeof b.widthRatio === "number" && Number.isFinite(b.widthRatio) ? b.widthRatio : 0.45,
            heightRatio: typeof b.heightRatio === "number" && Number.isFinite(b.heightRatio) ? b.heightRatio : 0.14,
          }];
        });
        cuts.push({
          id,
          label,
          widthPx,
          heightPx,
          safeMarginPct,
          minimumTextPx,
          readingOrderComplete: c.readingOrderComplete !== false,
          approved: c.approved === true,
          bubbles: bubbles.length > 0
            ? bubbles
            : [{ id: `${id}-b-default`, text: "장면 대사", fontSizePx: minimumTextPx, xRatio: 0.18, yRatio: 0.22, widthRatio: 0.46, heightRatio: 0.14 }],
        });
      });
    } else if (Array.isArray(doc.pages)) {
      doc.pages.forEach((rawPage, idx) => {
        if (!rawPage || typeof rawPage !== "object" || Array.isArray(rawPage)) return;
        const p = rawPage as Record<string, unknown>;
        const id = typeof p.id === "string" && p.id.trim() ? p.id.trim() : `page-${idx + 1}`;
        const minimumTextPx = typeof p.minimumTextPx === "number" && Number.isFinite(p.minimumTextPx) && p.minimumTextPx > 0
          ? p.minimumTextPx
          : 20;
        const safeMarginPct = p.readingOrderComplete === false ? 4 : 8;
        cuts.push({
          id,
          label: id,
          widthPx: 800,
          heightPx: 1120,
          safeMarginPct,
          minimumTextPx,
          readingOrderComplete: p.readingOrderComplete === true,
          approved: p.approved === true,
          bubbles: [
            {
              id: `${id}-bubble-1`,
              text: `${id} 대사`,
              fontSizePx: minimumTextPx,
              xRatio: p.readingOrderComplete === false ? 0.04 : 0.16,
              yRatio: 0.22,
              widthRatio: 0.48,
              heightRatio: 0.15,
            },
          ],
        });

        if (Array.isArray(p.rightsBlocked)) {
          for (const blocked of p.rightsBlocked) {
            if (typeof blocked !== "string" || !blocked.trim()) continue;
            const assetId = blocked.trim();
            if (!seenAssetIds.has(assetId)) {
              seenAssetIds.add(assetId);
              assets.push({
                id: assetId,
                name: assetId,
                category: inferCategory(assetId),
                author: "출처 미확인",
                license: "UNKNOWN",
              });
            }
          }
        }
        if (Array.isArray(p.missingAssets)) {
          for (const missing of p.missingAssets) {
            if (typeof missing !== "string" || !missing.trim()) continue;
            const assetId = missing.trim();
            if (!seenAssetIds.has(assetId)) {
              seenAssetIds.add(assetId);
              assets.push({
                id: assetId,
                name: `${assetId} (누락/미검증)`,
                category: inferCategory(assetId),
                author: "미등록",
                license: "NON-COMMERCIAL",
              });
            }
          }
        }
      });
    }

    const rawAssets = Array.isArray(doc.assets)
      ? doc.assets
      : Array.isArray(doc.rightsBom)
        ? doc.rightsBom
        : [];
    for (const rawAsset of rawAssets) {
      if (!rawAsset || typeof rawAsset !== "object" || Array.isArray(rawAsset)) continue;
      const a = rawAsset as Record<string, unknown>;
      const name = typeof a.name === "string" && a.name.trim() ? a.name.trim() : "이름 없는 소재";
      const id = typeof a.id === "string" && a.id.trim() ? a.id.trim() : name.toLowerCase().replace(/\s+/gu, "-");
      if (seenAssetIds.has(id)) continue;
      seenAssetIds.add(id);
      assets.push({
        id,
        name,
        category: normalizeCategory(a.category, name),
        author: typeof a.author === "string" && a.author.trim() ? a.author.trim() : "저작자 미기재",
        license: typeof a.license === "string" && a.license.trim() ? a.license.trim() : "UNKNOWN",
        sourceUrl: typeof a.sourceUrl === "string" ? a.sourceUrl.trim() : undefined,
      });
    }

    return {
      title,
      author,
      validJson: true,
      parseError: null,
      cuts,
      assets,
    };
  } catch (error) {
    return {
      title: "파싱 오류",
      author: "—",
      validJson: false,
      parseError: error instanceof Error ? error.message : "원고 JSON 구문을 확인해 주세요.",
      cuts: [],
      assets: [],
    };
  }
}

function worstStatus(statuses: readonly TrafficLightStatus[]): TrafficLightStatus {
  if (statuses.includes("blocked")) return "blocked";
  if (statuses.includes("warn")) return "warn";
  return "pass";
}

function evaluateFormatTarget(
  cuts: readonly ManuscriptCutSpec[],
  config: {
    readonly formatId: MultiFormatTargetId;
    readonly labelKo: string;
    readonly specBadgeKo: string;
    readonly targetWidthPx: number;
    readonly sliceHeightPx: number;
    readonly requiredSafeMarginPct: number;
    readonly minFontPx: number;
    readonly isPrint?: boolean;
  },
): FormatSplitEvaluation {
  const issuesKo: string[] = [];
  if (cuts.length === 0) {
    return {
      formatId: config.formatId,
      labelKo: config.labelKo,
      specBadgeKo: config.specBadgeKo,
      targetWidthPx: config.targetWidthPx,
      sliceHeightPx: config.sliceHeightPx,
      totalHeightPx: 0,
      sliceCount: 0,
      safeSliceYs: [],
      safeMarginPct: config.requiredSafeMarginPct,
      minRequiredFontPx: config.minFontPx,
      measuredMinFontPx: 0,
      mobile375FontPx: 0,
      safeZoneStatus: "warn",
      legibilityStatus: "warn",
      splitStatus: "warn",
      overallStatus: "warn",
      cutLayouts: [],
      issuesKo: ["검수할 컷/페이지 데이터가 아직 없어요."],
    };
  }

  let cursorY = 0;
  const bubbleBoxes: PreflightBubbleBox[] = [];
  const tempLayouts: Array<{
    readonly cut: ManuscriptCutSpec;
    readonly yStartPx: number;
    readonly yEndPx: number;
    readonly renderedHeightPx: number;
    readonly minBubbleFontPx: number;
    readonly safeZoneOk: boolean;
    readonly legibilityOk: boolean;
  }> = [];

  for (const cut of cuts) {
    const scale = config.targetWidthPx / Math.max(200, cut.widthPx);
    const renderedHeightPx = Math.round(cut.heightPx * scale);
    const yStartPx = cursorY;
    const yEndPx = yStartPx + renderedHeightPx;

    let minBubbleFont = Infinity;
    let bubbleSafeOk = cut.safeMarginPct >= config.requiredSafeMarginPct;

    for (const bubble of cut.bubbles) {
      const scaledFont = Number((bubble.fontSizePx * scale).toFixed(1));
      minBubbleFont = Math.min(minBubbleFont, scaledFont);
      const marginFloor = config.requiredSafeMarginPct / 100;
      if (
        bubble.xRatio < marginFloor
        || bubble.xRatio + bubble.widthRatio > 1 - marginFloor
        || bubble.yRatio < marginFloor * 0.8
        || bubble.yRatio + bubble.heightRatio > 1 - marginFloor * 0.8
      ) {
        bubbleSafeOk = false;
      }

      bubbleBoxes.push({
        id: `${cut.id}:${bubble.id}`,
        text: bubble.text,
        fontSizePx: scaledFont,
        topY: Math.round(yStartPx + bubble.yRatio * renderedHeightPx),
        bottomY: Math.round(yStartPx + (bubble.yRatio + bubble.heightRatio) * renderedHeightPx),
      });
    }

    const measuredMin = Number.isFinite(minBubbleFont) ? minBubbleFont : Number((cut.minimumTextPx * scale).toFixed(1));
    tempLayouts.push({
      cut,
      yStartPx,
      yEndPx,
      renderedHeightPx,
      minBubbleFontPx: measuredMin,
      safeZoneOk: bubbleSafeOk,
      legibilityOk: measuredMin >= config.minFontPx,
    });
    cursorY = yEndPx;
  }

  const totalHeightPx = cursorY;
  const safeSliceResult = config.formatId === "social-4cut"
    ? {
        sliceYs: tempLayouts.slice(0, -1).map((item) => item.yEndPx),
        adjustedCount: 0,
      }
    : computeSafeSliceYs(totalHeightPx, config.sliceHeightPx, bubbleBoxes);

  const cutLayouts: FormatPreviewCutLayout[] = tempLayouts.map((item) => {
    const splitCrossed = safeSliceResult.sliceYs.some(
      (sy) => sy > item.yStartPx + 12 && sy < item.yEndPx - 12,
    );
    return {
      cutId: item.cut.id,
      label: item.cut.label,
      yStartPx: item.yStartPx,
      yEndPx: item.yEndPx,
      renderedHeightPx: item.renderedHeightPx,
      minBubbleFontPx: item.minBubbleFontPx,
      safeZoneOk: item.safeZoneOk,
      legibilityOk: item.legibilityOk,
      splitCrossed,
    };
  });

  const measuredMinFontPx = Math.min(...cutLayouts.map((l) => l.minBubbleFontPx));
  const mobile375FontPx = Number((measuredMinFontPx * (375 / config.targetWidthPx)).toFixed(1));

  const safeZoneViolations = cutLayouts.filter((l) => !l.safeZoneOk);
  const legibilityViolations = cutLayouts.filter((l) => !l.legibilityOk);
  const splitViolations = cutLayouts.filter((l) => l.splitCrossed);

  const safeZoneStatus: TrafficLightStatus = safeZoneViolations.length > 0 ? "warn" : "pass";
  const legibilityStatus: TrafficLightStatus =
    measuredMinFontPx < config.minFontPx * 0.85
      ? "blocked"
      : legibilityViolations.length > 0
        ? "warn"
        : "pass";
  const splitStatus: TrafficLightStatus =
    splitViolations.length > 0 || safeSliceResult.adjustedCount > 0 ? "warn" : "pass";

  if (safeZoneViolations.length > 0) {
    issuesKo.push(
      `세이프존 여백(${config.requiredSafeMarginPct}%) 침범: ${safeZoneViolations.map((v) => v.cutId).join(", ")}`,
    );
  }
  if (legibilityViolations.length > 0) {
    issuesKo.push(
      `최소 글자 ${measuredMinFontPx}px (권장 ${config.minFontPx}px 이상 · 375px 체감 ${mobile375FontPx}px)`,
    );
  }
  if (splitViolations.length > 0) {
    issuesKo.push(`분할 경계 교차 ${splitViolations.length}컷 — 스마트 여백 분할 적용됨`);
  }
  if (config.isPrint) {
    issuesKo.push("인쇄 A4: 도련 3mm 확보 및 RGB→CMYK/흑백 망점 변환 확인 권장");
  }

  return {
    formatId: config.formatId,
    labelKo: config.labelKo,
    specBadgeKo: config.specBadgeKo,
    targetWidthPx: config.targetWidthPx,
    sliceHeightPx: config.sliceHeightPx,
    totalHeightPx,
    sliceCount: safeSliceResult.sliceYs.length + 1,
    safeSliceYs: safeSliceResult.sliceYs,
    safeMarginPct: config.requiredSafeMarginPct,
    minRequiredFontPx: config.minFontPx,
    measuredMinFontPx,
    mobile375FontPx,
    safeZoneStatus,
    legibilityStatus,
    splitStatus,
    overallStatus: worstStatus([safeZoneStatus, legibilityStatus, splitStatus]),
    cutLayouts,
    issuesKo,
  };
}

/**
 * 1개 원고에서 4개 플랫폼/매체 규격을 동시 평가한다.
 */
export function evaluateFourFormats(
  cuts: readonly ManuscriptCutSpec[],
  socialAspect: SocialAspectVariant = "4:5",
): readonly FormatSplitEvaluation[] {
  const socialSliceH = socialAspect === "1:1" ? 1080 : 1350;
  return Object.freeze([
    evaluateFormatTarget(cuts, {
      formatId: "naver-vertical",
      labelKo: "네이버 세로 웹툰",
      specBadgeKo: "690px · 1280px 분할",
      targetWidthPx: 690,
      sliceHeightPx: 1280,
      requiredSafeMarginPct: 5,
      minFontPx: 16,
    }),
    evaluateFormatTarget(cuts, {
      formatId: "kakao-page",
      labelKo: "카카오 웹툰·페이지",
      specBadgeKo: "720px · 1200px 분할",
      targetWidthPx: 720,
      sliceHeightPx: 1200,
      requiredSafeMarginPct: 6,
      minFontPx: 18,
    }),
    evaluateFormatTarget(cuts, {
      formatId: "social-4cut",
      labelKo: `X · 인스타 4컷 (${socialAspect})`,
      specBadgeKo: `1080×${socialSliceH} 카드`,
      targetWidthPx: 1080,
      sliceHeightPx: socialSliceH,
      requiredSafeMarginPct: 7,
      minFontPx: 22,
    }),
    evaluateFormatTarget(cuts, {
      formatId: "print-a4",
      labelKo: "인쇄 단행본 A4",
      specBadgeKo: "2480×3508 · 300dpi",
      targetWidthPx: 2480,
      sliceHeightPx: 3508,
      requiredSafeMarginPct: 10,
      minFontPx: 46,
      isPrint: true,
    }),
  ]);
}

const CC0_RE = /\b(CC0|PUBLIC[-_\s]?DOMAIN|PD|OFL|SIL[-_\s]?OFL|MIT|UNLICENSE)\b/iu;
const ATTRIBUTION_RE = /\b(CC[-_\s]?BY(?:[-_\s]?[34]\.0)?|ATTRIBUTION)\b/iu;
const COMMERCIAL_DIRECT_RE = /\b(COMMERCIAL|PROPRIETARY|PAID|OWNED|TOONSTUDIO|STUDIO[-_\s]?BUNDLED|APACHE|BSD)\b/iu;

/**
 * 소재별 Rights BOM을 X-Ray 신호등(CC0 / 상업 가능 / 저작자 표기 / NC·GPL 충돌)으로 판정한다.
 */
export function evaluateRightsBomXRay(
  assets: readonly RightsBomEntryInput[],
): RightsBomXRayReport {
  const counts = { cc0: 0, commercial: 0, attribution: 0, conflict: 0 };
  const items: RightsXRayItemResult[] = assets.map((asset) => {
    const lic = asset.license.trim();
    const upper = lic.toUpperCase();
    const isUnknown = !lic || upper === "UNKNOWN" || upper === "UNVERIFIED";
    const blockedByCommercialGate = isLicenseBlockedForCommercial(lic);

    let tier: RightsXRayTier;
    let signal: "green" | "amber" | "red";
    let statusLabelKo: string;
    let commercialAllowed: boolean;
    let attributionRequired: boolean;
    let conflictReasonKo: string | null = null;

    if (blockedByCommercialGate || isUnknown) {
      tier = "conflict";
      signal = "red";
      statusLabelKo = isUnknown ? "권리 미확인 · 출고 차단" : "NC·GPL 충돌 · 출고 차단";
      commercialAllowed = false;
      attributionRequired = true;
      conflictReasonKo = isUnknown
        ? `'${asset.name}'의 라이선스가 명시되지 않아 상업 출고가 차단돼요.`
        : resolveJosa(`'${asset.name}'(${lic})은(는) 비상업·카피레프트 조건으로 상업 연재/출고가 차단돼요.`);
      counts.conflict += 1;
    } else if (ATTRIBUTION_RE.test(lic)) {
      tier = "attribution";
      signal = "amber";
      statusLabelKo = "상업 가능 · 저작자 표기 필수";
      commercialAllowed = true;
      attributionRequired = true;
      counts.attribution += 1;
    } else if (CC0_RE.test(lic)) {
      tier = "cc0";
      signal = "green";
      statusLabelKo = "CC0 · 자유 상업 이용";
      commercialAllowed = true;
      attributionRequired = false;
      counts.cc0 += 1;
    } else if (COMMERCIAL_DIRECT_RE.test(lic)) {
      tier = "commercial";
      signal = "green";
      statusLabelKo = "상업 라이선스 확인";
      commercialAllowed = true;
      attributionRequired = false;
      counts.commercial += 1;
    } else {
      tier = "attribution";
      signal = "amber";
      statusLabelKo = "계약 확인 · 표기 권장";
      commercialAllowed = true;
      attributionRequired = true;
      counts.attribution += 1;
    }

    return Object.freeze({
      id: asset.id,
      name: asset.name,
      category: asset.category,
      categoryLabelKo: CATEGORY_LABELS[asset.category],
      author: asset.author,
      license: lic || "UNKNOWN",
      sourceUrl: asset.sourceUrl ?? "출처 미기재",
      tier,
      signal,
      statusLabelKo,
      commercialAllowed,
      attributionRequired,
      conflictReasonKo,
    });
  });

  const overallSignal: "green" | "amber" | "red" =
    counts.conflict > 0 ? "red" : counts.attribution > 0 ? "amber" : "green";

  return Object.freeze({
    overallSignal,
    commercialExportAllowed: counts.conflict === 0,
    totalAssets: items.length,
    counts,
    items: Object.freeze(items),
  });
}

export function buildCreditSheetText(
  manuscript: ParsedMultiFormatManuscript,
  rightsXRay: RightsBomXRayReport,
): string {
  const lines: string[] = [
    `[출고 크레딧 시트] ${manuscript.title} — 작가: ${manuscript.author}`,
    `총 검증 소재: ${rightsXRay.totalAssets}건 | 상업 출고 판정: ${rightsXRay.commercialExportAllowed ? "통과 가능" : "충돌 차단 필요"}`,
    "",
  ];

  const attributionItems = rightsXRay.items.filter((i) => i.attributionRequired && i.commercialAllowed);
  const conflictItems = rightsXRay.items.filter((i) => !i.commercialAllowed);
  const cleanItems = rightsXRay.items.filter((i) => !i.attributionRequired && i.commercialAllowed);

  if (attributionItems.length > 0) {
    lines.push("■ 저작자 표기 필수 소재 (작품 하단·판권 기재)");
    for (const item of attributionItems) {
      lines.push(`- [${item.categoryLabelKo}] ${item.name} / ${item.author} (${item.license}) ${item.sourceUrl !== "출처 미기재" ? `· ${item.sourceUrl}` : ""}`);
    }
    lines.push("");
  }

  if (cleanItems.length > 0) {
    lines.push("■ 자유 상업 · 보유 라이선스 소재");
    for (const item of cleanItems) {
      lines.push(`- [${item.categoryLabelKo}] ${item.name} (${item.license}) — ${item.author}`);
    }
    lines.push("");
  }

  if (conflictItems.length > 0) {
    lines.push("■ 상업 출고 차단 소재 (교체 필요)");
    for (const item of conflictItems) {
      lines.push(`- [차단] ${item.name} (${item.license}): ${item.conflictReasonKo ?? ""}`);
    }
  }

  return lines.join("\n").trim();
}

export function buildCreditSheetJson(
  manuscript: ParsedMultiFormatManuscript,
  rightsXRay: RightsBomXRayReport,
  formats: readonly FormatSplitEvaluation[],
): string {
  return JSON.stringify(
    {
      schema: "toonstudio.preflight-rights-bom/1",
      title: manuscript.title,
      author: manuscript.author,
      commercialExportAllowed: rightsXRay.commercialExportAllowed,
      overallSignal: rightsXRay.overallSignal,
      counts: rightsXRay.counts,
      formats: formats.map((f) => ({
        formatId: f.formatId,
        status: f.overallStatus,
        targetWidthPx: f.targetWidthPx,
        sliceCount: f.sliceCount,
        measuredMinFontPx: f.measuredMinFontPx,
        mobile375FontPx: f.mobile375FontPx,
      })),
      assets: rightsXRay.items.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        author: item.author,
        license: item.license,
        sourceUrl: item.sourceUrl,
        tier: item.tier,
        signal: item.signal,
        commercialAllowed: item.commercialAllowed,
        attributionRequired: item.attributionRequired,
      })),
    },
    null,
    2,
  );
}

export function evaluateMultiFormatAndRights(
  rawJson: string,
  socialAspect: SocialAspectVariant = "4:5",
): MultiFormatAndRightsEvaluation {
  const manuscript = parseMultiFormatManuscript(rawJson);
  const formats = evaluateFourFormats(manuscript.cuts, socialAspect);
  const rightsXRay = evaluateRightsBomXRay(manuscript.assets);
  const creditSheetText = buildCreditSheetText(manuscript, rightsXRay);
  const creditSheetJson = buildCreditSheetJson(manuscript, rightsXRay, formats);
  return {
    manuscript,
    socialAspect,
    formats,
    rightsXRay,
    creditSheetText,
    creditSheetJson,
  };
}
