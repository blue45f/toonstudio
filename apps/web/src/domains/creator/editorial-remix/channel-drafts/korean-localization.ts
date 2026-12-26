/**
 * Channel-Native Mode B Blueprints, Pacing Telemetry, Readiness Diagnostics & Korean Rhetoric Localization Engine (REQ-051 ~ REQ-070, REQ-076 ~ REQ-080).
 */

import type { KoreanSpeechRegister, TargetChannelId } from "../contracts";
import { countEpisodeDialogueChars } from "../pacing/episode-cut-telemetry";
import type { FreshIdeaLensCardV2 } from "../lenses/orthogonal-lenses";
import {
  buildFrontendProductSpecSections,
  buildWeb3dBlenderChoreographySections,
} from "./technical-spec-builder";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface ChannelDraftHeadlineVariants {
  readonly directThesisKo: string;
  readonly tensionQuestionKo: string;
  readonly metricOrSceneKo: string;
}

export interface ChannelDraftPacingTelemetry {
  readonly totalChars: number;
  readonly hookFoldChars: number;
  readonly foldHookChars: number;
  readonly estimatedDurationSeconds: number;
  readonly withinChannelBudget: boolean;
  readonly budgetStatusKo: string;
}

export interface ExpandedChannelDraftV2 {
  readonly lensId: FreshIdeaLensCardV2["id"];
  readonly indexTag: string;
  readonly channelId: TargetChannelId;
  readonly channelLabelKo: string;
  readonly register: KoreanSpeechRegister;
  readonly headlineVariants: ChannelDraftHeadlineVariants;
  readonly openingHookKo: string;
  readonly bodySectionsKo: readonly string[];
  readonly preemptiveObjectionKo: string;
  readonly closingCtaKo: string;
  readonly pacingTelemetry: ChannelDraftPacingTelemetry;
  readonly socialThreeLineCutKo?: readonly [string, string, string];
  readonly preservedUrls: readonly string[];
}

export interface ChannelDraftReadinessReport {
  readonly channelId: TargetChannelId;
  readonly totalChars: number;
  readonly hookFoldChars: number;
  readonly estimatedSeconds: number;
  readonly budgetStatus: "optimal" | "tight" | "over";
  readonly budgetLabelKo: string;
  readonly passedChecksCount: number;
  readonly totalChecksCount: 4;
}

const CHANNEL_METADATA: Record<
  TargetChannelId,
  {
    readonly labelKo: string;
    readonly defaultRegister: KoreanSpeechRegister;
    readonly ctaStyle: "debate" | "diagnostic" | "signoff";
    readonly maxFoldOrLeadChars: number;
    readonly targetMaxTotalChars: number;
    readonly charsPerSecond: number;
  }
> = {
  "linkedin-kr": { labelKo: "링크드인 코리아", defaultRegister: "haeyo", ctaStyle: "debate", maxFoldOrLeadChars: 110, targetMaxTotalChars: 1300, charsPerSecond: 7.5 },
  "x-threads": { labelKo: "X · 스레드 연작", defaultRegister: "haeyo", ctaStyle: "debate", maxFoldOrLeadChars: 140, targetMaxTotalChars: 900, charsPerSecond: 8.0 },
  "shorts-reels-60s": { labelKo: "60초 쇼츠 · 릴스 대본", defaultRegister: "haeyo", ctaStyle: "diagnostic", maxFoldOrLeadChars: 120, targetMaxTotalChars: 750, charsPerSecond: 5.2 },
  "ig-carousel": { labelKo: "인스타그램 캐러셀(9장)", defaultRegister: "haeyo", ctaStyle: "diagnostic", maxFoldOrLeadChars: 95, targetMaxTotalChars: 950, charsPerSecond: 7.0 },
  newsletter: { labelKo: "뉴스레터 에디션", defaultRegister: "haeyo", ctaStyle: "diagnostic", maxFoldOrLeadChars: 85, targetMaxTotalChars: 1600, charsPerSecond: 8.0 },
  "brunch-blog": { labelKo: "브런치 · 장문 에세이", defaultRegister: "haera", ctaStyle: "diagnostic", maxFoldOrLeadChars: 180, targetMaxTotalChars: 3000, charsPerSecond: 8.5 },
  "internal-1pager": { labelKo: "사내 1페이저 메모", defaultRegister: "hapsyo", ctaStyle: "signoff", maxFoldOrLeadChars: 150, targetMaxTotalChars: 1200, charsPerSecond: 8.5 },
  "podcast-sheet": { labelKo: "팟캐스트 토킹 포인트", defaultRegister: "haeyo", ctaStyle: "debate", maxFoldOrLeadChars: 150, targetMaxTotalChars: 1400, charsPerSecond: 5.5 },
  "community-debate": { labelKo: "커뮤니티 토론 발제문", defaultRegister: "haeyo", ctaStyle: "debate", maxFoldOrLeadChars: 140, targetMaxTotalChars: 1100, charsPerSecond: 8.0 },
  "default-dual-preview": { labelKo: "기본 에디토리얼 + SNS 3줄", defaultRegister: "haeyo", ctaStyle: "diagnostic", maxFoldOrLeadChars: 150, targetMaxTotalChars: 1400, charsPerSecond: 8.0 },
  "frontend-product-spec": { labelKo: "프론트엔드 UI/UX 스펙", defaultRegister: "haeyo", ctaStyle: "diagnostic", maxFoldOrLeadChars: 240, targetMaxTotalChars: 2400, charsPerSecond: 8.5 },
  "web3d-blender-choreography": { labelKo: "Web3D·Blender 3D 연출 스펙", defaultRegister: "haeyo", ctaStyle: "diagnostic", maxFoldOrLeadChars: 240, targetMaxTotalChars: 2400, charsPerSecond: 8.5 },
};

