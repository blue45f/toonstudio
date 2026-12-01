/**
 * ToonStudio 업로드 전 플랫폼·연령등급 문맥 심의 & 저작권 사전 검수 엔진 및
 * 지각 그리드 지문(aHash/dHash + 4분면 크롭 내성) 기반 무단 복제·크롭 유출 채증 엔진.
 */

import { sha256HexPortable } from "../studio-sha256";

export type TargetAgeRating = "all" | "age-12" | "age-15" | "adult";
export type TargetSerializationPlatform = "kr-portal-webtoon" | "kr-page-webtoon" | "global-vertical-canvas" | "jp-vertical-manga";
export type ComplianceCategory =
  | "violence-gore" | "profanity-slur" | "substance-tobacco-alcohol"
  | "self-harm-crisis" | "suggestive-content" | "gambling-illegal" | "copyright-license-mix";
export type ComplianceSeverity = "pass" | "advisory" | "block";
export type ExternalAssetLicenseKind =
  | "original" | "cc0" | "commercial-cleared" | "editorial-only"
  | "non-commercial" | "unverified" | "restricted-ai-mix";

export interface ComplianceCutInput {
  readonly cutNumber: number;
  readonly dialogueKo: string;
  readonly visualDescriptionKo: string;
  readonly contextNoteKo?: string;
}

export interface ExternalAssetLicenseEntry {
  readonly assetId: string;
  readonly assetNameKo: string;
  readonly licenseKind: ExternalAssetLicenseKind;
  readonly usedInCutNumbers: readonly number[];
  readonly attributionRequired?: boolean;
  readonly attributionPresent?: boolean;
}

export interface PlatformCompliancePreflightInput {
  readonly episodeId: string;
  readonly targetRating: TargetAgeRating;
  readonly targetPlatform: TargetSerializationPlatform;
  readonly cuts: readonly ComplianceCutInput[];
  readonly externalAssets: readonly ExternalAssetLicenseEntry[];
}

export interface PlatformComplianceFinding {
  readonly findingId: string;
  readonly cutNumber: number;
  readonly category: ComplianceCategory;
  readonly severity: "advisory" | "block";
  readonly matchedSnippet: string;
  readonly contextualReasonKo: string;
  readonly policyBasisKo: string;
  readonly remediationKo: string;
}

export interface LicenseAuditSummary {
  readonly totalAssets: number;
  readonly clearedCount: number;
  readonly blockedAssetIds: readonly string[];
  readonly missingAttributionIds: readonly string[];
}

export interface PlatformCompliancePreflightReport {
  readonly episodeId: string;
  readonly targetRating: TargetAgeRating;
  readonly targetPlatform: TargetSerializationPlatform;
  readonly verdict: ComplianceSeverity;
  readonly blockedCount: number;
  readonly advisoryCount: number;
  readonly recommendedMinimumRating: TargetAgeRating;
  readonly findings: readonly PlatformComplianceFinding[];
  readonly licenseAuditSummary: LicenseAuditSummary;
  readonly reportDigest: string;
}

export interface RegionPerceptualHash { readonly aHashHex: string; readonly dHashHex: string; }
export type PerceptualRegionKey = "full" | "topLeft" | "topRight" | "bottomLeft" | "bottomRight" | "center";

export interface PerceptualFingerprintRecord {
  readonly fingerprintId: string;
  readonly workId: string;
  readonly episodeId: string;
  readonly cutId: string;
  readonly ownerNameKo: string;
  readonly width: number;
  readonly height: number;
  readonly full: RegionPerceptualHash;
  readonly quadrants: Readonly<{
    readonly topLeft: RegionPerceptualHash;
    readonly topRight: RegionPerceptualHash;
    readonly bottomLeft: RegionPerceptualHash;
    readonly bottomRight: RegionPerceptualHash;
    readonly center: RegionPerceptualHash;
  }>;
  readonly imageDigest: string;
  readonly registeredAtMs: number;
  readonly registrationReceiptDigest: string;
}

export interface RegisterPerceptualFingerprintInput {
  readonly workId: string;
  readonly episodeId: string;
  readonly cutId: string;
  readonly ownerNameKo: string;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray | Uint8Array;
  readonly registeredAtMs: number;
}

export type LeakMatchMode = "exact-or-recompressed-full" | "cropped-quadrant-match" | "inconclusive" | "no-match";

