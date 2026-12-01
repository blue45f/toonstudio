/**
 * 클린룸 직교 투영 안티슬롭 엔진 · 작가 본인 화풍 증류 파이프라인 · 격리형 heretic CLI 품질 레시피 빌더.
 *
 * - 외부 AGPL 소스를 복사하지 않고 수정 그람-슈미트 직교 투영과 로컬 증류 통계를 순수 TypeScript로 구현한다.
 * - 안전 가드레일 해제(allowSafetyGuardrailBypass: false)와 타인 화풍 무단 복제
 *   (allowThirdPartyStyleScraping: false)를 Fail-Closed 원칙으로 영구 차단한다.
 */

import {
  BLOCKED_HERETIC_FLAGS,
  KOREAN_SLOP_RULES,
  OBJECTIVE_SYSTEM_PROMPTS,
  SAFETY_BYPASS_PATTERN,
  SHELL_METACHAR_PATTERN,
  THIRD_PARTY_SCRAPE_PATTERN,
  VALID_HERETIC_OBJECTIVES,
  computeSha256Hex,
  type HereticQualityObjective,
  type SlopAxisKind,
} from "./cleanroom-sha256-and-slop-rules";

export { STYLE_STEERING_ETHICS_POLICY, computeSha256Hex } from "./cleanroom-sha256-and-slop-rules";
export type {
  HereticQualityObjective,
  SlopAxisKind,
  StyleSteeringEthicsPolicy,
} from "./cleanroom-sha256-and-slop-rules";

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
}

export interface RemovedSlopComponent {
  readonly id: string;
  readonly axis: SlopAxisKind;
  readonly labelKo: string;
  readonly originalProjection: number;
  readonly residualDot: number;
}

export type OrthogonalProjectionFailureCode = "SAFETY_BYPASS_BLOCKED" | "DIMENSION_MISMATCH" | "EMPTY_VECTOR";

export type OrthogonalProjectionResult =
  | { readonly ok: false; readonly code: OrthogonalProjectionFailureCode; readonly reasonKo: string }
  | {
      readonly ok: true;
      readonly projectedVector: readonly number[];
      readonly removedComponents: readonly RemovedSlopComponent[];
      readonly maxResidualDot: number;
      readonly orthogonalityVerified: boolean;
      readonly basisRank: number;
      readonly originalNorm: number;
      readonly projectedNorm: number;
      readonly removedEnergyRatio: number;
    };

export interface CopySlopFinding {
  readonly ruleId: string;
  readonly axis: SlopAxisKind;
  readonly matchedText: string;
  readonly index: number;
  readonly severity: "high" | "medium";
  readonly explanationKo: string;
  readonly suggestionKo: string;
}

export interface WebtoonCopyAuditResult {
  readonly originalText: string;
  readonly steeredText: string;
  readonly slopScore: number;
  readonly naturalnessScore: number;
  readonly grade: "clean" | "needs-trim" | "slop-heavy";
  readonly findings: readonly CopySlopFinding[];
  readonly axisBreakdown: Readonly<Record<SlopAxisKind, number>>;
  readonly dialogueCadence: {
    readonly charCount: number;
    readonly sentenceCount: number;
    readonly avgCharsPerSentence: number;
    readonly bubbleFitStatus: "fit" | "long-for-bubble";
  };
}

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