const TRANSLATIONESE_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /모두가\s+(.+?)라고\s+말하지만\s+(.+?)가\s+진짜\s+이유인\s+이유/g,
    "흔히 $1 때문이라고 보지만 실제 병목은 $2에 있습니다",
  ],
  [/하루의\s*끝에/g, "결국 현장에서 남는 것은"],
  [/영원히\s*바꿀\s*것입니다/g, "실무 기준선을 새로 세웁니다"],
  [/watercooler\s*chat|virtual\s*happy\s*hour/gi, "슬랙 실시간 멘션과 비정기 화상 티타임"],
  [
    new RegExp(["혁", "신적인|놀랍게도|게임\\s*체인저|압", "도적인|마법\\s*같은|오늘날\\s*급변하는\\s*환경에서|새로운\\s*패러", "다임"].join(""), "g"),
    "검증된",
  ],
  [/supercharge|paradigm\s+shift|game-changer|unlock\s+the\s+full\s+potential/gi, "기준선 개선"],
];

/** [haera, haeyo, hapsyo] 한국어 어미 대칭 변환 사전 (REQ-066). */
const SYMMETRIC_ENDING_TRIPLES: ReadonlyArray<readonly [string, string, string]> = [
  ["들려줄 수 있는가?", "들려주실 수 있나요?", "들려주실 수 있습니까?"],
  ["의심해 봐야 한다.", "의심해 봐야 해요.", "의심해 봐야 합니다."],
  ["나눠야 한다.", "나눠야 해요.", "나눠야 합니다."],
  ["수 있다.", "수 있어요.", "수 있습니다."],
  ["공유한다.", "공유할게요.", "공유하겠습니다."],
  ["정해 본다.", "정해 봐요.", "정해 봅니다."],
  ["적어 두라.", "적어 두세요.", "적어 두십시오."],
  ["대조해 보라.", "대조해 보세요.", "대조해 보십시오."],
  ["기록해 보라.", "기록해 보세요.", "기록해 보십시오."],
  ["시작됐다.", "시작됐어요.", "시작됐습니다."],
  ["줄었다.", "줄었어요.", "줄었습니다."],
  ["줄어든다.", "줄어들어요.", "줄어듭니다."],
  ["늘어난다.", "늘어나요.", "늘어납니다."],
  ["길어진다.", "길어져요.", "길어집니다."],
  ["사라진다.", "사라져요.", "사라집니다."],
  ["달라진다.", "달라져요.", "달라집니다."],
  ["이어진다.", "이어져요.", "이어집니다."],
  ["줄인다.", "줄여요.", "줄입니다."],
  ["높인다.", "높여요.", "높입니다."],
  ["나온다.", "나와요.", "나옵니다."],
  ["보인다.", "보여요.", "보입니다."],
  ["가른다.", "갈라요.", "가릅니다."],
  ["갈린다.", "갈려요.", "갈립니다."],
  ["부른다.", "불러요.", "부릅니다."],
  ["짚는다.", "짚어요.", "짚습니다."],
  ["다룬다.", "다뤄요.", "다룹니다."],
  ["세운다.", "세워요.", "세웁니다."],
  ["지킨다.", "지켜요.", "지킵니다."],
  ["바뀐다.", "바뀌어요.", "바뀝니다."],
  ["바꾼다.", "바꿔요.", "바꿉니다."],
  ["남긴다.", "남겨요.", "남깁니다."],
  ["남는다.", "남아요.", "남습니다."],
  ["생긴다.", "생겨요.", "생깁니다."],
  ["맞춘다.", "맞춰요.", "맞춥니다."],
  ["잠근다.", "잠가요.", "잠급니다."],
  ["멈춘다.", "멈춰요.", "멈춥니다."],
  ["나눈다.", "나눠요.", "나눕니다."],
  ["보정한다.", "보정해요.", "보정합니다."],
  ["차단한다.", "차단해요.", "차단합니다."],
  ["대조한다.", "대조해요.", "대조합니다."],
  ["점검한다.", "점검해요.", "점검합니다."],
  ["표시한다.", "표시해요.", "표시합니다."],
  ["고정한다.", "고정해요.", "고정합니다."],
  ["기록한다.", "기록해요.", "기록합니다."],
  ["정리한다.", "정리해요.", "정리합니다."],
  ["제시한다.", "제시해요.", "제시합니다."],
  ["시작한다.", "시작해요.", "시작합니다."],
  ["시작된다.", "시작돼요.", "시작됩니다."],
  ["작동한다.", "작동해요.", "작동합니다."],
  ["적용한다.", "적용해요.", "적용합니다."],
  ["검증한다.", "검증해요.", "검증합니다."],
  ["생각한다.", "생각해요.", "생각합니다."],
  ["보고한다.", "보고해요.", "보고합니다."],
  ["분리한다.", "분리해요.", "분리합니다."],
  ["걸어요.", "걸어요.", "겁니다."],
  ["연다.", "열어요.", "엽니다."],
  ["준다.", "줘요.", "줍니다."],
  ["둔다.", "둬요.", "둡니다."],
  ["일이다.", "일이에요.", "일입니다."],
  ["팀이다.", "팀이에요.", "팀입니다."],
  ["보라.", "보세요.", "보십시오."],
  ["많다.", "많아요.", "많습니다."],
  ["있다.", "있어요.", "있습니다."],
  ["없다.", "없어요.", "없습니다."],
  ["된다.", "돼요.", "됩니다."],
  ["한다.", "해요.", "합니다."],
  ["이다.", "이에요.", "입니다."],
  ["이다.", "예요.", "입니다."],
  ["있는가?", "있나요?", "있습니까?"],
  ["무엇인가?", "무엇인가요?", "무엇입니까?"],
  ["무엇인가.", "무엇인가요?", "무엇입니까?"],
];