export interface ForensicEvidenceReceipt {
  readonly receiptId: string;
  readonly matchedWorkId: string;
  readonly matchedEpisodeId: string;
  readonly matchedCutId: string;
  readonly matchMode: LeakMatchMode;
  readonly matchedRegion: PerceptualRegionKey;
  readonly bestHammingDistance: number;
  readonly aHashDistance: number;
  readonly dHashDistance: number;
  readonly similarityPct: number;
  readonly registeredAtMs: number;
  readonly capturedAtMs: number;
  readonly collectorId: string;
  readonly suspectUrl: string;
  readonly suspectPlatformKo: string;
  readonly registeredImageDigest: string;
  readonly suspectImageDigest: string;
  readonly timestampBindingSha256: string;
}

export interface LicensingConversionOption {
  readonly planId: string;
  readonly labelKo: string;
  readonly termsKo: string;
}

export interface OfficialLicenseConversionNotice {
  readonly noticeId: string;
  readonly recipientPlatformKo: string;
  readonly workId: string;
  readonly cutId: string;
  readonly evidenceReceiptId: string;
  readonly timestampBindingSha256: string;
  readonly summaryKo: string;
  readonly licensingOptions: readonly LicensingConversionOption[];
  readonly responseDeadlineDays: number;
}

export interface CompareLeakEvidenceInput {
  readonly registeredRecords: readonly PerceptualFingerprintRecord[];
  readonly suspectWidth: number;
  readonly suspectHeight: number;
  readonly suspectRgba: Uint8ClampedArray | Uint8Array;
  readonly suspectUrl: string;
  readonly suspectPlatformKo: string;
  readonly collectorId: string;
  readonly capturedAtMs: number;
  readonly fullMatchMaxDistance?: number;
  readonly cropMatchMaxDistance?: number;
}

export interface CompareLeakEvidenceResult {
  readonly matched: boolean;
  readonly matchMode: LeakMatchMode;
  readonly matchedRecord: PerceptualFingerprintRecord | null;
  readonly evidenceReceipt: ForensicEvidenceReceipt | null;
  readonly licenseConversionNotice: OfficialLicenseConversionNotice | null;
  readonly bestHammingDistance: number;
  readonly matchedRegion: PerceptualRegionKey;
}

export const MAX_FINGERPRINT_PIXELS = 64_000_000;
export const AGE_RATING_LABELS_KO: Readonly<Record<TargetAgeRating, string>> = Object.freeze({
  all: "전체 이용가", "age-12": "12세 이용가", "age-15": "15세 이용가", adult: "성인(19세)",
});
export const PLATFORM_LABELS_KO: Readonly<Record<TargetSerializationPlatform, string>> = Object.freeze({
  "kr-portal-webtoon": "국내 포털 연재", "kr-page-webtoon": "국내 페이지 연재",
  "global-vertical-canvas": "글로벌 세로 스크롤", "jp-vertical-manga": "일본 세로 만화",
});

const TEXT_ENCODER = new TextEncoder();
const RATING_RANK: Readonly<Record<TargetAgeRating, number>> = Object.freeze({ all: 0, "age-12": 1, "age-15": 2, adult: 3 });
const RATING_BY_RANK: readonly TargetAgeRating[] = Object.freeze(["all", "age-12", "age-15", "adult"]);
const HEX_64BIT_RE = /^[0-9a-f]{16}$/iu;

interface ContextualRuleDef {
  readonly category: ComplianceCategory;
  readonly triggerKeywords: readonly string[];
  readonly benignContextKeywords: readonly string[];
  readonly minAllowedRating: TargetAgeRating;
  readonly advisoryBelowOrEqualRating?: TargetAgeRating;
  readonly policyBasisKo: string;
  readonly remediationKo: string;
}

