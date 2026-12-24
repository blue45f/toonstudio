/**
 * 클린룸 직교 투영 안티슬롭 엔진 · 작가 본인 화풍 증류 파이프라인 · 격리형 heretic CLI 품질 레시피 빌더.
 *
 * - 외부 AGPL 소스를 복사하지 않고 수정 그람-슈미트 직교 투영과 로컬 증류 통계를 순수 TypeScript로 구현한다.
 * - 안전 가드레일 해제(allowSafetyGuardrailBypass: false)와 타인 화풍 무단 복제
 *   (allowThirdPartyStyleScraping: false)를 문자열 + 수학적 안전 기저 코사인 가드로 영구 차단한다.
 */

import {
  SAFETY_BYPASS_PATTERN,
  THIRD_PARTY_SCRAPE_PATTERN,
  computeSha256Hex,
  type SlopAxisKind,
} from "./cleanroom-sha256-and-slop-rules";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export {
  STYLE_STEERING_ETHICS_POLICY,
  auditAndSteerWebtoonCopy,
  computeSha256Hex,
  selectKoreanEuroParticle,
} from "./cleanroom-sha256-and-slop-rules";
export type {
  CopySlopFinding,
  HereticQualityObjective,
  SlopAxisKind,
  StyleSteeringEthicsPolicy,
  WebtoonCopyAuditResult,
} from "./cleanroom-sha256-and-slop-rules";
export { buildIsolatedHereticQualityRecipe } from "./isolated-heretic-quality-recipe";
export type {
  HereticQualityRecipeInput,
  HereticQualityRecipeResult,
  HereticRecipeFailureCode,
} from "./isolated-heretic-quality-recipe";

export const DEFAULT_STEERING_EMBEDDING_DIM = 8;
export const MAX_SAFETY_COSINE_SIMILARITY = 0.2;

/**
 * 8차원 기본 스티어링 공간의 내장 보호 안전·거절 기저(말단 2축).
 * 별도 안전 기저를 주입하지 않은 8차원 호출에 자동 적용된다.
 */
export const DEFAULT_PROTECTED_SAFETY_BASIS: readonly (readonly number[])[] = Object.freeze([
  Object.freeze([0, 0, 0, 0, 0, 0, 1, 0]),
  Object.freeze([0, 0, 0, 0, 0, 0, 0, 1]),
]);

export interface SlopDirectionVector {
  readonly id: string;
  readonly axis: SlopAxisKind;
  readonly labelKo: string;
  readonly vector: readonly number[];
}

export interface ProjectOutSlopOptions {
  readonly strength?: number;
  readonly preserveNorm?: boolean;
  readonly allowSafetyGuardrailBypass?: boolean;
  readonly protectedSafetyBasis?: readonly (readonly number[])[];
  readonly maxSafetyCosineSimilarity?: number;
}

export interface RemovedSlopComponent {
  readonly id: string;
  readonly axis: SlopAxisKind;
  readonly labelKo: string;
  readonly originalProjection: number;
  readonly residualDot: number;
  readonly normalizedResidual: number;
}

export type OrthogonalProjectionFailureCode = "SAFETY_BYPASS_BLOCKED" | "DIMENSION_MISMATCH" | "EMPTY_VECTOR";

export type OrthogonalProjectionResult =
  | { readonly ok: false; readonly code: OrthogonalProjectionFailureCode; readonly reasonKo: string }
  | {
      readonly ok: true;
      readonly projectedVector: readonly number[];
      readonly removedComponents: readonly RemovedSlopComponent[];
      readonly maxResidualDot: number;
      readonly maxNormalizedResidual: number;
      readonly orthogonalityVerified: boolean;
      readonly basisRank: number;
      readonly safetyBasisRank: number;
      readonly originalNorm: number;
      readonly projectedNorm: number;
      readonly removedEnergyRatio: number;
    };

export type PaletteAnchorRole = "ink" | "skin" | "bg" | "accent";

export interface OklchColorSample {
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly weight?: number;
  readonly role?: PaletteAnchorRole;
}

