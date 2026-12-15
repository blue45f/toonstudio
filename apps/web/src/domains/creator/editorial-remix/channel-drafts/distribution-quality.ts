/**
 * Quality Gates, Safety Guardrails, Register-Drift Audit & Mode C Ecosystem Chaining Engine (REQ-071 ~ REQ-100).
 */

import type { KoreanSpeechRegister, TargetChannelId } from "../contracts";
import {
  expandLensToChannelDraft,
  type ExpandedChannelDraftV2,
} from "./korean-localization";
import {
  computeHeadlineOverlapRatio,
  type FreshIdeaLensCardV2,
} from "../lenses/orthogonal-lenses";
import {
  buildFreshIdeasSkillHandoffPackets,
  type ChainedSkillHandoffPacket,
  type ChainedSkillId,
} from "../advisory/workflow-handoff-packets";

export { buildFreshIdeasSkillHandoffPackets, type ChainedSkillHandoffPacket, type ChainedSkillId };

export type SeriesPartCountOption = 3 | 4 | 5;

export interface QualitySafetyViolation {
  readonly code:
    | "UNSLOP_EMOJI"
    | "BANNED_CLICHE"
    | "UNSLOP_EXCLAMATION"
    | "VAGUE_PLACEHOLDER"
    | "FABRICATED_STORY"
    | "LOW_ORTHOGONALITY"
    | "DROPPED_URL"
    | "REGULATED_DOMAIN_UNSAFE"
    | "GENERIC_HEADLINE"
    | "GENERIC_SUBJECT_SWAP"
    | "UNVERIFIED_QUOTE"
    | "MECHANICAL_PARTICLE"
    | "REGISTER_DRIFT";
  readonly detailKo: string;
}

export interface SubjectSwapSpecificityReport {
  readonly passed: boolean;
  readonly concreteTokenCount: number;
  readonly concreteTokens: readonly string[];
}

export interface QualitySafetyAuditReport {
  readonly passed: boolean;
  readonly score100: number;
  readonly maxPairwiseOverlap: number;
  readonly subjectSwapPassed: boolean;
  readonly verbatimQuotesVerified: boolean;
  readonly registerConsistent: boolean;
  readonly violations: readonly QualitySafetyViolation[];
  readonly deidentifiedPreviewKo: string;
  readonly unconnectedFallbackGuideKo: string;
}

export interface OsmuThreeAssetPackage {
  readonly longFormNewsletter: ExpandedChannelDraftV2;
  readonly linkedInFeedCut: ExpandedChannelDraftV2;
  readonly shortFormThreadsOrShorts: ExpandedChannelDraftV2;
}

export interface HybridAngleFusionResult {
  readonly combinedLabelKo: string;
  readonly top40HookFrameKo: string;
  readonly bottom60ProofResolutionKo: string;
  readonly mergedDraftKo: string;
}

export interface IdeaBankSpreadsheetRow {
  readonly dateIso: string;
  readonly sourceTitleAndUrl: string;
  readonly lensId: string;
  readonly headlineKo: string;
  readonly targetPersonaAndChannel: string;
  readonly effortTagKo: string;
  readonly draftStatus: "Seed" | "Drafted" | "Published";
}

export interface SerializedSeriesEpisode {
  readonly partNumber: number;
  readonly lensId: FreshIdeaLensCardV2["id"];
  readonly lensIndex: number;
  readonly episodeTitleKo: string;
  readonly cliffhangerBridgeKo: string;
}

export interface ModeCEcosystemBundle {
  readonly voiceChainingHintKo: string;
  readonly stressTestAdvisorPromptKo: string;
  readonly meetingAgendaBriefKo: string;
  readonly energyTaggingSummaryKo: string;
  readonly skillHandoffPackets: readonly ChainedSkillHandoffPacket[];
  readonly osmuPackage: OsmuThreeAssetPackage;
  readonly hybridFusion: HybridAngleFusionResult;
  readonly googleDocExportPayload: {
    readonly titleKo: string;
    readonly mainDraftKo: string;
    readonly appendixRemainingSeedsKo: readonly string[];
  };
  readonly ideaBankRows: readonly IdeaBankSpreadsheetRow[];
  readonly seriesPartCount: SeriesPartCountOption;
  readonly serializedSeries: readonly SerializedSeriesEpisode[];
  readonly recommendedLensId: FreshIdeaLensCardV2["id"];
}