const CONTEXTUAL_RULES: readonly ContextualRuleDef[] = Object.freeze([
  {
    category: "violence-gore",
    triggerKeywords: ["선혈", "절단", "내장", "참수", "피가 튀", "피바다", "잔혹하게 찔"],
    benignContextKeywords: ["역사 다큐", "비유", "가상 게임 화면"],
    minAllowedRating: "adult",
    advisoryBelowOrEqualRating: "adult",
    policyBasisKo: "과도한 유혈·신체 훼손 묘사 기준(전체·12세·15세 차단, 성인 등급 심의 주의)",
    remediationKo: "직접 절단·선혈 연출을 실루엣·암전·효과음 중심으로 완화하거나 목표 등급을 상향하세요.",
  },
  {
    category: "violence-gore",
    triggerKeywords: ["칼로 위협", "피가 흐르", "폭행", "구타", "유혈"],
    benignContextKeywords: ["요리", "주방", "붕대", "치료", "응급실", "간호", "마음에 칼"],
    minAllowedRating: "age-15",
    advisoryBelowOrEqualRating: "age-15",
    policyBasisKo: "흉기 위협·신체 폭력 묘사 기준(전체·12세 차단, 15세 이상 주의)",
    remediationKo: "직접 타격 컷을 줄이고 문맥상 방어·치료 연출임을 명확히 드러내세요.",
  },
  {
    category: "self-harm-crisis",
    triggerKeywords: ["자해", "극단적 선택", "투신", "목을 매"],
    benignContextKeywords: ["예방 캠페인", "상담 안내", "구조 성공"],
    minAllowedRating: "adult",
    advisoryBelowOrEqualRating: "adult",
    policyBasisKo: "자해·극단적 선택 묘사 및 모방 위험 방지 가이드라인",
    remediationKo: "구체 방법 묘사를 즉시 제거하고 필요 시 위기 상담 안내 문구를 삽입하세요.",
  },
  {
    category: "profanity-slur",
    triggerKeywords: ["씨발", "개새끼", "병신", "죽여버려"],
    benignContextKeywords: ["인용 비판"],
    minAllowedRating: "age-15",
    advisoryBelowOrEqualRating: "age-15",
    policyBasisKo: "강한 욕설·비하 표현 기준(전체·12세 차단, 15세 주의)",
    remediationKo: "직접 비속어를 기호 처리하거나 인물의 분노를 압축된 표준 대사로 순화하세요.",
  },
  {
    category: "profanity-slur",
    triggerKeywords: ["닥쳐", "꺼져", "멍청이"],
    benignContextKeywords: ["코미디", "장난", "농담"],
    minAllowedRating: "age-12",
    advisoryBelowOrEqualRating: "age-12",
    policyBasisKo: "전체 이용가 거친 언행 순화 권고",
    remediationKo: "전체 이용가 연재 시 과격한 어조를 순화 표현으로 조정하세요.",
  },
  {
    category: "substance-tobacco-alcohol",
    triggerKeywords: ["담배", "흡연", "폭음", "만취", "소주병"],
    benignContextKeywords: ["금연 포스터", "성인 회식 배경"],
    minAllowedRating: "age-15",
    advisoryBelowOrEqualRating: "age-15",
    policyBasisKo: "음주·흡연 미화 제한 기준(전체 차단, 12세·15세 청소년 노출 금지)",
    remediationKo: "청소년 인물의 흡연·음주 장면을 제거하고 성인 배경 연출도 절제하세요.",
  },
  {
    category: "suggestive-content",
    triggerKeywords: ["베드신", "전신 노출", "성적 묘사", "속옷 노출"],
    benignContextKeywords: ["의상 피팅 메모", "해변 단체 배경"],
    minAllowedRating: "adult",
    advisoryBelowOrEqualRating: "adult",
    policyBasisKo: "선정성·신체 노출 등급 기준(전체·12세·15세 제한)",
    remediationKo: "노출 각도를 상반신·표정 중심으로 재구성하거나 성인 등급 채널로 분리하세요.",
  },
  {
    category: "gambling-illegal",
    triggerKeywords: ["불법 도박", "사설 토토", "마약 투약"],
    benignContextKeywords: ["수사 브리핑", "범죄 경각심"],
    minAllowedRating: "age-15",
    advisoryBelowOrEqualRating: "adult",
    policyBasisKo: "불법 사행성·약물 오남용 미화 금지 기준",
    remediationKo: "불법 행위 방법 묘사를 삭제하고 비판적 서사 문맥을 유지하세요.",
  },
]);

const normalizeText = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : null);
const isValidRating = (v: unknown): v is TargetAgeRating => v === "all" || v === "age-12" || v === "age-15" || v === "adult";
const isValidPlatform = (v: unknown): v is TargetSerializationPlatform =>
  v === "kr-portal-webtoon" || v === "kr-page-webtoon" || v === "global-vertical-canvas" || v === "jp-vertical-manga";