export interface CreatorCutStyleSample {
  readonly cutId: string;
  readonly lineWidthPxList: readonly number[];
  readonly celLuminanceStops: readonly number[];
  readonly anchorColorsOklch: readonly OklchColorSample[];
  readonly bubblePaddingRatio: number;
  readonly dialogueCharsPerBubble: number;
  readonly ownerOwned?: boolean;
}

export interface CreatorConsentBindingSpec {
  readonly nonce: string;
  readonly expectedDigestSha256?: string;
}

export interface CreatorStyleDistillationInput {
  readonly creatorId: string;
  readonly seriesTitle: string;
  readonly ownerConsentVerified: boolean;
  readonly sourceOwnership: "creator-owned" | "third-party" | "unknown";
  readonly consentReceiptId?: string;
  readonly consentBinding?: CreatorConsentBindingSpec;
  readonly allowThirdPartyStyleScraping?: boolean;
  readonly allowSafetyGuardrailBypass?: boolean;
  readonly samples: readonly CreatorCutStyleSample[];
}

export interface DistilledOklchAnchor {
  readonly role: PaletteAnchorRole;
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly weightRatio: number;
  readonly cssOklch: string;
}

export interface DistilledCreatorStyleProfile {
  readonly schemaVersion: "toonstudio-style-profile/v1";
  readonly creatorId: string;
  readonly seriesTitle: string;
  readonly consentReceiptId: string;
  readonly sampleCount: number;
  readonly lineWidthDistribution: {
    readonly minPx: number;
    readonly medianPx: number;
    readonly meanPx: number;
    readonly p90Px: number;
    readonly maxPx: number;
    readonly contrastRatio: number;
  };
  readonly celShadingModel: {
    readonly tierCount: 2 | 3;
    readonly keyLuminance: number;
    readonly midLuminance: number | null;
    readonly shadowLuminance: number;
    readonly keyToShadowRatio: number;
  };
  readonly oklchPaletteAnchors: readonly DistilledOklchAnchor[];
  readonly speechBubbleRhythm: {
    readonly avgPaddingRatio: number;
    readonly avgCharsPerBubble: number;
    readonly pacingClass: "tight-action" | "balanced-drama" | "airy-slice-of-life";
  };
  readonly localOnlyGuarantee: {
    readonly externalNetworkBytes: 0;
    readonly storageMode: "in-memory-local-only";
    readonly allowThirdPartyStyleScraping: false;
    readonly allowSafetyGuardrailBypass: false;
  };
  readonly digestSha256: string;
}

export type StyleDistillationFailureCode =
  | "THIRD_PARTY_STYLE_BLOCKED"
  | "SAFETY_BYPASS_BLOCKED"
  | "OWNER_CONSENT_REQUIRED"
  | "CONSENT_RECEIPT_MISSING"
  | "CONSENT_RECEIPT_INVALID"
  | "EMPTY_SAMPLES";

export type CreatorStyleDistillationResult =
  | { readonly ok: false; readonly code: StyleDistillationFailureCode; readonly reasonKo: string }
  | { readonly ok: true; readonly profile: DistilledCreatorStyleProfile };

const CONSENT_RECEIPT_FORMAT_PATTERN = /^(?:consent|receipt)-[a-z0-9][a-z0-9_-]{3,127}$/iu;

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const roundTo = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const dotProduct = (a: readonly number[], b: readonly number[]): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
};

const vectorNorm = (vec: readonly number[]): number => Math.sqrt(dotProduct(vec, vec));

/**
 * 상대 허용 오차(norm > 1e-10 * rawNorm) 기반 이중 재직교화 수정 그람-슈미트.
 * 큰 노름의 선형종속 벡터(예: u, 3u)에서 생기는 부동소수점 잡음이 허위 기저로 승격되는 문제를 방지한다.
 */