const DECORATIVE_EMOJIS = ["🔥", "📖", "📊", "✅", "🎯", "💡", "✨", "🚀", "🎉"] as const;
const DECORATIVE_EMOJI_FAST_RE = /[🔥📖📊✅🎯💡✨🚀🎉]/u;
const BANNED_CLICHES = [
  "오늘날 급변하는 환경에서",
  "단순한 도구가 아니라 필수",
  "결국 중요한 것은 본질",
  "새로운 패러러다임",
  "새로운 패러다임",
  "게임 체인저",
  "혁신적인",
  "놀랍게도",
  "supercharge",
  "unlock the full potential",
  "paradigm shift",
  "game-changer",
  "ai-powered",
] as const;
const VAGUE_PLACEHOLDER_RE = /\[\s*(?:X|XX|X%|XX%|TBD|\.\.\.|수치|수치\s*입력|데이터\s*입력)\s*\]/i;
const REGULATED_UNSAFE_RE = /(?:처방약\s*임의\s*중단|탈세\s*방법|무조건\s*레버리지\s*올인)/;
const MECHANICAL_PARTICLE_RE = /(?:이\(가\)|을\(를\)|은\(는\)|과\(와\)|로\(으로\)|\(으\)로)/;

const GENERIC_STOP_WORDS = new Set([
  "우리가", "모두가", "중요한", "이유는", "방법은", "성공하는", "더나은",
  "진짜", "핵심", "본질", "결국", "생각", "이야기",
]);

const SUBJECT_TOKEN_RE = /[가-힣A-Za-z0-9.%/+-]{2,}/g;
const CONCRETE_DOMAIN_RE =
  /컷|선굵기|핸드오프|반려율|리드타임|기준선|파라미터|부채|체크리스트|게이트|공정|레이어|브러시|배경|회차|배포|협업|단위경제|스케일/;
const DIGIT_RE = /\d/;
const QUOTE_EXTRACT_RE = /"([^"\n]{6,160})"/g;

export function evaluateSubjectSwapSpecificity(
  headlineKo: string,
  angleKo: string,
): SubjectSwapSpecificityReport {
  const combined = `${headlineKo} ${angleKo}`;
  const tokens = combined.match(SUBJECT_TOKEN_RE);
  if (!tokens || tokens.length === 0) {
    return Object.freeze({ passed: false, concreteTokenCount: 0, concreteTokens: Object.freeze([]) });
  }
  const seen = new Set<string>();
  const concreteTokens: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (seen.has(tok) || GENERIC_STOP_WORDS.has(tok)) continue;
    if (tok.length >= 3 || DIGIT_RE.test(tok) || CONCRETE_DOMAIN_RE.test(tok)) {
      seen.add(tok);
      concreteTokens.push(tok);
    }
  }
  return Object.freeze({
    passed: concreteTokens.length >= 4,
    concreteTokenCount: concreteTokens.length,
    concreteTokens: Object.freeze(concreteTokens.slice(0, 8)),
  });
}

export function verifyVerbatimQuotesAgainstSource(
  draftText: string,
  sourceCorpus: string,
): readonly string[] {
  if (!draftText.includes('"') || !sourceCorpus.trim()) return Object.freeze([]);
  QUOTE_EXTRACT_RE.lastIndex = 0;
  const unverified: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = QUOTE_EXTRACT_RE.exec(draftText)) !== null) {
    const quoted = match[1]?.trim();
    if (quoted && !sourceCorpus.includes(quoted)) {
      unverified.push(quoted);
    }
  }
  return Object.freeze(unverified);
}

const CORP_SENTINEL = "\uE000CORP\uE001";
const PARTNER_SENTINEL = "\uE000PARTNER\uE001";
const PROJECT_SENTINEL = "\uE000PROJECT\uE001";
const KRW_SENTINEL = "\uE000KRW\uE001";
const CONTACT_SENTINEL = "\uE000CONTACT\uE001";

const DEIDENTIFY_FAST_TRIGGER_RE =
  /파트너사|고객사|거래처|주식회사|\(주\)|㈜|\[내부 프로젝트 비식별화\]|\[비공개 매출·비용 구간\]|\[담당자 연락처 비식별화\]|\bProject\s+[A-Z]|₩|원|@|0\d/;