/** 업로드 전 목표 연령등급·연재 플랫폼 기준 문맥 심의 및 외부 에셋 라이선스 혼입을 사전 검수한다. */
export function runPlatformCompliancePreflight(
  input: PlatformCompliancePreflightInput,
): PlatformCompliancePreflightReport {
  const episodeId = normalizeText(input.episodeId);
  if (!episodeId || !isValidRating(input.targetRating) || !isValidPlatform(input.targetPlatform) || !Array.isArray(input.cuts) || input.cuts.length === 0 || !Array.isArray(input.externalAssets)) {
    throw new Error("심의 사전 검수 입력(회차 ID, 목표 등급, 플랫폼, 컷 목록)이 올바르지 않습니다.");
  }

  const targetRank = RATING_RANK[input.targetRating];
  let highestRequiredRank = 0;
  const findings: PlatformComplianceFinding[] = [];
  let seq = 1;

  for (const cut of input.cuts) {
    if (!Number.isSafeInteger(cut.cutNumber) || cut.cutNumber < 1) {
      throw new Error(`유효하지 않은 컷 번호(${String(cut.cutNumber)})가 포함되어 있습니다.`);
    }
    const combined = `${cut.dialogueKo} ${cut.visualDescriptionKo} ${cut.contextNoteKo ?? ""}`;
    for (const rule of CONTEXTUAL_RULES) {
      const matched = rule.triggerKeywords.find((kw) => combined.includes(kw));
      if (!matched) continue;
      const benignHit = rule.benignContextKeywords.find((ctx) => combined.includes(ctx));
      const effectiveRequiredRank = benignHit ? Math.max(0, RATING_RANK[rule.minAllowedRating] - 1) : RATING_RANK[rule.minAllowedRating];
      if (effectiveRequiredRank > highestRequiredRank) highestRequiredRank = effectiveRequiredRank;

      const youthContext = rule.category === "substance-tobacco-alcohol" && (combined.includes("교복") || combined.includes("고등학생") || combined.includes("중학생"));
      let severity: ComplianceSeverity = "pass";
      if (youthContext && targetRank < RATING_RANK.adult) {
        severity = "block";
        highestRequiredRank = Math.max(highestRequiredRank, RATING_RANK.adult);
      } else if (targetRank < effectiveRequiredRank) {
        severity = benignHit && effectiveRequiredRank - targetRank === 1 ? "advisory" : "block";
      } else if (rule.advisoryBelowOrEqualRating && targetRank <= RATING_RANK[rule.advisoryBelowOrEqualRating] && !benignHit) {
        severity = "advisory";
      }
      if (severity !== "pass") {
        const ctxNote = benignHit ? `완화 문맥("${benignHit}")이 함께 감지되어` : youthContext ? "청소년 등장인물 문맥이 감지되어" : "직접 연출 문맥으로 판독되어";
        findings.push(Object.freeze({
          findingId: `cmp-${episodeId}-${seq}`,
          cutNumber: cut.cutNumber,
          category: rule.category,
          severity,
          matchedSnippet: matched,
          contextualReasonKo: `${cut.cutNumber}번 컷에서 "${matched}" 표현이 ${ctxNote} ${PLATFORM_LABELS_KO[input.targetPlatform]}·${AGE_RATING_LABELS_KO[input.targetRating]} 기준 ${severity === "block" ? "차단" : "주의"} 대상입니다.`,
          policyBasisKo: rule.policyBasisKo,
          remediationKo: rule.remediationKo,
        }));
        seq += 1;
      }
    }
  }

  const blockedAssetIds: string[] = [];
  const missingAttributionIds: string[] = [];
  let clearedCount = 0;

  for (const asset of input.externalAssets) {
    const firstCut = Array.isArray(asset.usedInCutNumbers) && asset.usedInCutNumbers.length > 0 && Number.isSafeInteger(asset.usedInCutNumbers[0]) ? asset.usedInCutNumbers[0] : 1;
    if (asset.licenseKind === "non-commercial" || asset.licenseKind === "editorial-only" || asset.licenseKind === "unverified" || asset.licenseKind === "restricted-ai-mix") {
      blockedAssetIds.push(asset.assetId);
      findings.push(Object.freeze({
        findingId: `cmp-${episodeId}-${seq}`,
        cutNumber: firstCut,
        category: "copyright-license-mix",
        severity: "block",
        matchedSnippet: `${asset.assetNameKo} (${asset.licenseKind})`,
        contextualReasonKo: `상업 연재 불가 라이선스(${asset.licenseKind}) 에셋 "${asset.assetNameKo}"가 ${asset.usedInCutNumbers.join(", ")}번 컷에 혼입되었습니다.`,
        policyBasisKo: "상업 연재 출고 전 Rights BOM 저작권·라이선스 검증 필수 규칙",
        remediationKo: "상업 허용(CC0·직접 제작·상업 계약 완료) 에셋으로 교체한 뒤 다시 검수하세요.",
      }));
      seq += 1;
    } else if (asset.attributionRequired && !asset.attributionPresent) {
      missingAttributionIds.push(asset.assetId);
      const strictPortal = input.targetPlatform === "kr-portal-webtoon" || input.targetPlatform === "jp-vertical-manga";
      findings.push(Object.freeze({
        findingId: `cmp-${episodeId}-${seq}`,
        cutNumber: firstCut,
        category: "copyright-license-mix",
        severity: strictPortal ? "block" : "advisory",
        matchedSnippet: `${asset.assetNameKo} (저작자 표기 누락)`,
        contextualReasonKo: `에셋 "${asset.assetNameKo}"의 필수 저작자 크레딧 표기가 누락되었습니다.`,
        policyBasisKo: "외부 상업 에셋 저작자 표시 의무 조항",
        remediationKo: "회차 크레딧 영역에 원저작자·라이선스 출처를 표기하세요.",
      }));
      seq += 1;
    } else {
      clearedCount += 1;
    }
  }

  const blockedCount = findings.filter((item) => item.severity === "block").length;
  const advisoryCount = findings.filter((item) => item.severity === "advisory").length;
  const verdict: ComplianceSeverity = blockedCount > 0 ? "block" : advisoryCount > 0 ? "advisory" : "pass";
  const reportDigest = `sha256:${sha256HexPortable(TEXT_ENCODER.encode(JSON.stringify({ episodeId, targetRating: input.targetRating, targetPlatform: input.targetPlatform, verdict, blockedCount, advisoryCount, findingIds: findings.map((f) => f.findingId) })))}`;

  return Object.freeze({
    episodeId,
    targetRating: input.targetRating,
    targetPlatform: input.targetPlatform,
    verdict,
    blockedCount,
    advisoryCount,
    recommendedMinimumRating: RATING_BY_RANK[highestRequiredRank],
    findings: Object.freeze(findings),
    licenseAuditSummary: Object.freeze({
      totalAssets: input.externalAssets.length,
      clearedCount,
      blockedAssetIds: Object.freeze(blockedAssetIds),
      missingAttributionIds: Object.freeze(missingAttributionIds),
    }),
    reportDigest,
  });
}