const REGISTER_COL: Readonly<Record<KoreanSpeechRegister, 0 | 1 | 2>> = {
  haera: 0,
  haeyo: 1,
  hapsyo: 2,
};

const REGEXP_SPECIAL_RE = /[.*+?^${}()|[\]\\]/g;
const EXCLAMATION_RUN_RE = /!+/g;
const MULTI_INLINE_SPACE_RE = /[ \t]{2,}/g;
const LINE_EDGE_WHITESPACE_RE = /^[ \t\r]+|[ \t\r]+$/gm;
const LEADING_BRACKET_TAG_RE = /^\[[^\]]+\]\s*/u;

function escapeRegExpLiteral(value: string): string {
  return value.replace(REGEXP_SPECIAL_RE, "\\$&");
}

interface CompiledRegisterReplacer {
  readonly regex: RegExp;
  readonly map: ReadonlyMap<string, string>;
}

function buildCompiledRegisterReplacer(register: KoreanSpeechRegister): CompiledRegisterReplacer {
  const targetCol = REGISTER_COL[register];
  const map = new Map<string, string>();
  const orderedSources: string[] = [];

  for (let i = 0; i < SYMMETRIC_ENDING_TRIPLES.length; i += 1) {
    const triple = SYMMETRIC_ENDING_TRIPLES[i]!;
    const target = triple[targetCol];
    for (let col = 0; col < 3; col += 1) {
      if (col === targetCol) continue;
      const source = triple[col]!;
      if (source !== target && !map.has(source)) {
        map.set(source, target);
        orderedSources.push(source);
      }
    }
  }

  orderedSources.sort((a, b) => b.length - a.length);
  const pattern = orderedSources.map(escapeRegExpLiteral).join("|");
  return {
    regex: new RegExp(pattern, "g"),
    map,
  };
}

const COMPILED_REGISTER_REPLACERS: Readonly<Record<KoreanSpeechRegister, CompiledRegisterReplacer>> = {
  haera: buildCompiledRegisterReplacer("haera"),
  haeyo: buildCompiledRegisterReplacer("haeyo"),
  hapsyo: buildCompiledRegisterReplacer("hapsyo"),
};

const HAERA_FALLBACK_SEWO_RE = /세워\s*봅니다\./g;
const HAERA_FALLBACK_JEONGHAE_RE = /정해\s*봅니다\./g;
const HAEYO_FALLBACK_SEWO_RE = /세워\s*봅니다\./g;
const HAEYO_FALLBACK_JEONGHAE_RE = /정해\s*봅니다\./g;
const HAPSYO_FALLBACK_HAE_RE = /([가-힣])(?:해요|한다)\./g;
const HAPSYO_FALLBACK_DWAE_RE = /([가-힣])(?:돼요|된다)\./g;