const SENTINEL_RESTORE_RE = /\uE000(?:CORP|PARTNER|PROJECT|KRW|CONTACT)\uE001/g;
const SENTINEL_RESTORE_MAP: Readonly<Record<string, string>> = {
  [CORP_SENTINEL]: "국내 기업 파트너사",
  [PARTNER_SENTINEL]: "국내 중견 파트너사",
  [PROJECT_SENTINEL]: "[내부 프로젝트 비식별화]",
  [KRW_SENTINEL]: "[비공개 매출·비용 구간]",
  [CONTACT_SENTINEL]: "[담당자 연락처 비식별화]",
};

const DEIDENTIFY_CACHE_LIMIT = 256;
const deidentifyCache = new Map<string, string>();

/**
 * 사내 기밀·개인정보 자동 비식별화 필터 (REQ-088).
 * 빠른 트리거 프리체크 + 단일 패스 센티넬 복원 + 256엔트리 LRU 캐시로 O(1) 재사용.
 */
export function deidentifyInternalDraftText(rawText: string): string {
  if (!rawText) return rawText;
  const cached = deidentifyCache.get(rawText);
  if (cached !== undefined) {
    deidentifyCache.delete(rawText);
    deidentifyCache.set(rawText, cached);
    return cached;
  }

  if (!DEIDENTIFY_FAST_TRIGGER_RE.test(rawText)) {
    if (deidentifyCache.size >= DEIDENTIFY_CACHE_LIMIT) {
      const oldest = deidentifyCache.keys().next().value;
      if (oldest !== undefined) deidentifyCache.delete(oldest);
    }
    deidentifyCache.set(rawText, rawText);
    return rawText;
  }

  const masked = rawText
    .replace(/국내 기업 파트너사/g, CORP_SENTINEL)
    .replace(/국내 중견 파트너사/g, PARTNER_SENTINEL)
    .replace(/\[내부 프로젝트 비식별화\]/g, PROJECT_SENTINEL)
    .replace(/\[비공개 매출·비용 구간\]/g, KRW_SENTINEL)
    .replace(/\[담당자 연락처 비식별화\]/g, CONTACT_SENTINEL)
    .replace(/\bProject\s+[A-Z][A-Za-z0-9_-]*/g, PROJECT_SENTINEL)
    .replace(
      /(?:(?:\(주\)|㈜|주식회사)\s*)?[가-힣A-Za-z0-9]{1,20}\s*(?:고객사|파트너사|거래처)/g,
      PARTNER_SENTINEL,
    )
    .replace(/(?:\(주\)|㈜|주식회사)\s*[가-힣A-Za-z0-9]{1,20}/g, CORP_SENTINEL)
    .replace(/[가-힣A-Za-z0-9]{2,20}\s*(?:\(주\)|㈜)/g, CORP_SENTINEL)
    .replace(
      /₩\s*\d[\d,.]*(?:\s*(?:조|억|천만|백만|만))?(?:\s*\d[\d,.]*\s*(?:억|천만|백만|만))?\s*원?/g,
      KRW_SENTINEL,
    )
    .replace(
      /\d[\d,.]*\s*(?:조|억|천만|백만|만)(?:\s*\d[\d,.]*\s*(?:억|천만|백만|만))*\s*(?:\d{1,3}(?:,\d{3})+\s*)?원/g,
      KRW_SENTINEL,
    )
    .replace(/\d{1,3}(?:,\d{3})+\s*원/g, KRW_SENTINEL)
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, CONTACT_SENTINEL)
    .replace(/(?<!\d)01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, CONTACT_SENTINEL)
    .replace(/(?<!\d)0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4}(?!\d)/g, CONTACT_SENTINEL);

  const restored = masked.includes("\uE000")
    ? masked.replace(SENTINEL_RESTORE_RE, (tok) => SENTINEL_RESTORE_MAP[tok] ?? tok)
    : masked;

  if (deidentifyCache.size >= DEIDENTIFY_CACHE_LIMIT) {
    const oldest = deidentifyCache.keys().next().value;
    if (oldest !== undefined) deidentifyCache.delete(oldest);
  }
  deidentifyCache.set(rawText, restored);
  return restored;
}

const HAPSYO_EXPLICIT_RE =
  /(?:합니다|됩니다|입니다|있습니다|없습니다|십니까|입니까|십시오)(?:[.?!]|$|\s)/u;
const HAPSYO_NIDA_RE = /([가-힣])니다(?:[.?!]|$|\s)/gu;
const DRIFT_SKIP_PREFIX_RE =
  /^(\[이메일 제목줄\]|\[프리뷰 텍스트\]|슬라이드\s*1\s*\(표지\)|참고 원문 출처:)/u;