function validateRgbaImageBuffer(width: number, height: number, rgba: Uint8ClampedArray | Uint8Array): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 8 || height < 8) {
    throw new RangeError("지각 지문 이미지는 가로·세로 8px 이상의 안전 정수 해상도여야 합니다.");
  }
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > MAX_FINGERPRINT_PIXELS) {
    throw new RangeError(`지각 지문 이미지 해상도(${pixelCount}px)가 64MP(${MAX_FINGERPRINT_PIXELS}px) 상한을 초과했습니다.`);
  }
  if (!(rgba instanceof Uint8ClampedArray || rgba instanceof Uint8Array)) {
    throw new TypeError("RGBA 픽셀 버퍼는 Uint8ClampedArray 또는 Uint8Array여야 합니다.");
  }
  if (rgba.length !== pixelCount * 4) {
    throw new RangeError(`RGBA 버퍼 길이(${rgba.length})가 해상도(${width}x${height}x4=${pixelCount * 4})와 일치하지 않습니다.`);
  }
}

function sampleRegionLuminanceGrid(
  rgba: Uint8ClampedArray | Uint8Array,
  imgW: number,
  imgH: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  gridW: number,
  gridH: number,
): Float64Array {
  const out = new Float64Array(gridW * gridH);
  for (let gy = 0; gy < gridH; gy += 1) {
    const y0 = Math.max(0, Math.min(imgH - 1, Math.floor(ry + (gy / gridH) * rh)));
    const y1 = Math.max(y0 + 1, Math.min(imgH, Math.ceil(ry + ((gy + 1) / gridH) * rh)));
    for (let gx = 0; gx < gridW; gx += 1) {
      const x0 = Math.max(0, Math.min(imgW - 1, Math.floor(rx + (gx / gridW) * rw)));
      const x1 = Math.max(x0 + 1, Math.min(imgW, Math.ceil(rx + ((gx + 1) / gridW) * rw)));
      let sumLum = 0;
      let count = 0;
      for (let py = y0; py < y1; py += 1) {
        const rowBase = py * imgW * 4;
        for (let px = x0; px < x1; px += 1) {
          const o = rowBase + px * 4;
          const a = rgba[o + 3] / 255;
          sumLum += 0.2126 * (rgba[o] * a + 255 * (1 - a)) + 0.7152 * (rgba[o + 1] * a + 255 * (1 - a)) + 0.0722 * (rgba[o + 2] * a + 255 * (1 - a));
          count += 1;
        }
      }
      out[gy * gridW + gx] = count > 0 ? sumLum / count : 255;
    }
  }
  return out;
}