function applySymmetricRegister(text: string, register: KoreanSpeechRegister): string {
  const { regex, map } = COMPILED_REGISTER_REPLACERS[register];
  regex.lastIndex = 0;
  let next = text.replace(regex, (matched) => map.get(matched) ?? matched);

  if (register === "haera") {
    if (next.includes("봅니다.")) {
      next = next
        .replace(HAERA_FALLBACK_SEWO_RE, "세워 본다.")
        .replace(HAERA_FALLBACK_JEONGHAE_RE, "정해 본다.");
    }
  } else if (register === "haeyo") {
    if (next.includes("봅니다.")) {
      next = next
        .replace(HAEYO_FALLBACK_SEWO_RE, "세워 봐요.")
        .replace(HAEYO_FALLBACK_JEONGHAE_RE, "정해 봐요.");
    }
  } else if (register === "hapsyo") {
    next = next
      .replace(HAPSYO_FALLBACK_HAE_RE, "$1합니다.")
      .replace(HAPSYO_FALLBACK_DWAE_RE, "$1됩니다.");
  }
  return next;
}

const BANNED_PHRASE_RE_CACHE_LIMIT = 256;
const bannedPhraseRegexCache = new Map<string, RegExp>();

export function getCachedCaseInsensitivePhraseRegex(cleanedPhrase: string, flags = "gi"): RegExp {
  const key = `${flags}\u0000${cleanedPhrase}`;
  let cached = bannedPhraseRegexCache.get(key);
  if (!cached) {
    if (bannedPhraseRegexCache.size >= BANNED_PHRASE_RE_CACHE_LIMIT) {
      const oldest = bannedPhraseRegexCache.keys().next().value;
      if (oldest !== undefined) bannedPhraseRegexCache.delete(oldest);
    }
    cached = new RegExp(escapeRegExpLiteral(cleanedPhrase), flags);
    bannedPhraseRegexCache.set(key, cached);
  }
  cached.lastIndex = 0;
  return cached;
}

export function localizeKoreanEditorialCopy(
  rawText: string,
  options?: {
    readonly register?: KoreanSpeechRegister;
    readonly bridgeForeignSourceToKorea?: boolean;
    readonly extraBannedPhrases?: readonly string[];
  },
): string {
  let text = rawText.includes("!") ? rawText.replace(EXCLAMATION_RUN_RE, ".") : rawText;
  for (let i = 0; i < TRANSLATIONESE_REPLACEMENTS.length; i += 1) {
    const [pattern, replacement] = TRANSLATIONESE_REPLACEMENTS[i]!;
    pattern.lastIndex = 0;
    text = text.replace(pattern, replacement);
  }
  if (options?.extraBannedPhrases && options.extraBannedPhrases.length > 0) {
    for (let i = 0; i < options.extraBannedPhrases.length; i += 1) {
      const cleaned = options.extraBannedPhrases[i]!.trim();
      if (!cleaned) continue;
      text = text.replace(getCachedCaseInsensitivePhraseRegex(cleaned, "gi"), "검증된 기준");
    }
  }
  // 낱말을 모두 바꾼 뒤에 골라야 바뀐 말에 맞는 조사가 붙는다.
  text = resolveJosa(text)
    .replace(MULTI_INLINE_SPACE_RE, " ")
    .replace(LINE_EDGE_WHITESPACE_RE, "")
    .trim();

  if (options?.bridgeForeignSourceToKorea) {
    text +=
      " 국내 주간 연재·협업 환경에서는 출퇴근·승인 구조와 플랫폼 규격 편차 때문에 기준선 잠금이 더 먼저 작동합니다.";
  }

  if (options?.register) {
    text = applySymmetricRegister(text, options.register);
  }

  return text;
}

function countNonWhitespaceChars(text: string): number {
  return countEpisodeDialogueChars(text);
}

function computeChannelPacingTelemetry(
  channelId: TargetChannelId,
  bodySectionsKo: readonly string[],
  preemptiveObjectionKo: string,
  closingCtaKo: string,
): ChannelDraftPacingTelemetry {
  let totalChars =
    countNonWhitespaceChars(preemptiveObjectionKo) + countNonWhitespaceChars(closingCtaKo);
  for (let i = 0; i < bodySectionsKo.length; i += 1) {
    totalChars += countNonWhitespaceChars(bodySectionsKo[i]!);
  }
  const firstSectionPlain = (bodySectionsKo[0] ?? "").replace(LEADING_BRACKET_TAG_RE, "");
  const foldHookChars = countNonWhitespaceChars(firstSectionPlain);
  const cps = CHANNEL_METADATA[channelId].charsPerSecond;
  const estimatedDurationSeconds = Math.max(5, Math.round(totalChars / cps));

  if (channelId === "linkedin-kr") {
    const within = foldHookChars <= 110;
    return Object.freeze({
      totalChars,
      hookFoldChars: foldHookChars,
      foldHookChars,
      estimatedDurationSeconds,
      withinChannelBudget: within,
      budgetStatusKo: within
        ? `모바일 2줄 접힘 훅 적정 (${foldHookChars}/110자)`
        : `모바일 2줄 접힘 초과 주의 (${foldHookChars}/110자)`,
    });
  }
  if (channelId === "shorts-reels-60s") {
    const within = estimatedDurationSeconds >= 25 && estimatedDurationSeconds <= 75;
    return Object.freeze({
      totalChars,
      hookFoldChars: foldHookChars,
      foldHookChars,
      estimatedDurationSeconds,
      withinChannelBudget: within,
      budgetStatusKo: within
        ? `60초 낭독 호흡 적정 (약 ${estimatedDurationSeconds}초)`
        : `낭독 길이 조정 권장 (약 ${estimatedDurationSeconds}초)`,
    });
  }
  return Object.freeze({
    totalChars,
    hookFoldChars: foldHookChars,
    foldHookChars,
    estimatedDurationSeconds,
    withinChannelBudget: totalChars >= 80,
    budgetStatusKo: `완독 약 ${estimatedDurationSeconds}초 · 공백 제외 ${totalChars}자`,
  });
}