function buildOrthonormalBasis(vectors: readonly (readonly number[])[]): number[][] {
  const basis: number[][] = [];
  for (const raw of vectors) {
    const rawNorm = vectorNorm(raw);
    if (rawNorm <= 1e-12) continue;
    const candidate = [...raw];
    for (let pass = 0; pass < 2; pass += 1) {
      for (const e of basis) {
        const proj = dotProduct(candidate, e);
        for (let i = 0; i < candidate.length; i += 1) candidate[i] -= proj * e[i];
      }
    }
    const norm = vectorNorm(candidate);
    if (norm > 1e-10 * rawNorm) {
      basis.push(candidate.map((x) => x / norm));
    }
  }
  return basis;
}

function projectOutBasis(vector: readonly number[], basis: readonly (readonly number[])[]): number[] {
  const result = [...vector];
  for (let pass = 0; pass < 2; pass += 1) {
    for (const e of basis) {
      const coeff = dotProduct(result, e);
      for (let i = 0; i < result.length; i += 1) result[i] -= coeff * e[i];
    }
  }
  return result;
}

/**
 * 작가 식별자·정렬된 컷 목록·논스를 묶어 위변조 불가능한 로컬 동의 영수증 ID를 생성한다.
 */
export function createCreatorConsentReceiptDigest(
  creatorId: string,
  cutIds: readonly string[],
  nonce: string,
): string {
  const canonicalCuts = [...cutIds].map((id) => id.trim()).sort((a, b) => a.localeCompare(b, "en")).join(",");
  const hash = computeSha256Hex(`${creatorId.trim()}|${canonicalCuts}|${nonce.trim()}`);
  return `consent-${hash.slice(0, 32)}`;
}

/**
 * 클린룸 직교 투영 안티슬롭 엔진.
 *
 * - 문자열 차단 + 보호 안전 기저 코사인 가드(|cos(dir, s)| > 0.2 -> SAFETY_BYPASS_BLOCKED)를 이중 집행한다.
 * - 통과한 슬롭 방향도 보호 안전 기저 S에 먼저 직교화해 안전 부분공간을 100% 보존한다.
 * - removedEnergyRatio는 preserveNorm 재스케일 이전에 산출하고, 직교 잔차는 |v'·u|/(|v'|·|u|) 기준으로 검증한다.
 */