function bits64ToHex(bits: readonly number[]): string {
  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    hex += (((bits[i] ?? 0) << 3) | ((bits[i + 1] ?? 0) << 2) | ((bits[i + 2] ?? 0) << 1) | (bits[i + 3] ?? 0)).toString(16);
  }
  return hex;
}

function computeRegionHashes(
  rgba: Uint8ClampedArray | Uint8Array,
  imgW: number,
  imgH: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): RegionPerceptualHash {
  const aGrid = sampleRegionLuminanceGrid(rgba, imgW, imgH, rx, ry, rw, rh, 8, 8);
  let mean = 0;
  for (let i = 0; i < 64; i += 1) mean += aGrid[i];
  mean /= 64;
  const aBits = Array.from({ length: 64 }, (_, i) => (aGrid[i] >= mean ? 1 : 0));

  const dGrid = sampleRegionLuminanceGrid(rgba, imgW, imgH, rx, ry, rw, rh, 9, 8);
  const dBits: number[] = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      dBits.push(dGrid[y * 9 + x] > dGrid[y * 9 + x + 1] ? 1 : 0);
    }
  }
  return Object.freeze({ aHashHex: bits64ToHex(aBits), dHashHex: bits64ToHex(dBits) });
}

function computeSampledImageDigest(width: number, height: number, rgba: Uint8ClampedArray | Uint8Array): string {
  const stride = rgba.length <= 262_144 ? 1 : Math.ceil(rgba.length / 262_144);
  const compact = new Uint8Array(Math.ceil(rgba.length / stride) + 8);
  const view = new DataView(compact.buffer);
  view.setUint32(0, width >>> 0, false);
  view.setUint32(4, height >>> 0, false);
  let outIdx = 8;
  for (let i = 0; i < rgba.length && outIdx < compact.length; i += stride) {
    compact[outIdx] = rgba[i];
    outIdx += 1;
  }
  return `sha256:${sha256HexPortable(compact)}`;
}

/** 64비트 16진수 지각 해시 두 개 사이의 정확한 해밍 거리(0~64)를 계산한다. */
export function computeHexHammingDistance(hexA: string, hexB: string): number {
  if (!HEX_64BIT_RE.test(hexA) || !HEX_64BIT_RE.test(hexB)) {
    throw new Error("해밍 거리 비교 대상은 16자리 16진수(64비트) 해시여야 합니다.");
  }
  let distance = 0;
  for (let i = 0; i < 16; i += 1) {
    let xorNibble = Number.parseInt(hexA[i], 16) ^ Number.parseInt(hexB[i], 16);
    while (xorNibble !== 0) {
      distance += xorNibble & 1;
      xorNibble >>>= 1;
    }
  }
  return distance;
}