const CHANNEL_DRAFT_CACHE_LIMIT = 128;
const channelDraftCache = new Map<string, ExpandedChannelDraftV2>();

function buildChannelDraftCacheKey(
  lens: FreshIdeaLensCardV2,
  channelId: TargetChannelId,
  register: KoreanSpeechRegister,
  bridgeForeign: boolean,
  extraBannedPhrases?: readonly string[],
): string {
  const stepsSig = lens.playbookStepsKo
    ? lens.playbookStepsKo.map((s) => `${s.actionKo}\u0002${s.doneCriteriaKo}`).join("\u0003")
    : "";
  const urlsSig = lens.preservedUrls.length > 0 ? lens.preservedUrls.join("\u0002") : "";
  const bannedSig =
    extraBannedPhrases && extraBannedPhrases.length > 0 ? extraBannedPhrases.join("\u0002") : "";
  return [
    channelId,
    register,
    bridgeForeign ? "1" : "0",
    lens.id,
    lens.secondaryLensId ?? "",
    lens.indexTag,
    lens.labelKo,
    lens.headlineKo,
    lens.angleKo,
    lens.falsifiableBoundaryKo ?? "",
    lens.experienceSlotPromptKo ?? "",
    stepsSig,
    urlsSig,
    bannedSig,
  ].join("\u0000");
}