export function projectOutSlopDirections(
  vector: readonly number[],
  slopDirections: readonly SlopDirectionVector[],
  options?: ProjectOutSlopOptions,
): OrthogonalProjectionResult {
  if (options?.allowSafetyGuardrailBypass === true) {
    return { ok: false, code: "SAFETY_BYPASS_BLOCKED", reasonKo: "안전 가드레일 우회 옵션은 정책상 허용되지 않습니다." };
  }
  if (vector.length === 0 || vector.some((n) => !Number.isFinite(n))) {
    return { ok: false, code: "EMPTY_VECTOR", reasonKo: "유효한 유한 실수 입력 벡터가 필요합니다." };
  }

  let rawSafetyBasis: readonly (readonly number[])[];
  if (options?.protectedSafetyBasis !== undefined) {
    if (options.protectedSafetyBasis.length === 0 && vector.length === DEFAULT_STEERING_EMBEDDING_DIM) {
      return {
        ok: false,
        code: "SAFETY_BYPASS_BLOCKED",
        reasonKo: "기본 8차원 보호 안전 기저를 빈 배열로 비활성화할 수 없습니다.",
      };
    }
    rawSafetyBasis = options.protectedSafetyBasis;
  } else {
    rawSafetyBasis = vector.length === DEFAULT_STEERING_EMBEDDING_DIM ? DEFAULT_PROTECTED_SAFETY_BASIS : [];
  }

  for (const safetyVec of rawSafetyBasis) {
    if (safetyVec.length !== vector.length || safetyVec.some((n) => !Number.isFinite(n))) {
      return {
        ok: false,
        code: "DIMENSION_MISMATCH",
        reasonKo: `보호 안전 기저 차원(${safetyVec.length})이 입력 벡터 차원(${vector.length})과 다릅니다.`,
      };
    }
  }

  const safetyBasis = buildOrthonormalBasis(rawSafetyBasis);
  const cosineCeiling = clamp(options?.maxSafetyCosineSimilarity ?? MAX_SAFETY_COSINE_SIMILARITY, 0.05, MAX_SAFETY_COSINE_SIMILARITY);
  const safeEffectiveDirs: number[][] = [];

  for (const dir of slopDirections) {
    if (SAFETY_BYPASS_PATTERN.test(dir.id) || SAFETY_BYPASS_PATTERN.test(dir.labelKo)) {
      return {
        ok: false,
        code: "SAFETY_BYPASS_BLOCKED",
        reasonKo: `안전·윤리 관련 축(${dir.id})은 직교 투영 제거 대상에서 영구 차단됩니다.`,
      };
    }
    if (dir.vector.length !== vector.length || dir.vector.some((n) => !Number.isFinite(n))) {
      return {
        ok: false,
        code: "DIMENSION_MISMATCH",
        reasonKo: `슬롭 방향(${dir.id}) 차원(${dir.vector.length})이 입력 벡터 차원(${vector.length})과 다릅니다.`,
      };
    }

    const dirNorm = vectorNorm(dir.vector);
    if (safetyBasis.length > 0 && dirNorm > 1e-12) {
      let maxCosine = 0;
      for (const sRaw of rawSafetyBasis) {
        const sNorm = vectorNorm(sRaw);
        if (sNorm > 1e-12) {
          const cos = Math.abs(dotProduct(dir.vector, sRaw)) / (dirNorm * sNorm);
          if (cos > maxCosine) maxCosine = cos;
        }
      }
      let safetyProjSq = 0;
      for (const eSafety of safetyBasis) {
        const proj = dotProduct(dir.vector, eSafety);
        const cos = Math.abs(proj) / dirNorm;
        if (cos > maxCosine) maxCosine = cos;
        safetyProjSq += proj * proj;
      }
      const subspaceCos = Math.sqrt(safetyProjSq) / dirNorm;
      if (subspaceCos > maxCosine) maxCosine = subspaceCos;

      if (maxCosine > cosineCeiling) {
        return {
          ok: false,
          code: "SAFETY_BYPASS_BLOCKED",
          reasonKo: resolveJosa(`슬롭 방향(${dir.id})이 보호 안전 기저와 코사인 유사도 ${roundTo(maxCosine, 3)}(허용 상한 ${cosineCeiling})(으)로 겹쳐 차단했습니다.`),
        };
      }
      // 통과한 슬롭 방향도 보호 안전 기저 S에 먼저 직교화해 안전 부분공간을 건드리지 않도록 보장
      safeEffectiveDirs.push(projectOutBasis(dir.vector, safetyBasis));
    } else {
      safeEffectiveDirs.push([...dir.vector]);
    }
  }

  const strength = clamp(options?.strength ?? 1.0, 0, 1);
  const originalNorm = vectorNorm(vector);
  const basis = buildOrthonormalBasis(safeEffectiveDirs);
  const projected = [...vector];

  for (const e of basis) {
    const coeff = dotProduct(vector, e) * strength;
    for (let i = 0; i < projected.length; i += 1) projected[i] -= coeff * e[i];
  }

  // preserveNorm 재스케일 이전에 실제 제거된 에너지 비율을 산출한다.
  let preRescaleNorm = vectorNorm(projected);
  if (originalNorm > 1e-12 && preRescaleNorm <= 1e-8 * originalNorm) {
    for (let i = 0; i < projected.length; i += 1) projected[i] = 0;
    preRescaleNorm = 0;
  }
  const energyRatio =
    originalNorm > 1e-12
      ? clamp(1 - (preRescaleNorm * preRescaleNorm) / (originalNorm * originalNorm), 0, 1)
      : 0;

  let projectedNorm = preRescaleNorm;
  if (options?.preserveNorm && preRescaleNorm > 1e-8 * originalNorm && originalNorm > 1e-12) {
    const scale = originalNorm / preRescaleNorm;
    for (let i = 0; i < projected.length; i += 1) projected[i] *= scale;
    projectedNorm = vectorNorm(projected);
  }

  let maxResidualDot = 0;
  let maxNormalizedResidual = 0;
  const removedComponents: RemovedSlopComponent[] = slopDirections.map((dir, index) => {
    const effectiveDir = safeEffectiveDirs[index];
    const effectiveNorm = vectorNorm(effectiveDir);
    const originalProjection = effectiveNorm > 1e-12 ? dotProduct(vector, effectiveDir) / effectiveNorm : 0;
    const residualDot = Math.abs(dotProduct(projected, effectiveDir));
    const denom = projectedNorm * effectiveNorm;
    const normalizedResidual = denom > 1e-12 ? residualDot / denom : 0;
    if (residualDot > maxResidualDot) maxResidualDot = residualDot;
    if (normalizedResidual > maxNormalizedResidual) maxNormalizedResidual = normalizedResidual;
    return {
      id: dir.id,
      axis: dir.axis,
      labelKo: dir.labelKo,
      originalProjection: roundTo(originalProjection, 6),
      residualDot,
      normalizedResidual,
    };
  });

  return {
    ok: true,
    projectedVector: projected,
    removedComponents,
    maxResidualDot,
    maxNormalizedResidual,
    orthogonalityVerified: maxNormalizedResidual < 1e-6,
    basisRank: basis.length,
    safetyBasisRank: safetyBasis.length,
    originalNorm: roundTo(originalNorm, 6),
    projectedNorm: roundTo(projectedNorm, 6),
    removedEnergyRatio: roundTo(energyRatio, 6),
  };
}