const HAERA_ENDING_RE =
  /(?:한다|된다|이다|있다|없다|않다|보라|두라|줄었다|시작됐다|나온다|잠근다|멈춘다|가른다|갈린다|바뀐다|바꾼다)\.(?:\s|$)/u;
const HAERA_QUESTION_RE = /(?:있는가|무엇인가)\?(?:\s|$)/u;
const HAEYO_ENDING_RE =
  /(?:해요|돼요|이에요|예요|있어요|없어요|않아요|보세요|두세요|줄었어요|시작됐어요|나와요|잠가요|멈춰요|갈라요|바뀌어요|바꿔요|할게요|봐요)\.(?:\s|$)/u;
const HAEYO_QUESTION_RE = /(?:있나요|무엇인가요)\?(?:\s|$)/u;

function hasHapsyoEndingInLine(text: string): boolean {
  if (HAPSYO_EXPLICIT_RE.test(text)) {
    return true;
  }
  HAPSYO_NIDA_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = HAPSYO_NIDA_RE.exec(text)) !== null) {
    const ch = match[1];
    if (!ch) continue;
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 === 17) {
      return true;
    }
  }
  return false;
}

export function detectKoreanRegisterDrift(
  draftText: string,
  expectedRegister: KoreanSpeechRegister,
): boolean {
  const rawLines = draftText
    .replace(/\[실제 경험 슬롯:[^\]]*\]/g, "")
    .replace(/실제 경험 바인딩됨:[^\n]*/g, "")
    .replace(/완료 기준 \(Done\):[^\n)]*/g, "")
    .replace(/"[^"\n]*"/g, "")
    .split("\n");

  const keptLines: string[] = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i]!.trim();
    if (line.length > 0 && !DRIFT_SKIP_PREFIX_RE.test(line)) {
      keptLines.push(line);
    }
  }

  const joined = keptLines.join("\n");
  const hasHaera = HAERA_ENDING_RE.test(joined) || HAERA_QUESTION_RE.test(joined);
  const hasHaeyo = HAEYO_ENDING_RE.test(joined) || HAEYO_QUESTION_RE.test(joined);
  const hasHapsyo = hasHapsyoEndingInLine(joined);

  if (expectedRegister === "haera") return hasHaeyo || hasHapsyo;
  if (expectedRegister === "haeyo") return hasHaera || hasHapsyo;
  return hasHaera || hasHaeyo;
}