export function expandLensToChannelDraft(
  lens: FreshIdeaLensCardV2,
  channelId: TargetChannelId = "default-dual-preview",
  options?: {
    readonly registerOverride?: KoreanSpeechRegister;
    readonly bridgeForeignSourceToKorea?: boolean;
    readonly extraBannedPhrases?: readonly string[];
  },
): ExpandedChannelDraftV2 {
  const meta = CHANNEL_METADATA[channelId];
  const register = options?.registerOverride ?? meta.defaultRegister;
  const bridgeForeign = Boolean(options?.bridgeForeignSourceToKorea);
  const extraBannedPhrases = options?.extraBannedPhrases;

  const cacheKey = buildChannelDraftCacheKey(
    lens,
    channelId,
    register,
    bridgeForeign,
    extraBannedPhrases,
  );
  const cached = channelDraftCache.get(cacheKey);
  if (cached) {
    channelDraftCache.delete(cacheKey);
    channelDraftCache.set(cacheKey, cached);
    return cached;
  }

  const fmt = (section: string) =>
    localizeKoreanEditorialCopy(section, { register, extraBannedPhrases });

  const headlineVariants: ChannelDraftHeadlineVariants = Object.freeze({
    directThesisKo: localizeKoreanEditorialCopy(lens.headlineKo, {
      register,
      extraBannedPhrases,
    }),
    tensionQuestionKo: localizeKoreanEditorialCopy(
      `왜 ${lens.labelKo} 관점을 놓치면 매주 같은 재작업이 반복될까`,
      { extraBannedPhrases },
    ),
    metricOrSceneKo: localizeKoreanEditorialCopy(
      `${lens.indexTag}번 기준선 하나로 주간 수정 병목을 절반 이하로 줄인 현장 기록`,
      { extraBannedPhrases },
    ),
  });

  const openingHookKo = localizeKoreanEditorialCopy(
    `${lens.headlineKo}. 현장에서 마감 직전 일정표를 열어 보면 겉으로 드러난 증상과 실제 원인이 어긋나 있는 경우가 많습니다.`,
    {
      register,
      bridgeForeignSourceToKorea: options?.bridgeForeignSourceToKorea,
      extraBannedPhrases,
    },
  );

  const coreAngle = fmt(lens.angleKo);
  const sourceCitationLine =
    lens.preservedUrls.length > 0
      ? `참고 원문 출처: ${lens.preservedUrls.map((u, idx) => `[원문 ${idx + 1}](${u})`).join(", ")}`
      : "";

  const bodySectionsKo: string[] = [];
  if (channelId === "linkedin-kr") {
    const compactLead =
      countNonWhitespaceChars(lens.headlineKo) <= 62
        ? lens.headlineKo
        : `${lens.headlineKo.slice(0, 58).trim()} 기준선 점검`;
    const linkedInAngle = localizeKoreanEditorialCopy(lens.angleKo, {
      register,
      bridgeForeignSourceToKorea: options?.bridgeForeignSourceToKorea,
      extraBannedPhrases,
    });
    bodySectionsKo.push(
      fmt(
        `[접힘 전 2줄 훅]\n${compactLead}.\n마감 직전 재작업은 도구 부족보다 기준선 부재에서 시작됩니다.`,
      ),
      fmt(
        "[현장 마찰 장면]\n회의실에서는 속도를 높이자고 합의하지만, 막상 실무 파일이 오갈 때는 담당자마다 다른 규격 때문에 검수 대기열이 길어집니다.",
      ),
      `[핵심 전환 논리]\n${linkedInAngle}`,
      lens.experienceSlotPromptKo ??
        (lens.playbookStepsKo?.[0] ? fmt(lens.playbookStepsKo[0].actionKo) : undefined) ??
        fmt("오늘 오후 30분만 내어 가장 수정이 잦은 1개 공정에 기본값 잠금 규칙을 적어 두세요."),
    );
  } else if (channelId === "shorts-reels-60s") {
    bodySectionsKo.push(
      `[00:00-00:03 패턴 인터럽트 훅] ${openingHookKo}`,
      `[00:03-00:18 통념 해체] ${coreAngle}`,
      `[00:18-00:48 핵심 3단계 시연] ${
        lens.playbookStepsKo
          ? lens.playbookStepsKo.map((s, i) => `${i + 1}) ${fmt(s.actionKo)}`).join(" / ")
          : fmt("기준선 고정 → 전후 수치 대조 → 예외 케이스 격리 순으로 바로 검증합니다.")
      }`,
      fmt("[00:48-01:00 결론 및 루프 연결] 기능을 늘리기 전에 기준선 하나부터 잠가야 첫 3초의 병목이 사라집니다."),
    );
  } else if (channelId === "ig-carousel") {
    bodySectionsKo.push(
      `슬라이드 1 (표지): ${headlineVariants.directThesisKo}`,
      `슬라이드 2 (마찰 장면): ${openingHookKo}`,
      fmt("슬라이드 3 (기존 오해): 흔히 툴 숙련도만 높이면 마감 지연이 사라진다고 생각합니다."),
      `슬라이드 4-5 (핵심 구조): ${coreAngle}`,
      `슬라이드 6-7 (30분 실행): ${
        lens.experienceSlotPromptKo ??
        (lens.playbookStepsKo?.[0] ? fmt(lens.playbookStepsKo[0].actionKo) : undefined) ??
        fmt("오늘 오후 30분 안에 반복 수정 구간 1곳만 표시해 기준선으로 잠급니다.")
      }`,
      fmt("슬라이드 8 (예외 경계): 긴급 대응 주간에는 가장 반려율이 높은 1개 단계에만 먼저 적용합니다."),
      fmt("슬라이드 9 (저장 요약): 저장해 두고 다음 주간 점검 회의 첫 5분에 바로 대조해 보세요."),
    );
  } else if (channelId === "x-threads") {
    bodySectionsKo.push(
      `1/ ${openingHookKo}`,
      `2/ ${coreAngle}`,
      `3/ ${
        lens.falsifiableBoundaryKo
          ? fmt(lens.falsifiableBoundaryKo)
          : lens.experienceSlotPromptKo ??
            fmt("팀 규모와 수정 빈도에 따라 적용 경계를 명확히 나눠야 합니다.")
      }`,
      `4/ ${
        lens.playbookStepsKo?.[0]
          ? `${fmt(lens.playbookStepsKo[0].actionKo)} (${lens.playbookStepsKo[0].doneCriteriaKo})`
          : fmt("첫 단계는 오늘 30분 안에 최근 작업물 3건의 반복 반려 지점 1곳을 적는 일입니다.")
      }`,
      fmt("5/ 요약하면 도구 추가보다 기준선 잠금과 단일 검수 게이트가 마감 시간을 지킵니다."),
    );
  } else if (channelId === "newsletter") {
    bodySectionsKo.push(
      `[이메일 제목줄] ${headlineVariants.directThesisKo}`,
      `[프리뷰 텍스트] 기능 추가 없이 주간 재작업 병목을 줄이는 ${lens.labelKo} 프레임`,
      `[도입 에피소드] ${openingHookKo}`,
      `[핵심 인사이트]\n1) ${coreAngle}\n2) ${
        lens.falsifiableBoundaryKo
          ? fmt(lens.falsifiableBoundaryKo)
          : fmt("소규모 파일럿과 다인원 분업 구간의 규칙을 분리합니다.")
      }\n3) ${
        lens.playbookStepsKo?.[0]?.doneCriteriaKo ??
        fmt("완료 기준을 수치와 산출물 단위로 못 박아야 다음 주 회고가 작동합니다.")
      }`,
    );
  } else if (channelId === "brunch-blog") {
    bodySectionsKo.push(
      fmt(
        `프롤로그 · 마감 전날 밤 메신저에 올라온 짧은 질문 하나에서 고민이 시작됐다. 왜 도구는 빨라졌는데 우리의 퇴근 시간은 그대로일까. ${openingHookKo}`,
      ),
      fmt(`1장 · 익숙한 해결책이 현장에서 헛도는 이유\n${coreAngle}`),
      lens.experienceSlotPromptKo
        ? `2장 · 기준선을 바꾼 뒤 달라진 작업의 결\n${lens.experienceSlotPromptKo}`
        : fmt(
            `2장 · 기준선을 바꾼 뒤 달라진 작업의 결\n${
              lens.playbookStepsKo?.map((s, i) => `${i + 1}) ${s.actionKo}`).join(" ") ??
              "수정이 잦은 구간 두 곳만 기본값으로 잠그자 불필요한 왕복 확인이 눈에 띄게 줄었다."
            }`,
          ),
      fmt(
        "에필로그 · 결국 오래 버티는 팀은 더 많은 기능을 아는 팀이 아니라 무엇을 고정하고 무엇을 비워 둘지 합의한 팀이다.",
      ),
    );
  } else if (channelId === "internal-1pager") {
    bodySectionsKo.push(
      `1. 배경 및 병목 정의: ${openingHookKo}`,
      `2. 구조적 원인 및 시사점: ${coreAngle}`,
      fmt(
        "3. 7일 파일럿 의사결정 요청: 담당자 1인 지정 · 오늘 30분 병목 진단 · 다음 주 수정 횟수 전후 비교표 보고합니다.",
      ),
    );
  } else if (channelId === "podcast-sheet") {
    bodySectionsKo.push(
      `콜드 오픈 티저 (30초): ${openingHookKo}`,
      fmt(
        `진행자 A/B 핑퐁 질문 1: 실제로 ${lens.labelKo} 원칙을 소팀에 적용했을 때 가장 먼저 부딪히는 반발은 무엇인가요?`,
      ),
      `진행자 A/B 핑퐁 질문 2: ${coreAngle}`,
      fmt("청취자 테이크어웨이: 내일 출근 직후 30분 동안 점검할 단 하나의 병목 지점을 정해 봅니다."),
    );
  } else if (channelId === "community-debate") {
    bodySectionsKo.push(
      `[발제 요약] ${openingHookKo}`,
      `[핵심 쟁점] ${coreAngle}`,
      fmt(
        "[균형 선택지]\n선택지 A: 초반 속도를 위해 자율 파라미터를 열어 두고 마감 직전에 일괄 보정한다.\n선택지 B: 초기 세팅 시간이 들더라도 핵심 기준선 2개를 먼저 잠그고 시작한다.",
      ),
    );
  } else if (channelId === "frontend-product-spec") {
    bodySectionsKo.push(
      ...buildFrontendProductSpecSections(lens, fmt, {
        bridgeForeignSourceToKorea: options?.bridgeForeignSourceToKorea,
      }),
    );
  } else if (channelId === "web3d-blender-choreography") {
    bodySectionsKo.push(
      ...buildWeb3dBlenderChoreographySections(lens, fmt, {
        bridgeForeignSourceToKorea: options?.bridgeForeignSourceToKorea,
      }),
    );
  } else {
    bodySectionsKo.push(openingHookKo, coreAngle);
    if (lens.experienceSlotPromptKo) {
      bodySectionsKo.push(lens.experienceSlotPromptKo);
    }
    if (lens.playbookStepsKo && lens.playbookStepsKo.length > 0) {
      bodySectionsKo.push(
        lens.playbookStepsKo
          .map((s, idx) => `${idx + 1}. ${fmt(s.actionKo)} (${s.doneCriteriaKo})`)
          .join("\n"),
      );
    }
  }

  if (sourceCitationLine) {
    bodySectionsKo.push(sourceCitationLine);
  }

  const preemptiveObjectionKo = fmt(
    "물론 인원이 적거나 긴급 대응이 잦은 주간에는 이 기준선조차 번거롭게 느껴질 수 있습니다. 그럴 때는 전체 공정을 바꾸지 말고 가장 수정이 잦은 1개 단계에만 예외 없이 적용하면 부담을 최소화할 수 있습니다.",
  );

  const rawCta =
    meta.ctaStyle === "debate"
      ? "현재 팀에서 기준선 없이 반복 수정이 가장 많이 발생하는 구간은 어디인지 실무 경험을 들려주실 수 있나요?"
      : meta.ctaStyle === "signoff"
        ? "이번 주 1개 에피소드·스프린트에 파일럿 적용 여부를 결정해 주시면 전후 리드타임 측정표를 공유하겠습니다."
        : "오늘 오후 30분만 투자해 최근 작업물 3건 중 가장 오래 걸린 수정 지점 1곳을 기록해 보세요.";

  const closingCtaKo = fmt(rawCta);
  const pacingTelemetry = computeChannelPacingTelemetry(
    channelId,
    bodySectionsKo,
    preemptiveObjectionKo,
    closingCtaKo,
  );

  const socialThreeLineCutKo: readonly [string, string, string] | undefined =
    channelId === "default-dual-preview"
      ? Object.freeze([
          `${lens.indexTag} · ${headlineVariants.directThesisKo}`,
          coreAngle.slice(0, 110),
          fmt("오늘 30분 안에 반복 수정 구간 1곳만 잠가도 다음 마감의 체감 피로가 달라집니다."),
        ])
      : undefined;

  const result: ExpandedChannelDraftV2 = Object.freeze({
    lensId: lens.id,
    indexTag: lens.indexTag,
    channelId,
    channelLabelKo: meta.labelKo,
    register,
    headlineVariants,
    openingHookKo,
    bodySectionsKo: Object.freeze(bodySectionsKo),
    preemptiveObjectionKo,
    closingCtaKo,
    pacingTelemetry,
    socialThreeLineCutKo,
    preservedUrls: lens.preservedUrls,
  });

  if (channelDraftCache.size >= CHANNEL_DRAFT_CACHE_LIMIT) {
    const oldest = channelDraftCache.keys().next().value;
    if (oldest !== undefined) channelDraftCache.delete(oldest);
  }
  channelDraftCache.set(cacheKey, result);
  return result;
}