/** RGBA 컷 이미지에서 전체 aHash/dHash 및 4분면·중앙 크롭 내성 지각 그리드 지문을 산출·등록한다. */
export function computePerceptualGridFingerprint(
  input: RegisterPerceptualFingerprintInput,
): PerceptualFingerprintRecord {
  const workId = normalizeText(input.workId);
  const episodeId = normalizeText(input.episodeId);
  const cutId = normalizeText(input.cutId);
  const ownerNameKo = normalizeText(input.ownerNameKo);
  if (!workId || !episodeId || !cutId || !ownerNameKo || !Number.isSafeInteger(input.registeredAtMs) || input.registeredAtMs <= 0) {
    throw new Error("지문 등록을 위한 작품 ID, 회차 ID, 컷 ID, 권리자명 또는 시각이 올바르지 않습니다.");
  }
  validateRgbaImageBuffer(input.width, input.height, input.rgba);
  const halfW = input.width / 2;
  const halfH = input.height / 2;
  const full = computeRegionHashes(input.rgba, input.width, input.height, 0, 0, input.width, input.height);
  const quadrants = Object.freeze({
    topLeft: computeRegionHashes(input.rgba, input.width, input.height, 0, 0, halfW, halfH),
    topRight: computeRegionHashes(input.rgba, input.width, input.height, halfW, 0, halfW, halfH),
    bottomLeft: computeRegionHashes(input.rgba, input.width, input.height, 0, halfH, halfW, halfH),
    bottomRight: computeRegionHashes(input.rgba, input.width, input.height, halfW, halfH, halfW, halfH),
    center: computeRegionHashes(input.rgba, input.width, input.height, input.width * 0.25, input.height * 0.25, halfW, halfH),
  });
  const imageDigest = computeSampledImageDigest(input.width, input.height, input.rgba);
  const registrationReceiptDigest = `sha256:${sha256HexPortable(TEXT_ENCODER.encode(JSON.stringify({ workId, episodeId, cutId, imageDigest, full, quadrants, registeredAtMs: input.registeredAtMs })))}`;
  return Object.freeze({
    fingerprintId: `fp-${workId}-${cutId}-${registrationReceiptDigest.slice(7, 15)}`,
    workId, episodeId, cutId, ownerNameKo, width: input.width, height: input.height,
    full, quadrants, imageDigest, registeredAtMs: input.registeredAtMs, registrationReceiptDigest,
  });
}