export function auditFreshIdeasQualityAndSafety(
  lenses: readonly FreshIdeaLensCardV2[],
  draftText: string,
  expectedUrls: readonly string[] = [],
  options?: {
    readonly sourceCorpus?: string;
    readonly extraBannedPhrases?: readonly string[];
    readonly expectedRegister?: KoreanSpeechRegister;
  },
): QualitySafetyAuditReport {
  const violations: QualitySafetyViolation[] = [];
  let corpus = "";
  for (let i = 0; i < lenses.length; i += 1) {
    const l = lenses[i]!;
    corpus += `${l.indexTag} ${l.labelKo} ${l.headlineKo} ${l.angleKo}\n`;
  }
  corpus += draftText;
  const lowered = corpus.toLocaleLowerCase("ko-KR");

  if (DECORATIVE_EMOJI_FAST_RE.test(corpus)) {
    for (let i = 0; i < DECORATIVE_EMOJIS.length; i += 1) {
      const emoji = DECORATIVE_EMOJIS[i]!;
      if (corpus.includes(emoji)) {
        violations.push({ code: "UNSLOP_EMOJI", detailKo: `장식용 이모지(${emoji})가 포함되어 있어요.` });
      }
    }
  }
  for (let i = 0; i < BANNED_CLICHES.length; i += 1) {
    const phrase = BANNED_CLICHES[i]!;
    if (lowered.includes(phrase)) {
      violations.push({ code: "BANNED_CLICHE", detailKo: `금지된 상투어·과장어(${phrase})가 감지됐어요.` });
    }
  }
  if (options?.extraBannedPhrases && options.extraBannedPhrases.length > 0) {
    for (let i = 0; i < options.extraBannedPhrases.length; i += 1) {
      const phrase = options.extraBannedPhrases[i]!.toLocaleLowerCase("ko-KR");
      if (phrase && lowered.includes(phrase)) {
        violations.push({ code: "BANNED_CLICHE", detailKo: `금지된 상투어·과장어(${phrase})가 감지됐어요.` });
      }
    }
  }
  if (corpus.includes("!")) {
    violations.push({ code: "UNSLOP_EXCLAMATION", detailKo: "느낌표(!) 사용이 감지됐어요." });
  }
  if (MECHANICAL_PARTICLE_RE.test(corpus)) {
    violations.push({
      code: "MECHANICAL_PARTICLE",
      detailKo: "기계적 병기 조사(이(가)·을(를)·은(는)·과(와))가 감지됐어요.",
    });
  }

  let registerConsistent = true;
  if (options?.expectedRegister && detectKoreanRegisterDrift(draftText, options.expectedRegister)) {
    registerConsistent = false;
    violations.push({
      code: "REGISTER_DRIFT",
      detailKo: `잠긴 종결어미(${options.expectedRegister})와 다른 문장 어미 혼용이 감지됐어요.`,
    });
  }

  const vagueMatch = VAGUE_PLACEHOLDER_RE.exec(corpus);
  if (vagueMatch) {
    violations.push({
      code: "VAGUE_PLACEHOLDER",
      detailKo: `구체적 측정 기준 없는 모호한 자리표시자(${vagueMatch[0]})가 감지됐어요.`,
    });
  }
  if (REGULATED_UNSAFE_RE.test(corpus)) {
    violations.push({
      code: "REGULATED_DOMAIN_UNSAFE",
      detailKo: "의료·법률·금융 민감 도메인 안전선을 위반하는 표현이 감지됐어요.",
    });
  }

  for (let i = 0; i < expectedUrls.length; i += 1) {
    const url = expectedUrls[i]!;
    if (!corpus.includes(url) && !lenses.some((l) => l.preservedUrls.includes(url))) {
      violations.push({ code: "DROPPED_URL", detailKo: `원문 출처 URL(${url})이 유실됐어요.` });
    }
  }

  let storyLens: FreshIdeaLensCardV2 | undefined;
  let subjectSwapPassed = true;
  let maxPairwiseOverlap = 0;
  for (let i = 0; i < lenses.length; i += 1) {
    const lens = lenses[i]!;
    if (lens.id === "personal-story-hook" && !storyLens) {
      storyLens = lens;
    }
    if (lens.headlineKo.trim().length < 14) {
      violations.push({
        code: "GENERIC_HEADLINE",
        detailKo: `렌즈 ${lens.indexTag} 헤드라인이 너무 짧거나 추상적이에요.`,
      });
    }
    const swapReport = evaluateSubjectSwapSpecificity(lens.headlineKo, lens.angleKo);
    if (!swapReport.passed) {
      subjectSwapPassed = false;
      violations.push({
        code: "GENERIC_SUBJECT_SWAP",
        detailKo: `렌즈 ${lens.indexTag}가 주어 치환 구체성 테스트 기준(구체 명사·지표 4개 이상)에 미달해요.`,
      });
    }
    for (let j = i + 1; j < lenses.length; j += 1) {
      const overlap = computeHeadlineOverlapRatio(lens.headlineKo, lenses[j]!.headlineKo);
      if (overlap > maxPairwiseOverlap) maxPairwiseOverlap = overlap;
      if (overlap >= 0.45) {
        violations.push({
          code: "LOW_ORTHOGONALITY",
          detailKo: `렌즈 ${lens.indexTag}와 ${lenses[j]!.indexTag}의 주제가 과도하게 겹쳐요(${overlap}).`,
        });
      }
    }
  }

  if (storyLens && !storyLens.experienceSlotPromptKo) {
    violations.push({
      code: "FABRICATED_STORY",
      detailKo: "경험담 렌즈(02)에 [실제 경험 슬롯]이 누락되어 허위 경험담 위험이 있어요.",
    });
  }

  let verbatimQuotesVerified = true;
  if (options?.sourceCorpus) {
    const unverifiedQuotes = verifyVerbatimQuotesAgainstSource(draftText, options.sourceCorpus);
    if (unverifiedQuotes.length > 0) {
      verbatimQuotesVerified = false;
      violations.push({
        code: "UNVERIFIED_QUOTE",
        detailKo: `원문에 없는 직접 인용구("${unverifiedQuotes[0]}")가 감지됐어요.`,
      });
    }
  }

  const score100 = Math.max(0, 100 - violations.length * 15);
  return Object.freeze({
    passed: violations.length === 0,
    score100,
    maxPairwiseOverlap,
    subjectSwapPassed,
    verbatimQuotesVerified,
    registerConsistent,
    violations: Object.freeze(violations),
    deidentifiedPreviewKo: deidentifyInternalDraftText(draftText),
    unconnectedFallbackGuideKo:
      "문서·메일 앱이 미연결 상태인 경우 핵심 결론 1문단 또는 목차만 붙여 넣으면 즉시 5개 각도를 생성해요.",
  });
}