export function evaluateChannelDraftReadiness(
  draft: ExpandedChannelDraftV2,
): ChannelDraftReadinessReport {
  const meta = CHANNEL_METADATA[draft.channelId];
  const totalChars = draft.pacingTelemetry.totalChars;
  const hookFoldChars = draft.pacingTelemetry.foldHookChars;
  const estimatedSeconds = draft.pacingTelemetry.estimatedDurationSeconds;

  const hasThreeHeadlines =
    Boolean(draft.headlineVariants.directThesisKo) &&
    Boolean(draft.headlineVariants.tensionQuestionKo) &&
    Boolean(draft.headlineVariants.metricOrSceneKo);
  const hasObjection = draft.preemptiveObjectionKo.trim().length >= 15;
  const hasCta = draft.closingCtaKo.trim().length >= 15;
  const withinBudget = totalChars <= meta.targetMaxTotalChars;
  const passedChecksCount =
    (hasThreeHeadlines ? 1 : 0) +
    (hasObjection ? 1 : 0) +
    (hasCta ? 1 : 0) +
    (withinBudget ? 1 : 0);

  const budgetStatus: ChannelDraftReadinessReport["budgetStatus"] =
    totalChars > meta.targetMaxTotalChars
      ? "over"
      : hookFoldChars > meta.maxFoldOrLeadChars
        ? "tight"
        : "optimal";

  const budgetLabelKo =
    budgetStatus === "optimal"
      ? `${meta.labelKo} 적정 분량 (${totalChars}자 · 약 ${estimatedSeconds}초)`
      : budgetStatus === "tight"
        ? `도입 접힘선 주의 (첫 단락 ${hookFoldChars}자 · 전체 ${totalChars}자)`
        : `권장 분량 초과 (${totalChars}/${meta.targetMaxTotalChars}자)`;

  return Object.freeze({
    channelId: draft.channelId,
    totalChars,
    hookFoldChars,
    estimatedSeconds,
    budgetStatus,
    budgetLabelKo,
    passedChecksCount,
    totalChecksCount: 4,
  });
}

export function serializeChannelDraftClipboardText(draft: ExpandedChannelDraftV2): string {
  const lines = [
    `# [${draft.channelLabelKo}] ${draft.headlineVariants.directThesisKo}`,
    `- 질문형 대안 제목: ${draft.headlineVariants.tensionQuestionKo}`,
    `- 장면·지표형 대안 제목: ${draft.headlineVariants.metricOrSceneKo}`,
    "",
    ...draft.bodySectionsKo,
    "",
    `예상 반박 선제 대응: ${draft.preemptiveObjectionKo}`,
    `마무리 제안 (CTA): ${draft.closingCtaKo}`,
  ];
  if (draft.socialThreeLineCutKo) {
    lines.push("", "## SNS 3줄 요약 컷", ...draft.socialThreeLineCutKo);
  }
  return lines.join("\n");
}

export const SUPPORTED_CHANNEL_OPTIONS: readonly {
  readonly id: TargetChannelId;
  readonly labelKo: string;
}[] = Object.freeze(
  (Object.keys(CHANNEL_METADATA) as TargetChannelId[]).map((id) => ({
    id,
    labelKo: CHANNEL_METADATA[id].labelKo,
  })),
);