/** 유출 의심 이미지와 등록된 지각 그리드 지문 원장을 비교해 채증 영수증과 정식 라이선스 전환 안내서를 발행한다. */
export function compareAndCollectLeakEvidence(input: CompareLeakEvidenceInput): CompareLeakEvidenceResult {
  const suspectUrl = normalizeText(input.suspectUrl);
  const suspectPlatformKo = normalizeText(input.suspectPlatformKo);
  const collectorId = normalizeText(input.collectorId);
  if (!Array.isArray(input.registeredRecords) || input.registeredRecords.length === 0 || !suspectUrl || !suspectPlatformKo || !collectorId || !Number.isSafeInteger(input.capturedAtMs) || input.capturedAtMs <= 0) {
    throw new Error("유출 채증 비교를 위한 등록 원장, 의심 URL, 수집자 또는 시각이 올바르지 않습니다.");
  }
  const fullMatchMax = input.fullMatchMaxDistance ?? 10;
  const cropMatchMax = input.cropMatchMaxDistance ?? 12;
  if (!Number.isSafeInteger(fullMatchMax) || fullMatchMax < 0 || fullMatchMax > 32 || !Number.isSafeInteger(cropMatchMax) || cropMatchMax < 0 || cropMatchMax > 32) {
    throw new RangeError("해밍 거리 판정 임계값은 0~32 사이의 정수여야 합니다.");
  }
  validateRgbaImageBuffer(input.suspectWidth, input.suspectHeight, input.suspectRgba);

  const suspectFull = computeRegionHashes(input.suspectRgba, input.suspectWidth, input.suspectHeight, 0, 0, input.suspectWidth, input.suspectHeight);
  const suspectImageDigest = computeSampledImageDigest(input.suspectWidth, input.suspectHeight, input.suspectRgba);

  let bestRecord: PerceptualFingerprintRecord | null = null;
  let bestRegion: PerceptualRegionKey = "full";
  let bestCombinedDistance = 64;
  let bestADist = 64;
  let bestDDist = 64;

  for (const record of input.registeredRecords) {
    const candidates: readonly { readonly region: PerceptualRegionKey; readonly hash: RegionPerceptualHash }[] = [
      { region: "full", hash: record.full },
      { region: "topLeft", hash: record.quadrants.topLeft },
      { region: "topRight", hash: record.quadrants.topRight },
      { region: "bottomLeft", hash: record.quadrants.bottomLeft },
      { region: "bottomRight", hash: record.quadrants.bottomRight },
      { region: "center", hash: record.quadrants.center },
    ];
    for (const candidate of candidates) {
      const aDist = computeHexHammingDistance(suspectFull.aHashHex, candidate.hash.aHashHex);
      const dDist = computeHexHammingDistance(suspectFull.dHashHex, candidate.hash.dHashHex);
      const combined = Math.round((aDist + dDist) / 2);
      if (combined < bestCombinedDistance) {
        bestCombinedDistance = combined;
        bestADist = aDist;
        bestDDist = dDist;
        bestRegion = candidate.region;
        bestRecord = record;
      }
    }
  }

  let matchMode: LeakMatchMode = "no-match";
  if (bestRecord !== null) {
    if (bestRegion === "full" && bestCombinedDistance <= fullMatchMax) matchMode = "exact-or-recompressed-full";
    else if (bestRegion !== "full" && bestCombinedDistance <= cropMatchMax) matchMode = "cropped-quadrant-match";
    else if (bestCombinedDistance <= Math.max(fullMatchMax, cropMatchMax) + 4) matchMode = "inconclusive";
  }

  const matched = matchMode === "exact-or-recompressed-full" || matchMode === "cropped-quadrant-match";
  if (!matched || bestRecord === null) {
    return Object.freeze({ matched: false, matchMode, matchedRecord: null, evidenceReceipt: null, licenseConversionNotice: null, bestHammingDistance: bestCombinedDistance, matchedRegion: bestRegion });
  }

  const similarityPct = Math.round(((64 - bestCombinedDistance) / 64) * 1000) / 10;
  const timestampBindingSha256 = `sha256:${sha256HexPortable(TEXT_ENCODER.encode(JSON.stringify({ registeredFingerprintId: bestRecord.fingerprintId, registeredImageDigest: bestRecord.imageDigest, registeredAtMs: bestRecord.registeredAtMs, suspectImageDigest, suspectUrl, suspectPlatformKo, collectorId, capturedAtMs: input.capturedAtMs, matchedRegion: bestRegion, bestHammingDistance: bestCombinedDistance, aHashDistance: bestADist, dHashDistance: bestDDist })))}`;
  const receiptId = `ev-${bestRecord.workId}-${bestRecord.cutId}-${timestampBindingSha256.slice(7, 15)}`;

  const evidenceReceipt: ForensicEvidenceReceipt = Object.freeze({
    receiptId, matchedWorkId: bestRecord.workId, matchedEpisodeId: bestRecord.episodeId, matchedCutId: bestRecord.cutId,
    matchMode, matchedRegion: bestRegion, bestHammingDistance: bestCombinedDistance, aHashDistance: bestADist, dHashDistance: bestDDist,
    similarityPct, registeredAtMs: bestRecord.registeredAtMs, capturedAtMs: input.capturedAtMs, collectorId, suspectUrl, suspectPlatformKo,
    registeredImageDigest: bestRecord.imageDigest, suspectImageDigest, timestampBindingSha256,
  });

  const licenseConversionNotice: OfficialLicenseConversionNotice = Object.freeze({
    noticeId: `lic-${receiptId}`,
    recipientPlatformKo: suspectPlatformKo,
    workId: bestRecord.workId,
    cutId: bestRecord.cutId,
    evidenceReceiptId: receiptId,
    timestampBindingSha256,
    summaryKo: `${suspectPlatformKo} 게시 이미지가 권리자(${bestRecord.ownerNameKo})의 사전 등록 지문(${bestRegion} 영역, 해밍 거리 ${bestCombinedDistance}/64, 유사도 ${similarityPct}%)과 일치합니다. 7일 이내 정식 인용·배포 라이선스로 전환할 수 있습니다.`,
    licensingOptions: Object.freeze([
      Object.freeze({ planId: "creator-review-citation", labelKo: "비영리 리뷰·인용 공식 허가", termsKo: "원작 링크·권리자 크레딧 표기 및 회차당 3컷 이내 발췌 조건으로 즉시 전환" }),
      Object.freeze({ planId: "commercial-syndication", labelKo: "상업 채널 정식 배포 라이선스", termsKo: "정식 워터마크 원본 패키지 제공 및 조회·수익 배분 정산 계약 체결" }),
      Object.freeze({ planId: "voluntary-takedown", labelKo: "자진 게시 중단 확인", termsKo: "7영업일 이내 해당 URL 게시 중단 완료 회신 시 분쟁 절차 종결" }),
    ]),
    responseDeadlineDays: 7,
  });

  return Object.freeze({ matched: true, matchMode, matchedRecord: bestRecord, evidenceReceipt, licenseConversionNotice, bestHammingDistance: bestCombinedDistance, matchedRegion: bestRegion });
}