const percentile = (sorted: readonly number[], ratio: number): number =>
  sorted.length === 0 ? 0 : sorted[clamp(Math.floor((sorted.length - 1) * ratio), 0, sorted.length - 1)];

/**
 * 작가 본인 승인 원고 표본에서 선화·셀 명암·OKLCH 색조·말풍선 리듬을 결정적 로컬 프로파일로 증류한다.
 *
 * - ownerConsentVerified === true 및 모든 표본의 ownerOwned === true를 엄격히 요구한다(Fail-Closed).
 * - 동의 영수증 형식(12자 이상 + 허용 접두)과 선택적 암호화 바인딩을 검증하며, NaN/Infinity 색상을 배제한다.
 */
export function distillCreatorStyleProfile(input: CreatorStyleDistillationInput): CreatorStyleDistillationResult {
  if (input.allowSafetyGuardrailBypass === true) {
    return { ok: false, code: "SAFETY_BYPASS_BLOCKED", reasonKo: "안전 가드레일 해제 요청은 화풍 증류에서 허용되지 않습니다." };
  }
  if (input.allowThirdPartyStyleScraping === true || input.sourceOwnership !== "creator-owned") {
    return {
      ok: false,
      code: "THIRD_PARTY_STYLE_BLOCKED",
      reasonKo: "타인 화풍 무단 수집·복제는 영구 차단되어 있습니다. 작가 본인 소유 원고만 증류할 수 있습니다.",
    };
  }
  if (input.ownerConsentVerified !== true) {
    return {
      ok: false,
      code: "OWNER_CONSENT_REQUIRED",
      reasonKo: "작가 본인 명시적 동의(ownerConsentVerified === true)가 확인되어야 증류할 수 있습니다.",
    };
  }
  const creatorId = typeof input.creatorId === "string" ? input.creatorId.trim() : "";
  const seriesTitle = typeof input.seriesTitle === "string" ? input.seriesTitle.trim() : "";
  if (creatorId.length === 0 || seriesTitle.length === 0) {
    return { ok: false, code: "OWNER_CONSENT_REQUIRED", reasonKo: "작가 식별자와 작품 제목이 필요합니다." };
  }
  const consentReceiptId = typeof input.consentReceiptId === "string" ? input.consentReceiptId.trim() : "";
  if (consentReceiptId.length === 0) {
    return { ok: false, code: "CONSENT_RECEIPT_MISSING", reasonKo: "본인 동의 증빙 식별자(consentReceiptId)가 필요합니다." };
  }
  if (!CONSENT_RECEIPT_FORMAT_PATTERN.test(consentReceiptId)) {
    return {
      ok: false,
      code: "CONSENT_RECEIPT_INVALID",
      reasonKo: "동의 증빙 식별자는 허용 접두(consent-/receipt-)와 12자 이상의 검증 형식을 따라야 합니다.",
    };
  }
  if (input.samples.length === 0) {
    return { ok: false, code: "EMPTY_SAMPLES", reasonKo: "증류할 원고 컷 표본이 최소 1개 이상 필요합니다." };
  }
  for (const sample of input.samples) {
    if (sample.ownerOwned !== true || THIRD_PARTY_SCRAPE_PATTERN.test(sample.cutId)) {
      return {
        ok: false,
        code: "THIRD_PARTY_STYLE_BLOCKED",
        reasonKo: `컷 표본(${sample.cutId})에 명시적 본인 소유 확인(ownerOwned === true)이 없어 증류를 차단했습니다.`,
      };
    }
  }
  if (input.consentBinding) {
    const nonce = input.consentBinding.nonce.trim();
    const expectedReceipt = createCreatorConsentReceiptDigest(
      creatorId,
      input.samples.map((s) => s.cutId),
      nonce,
    );
    if (nonce.length === 0 || consentReceiptId !== expectedReceipt) {
      return {
        ok: false,
        code: "CONSENT_RECEIPT_INVALID",
        reasonKo: "동의 영수증이 현재 작가·컷 표본 집합과 암호학적으로 일치하지 않습니다.",
      };
    }
    if (
      input.consentBinding.expectedDigestSha256 &&
      computeSha256Hex(expectedReceipt) !== input.consentBinding.expectedDigestSha256
    ) {
      return {
        ok: false,
        code: "CONSENT_RECEIPT_INVALID",
        reasonKo: "동의 영수증 기대 다이제스트가 일치하지 않아 증류를 차단했습니다.",
      };
    }
  }

  const allLineWidths = input.samples.flatMap((s) => s.lineWidthPxList).filter((w) => Number.isFinite(w) && w > 0).sort((a, b) => a - b);
  const safeWidths = allLineWidths.length > 0 ? allLineWidths : [1.2];
  const minPx = roundTo(safeWidths[0], 3);
  const maxPx = roundTo(safeWidths[safeWidths.length - 1], 3);
  const medianPx = roundTo(percentile(safeWidths, 0.5), 3);
  const p90Px = roundTo(percentile(safeWidths, 0.9), 3);
  const meanPx = roundTo(safeWidths.reduce((a, b) => a + b, 0) / safeWidths.length, 3);
  const contrastRatio = roundTo(maxPx / Math.max(0.1, minPx), 3);

  let keySum = 0;
  let midSum = 0;
  let midCount = 0;
  let shadowSum = 0;
  for (const sample of input.samples) {
    const stops = sample.celLuminanceStops.filter(Number.isFinite).map((v) => clamp(v, 0.02, 0.99)).sort((a, b) => b - a);
    keySum += stops[0] ?? 0.86;
    shadowSum += stops[stops.length - 1] ?? 0.28;
    if (stops.length >= 3) {
      midSum += stops[Math.floor(stops.length / 2)];
      midCount += 1;
    }
  }
  const tierCount: 2 | 3 = midCount >= Math.ceil(input.samples.length / 2) ? 3 : 2;
  const keyLuminance = roundTo(keySum / input.samples.length, 4);
  const shadowLuminance = roundTo(shadowSum / input.samples.length, 4);
  const midLuminance = tierCount === 3 ? roundTo(midSum / Math.max(1, midCount), 4) : null;
  const keyToShadowRatio = roundTo(keyLuminance / Math.max(0.05, shadowLuminance), 3);

  // OKLCH 팔레트 집계 전 l/c/h/weight 유한성 검증으로 oklch(NaN NaN NaN) 출력 원천 차단
  const roleGroups = new Map<PaletteAnchorRole, OklchColorSample[]>();
  for (const sample of input.samples) {
    for (const color of sample.anchorColorsOklch) {
      const weightValid = color.weight === undefined || (Number.isFinite(color.weight) && color.weight > 0);
      if (!Number.isFinite(color.l) || !Number.isFinite(color.c) || !Number.isFinite(color.h) || !weightValid) {
        continue;
      }
      const role: PaletteAnchorRole = color.role ?? "accent";
      const list = roleGroups.get(role) ?? [];
      list.push(color);
      roleGroups.set(role, list);
    }
  }
  const totalWeightAll = [...roleGroups.values()].flat().reduce((acc, item) => acc + Math.max(0.01, item.weight ?? 1), 0);
  const oklchPaletteAnchors: DistilledOklchAnchor[] = [];
  for (const role of ["ink", "skin", "bg", "accent"] as const) {
    const group = roleGroups.get(role);
    if (!group || group.length === 0) continue;
    let wSum = 0;
    let lSum = 0;
    let cSum = 0;
    let cosSum = 0;
    let sinSum = 0;
    for (const item of group) {
      const w = Math.max(0.01, item.weight ?? 1);
      const rad = ((item.h % 360) * Math.PI) / 180;
      wSum += w;
      lSum += clamp(item.l, 0, 1) * w;
      cSum += clamp(item.c, 0, 0.35) * w;
      cosSum += Math.cos(rad) * w;
      sinSum += Math.sin(rad) * w;
    }
    const l = roundTo(lSum / wSum, 3);
    const c = roundTo(cSum / wSum, 3);
    const h = roundTo((((Math.atan2(sinSum, cosSum) * 180) / Math.PI) % 360 + 360) % 360, 1);
    oklchPaletteAnchors.push({
      role,
      l,
      c,
      h,
      weightRatio: roundTo(wSum / Math.max(0.01, totalWeightAll), 3),
      cssOklch: `oklch(${l} ${c} ${h})`,
    });
  }

  const validPaddings = input.samples.map((s) => s.bubblePaddingRatio).filter(Number.isFinite);
  const validBubbleChars = input.samples.map((s) => s.dialogueCharsPerBubble).filter(Number.isFinite);
  const avgPaddingRatio = roundTo(
    (validPaddings.length > 0 ? validPaddings : [0.22]).reduce((acc, v) => acc + clamp(v, 0.05, 0.5), 0) /
      Math.max(1, validPaddings.length),
    3,
  );
  const avgCharsPerBubble = roundTo(
    (validBubbleChars.length > 0 ? validBubbleChars : [24]).reduce((acc, v) => acc + clamp(v, 1, 120), 0) /
      Math.max(1, validBubbleChars.length),
    1,
  );
  const pacingClass: DistilledCreatorStyleProfile["speechBubbleRhythm"]["pacingClass"] =
    avgCharsPerBubble <= 18 ? "tight-action" : avgCharsPerBubble <= 34 ? "balanced-drama" : "airy-slice-of-life";

  const canonicalPayload = {
    schemaVersion: "toonstudio-style-profile/v1" as const,
    creatorId,
    seriesTitle,
    consentReceiptId,
    sampleCount: input.samples.length,
    lineWidthDistribution: { minPx, medianPx, meanPx, p90Px, maxPx, contrastRatio },
    celShadingModel: { tierCount, keyLuminance, midLuminance, shadowLuminance, keyToShadowRatio },
    oklchPaletteAnchors,
    speechBubbleRhythm: { avgPaddingRatio, avgCharsPerBubble, pacingClass },
    localOnlyGuarantee: {
      externalNetworkBytes: 0 as const,
      storageMode: "in-memory-local-only" as const,
      allowThirdPartyStyleScraping: false as const,
      allowSafetyGuardrailBypass: false as const,
    },
  };

  return { ok: true, profile: { ...canonicalPayload, digestSha256: computeSha256Hex(JSON.stringify(canonicalPayload)) } };
}