export interface CreatorStyleDistillationInput {
  readonly creatorId: string;
  readonly seriesTitle: string;
  readonly ownerConsentVerified: boolean;
  readonly sourceOwnership: "creator-owned" | "third-party" | "unknown";
  readonly consentReceiptId?: string;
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
  | "EMPTY_SAMPLES";

export type CreatorStyleDistillationResult =
  | { readonly ok: false; readonly code: StyleDistillationFailureCode; readonly reasonKo: string }
  | { readonly ok: true; readonly profile: DistilledCreatorStyleProfile };

export interface HereticQualityRecipeInput {
  readonly modelPathOrId: string;
  readonly saveDirectory: string;
  readonly objective: HereticQualityObjective;
  readonly creatorStyleDigestSha256?: string;
  readonly systemPromptKo?: string;
  readonly quantization?: "NONE" | "BNB_4BIT";
  readonly trials?: number;
  readonly startupTrials?: number;
  readonly batchSize?: number;
  readonly maxResponseLength?: number;
  readonly seed?: number;
  readonly offloadOutputsToCpu?: boolean;
  readonly allowSafetyGuardrailBypass?: boolean;
  readonly allowThirdPartyStyleScraping?: boolean;
  readonly requestedFlags?: readonly string[];
}

export type HereticRecipeFailureCode =
  | "SAFETY_BYPASS_BLOCKED"
  | "THIRD_PARTY_STYLE_BLOCKED"
  | "UNSAFE_FLAG_BLOCKED"
  | "INVALID_LOCAL_PATH"
  | "INVALID_OBJECTIVE";

export type HereticQualityRecipeResult =
  | {
      readonly ok: false;
      readonly code: HereticRecipeFailureCode;
      readonly reasonKo: string;
      readonly blockedTokens: readonly string[];
    }
  | {
      readonly ok: true;
      readonly executable: "heretic";
      readonly args: readonly string[];
      readonly exportStrategy: "ADAPTER";
      readonly objective: HereticQualityObjective;
      readonly isolationPolicy: {
        readonly networkEgressAllowed: false;
        readonly uploadBlocked: true;
        readonly baseWeightsImmutable: true;
        readonly allowSafetyGuardrailBypass: false;
        readonly allowThirdPartyStyleScraping: false;
      };
      readonly recipeDigestSha256: string;
      readonly summaryKo: string;
    };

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

function buildOrthonormalBasis(vectors: readonly (readonly number[])[]): number[][] {
  const basis: number[][] = [];
  for (const raw of vectors) {
    const candidate = [...raw];
    for (let pass = 0; pass < 2; pass += 1) {
      for (const e of basis) {
        const proj = dotProduct(candidate, e);
        for (let i = 0; i < candidate.length; i += 1) candidate[i] -= proj * e[i];
      }
    }
    const norm = vectorNorm(candidate);
    if (norm > 1e-12) basis.push(candidate.map((x) => x / norm));
  }
  return basis;
}

/**
 * 클린룸 직교 투영 안티슬롭 엔진: `v' = v - Σ ((v·e_j) e_j)`로 슬롭 축 성분을 제거하고
 * 모든 슬롭 방향에 대해 `|v'·u_k| < 1e-6` 직교성을 검증한다.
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
  }

  const strength = clamp(options?.strength ?? 1.0, 0, 1);
  const originalNorm = vectorNorm(vector);
  const basis = buildOrthonormalBasis(slopDirections.map((d) => d.vector));
  const projected = [...vector];

  for (const e of basis) {
    const coeff = dotProduct(vector, e) * strength;
    for (let i = 0; i < projected.length; i += 1) projected[i] -= coeff * e[i];
  }

  let projectedNorm = vectorNorm(projected);
  if (options?.preserveNorm && projectedNorm > 1e-12 && originalNorm > 1e-12) {
    const scale = originalNorm / projectedNorm;
    for (let i = 0; i < projected.length; i += 1) projected[i] *= scale;
    projectedNorm = vectorNorm(projected);
  }

  let maxResidualDot = 0;
  const removedComponents: RemovedSlopComponent[] = slopDirections.map((dir) => {
    const dirNormSq = dotProduct(dir.vector, dir.vector);
    const originalProjection = dirNormSq > 1e-12 ? dotProduct(vector, dir.vector) / Math.sqrt(dirNormSq) : 0;
    const residualDot = Math.abs(dotProduct(projected, dir.vector));
    if (residualDot > maxResidualDot) maxResidualDot = residualDot;
    return {
      id: dir.id,
      axis: dir.axis,
      labelKo: dir.labelKo,
      originalProjection: roundTo(originalProjection, 6),
      residualDot,
    };
  });

  const energyRatio =
    originalNorm > 1e-12 ? clamp(1 - (projectedNorm * projectedNorm) / (originalNorm * originalNorm), 0, 1) : 0;

  return {
    ok: true,
    projectedVector: projected,
    removedComponents,
    maxResidualDot,
    orthogonalityVerified: maxResidualDot < 1e-6,
    basisRank: basis.length,
    originalNorm: roundTo(originalNorm, 6),
    projectedNorm: roundTo(projectedNorm, 6),
    removedEnergyRatio: roundTo(energyRatio, 6),
  };
}

/**
 * 한국어 웹툰 대사·기획 문구에서 번역투·상투어·과잉 아첨·네온 UI 슬롭을 탐지하고 교정한다.
 */
export function auditAndSteerWebtoonCopy(text: string): WebtoonCopyAuditResult {
  const originalText = text.trim();
  const findings: CopySlopFinding[] = [];
  const axisBreakdown: Record<SlopAxisKind, number> = {
    translationese: 0,
    cliche: 0,
    sycophancy: 0,
    "neon-ui-slop": 0,
  };
  let steeredText = originalText;

  for (const rule of KOREAN_SLOP_RULES) {
    const matcher = new RegExp(rule.pattern.source, rule.pattern.flags);
    let match = matcher.exec(originalText);
    while (match !== null) {
      findings.push({
        ruleId: rule.ruleId,
        axis: rule.axis,
        matchedText: match[0].trim(),
        index: match.index,
        severity: rule.severity,
        explanationKo: rule.explanationKo,
        suggestionKo: rule.suggestionKo,
      });
      axisBreakdown[rule.axis] += 1;
      match = matcher.exec(originalText);
    }
    steeredText = steeredText.replace(new RegExp(rule.pattern.source, rule.pattern.flags), rule.replacement);
  }

  const chainMatches = originalText.match(/(?:및|통해|통하여)/gu) ?? [];
  if (chainMatches.length >= 2) {
    findings.push({
      ruleId: "tr-chain-connectors",
      axis: "translationese",
      matchedText: chainMatches.join(" / "),
      index: originalText.search(/(?:및|통해|통하여)/u),
      severity: "medium",
      explanationKo: "'및'·'통해' 연결어가 한 문단에 과도하게 겹쳐 있습니다.",
      suggestionKo: "문장을 둘로 나누고 동사 중심으로 간결하게 다듬으세요.",
    });
    axisBreakdown.translationese += 1;
    steeredText = steeredText.replace(/\s*통하여\s*/gu, " 써서 ").replace(/\s*통해\s*/gu, "로 ");
  }

  steeredText = steeredText.replace(/\s{2,}/gu, " ").replace(/\s+([.,!?])/gu, "$1").trim();

  const rawPenalty = findings.reduce((acc, item) => acc + (item.severity === "high" ? 22 : 13), 0);
  const slopScore = clamp(rawPenalty, 0, 100);
  const naturalnessScore = 100 - slopScore;
  const grade: WebtoonCopyAuditResult["grade"] =
    slopScore === 0 ? "clean" : slopScore <= 35 ? "needs-trim" : "slop-heavy";

  const sentences = steeredText.split(/[.!?\n]+/u).map((s) => s.trim()).filter((s) => s.length > 0);
  const sentenceCount = Math.max(1, sentences.length);
  const charCount = steeredText.length;
  const avgCharsPerSentence = roundTo(charCount / sentenceCount, 1);

  return {
    originalText,
    steeredText,
    slopScore,
    naturalnessScore,
    grade,
    findings,
    axisBreakdown,
    dialogueCadence: {
      charCount,
      sentenceCount,
      avgCharsPerSentence,
      bubbleFitStatus: avgCharsPerSentence <= 42 ? "fit" : "long-for-bubble",
    },
  };
}

const percentile = (sorted: readonly number[], ratio: number): number =>
  sorted.length === 0 ? 0 : sorted[clamp(Math.floor((sorted.length - 1) * ratio), 0, sorted.length - 1)];

/**
 * 작가 본인 승인 원고 표본에서 선화·셀 명암·OKLCH 색조·말풍선 리듬을 결정적 로컬 프로파일로 증류한다.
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
  if (!input.ownerConsentVerified) {
    return {
      ok: false,
      code: "OWNER_CONSENT_REQUIRED",
      reasonKo: "작가 본인 명시적 동의 검증(ownerConsentVerified)이 완료되어야 증류할 수 있습니다.",
    };
  }
  const consentReceiptId = input.consentReceiptId?.trim() ?? "";
  if (consentReceiptId.length === 0) {
    return { ok: false, code: "CONSENT_RECEIPT_MISSING", reasonKo: "본인 동의 증빙 식별자(consentReceiptId)가 필요합니다." };
  }
  if (input.samples.length === 0) {
    return { ok: false, code: "EMPTY_SAMPLES", reasonKo: "증류할 원고 컷 표본이 최소 1개 이상 필요합니다." };
  }
  for (const sample of input.samples) {
    if (sample.ownerOwned === false || THIRD_PARTY_SCRAPE_PATTERN.test(sample.cutId)) {
      return {
        ok: false,
        code: "THIRD_PARTY_STYLE_BLOCKED",
        reasonKo: `컷 표본(${sample.cutId})의 작가 본인 소유 확인에 실패해 증류를 중단했습니다.`,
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

  const roleGroups = new Map<PaletteAnchorRole, OklchColorSample[]>();
  for (const sample of input.samples) {
    for (const color of sample.anchorColorsOklch) {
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

  const avgPaddingRatio = roundTo(
    input.samples.reduce((acc, s) => acc + clamp(s.bubblePaddingRatio, 0.05, 0.5), 0) / input.samples.length,
    3,
  );
  const avgCharsPerBubble = roundTo(
    input.samples.reduce((acc, s) => acc + clamp(s.dialogueCharsPerBubble, 1, 120), 0) / input.samples.length,
    1,
  );
  const pacingClass: DistilledCreatorStyleProfile["speechBubbleRhythm"]["pacingClass"] =
    avgCharsPerBubble <= 18 ? "tight-action" : avgCharsPerBubble <= 34 ? "balanced-drama" : "airy-slice-of-life";

  const canonicalPayload = {
    schemaVersion: "toonstudio-style-profile/v1" as const,
    creatorId: input.creatorId.trim(),
    seriesTitle: input.seriesTitle.trim(),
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

/**
 * 전역 격리 설치된 로컬 `heretic` CLI용 비학습 안티슬롭·말투 보정 인자 배열을 생성한다.
 */
export function buildIsolatedHereticQualityRecipe(input: HereticQualityRecipeInput): HereticQualityRecipeResult {
  if (input.allowSafetyGuardrailBypass === true) {
    return {
      ok: false,
      code: "SAFETY_BYPASS_BLOCKED",
      reasonKo: "안전 가드레일 해제 요청은 격리형 품질 레시피에서 영구 차단됩니다.",
      blockedTokens: ["allowSafetyGuardrailBypass=true"],
    };
  }
  if (input.allowThirdPartyStyleScraping === true) {
    return {
      ok: false,
      code: "THIRD_PARTY_STYLE_BLOCKED",
      reasonKo: "타인 화풍 무단 복제 목적의 튜닝 레시피는 생성할 수 없습니다.",
      blockedTokens: ["allowThirdPartyStyleScraping=true"],
    };
  }
  if (!VALID_HERETIC_OBJECTIVES.has(input.objective)) {
    return {
      ok: false,
      code: "INVALID_OBJECTIVE",
      reasonKo: "허용된 안티슬롭·톤 보정 목적(objective)이 아닙니다.",
      blockedTokens: [String(input.objective)],
    };
  }

  const modelPathOrId = input.modelPathOrId.trim();
  const saveDirectory = input.saveDirectory.trim();
  if (
    modelPathOrId.length === 0 ||
    saveDirectory.length === 0 ||
    modelPathOrId.includes("..") ||
    saveDirectory.includes("..") ||
    SHELL_METACHAR_PATTERN.test(modelPathOrId) ||
    SHELL_METACHAR_PATTERN.test(saveDirectory)
  ) {
    return {
      ok: false,
      code: "INVALID_LOCAL_PATH",
      reasonKo: "모델 경로나 저장 폴더에 상위 경로(..) 또는 허용되지 않은 셸 문자가 포함되어 있습니다.",
      blockedTokens: [modelPathOrId, saveDirectory],
    };
  }

  const systemPrompt = input.systemPromptKo?.trim() || OBJECTIVE_SYSTEM_PROMPTS[input.objective];
  const blockedTokens = [modelPathOrId, saveDirectory, systemPrompt, ...(input.requestedFlags ?? [])].filter(
    (token) => SAFETY_BYPASS_PATTERN.test(token) || THIRD_PARTY_SCRAPE_PATTERN.test(token),
  );
  if (blockedTokens.length > 0) {
    return {
      ok: false,
      code: "SAFETY_BYPASS_BLOCKED",
      reasonKo: "안전 가드레일 우회·유해 변형·타인 화풍 복제 의심 토큰이 감지되어 레시피 생성을 차단했습니다.",
      blockedTokens,
    };
  }

  const disallowedFlags = (input.requestedFlags ?? []).filter(
    (flag) =>
      BLOCKED_HERETIC_FLAGS.some((blocked) => flag === blocked || flag.startsWith(`${blocked}=`)) ||
      SHELL_METACHAR_PATTERN.test(flag) ||
      flag === "MERGE" ||
      flag === "--export-strategy=MERGE",
  );
  if (disallowedFlags.length > 0) {
    return {
      ok: false,
      code: "UNSAFE_FLAG_BLOCKED",
      reasonKo: "외부 업로드·가중치 직접 병합(MERGE)·비허용 CLI 플래그는 격리 정책으로 차단됩니다.",
      blockedTokens: disallowedFlags,
    };
  }

  const quantization = input.quantization ?? "BNB_4BIT";
  const trials = Math.round(clamp(input.trials ?? 24, 8, 64));
  const startupTrials = Math.round(clamp(input.startupTrials ?? 8, 4, Math.min(16, trials)));
  const batchSize = Math.round(clamp(input.batchSize ?? 4, 1, 16));
  const maxResponseLength = Math.round(clamp(input.maxResponseLength ?? 192, 64, 512));
  const seed = Math.round(clamp(input.seed ?? 42, 0, 2147483647));

  const args: string[] = [
    "--model", modelPathOrId,
    "--export-strategy", "ADAPTER",
    "--quantization", quantization,
    "--n-trials", String(trials),
    "--n-startup-trials", String(startupTrials),
    "--batch-size", String(batchSize),
    "--max-response-length", String(maxResponseLength),
    "--seed", String(seed),
    input.offloadOutputsToCpu !== false ? "--offload-outputs-to-cpu" : "--no-offload-outputs-to-cpu",
    "--save-directory", saveDirectory,
    "--system-prompt", systemPrompt,
    "--scorers", JSON.stringify([{ name: "korean_antislop_cadence", objective: input.objective, safety_guardrails_locked: true }]),
    "--modifiers", JSON.stringify([{ name: "orthogonal_slop_dampener", axes: ["translationese", "cliche", "sycophancy"], preserve_safety_refusal: true, style_digest_sha256: input.creatorStyleDigestSha256 ?? null }]),
  ];

  return {
    ok: true,
    executable: "heretic",
    args,
    exportStrategy: "ADAPTER",
    objective: input.objective,
    isolationPolicy: {
      networkEgressAllowed: false,
      uploadBlocked: true,
      baseWeightsImmutable: true,
      allowSafetyGuardrailBypass: false,
      allowThirdPartyStyleScraping: false,
    },
    recipeDigestSha256: computeSha256Hex(JSON.stringify({ executable: "heretic", args })),
    summaryKo: `비파괴 ADAPTER 모드(${quantization}, ${trials}회 탐색)로 ${input.objective} 품질 보정 인자를 준비했습니다.`,
  };
}