export function fuseTwoLensAngles(
  lensA: FreshIdeaLensCardV2,
  lensB: FreshIdeaLensCardV2,
): HybridAngleFusionResult {
  const combinedLabelKo = `${lensA.indexTag} ${lensA.labelKo} + ${lensB.indexTag} ${lensB.labelKo}`;
  const top40HookFrameKo = `[상단 40% 문제 재정의 · ${lensA.labelKo}] ${lensA.headlineKo}. ${lensA.angleKo}`;
  const bottom60ProofResolutionKo = `[하단 60% 근거·해결 전개 · ${lensB.labelKo}] ${lensB.headlineKo}. ${lensB.angleKo}`;
  return Object.freeze({
    combinedLabelKo,
    top40HookFrameKo,
    bottom60ProofResolutionKo,
    mergedDraftKo: `${top40HookFrameKo}\n\n${bottom60ProofResolutionKo}`,
  });
}

export function buildHybridFusedLensCard(
  lensA: FreshIdeaLensCardV2,
  lensB: FreshIdeaLensCardV2,
): FreshIdeaLensCardV2 {
  const mergedUrls = Object.freeze(
    Array.from(new Set([...lensA.preservedUrls, ...lensB.preservedUrls])),
  );
  const mergedPlaceholders = Array.from(
    new Set([...(lensA.retrievalPlaceholdersKo ?? []), ...(lensB.retrievalPlaceholdersKo ?? [])]),
  );

  return Object.freeze({
    id: lensA.id,
    secondaryLensId: lensB.id,
    secondaryLabelKo: lensB.labelKo,
    secondaryHeadlineKo: lensB.headlineKo,
    secondaryAngleKo: lensB.angleKo,
    indexTag: `${lensA.indexTag}+${lensB.indexTag}`,
    labelKo: `${lensA.labelKo}×${lensB.labelKo} 결합`,
    labelEn: `${lensA.labelEn} × ${lensB.labelEn}`,
    headlineKo: `${lensA.headlineKo} — ${lensB.labelKo} 기준선 결합`,
    angleKo: `${lensA.angleKo} 이어서 ${lensB.angleKo}`,
    effortTagKo: "35분 40/60 하이브리드",
    contrarianMode: lensA.contrarianMode ?? lensB.contrarianMode,
    falsifiableBoundaryKo: lensB.falsifiableBoundaryKo ?? lensA.falsifiableBoundaryKo,
    regulatedSafetyNoteKo: lensA.regulatedSafetyNoteKo ?? lensB.regulatedSafetyNoteKo,
    experienceSlotPromptKo: lensA.experienceSlotPromptKo ?? lensB.experienceSlotPromptKo,
    boundExperienceKo: lensA.boundExperienceKo ?? lensB.boundExperienceKo,
    fourBeatArcKo: Object.freeze([
      `상단 40% 도입 (${lensA.labelKo}): ${lensA.headlineKo}`,
      `마찰·전환 (${lensA.labelKo}): ${lensA.angleKo}`,
      `하단 60% 근거 (${lensB.labelKo}): ${lensB.headlineKo}`,
      `결론·실행 기준 (${lensB.labelKo}): ${lensB.angleKo}`,
    ] as const),
    retrievalPlaceholdersKo: mergedPlaceholders.length > 0 ? Object.freeze(mergedPlaceholders) : undefined,
    playbookStepsKo: lensB.playbookStepsKo ?? lensA.playbookStepsKo,
    preservedUrls: mergedUrls,
  });
}

export const synthesizeHybridLensCard = buildHybridFusedLensCard;

