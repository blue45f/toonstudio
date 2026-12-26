import { getFreeAiRuntimeBudgetSnapshot, MANAGED_FREE_MAX_OUTPUT_TOKENS, recordFreeAiRuntimeResponse, reserveGeminiNativeFreeAiRequest } from "@/shared/ai/free-ai-runtime-budget";
import { generativeAiOffMessage, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { userAiConnectionApiKeys, type UserAiConfiguration, type UserAiConnection, type UserAiCostPolicy } from "@/shared/ai/user-ai-types";

export const GEMINI_CACHE_BATCH_ANCHOR = "gemini-cache-batch";
export const GEMINI_CONTEXT_CACHE_MIN_TOKENS = 2_048;
export const GEMINI_BATCH_MAX_EPISODES = 50;
export const GEMINI_BATCH_DISCOUNT_MULTIPLIER = 0.5;
export const GEMINI_CACHE_READ_MULTIPLIER = 0.25;
export const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";

export type GeminiBatchWorkflowMode = "continuity-qa" | "multilingual-localization";
export type GeminiCacheTtlMinutes = 15 | 60 | 180;
export type GeminiBatchModelId = "gemini-2.5-flash" | "gemini-2.5-pro" | "gemini-2.5-flash-lite";
export type GeminiLocalizationLanguage = "en" | "ja" | "zh-TW" | "es" | "id" | "th";

export interface GeminiLanguageSpec { readonly code: GeminiLocalizationLanguage; readonly keySlug: string; readonly labelKo: string; readonly nativeName: string; readonly nuanceRuleEn: string; }

export const GEMINI_LOCALIZATION_LANGUAGES: readonly GeminiLanguageSpec[] = Object.freeze([
  Object.freeze({ code: "en", keySlug: "en", labelKo: "영어 (EN)", nativeName: "English", nuanceRuleEn: "Adapt Korean honorific shifts into natural register, contractions, and forms of address." }),
  Object.freeze({ code: "ja", keySlug: "ja", labelKo: "일본어 (JA)", nativeName: "日本語", nuanceRuleEn: "Preserve speaker speech levels (タメ口 / 丁寧語 / 敬語) and first-person pronouns consistently." }),
  Object.freeze({ code: "zh-TW", keySlug: "zh-tw", labelKo: "번체중문 (ZH-TW)", nativeName: "繁體中文", nuanceRuleEn: "Use Taiwan webtoon phrasing and Traditional characters; keep glossary names locked." }),
  Object.freeze({ code: "es", keySlug: "es", labelKo: "스페인어 (ES)", nativeName: "Español", nuanceRuleEn: "Map informal/formal Korean endings cleanly to tú vs. usted without losing bubble brevity." }),
  Object.freeze({ code: "id", keySlug: "id", labelKo: "인도네시아어 (ID)", nativeName: "Bahasa Indonesia", nuanceRuleEn: "Match casual webtoon register (aku/kamu vs. saya/Anda) to character relationships." }),
  Object.freeze({ code: "th", keySlug: "th", labelKo: "태국어 (TH)", nativeName: "ภาษาไทย", nuanceRuleEn: "Reflect age and hierarchy through polite particles (ครับ/ค่ะ) and kin terms accurately." }),
]);

export const GEMINI_BATCH_MODELS: readonly { readonly id: GeminiBatchModelId; readonly labelKo: string; readonly noteKo: string }[] = Object.freeze([
  Object.freeze({ id: "gemini-2.5-flash", labelKo: "gemini-2.5-flash", noteKo: "균형형 검수·번역 권장" }),
  Object.freeze({ id: "gemini-2.5-pro", labelKo: "gemini-2.5-pro", noteKo: "장편 복선·고난도 문맥 검수" }),
  Object.freeze({ id: "gemini-2.5-flash-lite", labelKo: "gemini-2.5-flash-lite", noteKo: "초경량 대량 회차 처리" }),
]);

export const GEMINI_CACHE_TTL_OPTIONS: readonly GeminiCacheTtlMinutes[] = Object.freeze([15, 60, 180]);

export interface GeminiEpisodeDraft { readonly episodeNumber: number; readonly title: string; readonly script: string; }

export interface GeminiBatchPlanInput {
  readonly mode: GeminiBatchWorkflowMode;
  readonly model: GeminiBatchModelId;
  readonly storyBible: string;
  readonly episodes: readonly GeminiEpisodeDraft[];
  readonly targetLanguages: readonly GeminiLocalizationLanguage[];
  readonly ttlMinutes: GeminiCacheTtlMinutes;
  readonly projectedEpisodeCount?: number;
  readonly cachedContentRef?: string | null;
}

export interface GeminiCostLaneEstimate { readonly id: "standard" | "batch-only" | "context-cache" | "combined"; readonly labelKo: string; readonly relativeInputMultiplier: number; readonly estimatedSavingsPercent: number; readonly eligible: boolean; readonly noteKo: string; }

export interface GeminiCacheBatchEstimate {
  readonly mode: GeminiBatchWorkflowMode;
  readonly model: GeminiBatchModelId;
  readonly parsedEpisodeCount: number;
  readonly effectiveEpisodeCount: number;
  readonly languageCount: number;
  readonly requestCount: number;
  readonly sharedPrefixTokens: number;
  readonly averageEpisodeInputTokens: number;
  readonly totalEpisodeInputTokens: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly cacheEligible: boolean;
  readonly minCacheTokens: number;
  readonly ttlMinutes: GeminiCacheTtlMinutes;
  readonly ttlSeconds: number;
  readonly storageTokenHours: number;
  readonly lanes: Readonly<{ standard: GeminiCostLaneEstimate; batchOnly: GeminiCostLaneEstimate; contextCache: GeminiCostLaneEstimate; combined: GeminiCostLaneEstimate }>;
}

export interface GeminiCachedContentPayload { readonly model: string; readonly displayName: string; readonly ttl: string; readonly systemInstruction: { readonly role: "system"; readonly parts: readonly { readonly text: string }[] }; readonly contents: readonly { readonly role: "user"; readonly parts: readonly { readonly text: string }[] }[]; }

export interface GeminiBatchJsonlEntry {
  readonly key: string;
  readonly request: {
    readonly cachedContent?: string;
    readonly systemInstruction?: { readonly role: "system"; readonly parts: readonly { readonly text: string }[] };
    readonly contents: readonly { readonly role: "user"; readonly parts: readonly { readonly text: string }[] }[];
    readonly generationConfig: { readonly temperature: number; readonly maxOutputTokens: number; readonly responseMimeType: "application/json" };
  };
}

export interface GeminiSingleDryRunPayload {
  readonly endpoint: string;
  readonly method: "POST";
  readonly model: GeminiBatchModelId;
  readonly episodeKey: string;
  readonly estimatedInputTokens: number;
  readonly maxOutputTokens: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: GeminiBatchJsonlEntry["request"];
}

export interface GeminiKeyAccessResolution { readonly allowed: boolean; readonly reason: "ready-free-tier" | "ready-user-funded" | "no-key" | "budget-blocked" | "paid-consent-required" | "unverified-policy"; readonly connectionId: string | null; readonly costPolicy: UserAiCostPolicy | null; readonly remainingRequests: number | null; readonly noticeKo: string; }

export interface GeminiSingleCheckResult {
  readonly ok: boolean;
  readonly executionMode: "dry-run" | "live";
  readonly status: "dry-run" | "completed" | "turned-off" | "no-key" | "budget-blocked" | "paid-consent-required" | "unverified-policy" | "quota-blocked" | "http-error" | "network-error";
  readonly model: GeminiBatchModelId;
  readonly episodeKey: string;
  readonly dryRunPayload: GeminiSingleDryRunPayload;
  readonly outputText: string | null;
  readonly noticeKo: string;
  readonly usageMetadata: { readonly promptTokenCount?: number; readonly candidatesTokenCount?: number; readonly totalTokenCount?: number } | null;
}

const API_KEY_PATTERN = /AIza[0-9A-Za-z_-]{10,}/gu;
const HANGUL_OR_CJK_RE = /[\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\u3400-\u9FFF\uAC00-\uD7AF]/u;
const ASCII_WORD_RE = /[A-Za-z0-9]/u;
const clampEpisodeCount = (v: number): number => (Number.isFinite(v) ? Math.min(GEMINI_BATCH_MAX_EPISODES, Math.max(1, Math.trunc(v))) : 1);
const formatEpisodeSlug = (n: number): string => `ep-${String(Math.max(1, Math.trunc(n))).padStart(2, "0")}`;
const roundRatio = (v: number): number => Math.round(v * 1000) / 1000;

/** 오류·응답 문자열에서 Gemini API 키(`AIza...`)와 전달된 비밀 문자열을 가린다. */
export function redactGeminiSecrets(text: string, extraSecrets: readonly string[] = []): string {
  let sanitized = text.replace(API_KEY_PATTERN, "[API 키 숨김]");
  for (const secret of extraSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 6) sanitized = sanitized.replaceAll(trimmed, "[API 키 숨김]");
  }
  return sanitized;
}