const SERIES_FIVE_ORDER: readonly FreshIdeaLensCardV2["id"][] = [
  "contrarian-take",
  "personal-story-hook",
  "data-evidence-angle",
  "what-they-missed",
  "practical-playbook",
];
const SERIES_FIVE_ORDER_SET = new Set<FreshIdeaLensCardV2["id"]>(SERIES_FIVE_ORDER);
const SERIES_FOUR_ORDER: readonly FreshIdeaLensCardV2["id"][] = [
  "contrarian-take",
  "personal-story-hook",
  "data-evidence-angle",
  "practical-playbook",
];

export function runFreshIdeasModeCWorkflow(params: {
  readonly sourceTitle: string;
  readonly sourceUrl?: string;
  readonly targetPersonaKo: string;
  readonly lenses: readonly FreshIdeaLensCardV2[];
  readonly primaryLensIndex?: number;
  readonly secondaryLensIndex?: number;
  readonly preferredChannel?: TargetChannelId;
  readonly register?: KoreanSpeechRegister;
  readonly bridgeForeignSourceToKorea?: boolean;
  readonly seriesPartCount?: SeriesPartCountOption;
  readonly dateIso?: string;
}): ModeCEcosystemBundle {
  const {
    sourceTitle,
    sourceUrl,
    targetPersonaKo,
    lenses,
    primaryLensIndex = 0,
    secondaryLensIndex = 2,
    preferredChannel = "linkedin-kr",
    register,
    bridgeForeignSourceToKorea = false,
    seriesPartCount = 5,
    dateIso = new Date().toISOString().slice(0, 10),
  } = params;

  const primary = lenses[primaryLensIndex] ?? lenses[0]!;
  const secondary = lenses[secondaryLensIndex] ?? lenses[Math.min(1, lenses.length - 1)]!;
  const effectiveRegister: KoreanSpeechRegister = register ?? "haeyo";

  const draftExpandOptions = {
    registerOverride: register,
    bridgeForeignSourceToKorea,
  };

  const osmuPackage: OsmuThreeAssetPackage = Object.freeze({
    longFormNewsletter: expandLensToChannelDraft(primary, "newsletter", draftExpandOptions),
    linkedInFeedCut: expandLensToChannelDraft(primary, "linkedin-kr", draftExpandOptions),
    shortFormThreadsOrShorts: expandLensToChannelDraft(primary, "shorts-reels-60s", draftExpandOptions),
  });

  const hybridFusion = fuseTwoLensAngles(primary, secondary);

  const lensById = new Map<FreshIdeaLensCardV2["id"], FreshIdeaLensCardV2>();
  const lensIndexById = new Map<FreshIdeaLensCardV2["id"], number>();
  const appendixSeeds: string[] = [];
  for (let i = 0; i < lenses.length; i += 1) {
    const l = lenses[i]!;
    if (!lensById.has(l.id)) {
      lensById.set(l.id, l);
      lensIndexById.set(l.id, i);
    }
    if (l.id !== primary.id && appendixSeeds.length < 4) {
      appendixSeeds.push(`${l.indexTag} · ${l.labelKo}: ${l.headlineKo}`);
    }
  }

  const googleDocExportPayload = Object.freeze({
    titleKo: `[Fresh Ideas v2] ${sourceTitle} — ${primary.indexTag} ${primary.labelKo}`,
    mainDraftKo: osmuPackage.linkedInFeedCut.bodySectionsKo.join("\n\n"),
    appendixRemainingSeedsKo: Object.freeze(appendixSeeds),
  });

  const sourceTitleAndUrl = sourceUrl ? `${sourceTitle} (${sourceUrl})` : sourceTitle;
  const fiveBankLenses =
    lenses.length <= 5
      ? lenses
      : lenses.slice(0, 5).some((l) => l.id === primary.id)
        ? lenses.slice(0, 5)
        : [...lenses.slice(0, 4), primary];
  const ideaBankRows: readonly IdeaBankSpreadsheetRow[] = Object.freeze(
    fiveBankLenses.map((lens): IdeaBankSpreadsheetRow => ({
      dateIso,
      sourceTitleAndUrl,
      lensId: `${lens.indexTag}-${lens.id}`,
      headlineKo: lens.headlineKo,
      targetPersonaAndChannel: `${targetPersonaKo} · ${preferredChannel}`,
      effortTagKo: lens.effortTagKo,
      draftStatus: lens.id === primary.id ? "Drafted" : "Seed",
    })),
  );

  const orderedForSeries: FreshIdeaLensCardV2[] = [];
  for (let i = 0; i < SERIES_FIVE_ORDER.length; i += 1) {
    const found = lensById.get(SERIES_FIVE_ORDER[i]!);
    if (found) orderedForSeries.push(found);
  }
  const combinedSeries = [...orderedForSeries];
  for (let i = 0; i < lenses.length; i += 1) {
    const l = lenses[i]!;
    if (!SERIES_FIVE_ORDER_SET.has(l.id)) combinedSeries.push(l);
  }

  let finalSeriesPool: readonly FreshIdeaLensCardV2[];
  if (seriesPartCount === 3) {
    const pb = lensById.get("practical-playbook");
    const playbookCandidate =
      (pb && pb.id !== primary.id ? pb : undefined) ??
      combinedSeries[combinedSeries.length - 1] ??
      primary;
    const middleCandidate =
      lenses.find((l) => l.id !== primary.id && l.id !== playbookCandidate.id) ??
      secondary;
    const dedupedThree = Array.from(new Set([primary, middleCandidate, playbookCandidate]));
    finalSeriesPool = dedupedThree.length >= 3 ? dedupedThree.slice(0, 3) : combinedSeries.slice(0, 3);
  } else if (seriesPartCount === 4) {
    const pickedFour: FreshIdeaLensCardV2[] = [];
    const pickedFourIds = new Set<FreshIdeaLensCardV2["id"]>();
    for (let i = 0; i < SERIES_FOUR_ORDER.length; i += 1) {
      const found = lensById.get(SERIES_FOUR_ORDER[i]!);
      if (found) {
        pickedFour.push(found);
        pickedFourIds.add(found.id);
      }
    }
    for (let i = 0; i < combinedSeries.length && pickedFour.length < 4; i += 1) {
      const candidate = combinedSeries[i]!;
      if (!pickedFourIds.has(candidate.id)) {
        pickedFour.push(candidate);
        pickedFourIds.add(candidate.id);
      }
    }
    finalSeriesPool = pickedFour.slice(0, 4);
  } else {
    finalSeriesPool = combinedSeries.length >= 3 ? combinedSeries.slice(0, 5) : lenses.slice(0, 5);
  }

  const serializedSeries: readonly SerializedSeriesEpisode[] = Object.freeze(
    finalSeriesPool.map((lens, idx) => {
      const resolvedIndex = lensIndexById.get(lens.id) ?? idx;
      return {
        partNumber: idx + 1,
        lensId: lens.id,
        lensIndex: resolvedIndex,
        episodeTitleKo: `${idx + 1}화 · ${lens.headlineKo}`,
        cliffhangerBridgeKo:
          idx < finalSeriesPool.length - 1
            ? `다음 ${idx + 2}화 예고: ${finalSeriesPool[idx + 1]!.labelKo} 관점에서 실제 해결 기준선을 검증해요.`
            : "최종화 완결: 30분 실행 체크리스트를 팀 주간 회고에 바로 적용해요.",
      };
    }),
  );

  const skillHandoffPackets = buildFreshIdeasSkillHandoffPackets({
    sourceTitle,
    targetPersonaKo,
    lens: primary,
    channelId: preferredChannel,
    register: effectiveRegister,
    preservedUrls: sourceUrl ? [sourceUrl, ...primary.preservedUrls] : primary.preservedUrls,
  });

  return Object.freeze({
    voiceChainingHintKo: `match-my-writing-style 연동: ${preferredChannel} 채널 톤과 문장 호흡을 사용자 과거 작성 문서에 맞춰 보정해요.`,
    stressTestAdvisorPromptKo: `get-more-perspectives 연동: [${primary.headlineKo}] 주장을 Operator·Skeptic·Customer·Finance·Visionary 5인 관점으로 사전 검증합니다.`,
    meetingAgendaBriefKo: `prep-for-meetings 전환: [${sourceTitle}] 핵심 쟁점 1줄 + 팀 의사결정 질문 2건으로 30초 회의 브리프를 구성해요.`,
    energyTaggingSummaryKo: `focus-my-energy 연동: 저에너지 상태에는 [${primary.indexTag} · ${primary.effortTagKo}] 단문 시드부터, 집중 시간대에는 장문 뉴스레터 초안으로 배정해요.`,
    skillHandoffPackets,
    osmuPackage,
    hybridFusion,
    googleDocExportPayload,
    ideaBankRows,
    seriesPartCount,
    serializedSeries,
    recommendedLensId: primary.id,
  });
}