/** 한국어·영문·숫자·구두점 혼합 텍스트의 보수적 Gemini 토큰 추정기(결정론적). */
export function estimateConservativeGeminiTokens(text: string): number {
  const normalized = text.trim();
  if (!normalized) return 0;
  let cjk = 0, ascii = 0, sym = 0, ws = 0, inWs = false;
  for (const ch of normalized) {
    if (/\s/u.test(ch)) { if (!inWs) { ws += 1; inWs = true; } continue; }
    inWs = false;
    if (HANGUL_OR_CJK_RE.test(ch)) cjk += 1;
    else if (ASCII_WORD_RE.test(ch)) ascii += 1;
    else sym += 1;
  }
  return Math.max(1, Math.ceil(cjk * 1.05 + ascii * 0.32 + sym * 0.55 + ws * 0.12));
}

/** `=== 1화` 또는 `# 1화` 구분선으로 여러 회차 원고를 최대 50화까지 파싱한다. */
export function parseEpisodeScriptsInput(rawText: string): readonly GeminiEpisodeDraft[] {
  const trimmed = rawText.trim();
  if (!trimmed) return Object.freeze([]);
  const matches = [...trimmed.matchAll(/^(?:={2,}|#{1,3}|-{3,})[^\S\r\n]*(?:(\d+)[^\S\r\n]*화(?![\p{L}\p{N}_])[^\r\n]*|.+)$/gmu)];
  if (matches.length === 0) return Object.freeze([{ episodeNumber: 1, title: "1화 원고", script: trimmed }]);
  const drafts: GeminiEpisodeDraft[] = [];
  for (let i = 0; i < matches.length && drafts.length < GEMINI_BATCH_MAX_EPISODES; i += 1) {
    const match = matches[i];
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1]?.index ?? trimmed.length) : trimmed.length;
    const body = trimmed.slice(start, end).trim();
    if (!body) continue;
    const parsedNum = match[1] ? Number(match[1]) : drafts.length + 1;
    const cleanHeader = match[0].replace(/^[=#\s-]+|[=#\s-]+$/gu, "").trim();
    drafts.push(Object.freeze({ episodeNumber: Number.isFinite(parsedNum) && parsedNum >= 1 ? parsedNum : drafts.length + 1, title: cleanHeader || `${drafts.length + 1}화`, script: body }));
  }
  return Object.freeze(drafts.length > 0 ? drafts : [{ episodeNumber: 1, title: "1화 원고", script: trimmed }]);
}

function systemInstructionForMode(mode: GeminiBatchWorkflowMode): string {
  return mode === "continuity-qa"
    ? '당신은 한국 장편 웹툰의 세계관·캐릭터 말투 연속성 검수 편집자입니다.\n제공된 Story Bible, 캐릭터 말투 규칙(반말/존댓말/호칭/금지어), 타임라인·소품 규정을 기준으로 회차 원고를 검토하세요.\nJSON({"episode":number,"issues":[{"severity":"high"|"medium"|"low","category":"lore"|"speech"|"timeline"|"glossary","line":string,"reasonKo":string,"suggestionKo":string}],"summaryKo":string}) 형식으로만 답하세요.'
    : 'You are a Korean webtoon localization director.\nTranslate dialogue using the shared Story Bible, character honorific rules, and locked glossary terms.\nRespond strictly as JSON({"episode":number,"targetLanguage":string,"lines":[{"speaker":string,"sourceKo":string,"translated":string,"honorificNote":string}],"glossaryChecked":boolean}).';
}

function normalizedLanguages(mode: GeminiBatchWorkflowMode, langs: readonly GeminiLocalizationLanguage[]): readonly GeminiLanguageSpec[] {
  if (mode === "continuity-qa") return Object.freeze([]);
  const picked = GEMINI_LOCALIZATION_LANGUAGES.filter((spec) => langs.includes(spec.code));
  return Object.freeze(picked.length > 0 ? picked : [GEMINI_LOCALIZATION_LANGUAGES[0]]);
}

function buildEpisodeTaskPrompt(mode: GeminiBatchWorkflowMode, episode: GeminiEpisodeDraft, language?: GeminiLanguageSpec): string {
  return mode === "continuity-qa" || !language
    ? `[검수 대상] ${episode.episodeNumber}화 — ${episode.title}\n아래 회차 대사와 지문에서 세계관 충돌, 캐릭터 말투 이탈(존댓말/반말 혼용·호칭 오류), 소품·시간선 모순을 찾아 JSON으로 정리하세요.\n\n${episode.script}`
    : `[Localization Target] Episode ${episode.episodeNumber} (${episode.title}) -> ${language.code} (${language.nativeName})\nHonorific & style rule: ${language.nuanceRuleEn}\nPreserve all locked Story Bible glossary terms and character speech hierarchy. Output strict JSON.\n\n${episode.script}`;
}

/** 공유 접두사 + 회차 입력 토큰으로 Standard / Batch / Context Cache / 결합 비용 배수를 계산한다. */
export function estimateGeminiCacheBatchPlan(input: GeminiBatchPlanInput): GeminiCacheBatchEstimate {
  const episodes = input.episodes.slice(0, GEMINI_BATCH_MAX_EPISODES);
  const parsedEpisodeCount = episodes.length;
  const effectiveEpisodeCount = clampEpisodeCount(input.projectedEpisodeCount ?? Math.max(1, parsedEpisodeCount));
  const langs = normalizedLanguages(input.mode, input.targetLanguages);
  const languageCount = input.mode === "continuity-qa" ? 1 : langs.length;
  const requestCount = effectiveEpisodeCount * languageCount;
  const sharedPrefixTokens = estimateConservativeGeminiTokens(systemInstructionForMode(input.mode)) + estimateConservativeGeminiTokens(input.storyBible);
  const parsedTokens = episodes.map((ep) => estimateConservativeGeminiTokens(buildEpisodeTaskPrompt(input.mode, ep, langs[0])));
  const averageEpisodeInputTokens = parsedTokens.length > 0 ? Math.ceil(parsedTokens.reduce((s, c) => s + c, 0) / parsedTokens.length) : 180;
  const totalEpisodeInputTokens = averageEpisodeInputTokens * requestCount;
  const totalSharedPrefixTokens = sharedPrefixTokens * requestCount;
  const totalInputTokens = Math.max(1, totalSharedPrefixTokens + totalEpisodeInputTokens);
  const perRequestOutputTokens = Math.min(2_048, Math.max(220, Math.ceil(averageEpisodeInputTokens * (input.mode === "continuity-qa" ? 0.55 : 1.15))));
  const totalOutputTokens = perRequestOutputTokens * requestCount;
  const cacheEligible = sharedPrefixTokens >= GEMINI_CONTEXT_CACHE_MIN_TOKENS;
  const cachedEquivalent = cacheEligible ? totalSharedPrefixTokens * GEMINI_CACHE_READ_MULTIPLIER + totalEpisodeInputTokens : totalInputTokens;
  const cacheMultiplier = roundRatio(cachedEquivalent / totalInputTokens);
  const combinedMultiplier = roundRatio((cachedEquivalent * GEMINI_BATCH_DISCOUNT_MULTIPLIER) / totalInputTokens);

  return Object.freeze({
    mode: input.mode, model: input.model, parsedEpisodeCount, effectiveEpisodeCount, languageCount, requestCount,
    sharedPrefixTokens, averageEpisodeInputTokens, totalEpisodeInputTokens, totalInputTokens, totalOutputTokens,
    cacheEligible, minCacheTokens: GEMINI_CONTEXT_CACHE_MIN_TOKENS, ttlMinutes: input.ttlMinutes,
    ttlSeconds: input.ttlMinutes * 60, storageTokenHours: Math.round(sharedPrefixTokens * (input.ttlMinutes / 60) * 10) / 10,
    lanes: Object.freeze({
      standard: Object.freeze({ id: "standard", labelKo: "표준 단건 요청", relativeInputMultiplier: 1, estimatedSavingsPercent: 0, eligible: true, noteKo: "매 요청마다 설정집과 회차 원고를 1.00x 정가로 전송해요." }),
      batchOnly: Object.freeze({ id: "batch-only", labelKo: "Batch API 단독 (50% 할인)", relativeInputMultiplier: GEMINI_BATCH_DISCOUNT_MULTIPLIER, estimatedSavingsPercent: 50, eligible: true, noteKo: "비동기 Batch 큐 제출 시 표준 대비 50% 요율(0.50x)이 적용돼요." }),
      contextCache: Object.freeze({
        id: "context-cache", labelKo: "Context Cache 단독 (캐시 읽기 75% 할인)", relativeInputMultiplier: cacheMultiplier,
        estimatedSavingsPercent: Math.max(0, Math.round((1 - cacheMultiplier) * 100)), eligible: cacheEligible,
        noteKo: cacheEligible
          ? `공유 접두사 ${sharedPrefixTokens.toLocaleString("ko-KR")}토큰이 2,048 기준을 충족해 반복 읽기를 0.25x로 낮춰요(TTL ${input.ttlMinutes}분 보관료 별도).`
          : `공유 접두사가 ${sharedPrefixTokens.toLocaleString("ko-KR")}토큰으로 최소 기준(2,048토큰) 미만이에요. 설정집·말투 규칙을 보강하면 캐시가 열려요.`,
      }),
      combined: Object.freeze({
        id: "combined", labelKo: "Context Cache + Batch 결합", relativeInputMultiplier: combinedMultiplier,
        estimatedSavingsPercent: Math.max(0, Math.round((1 - combinedMultiplier) * 100)), eligible: true,
        noteKo: cacheEligible ? "캐시 접두사 75% 절감과 Batch 50% 할인을 함께 적용한 입력 환산 배수예요." : "접두사가 2,048토큰 미만이라 Batch 단독 50% 절감(0.50x)만 반영했어요.",
      }),
    }),
  });
}

/** AI Studio / Gemini API `cachedContents` 생성용 JSON 페이로드를 구성한다. */
export function buildGeminiCachedContentPayload(input: Pick<GeminiBatchPlanInput, "mode" | "model" | "storyBible" | "ttlMinutes">): GeminiCachedContentPayload {
  const modeSlug = input.mode === "continuity-qa" ? "continuity-qa" : "localization";
  return Object.freeze({
    model: `models/${input.model}`, displayName: `toonstudio-story-bible-${modeSlug}`, ttl: `${input.ttlMinutes * 60}s`,
    systemInstruction: { role: "system" as const, parts: [{ text: systemInstructionForMode(input.mode) }] },
    contents: [{ role: "user" as const, parts: [{ text: input.storyBible.trim() || "(Story Bible을 입력하세요)" }] }],
  });
}

function buildRequestObject(input: GeminiBatchPlanInput, episode: GeminiEpisodeDraft, language?: GeminiLanguageSpec): GeminiBatchJsonlEntry["request"] {
  const promptText = buildEpisodeTaskPrompt(input.mode, episode, language);
  const generationConfig = { temperature: 0.2, maxOutputTokens: input.mode === "continuity-qa" ? 1_024 : 1_536, responseMimeType: "application/json" as const };
  const cachedRef = input.cachedContentRef?.trim() || null;
  if (cachedRef) return { cachedContent: cachedRef, contents: [{ role: "user", parts: [{ text: promptText }] }], generationConfig };
  return {
    systemInstruction: { role: "system", parts: [{ text: `${systemInstructionForMode(input.mode)}\n\n[SHARED STORY BIBLE]\n${input.storyBible.trim()}` }] },
    contents: [{ role: "user", parts: [{ text: promptText }] }], generationConfig,
  };
}

/** AI Studio / Vertex / Gemini Batch API 업로드용 `.jsonl` 행 배열과 문자열을 생성한다. */
export function buildGeminiBatchJsonl(input: GeminiBatchPlanInput): { readonly entries: readonly GeminiBatchJsonlEntry[]; readonly jsonl: string } {
  const episodes = input.episodes.slice(0, GEMINI_BATCH_MAX_EPISODES);
  const langs = normalizedLanguages(input.mode, input.targetLanguages);
  const entries: GeminiBatchJsonlEntry[] = [];
  for (const episode of episodes) {
    const epSlug = formatEpisodeSlug(episode.episodeNumber);
    if (input.mode === "continuity-qa") entries.push({ key: `${epSlug}-qa`, request: buildRequestObject(input, episode) });
    else for (const lang of langs) entries.push({ key: `${epSlug}-${lang.keySlug}`, request: buildRequestObject(input, episode, lang) });
  }
  return Object.freeze({ entries: Object.freeze(entries), jsonl: entries.map((e) => JSON.stringify(e)).join("\n") });
}

/** 네트워크 호출 0건으로 단일 회차 `generateContent` 드라이런 요청 JSON을 생성한다. */
export function buildSingleEpisodeDryRunPayload(input: GeminiBatchPlanInput, episodeIndex = 0): GeminiSingleDryRunPayload {
  const episodes = input.episodes.slice(0, GEMINI_BATCH_MAX_EPISODES);
  const target = episodes[Math.min(Math.max(0, episodeIndex), Math.max(0, episodes.length - 1))] ?? { episodeNumber: 1, title: "1화 샘플", script: "대사를 입력해 주세요." };
  const language = input.mode === "continuity-qa" ? undefined : normalizedLanguages(input.mode, input.targetLanguages)[0];
  const episodeKey = language ? `${formatEpisodeSlug(target.episodeNumber)}-${language.keySlug}` : `${formatEpisodeSlug(target.episodeNumber)}-qa`;
  const body = buildRequestObject(input, target, language);
  return Object.freeze({
    endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${input.model}:generateContent`, method: "POST", model: input.model, episodeKey,
    estimatedInputTokens: estimateConservativeGeminiTokens(JSON.stringify(body)), maxOutputTokens: body.generationConfig.maxOutputTokens,
    headers: Object.freeze({ "Content-Type": "application/json", "x-goog-api-key": "<GEMINI_API_KEY>" }), body,
  });
}

function isGeminiApiHost(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    return parsed.protocol === "https:" && parsed.hostname.toLowerCase() === "generativelanguage.googleapis.com";
  } catch { return false; }
}

function findGeminiConnections(configuration: UserAiConfiguration): { readonly free: UserAiConnection | null; readonly paid: UserAiConnection | null; readonly unverified: UserAiConnection | null } {
  const assignedId = configuration.assignments.text ?? configuration.assignments.inference;
  const candidates = configuration.connections
    .filter((c) => c.enabled !== false && isGeminiApiHost(c.baseUrl))
    .sort((a, b) => (a.id === assignedId ? -1 : b.id === assignedId ? 1 : (a.priority ?? 100) - (b.priority ?? 100)));
  let free: UserAiConnection | null = null, paid: UserAiConnection | null = null, unverified: UserAiConnection | null = null;
  for (const conn of candidates) {
    const activeKey = userAiConnectionApiKeys(conn)[0]?.apiKey?.trim() || conn.apiKey.trim();
    if (!activeKey) continue;
    const resolved: UserAiConnection = { ...conn, apiKey: activeKey };
    if (conn.costPolicy === "provider-free-tier" && !free) free = resolved;
    else if (conn.costPolicy === "user-funded-byok" && !paid) paid = resolved;
    else if (!unverified) unverified = resolved;
  }
  return { free, paid, unverified };
}

/** 현재 AI 설정에서 단일 회차 Gemini 실시간 시험 실행 권한과 무료 한도 상태를 Fail-Closed 판정한다. */
export function resolveGeminiSingleCheckAccess(
  configuration: UserAiConfiguration = getUserAiSnapshot().configuration,
  options: { readonly allowUserFundedByok?: boolean; readonly now?: number; readonly model?: GeminiBatchModelId } = {},
): GeminiKeyAccessResolution {
  const { free, paid, unverified } = findGeminiConnections(configuration);
  if (free) {
    const budget = getFreeAiRuntimeBudgetSnapshot({ ...free, textModel: options.model ?? GEMINI_DEFAULT_MODEL }, options.now ?? Date.now());
    if (budget.blockedReason || (budget.remainingRequests !== null && budget.remainingRequests <= 0) || (budget.remainingReservedTokens !== null && budget.remainingReservedTokens <= 0)) {
      return Object.freeze({ allowed: false, reason: "budget-blocked", connectionId: free.id, costPolicy: "provider-free-tier", remainingRequests: 0, noticeKo: "Gemini 무료 일일 안전 한도에 도달해 유료 전환 없이 차단했어요. 드라이런 JSON으로 계속 작업하세요." });
    }
    return Object.freeze({ allowed: true, reason: "ready-free-tier", connectionId: free.id, costPolicy: "provider-free-tier", remainingRequests: budget.remainingRequests, noticeKo: `Gemini 무료 티어 키 연결됨 · 남은 일일 안전 요청 ${budget.remainingRequests ?? "-"}건` });
  }
  if (paid) {
    return options.allowUserFundedByok === true
      ? Object.freeze({ allowed: true, reason: "ready-user-funded", connectionId: paid.id, costPolicy: "user-funded-byok", remainingRequests: null, noticeKo: "사용자 동의가 확인된 개인 유료 Gemini 키로 단일 회차 시험 요청을 허용해요." })
      : Object.freeze({ allowed: false, reason: "paid-consent-required", connectionId: paid.id, costPolicy: "user-funded-byok", remainingRequests: null, noticeKo: "유료 청구 Gemini 키는 기본 차단돼요. 직접 동의하기 전에는 드라이런만 실행해요." });
  }
  if (unverified) {
    return Object.freeze({ allowed: false, reason: "unverified-policy", connectionId: unverified.id, costPolicy: unverified.costPolicy, remainingRequests: null, noticeKo: "비용 정책이 확인되지 않은 Gemini 연결이에요. /settings/ai에서 무료 티어 여부를 확인하세요." });
  }
  return Object.freeze({ allowed: false, reason: "no-key", connectionId: null, costPolicy: null, remainingRequests: null, noticeKo: "연결된 Gemini API 키가 없어요. /settings/ai에서 키를 연결하거나 드라이런 JSON·.jsonl을 바로 내려받으세요." });
}

const makeCheckResult = (dryRunPayload: GeminiSingleDryRunPayload, fields: Omit<GeminiSingleCheckResult, "model" | "episodeKey" | "dryRunPayload">): GeminiSingleCheckResult =>
  Object.freeze({ model: dryRunPayload.model, episodeKey: dryRunPayload.episodeKey, dryRunPayload, ...fields });

function buildDirectKeyConnection(apiKey: string, model: GeminiBatchModelId, allowUserFundedByok: boolean): UserAiConnection {
  return {
    id: "gemini-cache-batch-direct", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey: apiKey.trim(), textModel: model, imageModel: "", imageGenerationPath: "/images/generations",
    imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
    costPolicy: allowUserFundedByok ? "user-funded-byok" : "provider-free-tier", enabled: true,
  };
}

/** 단일 회차 Gemini 시험 실행(기본 드라이런 Fail-Closed · `provider-free-tier` 예산 연동 · `AIza...` 키 마스킹). */
export async function runSingleEpisodeGeminiCheck(options: {
  readonly plan: GeminiBatchPlanInput;
  readonly episodeIndex?: number;
  readonly executeLive?: boolean;
  readonly apiKey?: string;
  readonly allowUserFundedByok?: boolean;
  readonly configuration?: UserAiConfiguration;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly now?: number;
}): Promise<GeminiSingleCheckResult> {
  const dryRunPayload = buildSingleEpisodeDryRunPayload(options.plan, options.episodeIndex ?? 0);
  if (options.executeLive !== true) {
    return makeCheckResult(dryRunPayload, { ok: true, executionMode: "dry-run", status: "dry-run", outputText: null, noticeKo: "드라이런 모드예요. 네트워크 요청이나 외부 과금 없이 요청 JSON만 구성했어요.", usageMetadata: null });
  }

  let activeConnection: UserAiConnection | null;
  const directKey = options.apiKey?.trim() ?? "";
  if (directKey) {
    activeConnection = buildDirectKeyConnection(directKey, options.plan.model, options.allowUserFundedByok === true);
    if (activeConnection.costPolicy === "provider-free-tier") {
      const budget = getFreeAiRuntimeBudgetSnapshot(activeConnection, options.now ?? Date.now());
      if (budget.blockedReason || (budget.remainingRequests !== null && budget.remainingRequests <= 0) || (budget.remainingReservedTokens !== null && budget.remainingReservedTokens <= 0)) {
        return makeCheckResult(dryRunPayload, { ok: false, executionMode: "dry-run", status: "budget-blocked", outputText: null, noticeKo: "Gemini 무료 일일 안전 한도에 도달해 호출을 차단했어요.", usageMetadata: null });
      }
    }
  } else {
    const configuration = options.configuration ?? getUserAiSnapshot().configuration;
    const access = resolveGeminiSingleCheckAccess(configuration, { allowUserFundedByok: options.allowUserFundedByok, now: options.now, model: dryRunPayload.model });
    if (!access.allowed) {
      const status = access.reason === "ready-free-tier" || access.reason === "ready-user-funded" ? "no-key" : access.reason;
      return makeCheckResult(dryRunPayload, { ok: false, executionMode: "dry-run", status, outputText: null, noticeKo: access.noticeKo, usageMetadata: null });
    }
    const { free, paid } = findGeminiConnections(configuration);
    const selected = access.reason === "ready-free-tier" ? free : paid;
    activeConnection = selected ? { ...selected, textModel: dryRunPayload.model } : null;
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (!activeConnection || !activeConnection.apiKey.trim() || typeof fetchFn !== "function") {
    return makeCheckResult(dryRunPayload, { ok: false, executionMode: "dry-run", status: "no-key", outputText: null, noticeKo: "실행 가능한 Gemini 연결이나 fetch 런타임이 없어 드라이런으로 유지했어요.", usageMetadata: null });
  }

  const apiKey = activeConnection.apiKey.trim();
  const liveBody = activeConnection.costPolicy === "provider-free-tier"
    ? { ...dryRunPayload.body, generationConfig: { ...dryRunPayload.body.generationConfig,
        maxOutputTokens: Math.min(dryRunPayload.body.generationConfig.maxOutputTokens, MANAGED_FREE_MAX_OUTPUT_TOKENS) } }
    : dryRunPayload.body;
  if (activeConnection.costPolicy === "provider-free-tier") {
    try {
      await reserveGeminiNativeFreeAiRequest(activeConnection, liveBody, liveBody.generationConfig.maxOutputTokens, options.now ?? Date.now());
    } catch {
      return makeCheckResult(dryRunPayload, { ok: false, executionMode: "dry-run", status: "budget-blocked", outputText: null, noticeKo: "Gemini 무료 사용 예산을 예약할 수 없어 요청을 차단했어요.", usageMetadata: null });
    }
  }
  try {
    const response = await fetchFn(dryRunPayload.endpoint, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(liveBody), credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal: options.signal,
    });
    if (activeConnection.costPolicy === "provider-free-tier") await recordFreeAiRuntimeResponse(activeConnection, response.status, response.headers, options.now ?? Date.now());
    if (response.status === 402 || response.status === 429) {
      return makeCheckResult(dryRunPayload, { ok: false, executionMode: "live", status: "quota-blocked", outputText: null, noticeKo: `Gemini 한도 응답(HTTP ${response.status})으로 즉시 중단했어요.`, usageMetadata: null });
    }
    const MAX_RESP_CHARS = 256 * 1024;
    if (!response.ok) {
      const errBody = redactGeminiSecrets((await response.text().catch(() => "")).slice(0, MAX_RESP_CHARS), [apiKey]).slice(0, 180);
      return makeCheckResult(dryRunPayload, { ok: false, executionMode: "live", status: "http-error", outputText: null, noticeKo: `Gemini 응답 오류 (HTTP ${response.status})${errBody ? `: ${errBody}` : ""}`, usageMetadata: null });
    }
    const rawBody = await response.text();
    if (rawBody.length > MAX_RESP_CHARS) {
      return makeCheckResult(dryRunPayload, { ok: false, executionMode: "live", status: "http-error", outputText: null, noticeKo: "Gemini 응답 크기가 256KB 안전 상한을 초과해 중단했어요.", usageMetadata: null });
    }
    const payload = JSON.parse(rawBody) as {
      readonly candidates?: readonly { readonly content?: { readonly parts?: readonly { readonly text?: string }[] } }[];
      readonly usageMetadata?: { readonly promptTokenCount?: number; readonly candidatesTokenCount?: number; readonly totalTokenCount?: number };
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
    return makeCheckResult(dryRunPayload, {
      ok: true, executionMode: "live", status: "completed", outputText: redactGeminiSecrets(rawText, [apiKey]),
      noticeKo: `${dryRunPayload.model} 단일 회차(${dryRunPayload.episodeKey}) 시험 실행을 마쳤어요.`, usageMetadata: payload.usageMetadata ?? null,
    });
  } catch (caught) {
    if (isGenerativeAiOffError(caught)) return makeCheckResult(dryRunPayload, { ok: false, executionMode: "dry-run", status: "turned-off", outputText: null, noticeKo: generativeAiOffMessage(), usageMetadata: null });
    const safeMsg = redactGeminiSecrets(caught instanceof Error ? caught.message : String(caught), [apiKey]).slice(0, 160);
    return makeCheckResult(dryRunPayload, { ok: false, executionMode: "live", status: "network-error", outputText: null, noticeKo: `네트워크 오류로 시험 실행을 중단했어요: ${safeMsg}`, usageMetadata: null });
  }
}

const SAMPLE_STORY_BIBLE = `# 작품 바이블: 별빛 세탁소의 야간 영업 (장편 현대 판타지 웹툰)
## 1. 세계관 핵심 규칙 및 시간선 고정 사항
- 배경 도시: 서울 마포구 망원동 골목 끝, 자정 00:00부터 새벽 04:00까지만 간판 불이 켜지는 "별빛 세탁소". 의뢰인이 맡긴 외투나 손수건에 밴 '후회의 얼룩'을 별빛 세제로 헹구면 고통스러운 기억이 옅어지지만, 단추 하나만큼의 감각(냄새·온도·노래 한 소절)은 반드시 세탁소 유리병에 보관된다.
- 절대 금기: 주인장 서해원은 의뢰인의 동의 없이 기억을 소거할 수 없으며, 계약 영수증에 잉크 도장이 찍혀야만 세탁기가 회전한다. 낮 시간(04:01~23:59)에는 일반 낡은 셔터가 내려져 있고 간판 글씨도 보이지 않아 낮 영업 장면은 불가하다.
- 소품 연속성 및 타임라인: 서해원의 왼손 약지에는 은색 골무 반지가 항상 끼워져 있으며 카운터 뒤에는 108개의 유리병 선반이 6단으로 배치된다. 1화는 10월 첫째 주 금요일 비 오는 밤, 2화는 다음 날 토요일 자정, 3화는 일주일 뒤 첫눈 예보가 뜬 금요일 자정이다.
## 2. 주요 캐릭터 말투 및 호칭 규칙 (이탈 엄금)
- 서해원(29세, 3대 주인장): 낮고 차분한 해요체 기본("~해요", "~일지도 모르죠"). 긴박한 상황에서도 반말이나 감탄사 남발을 하지 않는다. 손님은 "손님" 또는 직함으로, 견습생 윤도하에게만 "도하 씨"라고 부른다("도하야" 금지). 습관 어구: "얼룩은 지워도 온도는 남아요.", "영수증은 잃어버리지 마세요."
- 윤도하(22세, 야간 아르바이트): 밝고 직선적인 해요체이며 혼잣말일 때만 짧은 반말 독백("아, 또 비 새네"). 서해원에게는 항상 "사장님"으로 부르고 존댓말 유지("형"·"해원 씨" 금지).
- 한유진(34세, 강력계 형사): 건조하고 짧은 다/나/까체("~했습니다", "~입니까?"). 윤도하에게는 가벼운 반말("~했냐", "~해라"), 서해원에게는 정중한 존댓말 유지. 항상 베이지색 트렌치코트 안주머니에 수첩과 볼펜을 휴대한다.
- 고양이 보풀(세탁소 수호령, 밤 2시에만 발화): 고풍스러운 하오체("~하오", "~인 게요"). 손님 앞에서는 절대 말하지 않고 야옹 소리만 낸다.
## 3. 다국어 고정 용어집 (Locked Glossary)
- 별빛 세탁소 -> EN: Starlight Laundromat | JA: 星明かりクリーニング | ZH-TW: 星光洗衣店 | ES: Lavandería Luz de Estrella | ID: Binatu Cahaya Bintang | TH: ร้านซักรีดแสงดาว
- 후회의 얼룩 -> EN: Regret Stain | JA: 後悔の染み | ZH-TW: 悔恨污漬 | ES: Mancha de Arrepentimiento | ID: Noda Penyesalan | TH: คราบความเสียใจ
- 은색 골무 반지 -> EN: Silver Thimble Ring | JA: 銀の指ぬきリング | ZH-TW: 銀頂針戒 | ES: Anillo Dedal de Plata | ID: Cincin Bidal Perak | TH: แหวนปลอกนิ้วเงิน
- 기억 보관병 -> EN: Memory Vial | JA: 記憶の小瓶 | ZH-TW: 記憶玻璃瓶 | ES: Frasco de Recuerdos | ID: Botol Kenangan | TH: ขวดเก็บความทรงจำ
- 서해원 -> EN: Seo Hae-won | JA: ソ・ヘウォン | ZH-TW: 徐海元 | ES: Seo Hae-won | ID: Seo Hae-won | TH: ซอแฮวอน | 윤도하 -> EN: Yoon Do-ha | JA: ユン・ドハ | ZH-TW: 尹道河 | 한유진 -> EN: Han Yu-jin | JA: ハン・ユジン | ZH-TW: 韓宥真
## 4. 복선 · 모바일 말풍선 규격 · 다국어 현지화 지침
- 말풍선 1개당 한국어 28자·영어 48자·일본어 32자 이내 권장. 감정 전환 컷 직전에는 호흡 여백을 두고 독백과 대사의 높낮이를 구별한다. 1화 복선: 한유진의 트렌치코트 소매 끝에서 발견된 낡은 기차표 조각은 12화 실종 사건의 핵심 단서이며 기억 보관병 47번에 봉인된다. 2화 복선: 6단 선반 맨 위칸의 금 간 병(108번)은 서해원의 첫 번째 기억이다. 3화 복선: 첫눈이 내린 밤에는 세탁기 회전 소리가 느려지며 보풀이 한유진의 수첩 냄새에 경계 반응을 보인다.
- 검수 체크포인트: (1) 낮 영업 모순, (2) 영수증 도장 생략, (3) 도하→해원 호칭 이탈("형/해원 씨"), (4) 해원→도하 반말 이탈("도하야"), (5) 보풀의 손님 앞 발화 위반, (6) 용어집 오역 및 원문 누락, (7) 은색 골무 반지 좌우 손 혼동, (8) 108개 유리병·6단 선반 수량 모순.
- 톤·문체 가이드: 잔잔하고 온기 있는 야간 도시 판타지 톤을 유지하고 인터넷 유행어를 피한다. 영어 번역에서는 느낌표 남발을 피하고 마침표와 말줄임표로 호흡을 맞추며, 일본어 번역에서는 서해원의 부드러운 です/ます체와 한유진의 간결한 형사 어조를 대비시킨다. 번체중문은 대만 웹툰 생활 어휘를 통일하고, 스페인어는 도하→해원의 usted과 유진→도하의 tú를 구분하며, 인도네시아어·태국어는 세로 스크롤 말풍선 길이 안에서 예의 표현과 반말 독백의 대비를 명확히 유지한다. 모든 검수 제안은 원고를 자동 덮어쓰기하지 않고 작가가 직접 확인한다.
## 5. 공간 동선 · 의상 연속성 · 음향 효과음(SFX) 고정 규칙
- 실내 동선: 현관 유리문 왼쪽에는 우산꽂이와 대기 의자 2개, 정면에는 호두나무 카운터와 잉크 도장함, 카운터 뒤편 벽면에는 108개 유리병이 꽂힌 6단 원목 선반, 오른쪽 복도 끝에는 드럼형 별빛 세탁기 3대가 나란히 배치된다. 좌우 반전 컷이 나오더라도 반지 위치(서해원 왼손 약지)와 카운터 방향은 일관되게 유지한다.
- 의상 고정: 서해원은 짙은 남색 앞치마와 소매를 두 번 접은 아이보리 셔츠를 입고, 윤도하는 물감 자국이 남은 연회색 후드 집업 위에 앞치마를 걸친다. 한유진은 비 오는 날마다 베이지색 트렌치코트 깃을 세우며, 3화 첫눈 장면에서도 같은 코트 위에 짙은 녹색 목도리만 추가한다.
- 효과음·번역 일관성: 세탁기 회전음("우웅— 찰랑")은 차분하고 몽환적인 리듬으로 옮기고, 유리병 공명음("팅—")은 기억이 봉인되는 순간에만 사용한다. 다국어 현지화 시 인명·지명(망원동 -> Mangwon-dong / 望遠洞)과 고유 소품명(별빛 세제 -> Starlight Detergent / 星明かり洗剤 / 星光洗劑)은 임의 의역 없이 모든 회차에서 동일 표기를 유지한다.`;

const SAMPLE_EPISODES_TEXT = `=== 1화: 자정의 빗물 코트
[장면: 밤 00:15, 망원동 골목. 비를 맞은 한유진이 별빛 세탁소 문을 연다.]
서해원: "어서 오세요, 손님. 젖은 코트는 이쪽 카운터에 올려두시면 돼요."
윤도하: "사장님, 바닥 물기 먼저 닦을게요! ...아, 또 비 새네."
한유진: "소매 끝에 묻은 이 잿빛 얼룩, 오늘 밤 안으로 지울 수 있습니까?"
서해원: "영수증에 도장을 찍으셔야 세탁기를 돌릴 수 있어요. 얼룩은 지워도 온도는 남아요."
=== 2화: 금 간 108번 유리병
[장면: 토요일 00:40, 세탁소 안쪽 6단 유리병 선반.]
윤도하: "형, 이거 108번 병에 미세하게 금이 갔는데 새 병으로 옮길까요?"
서해원: "도하야, 그 선반 맨 위칸은 건드리지 말라고 했잖아요."
보풀(손님 앞 카운터 위): "그 병은 주인장의 첫 기억인 게요. 함부로 열지 마시오."
=== 3화: 첫눈과 느려진 세탁기
[장면: 일주일 뒤 금요일 01:10, 첫눈이 창문에 붙는다.]
한유진: "지난번 코트 말입니다. 냄새는 사라졌는데, 자꾸 기차 경적 소리가 맴돕니다."
서해원: "기억 보관병 47번에 그 소리를 맡아 두었어요. 돌려받으실지, 맡겨 두실지는 손님 선택이에요."
윤도하: "사장님, 세탁기 회전 소리가 평소보다 느려진 것 같아요. 첫눈 때문일까요?"`;

/** 현실적인 한국어 웹툰 설정집(2,048+ 토큰)과 3회차 원고 샘플을 반환한다. */
export function createSampleGeminiBatchWorkspace(): { readonly storyBible: string; readonly episodesText: string; readonly episodes: readonly GeminiEpisodeDraft[] } {
  return Object.freeze({ storyBible: SAMPLE_STORY_BIBLE, episodesText: SAMPLE_EPISODES_TEXT, episodes: parseEpisodeScriptsInput(SAMPLE_EPISODES_TEXT) });
}
