/**
 * Chrome 138+ Built-in AI(온디바이스 Gemini Nano) 감지 및 오프라인 크리에이터 작업 실행기.
 * 네트워크 `fetch` 0건, 브라우저 저장소 쓰기 0건, 모든 세션 `try/finally` `destroy?.()` 해제.
 */

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { generativeAiOffRuleNotice, generativeAiOffSignal, isGenerativeAiOn } from "./generative-ai-switch";

export type ChromeNanoAvailability = "available" | "downloadable" | "downloading" | "unavailable";
export type ChromeNanoEngineUsed = "chrome-gemini-nano" | "local-deterministic-fallback";
export type BalloonTargetLanguage = "en" | "ja" | "es";

export interface ChromeNanoFlagGuide { readonly id: string; readonly url: string; readonly labelKo: string; readonly descriptionKo: string; }
export interface ChromeNanoTaskOptions { readonly signal?: AbortSignal; readonly onDownloadProgress?: (percent: number) => void; }
export interface ChromeGeminiNanoCapabilities {
  readonly prompt: ChromeNanoAvailability; readonly translator: ChromeNanoAvailability;
  readonly summarizer: ChromeNanoAvailability; readonly rewriter: ChromeNanoAvailability;
  readonly overallStatus: ChromeNanoAvailability; readonly zeroCostOffline: true;
  readonly legacyAiFallbackDetected: boolean; readonly browserHintKo: string; readonly browserHintEn: string;
}
export interface MobileBalloonVariant {
  readonly id: "short-breath" | "natural-dialogue" | "emotional-beat";
  readonly labelKo: "짧은 호흡 18자" | "자연스러운 대화 28자" | "감정 강조";
  readonly text: string; readonly charCount: number;
}
export interface BalloonCompressionResult {
  readonly ok: true; readonly engineUsed: ChromeNanoEngineUsed; readonly originalText: string;
  readonly variants: readonly [MobileBalloonVariant, MobileBalloonVariant, MobileBalloonVariant]; readonly noticeKo: string;
}
export interface BalloonTranslationResult {
  readonly ok: true; readonly engineUsed: ChromeNanoEngineUsed; readonly sourceLanguage: "ko";
  readonly targetLanguage: BalloonTargetLanguage; readonly targetLabelKo: string; readonly originalText: string;
  readonly translatedText: string | null; readonly machineTranslated: boolean;
  readonly letteringPrepNotes: readonly string[]; readonly glossaryCandidates: readonly string[]; readonly noticeKo: string;
}
export interface EpisodeLoglineSummaryResult {
  readonly ok: true; readonly engineUsed: ChromeNanoEngineUsed; readonly logline: string;
  readonly keywords: readonly [string, string, string]; readonly sourceLineCount: number; readonly noticeKo: string;
}

interface NanoProgressEvent { readonly loaded?: number; readonly total?: number; }
interface NanoMonitorTarget { readonly addEventListener?: (type: string, cb: (event: NanoProgressEvent) => void) => void; }
interface NanoCreateOptions { readonly signal?: AbortSignal; readonly monitor?: (target: NanoMonitorTarget) => void; readonly [key: string]: unknown; }
interface DestroyableSession { readonly destroy?: () => void; readonly close?: () => void; }
interface LanguageModelSession extends DestroyableSession { readonly prompt: (input: string, opts?: { readonly signal?: AbortSignal; readonly responseConstraint?: unknown }) => Promise<string>; }
interface RewriterSession extends DestroyableSession { readonly rewrite: (input: string, opts?: { readonly signal?: AbortSignal }) => Promise<string>; }
interface TranslatorSession extends DestroyableSession { readonly translate: (input: string, opts?: { readonly signal?: AbortSignal }) => Promise<string>; }
interface SummarizerSession extends DestroyableSession { readonly summarize: (input: string, opts?: { readonly signal?: AbortSignal }) => Promise<string>; }
interface NanoApiGlobal<TSession extends DestroyableSession> {
  readonly availability?: (options?: Record<string, unknown>) => Promise<unknown>;
  readonly capabilities?: () => Promise<unknown>;
  readonly create?: (options?: NanoCreateOptions) => Promise<TSession>;
}

export const CHROME_NANO_SETUP_FLAGS: readonly ChromeNanoFlagGuide[] = Object.freeze([
  Object.freeze({ id: "optimization-guide", url: "chrome://flags/#optimization-guide-on-device-model", labelKo: "온디바이스 모델 최적화 가이드", descriptionKo: "Enabled BypassPerfRequirement로 설정하면 기기 내 Gemini Nano 모델을 내려받을 수 있어요." }),
  Object.freeze({ id: "prompt-api", url: "chrome://flags/#prompt-api-for-gemini-nano", labelKo: "Gemini Nano Prompt API", descriptionKo: "Enabled로 설정한 뒤 Chrome을 다시 시작하면 오프라인 말풍선·요약 실행이 활성화됩니다." }),
]);

const TARGET_LANGUAGE_META: Readonly<Record<BalloonTargetLanguage, { readonly labelKo: string; readonly expansionNoteKo: string }>> = Object.freeze({
  en: { labelKo: "영어 (EN)", expansionNoteKo: "영문 대사는 한글 대비 가로 폭이 약 1.2배 늘어나 말풍선 여백을 넉넉히 잡는 편이 안전해요." },
  ja: { labelKo: "일본어 (JA)", expansionNoteKo: "일본어 식자는 세로쓰기(타테가키) 기준 줄바꿈과 감탄부호 간격을 함께 점검하세요." },
  es: { labelKo: "스페인어 (ES)", expansionNoteKo: "스페인어는 어절 길이가 약 1.3배 길어져 2~3줄 호흡 분할과 여는 물음표(¿)·느낌표(¡) 확인이 필요해요." },
});

const KOREAN_STOPWORDS = new Set([
  "그리고", "하지만", "그런데", "그래서", "그러나", "정말", "진짜", "지금", "오늘", "내일", "여기", "저기",
  "그냥", "너무", "조금", "이미", "아직", "다시", "모두", "우리", "너는", "나는", "내가", "네가", "그녀",
  "그는", "이건", "저건", "그건", "무슨", "어디", "언제", "왜냐", "때문", "결국", "마침내", "갑자기",
]);

const BALLOON_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["shortBreath", "naturalDialogue", "emotionalBeat"],
  properties: { shortBreath: { type: "string" }, naturalDialogue: { type: "string" }, emotionalBeat: { type: "string" } },
});
const LOGLINE_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["logline", "keywords"],
  properties: { logline: { type: "string" }, keywords: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 } },
});
const STATUS_HINTS: Readonly<Record<ChromeNanoAvailability, { readonly ko: string; readonly en: string }>> = Object.freeze({
  available: { ko: "Chrome 온디바이스 Gemini Nano가 준비되어 네트워크 호출과 과금 없이(₩0) 바로 실행할 수 있어요.", en: "Chrome Built-in Gemini Nano is ready on this device for offline ₩0 execution." },
  downloading: { ko: "온디바이스 Gemini Nano 모델을 내려받는 중이에요. 완료 전까지는 로컬 규칙 폴백으로 안전하게 실행할 수 있어요.", en: "Gemini Nano model download is in progress; deterministic local fallback remains available offline." },
  downloadable: { ko: "이 Chrome은 온디바이스 모델을 지원해요. 첫 실행 시 기기 내 모델을 내려받으며 이후 오프라인(₩0)으로 동작해요.", en: "This Chrome supports Built-in AI and can download the on-device Gemini Nano model on first run." },
  unavailable: { ko: "현재 브라우저에서는 Chrome Built-in AI를 감지하지 못했어요. 외부 전송 없이 로컬 결정론 규칙으로 ₩0 보조 결과를 만들어요.", en: "Chrome Built-in AI was not detected here; offline deterministic rules run locally at zero cost." },
});

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const canAttemptCreate = (s: ChromeNanoAvailability): boolean => s === "available" || s === "downloadable" || s === "downloading";
const isAbortError = (err: unknown, signal?: AbortSignal): boolean => Boolean(signal?.aborted) || (err instanceof Error && err.name === "AbortError");
const countBalloonChars = (text: string): number => text.replace(/\s+/gu, " ").trim().length;

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("온디바이스 AI 작업이 취소되었어요.");
  error.name = "AbortError";
  throw error;
}

function getGlobalApi<T extends DestroyableSession>(host: unknown, key: string): NanoApiGlobal<T> | null {
  try { return isRecord(host) && isRecord(host[key]) ? (host[key] as NanoApiGlobal<T>) : null; } catch { return null; }
}

function getLegacyLanguageModel(host: unknown): NanoApiGlobal<LanguageModelSession> | null {
  try { return isRecord(host) && isRecord(host.ai) && isRecord(host.ai.languageModel) ? (host.ai.languageModel as NanoApiGlobal<LanguageModelSession>) : null; } catch { return null; }
}

function normalizeAvailability(raw: unknown): ChromeNanoAvailability {
  const token = (isRecord(raw) && typeof raw.available === "string" ? raw.available : typeof raw === "string" ? raw : "").toLowerCase();
  if (token === "available" || token === "readily") return "available";
  if (token === "downloadable" || token === "after-download") return "downloadable";
  return token === "downloading" ? "downloading" : "unavailable";
}

async function queryApiAvailability(api: NanoApiGlobal<DestroyableSession> | null, arg?: Record<string, unknown>): Promise<ChromeNanoAvailability> {
  if (!api) return "unavailable";
  try {
    if (typeof api.availability === "function") {
      try { return normalizeAvailability(arg ? await api.availability(arg) : await api.availability()); }
      catch { return arg ? normalizeAvailability(await api.availability()) : "unavailable"; }
    }
    if (typeof api.capabilities === "function") return normalizeAvailability(await api.capabilities());
  } catch { return "unavailable"; }
  return "unavailable";
}

function buildMonitor(onDownloadProgress?: (percent: number) => void): ((target: NanoMonitorTarget) => void) | undefined {
  if (!onDownloadProgress) return undefined;
  return (target) => {
    target?.addEventListener?.("downloadprogress", (event) => {
      const loaded = typeof event?.loaded === "number" ? event.loaded : Number.NaN;
      const total = typeof event?.total === "number" && event.total > 0 ? event.total : 1;
      if (!Number.isFinite(loaded)) return;
      onDownloadProgress(Math.min(100, Math.max(0, Math.round((loaded > 1 && total === 1 ? loaded / 100 : loaded / total) * 100))));
    });
  };
}

/** 규칙으로 답한 까닭. 꺼 두었으면 브라우저가 못 해서라고 말하지 않는다. */
const ruleNotice = (unavailable: string): string => isGenerativeAiOn() ? unavailable : generativeAiOffRuleNotice();

async function withNanoSession<TSession extends DestroyableSession, TResult>(
  api: NanoApiGlobal<TSession> | null, availabilityArg: Record<string, unknown> | undefined,
  createExtra: Record<string, unknown>, options: ChromeNanoTaskOptions | undefined, run: (session: TSession, signal: AbortSignal) => Promise<TResult>,
): Promise<TResult | null> {
  if (!isGenerativeAiOn() || !api?.create || !canAttemptCreate(await queryApiAvailability(api, availabilityArg))) return null;
  const signal = generativeAiOffSignal(options?.signal);
  let session: TSession | null = null;
  try {
    session = await api.create({ ...createExtra, signal, monitor: buildMonitor(options?.onDownloadProgress) });
    throwIfAborted(signal);
    return await run(session, signal);
  } catch (err) {
    // 쓰는 중에 생성형 AI를 껐으면 취소나 실패가 아니라 «쓸 수 없음»으로 답한다.
    if (isGenerativeAiOn() || options?.signal?.aborted) throw err;
    return null;
  } finally {
    try {
      if (typeof session?.destroy === "function") session.destroy();
      else if (typeof session?.close === "function") session.close();
    } catch { /* 정리 예외 무시 */ }
  }
}

function parseJsonLoose(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
    return isRecord(parsed) ? parsed : null;
  } catch { return null; }
}

function trimToCharBudget(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars).trimEnd();
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace >= Math.floor(maxChars * 0.55) ? sliced.slice(0, lastSpace) : sliced).replace(/[,·\s]+$/u, "");
}

function insertBalloonLineBreak(text: string, idealLine = 13): string {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (clean.length <= idealLine + 2 || clean.includes("\n")) return clean;
  const words = clean.split(" ");
  if (words.length < 2) return clean;
  let bestIndex = 1;
  let bestDiff = Number.POSITIVE_INFINITY;
  let running = 0;
  for (let i = 0; i < words.length - 1; i += 1) {
    running += (words[i]?.length ?? 0) + (i > 0 ? 1 : 0);
    const diff = Math.abs(running - idealLine);
    if (diff < bestDiff) { bestDiff = diff; bestIndex = i + 1; }
  }
  return `${words.slice(0, bestIndex).join(" ")}\n${words.slice(bestIndex).join(" ")}`;
}

function makeVariants(shortText: string, naturalText: string, emotionalText: string): readonly [MobileBalloonVariant, MobileBalloonVariant, MobileBalloonVariant] {
  return [
    { id: "short-breath", labelKo: "짧은 호흡 18자", text: shortText, charCount: countBalloonChars(shortText) },
    { id: "natural-dialogue", labelKo: "자연스러운 대화 28자", text: naturalText, charCount: countBalloonChars(naturalText) },
    { id: "emotional-beat", labelKo: "감정 강조", text: emotionalText, charCount: countBalloonChars(emotionalText) },
  ];
}

function buildDeterministicBalloonVariants(originalText: string): readonly [MobileBalloonVariant, MobileBalloonVariant, MobileBalloonVariant] {
  const clauses = originalText.replace(/\s+/gu, " ").trim()
    .split(/(?<=[.!?…])\s+|[,;—]+\s*|\s+(?=(?:그런데|하지만|그래서|그래도|아니면|결국)\b)/u)
    .map((p) => p.trim()).filter(Boolean);
  const lead = clauses[0] ?? originalText.trim();
  const tail = clauses.length > 1 ? (clauses[clauses.length - 1] ?? lead) : lead;
  const shortText = trimToCharBudget(tail.length <= 18 ? tail : lead, 18) || "지금 바로 가야 해.";
  const naturalText = insertBalloonLineBreak(trimToCharBudget(clauses.slice(0, 2).join(" ") || originalText, 28) || "지금 바로 확인해 봐야 해.", 13);
  const stripped = (trimToCharBudget(tail, 20) || shortText).replace(/[.!?…]+$/u, "");
  const emotionalText = insertBalloonLineBreak(clauses.length > 1 ? `${trimToCharBudget(lead, 10).replace(/[.!?…]+$/u, "")}… ${stripped}!` : `${stripped}!`, 11);
  return makeVariants(shortText, naturalText, emotionalText);
}

function extractKeywords(text: string): readonly [string, string, string] {
  const counts = new Map<string, number>();
  for (const rawToken of text.match(/[가-힣A-Za-z0-9]{2,12}/gu) ?? []) {
    const cleaned = rawToken.replace(/(?:은|는|이|가|을|를|의|에|서|로|와|과|도|만|까지|부터)$/u, "");
    if (cleaned.length >= 2 && !KOREAN_STOPWORDS.has(cleaned)) counts.set(cleaned, (counts.get(cleaned) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map(([w]) => w);
  const defaults = ["회차 예고", "핵심 갈등", "장면 전환"] as const;
  const merged = [...new Set([...ranked, ...defaults])];
  return [merged[0] ?? defaults[0], merged[1] ?? defaults[1], merged[2] ?? defaults[2]];
}

function extractGlossaryCandidates(text: string): readonly string[] {
  const quoted = (text.match(/["'「『][^"'」』]{1,18}["'」』]/gu) ?? []).map((m) => m.replace(/^["'「『]|["'」』]$/gu, "").trim());
  const proper = text.match(/[A-Z][A-Za-z0-9-]{1,16}/gu) ?? [];
  return [...new Set([...quoted, ...proper, ...extractKeywords(text)].filter(Boolean))].slice(0, 5);
}

/** Chrome 138+ Built-in AI와 레거시 `globalThis.ai.languageModel` 가용성을 예외 없이 점검한다. */
export async function probeChromeGeminiNanoCapabilities(host: unknown = globalThis): Promise<ChromeGeminiNanoCapabilities> {
  const modernPrompt = getGlobalApi<LanguageModelSession>(host, "LanguageModel");
  const legacyPrompt = getLegacyLanguageModel(host);
  const [modernStatus, legacyStatus, translator, summarizer, rewriter] = await Promise.all([
    queryApiAvailability(modernPrompt),
    modernPrompt ? Promise.resolve<ChromeNanoAvailability>("unavailable") : queryApiAvailability(legacyPrompt),
    queryApiAvailability(getGlobalApi<TranslatorSession>(host, "Translator"), { sourceLanguage: "ko", targetLanguage: "en" }),
    queryApiAvailability(getGlobalApi<SummarizerSession>(host, "Summarizer"), { type: "tldr", length: "short" }),
    queryApiAvailability(getGlobalApi<RewriterSession>(host, "Rewriter"), { length: "shorter" }),
  ]);
  const prompt = modernStatus !== "unavailable" ? modernStatus : legacyStatus;
  const all: readonly ChromeNanoAvailability[] = [prompt, translator, summarizer, rewriter];
  const overallStatus: ChromeNanoAvailability = all.includes("available") ? "available" : all.includes("downloading") ? "downloading" : all.includes("downloadable") ? "downloadable" : "unavailable";
  return {
    prompt, translator, summarizer, rewriter, overallStatus, zeroCostOffline: true,
    legacyAiFallbackDetected: modernPrompt === null && legacyPrompt !== null && legacyStatus !== "unavailable",
    browserHintKo: STATUS_HINTS[overallStatus].ko, browserHintEn: STATUS_HINTS[overallStatus].en,
  };
}

async function runLanguageModelJson(promptText: string, responseConstraint: unknown, options?: ChromeNanoTaskOptions): Promise<Record<string, unknown> | null> {
  const api = getGlobalApi<LanguageModelSession>(globalThis, "LanguageModel") ?? getLegacyLanguageModel(globalThis);
  return withNanoSession(api, undefined, {}, options, async (session, signal) => {
    try { return parseJsonLoose(await session.prompt(promptText, { signal, responseConstraint })); }
    catch (err) {
      if (isAbortError(err, signal)) throw err;
      return parseJsonLoose(await session.prompt(promptText, { signal }));
    }
  });
}

/** 1) 모바일 웹툰 말풍선 3톤 압축 (`짧은 호흡 18자`, `자연스러운 대화 28자`, `감정 강조`). */
export async function compressDialogueForMobileBalloon(text: string, options?: ChromeNanoTaskOptions): Promise<BalloonCompressionResult> {
  throwIfAborted(options?.signal);
  const originalText = text.trim();
  try {
    const parsed = await runLanguageModelJson(`한국어 웹툰 대사를 JSON({"shortBreath","naturalDialogue","emotionalBeat"})으로만 3톤 압축하세요.\n대사: ${originalText}`, BALLOON_SCHEMA, options);
    const s = typeof parsed?.shortBreath === "string" ? parsed.shortBreath.trim() : "";
    const n = typeof parsed?.naturalDialogue === "string" ? parsed.naturalDialogue.trim() : "";
    const e = typeof parsed?.emotionalBeat === "string" ? parsed.emotionalBeat.trim() : "";
    if (s && n && e) return { ok: true, engineUsed: "chrome-gemini-nano", originalText, variants: makeVariants(s, n, e), noticeKo: "Chrome 온디바이스 Gemini Nano(LanguageModel)로 말풍선 3톤을 압축했어요. 네트워크 전송은 0건이에요." };
    const shorter = await withNanoSession(
      getGlobalApi<RewriterSession>(globalThis, "Rewriter"), { length: "shorter" }, { length: "shorter", tone: "as-is", format: "plain-text" }, options,
      async (rewriter, signal) => (await rewriter.rewrite(originalText, { signal })).trim(),
    );
    if (shorter) {
      const derived = buildDeterministicBalloonVariants(shorter);
      return { ok: true, engineUsed: "chrome-gemini-nano", originalText, variants: makeVariants(trimToCharBudget(shorter, 18), insertBalloonLineBreak(trimToCharBudget(shorter, 28), 13), derived[2].text), noticeKo: "Chrome 온디바이스 Rewriter로 대사를 압축해 말풍선 3톤을 만들었어요. 네트워크 전송은 0건이에요." };
    }
  } catch (err) { if (isAbortError(err, options?.signal)) throw err; }
  return { ok: true, engineUsed: "local-deterministic-fallback", originalText, variants: buildDeterministicBalloonVariants(originalText), noticeKo: ruleNotice("온디바이스 Gemini Nano를 사용할 수 없어 한국어 절 분할 규칙(오프라인 ₩0)으로 말풍선 3톤을 정리했어요.") };
}

/** 2) 온디바이스 말풍선 식자 번역 (`Translator` 미지원 시 기계 번역 성공을 꾸미지 않고 식자 준비 메모만 반환). */
export async function translateBalloonOnDevice(text: string, targetLang: BalloonTargetLanguage, options?: ChromeNanoTaskOptions): Promise<BalloonTranslationResult> {
  throwIfAborted(options?.signal);
  const originalText = text.trim();
  const meta = TARGET_LANGUAGE_META[targetLang];
  const glossaryCandidates = extractGlossaryCandidates(originalText);
  const letteringPrepNotes: readonly string[] = [
    meta.expansionNoteKo,
    `원문 길이 ${countBalloonChars(originalText)}자 기준 말풍선 2줄 호흡으로 여백을 점검하세요.`,
    glossaryCandidates.length > 0 ? `용어집 고정 후보: ${glossaryCandidates.join(", ")}` : "고유명사·효과음이 있으면 번역 전 용어집에 먼저 고정하세요.",
  ];
  const base = { ok: true as const, sourceLanguage: "ko" as const, targetLanguage: targetLang, targetLabelKo: meta.labelKo, originalText, letteringPrepNotes, glossaryCandidates };
  try {
    const langPair = { sourceLanguage: "ko", targetLanguage: targetLang };
    const translated = await withNanoSession(
      getGlobalApi<TranslatorSession>(globalThis, "Translator"), langPair, langPair, options,
      async (translator, signal) => (await translator.translate(originalText, { signal })).trim(),
    );
    if (translated) return { ...base, engineUsed: "chrome-gemini-nano", translatedText: translated, machineTranslated: true, noticeKo: `Chrome 온디바이스 Translator로 ${meta.labelKo} 초안을 번역했어요. 네트워크 전송은 0건이에요.` };
  } catch (err) { if (isAbortError(err, options?.signal)) throw err; }
  return { ...base, engineUsed: "local-deterministic-fallback", translatedText: null, machineTranslated: false, noticeKo: isGenerativeAiOn()
    ? `이 브라우저에서 Chrome 온디바이스 Translator(${meta.labelKo})를 사용할 수 없어 기계 번역은 실행하지 않았어요. 식자·용어집 준비 메모만 오프라인으로 정리했어요.`
    : translateBilingualPair("generativeAiSwitch", "생성형 AI를 꺼 두어서 번역하지 않고 식자와 용어집 준비 메모만 정리했어요.", "Generative AI is turned off, so nothing was translated. Only the lettering and glossary notes were prepared.") };
}

/** 3) 회차 한 줄 예고 요약 + 핵심 키워드 3개 추출. */
export async function summarizeEpisodeLoglineOnDevice(scriptText: string, options?: ChromeNanoTaskOptions): Promise<EpisodeLoglineSummaryResult> {
  throwIfAborted(options?.signal);
  const lines = scriptText.split(/\r?\n/u).map((l) => l.replace(/^\s*(?:\[[^\]]+\]|[^:\n]{1,12}:)\s*/u, "").trim()).filter(Boolean);
  const normalized = lines.join(" ").trim();
  const fallbackKeywords = extractKeywords(normalized);
  try {
    const summary = await withNanoSession(
      getGlobalApi<SummarizerSession>(globalThis, "Summarizer"), { type: "tldr", length: "short" }, { type: "tldr", length: "short", format: "plain-text" }, options,
      async (summarizer, signal) => (await summarizer.summarize(normalized, { signal })).replace(/\s+/gu, " ").trim(),
    );
    if (summary) return { ok: true, engineUsed: "chrome-gemini-nano", logline: trimToCharBudget(summary, 90), keywords: extractKeywords(`${summary} ${normalized}`), sourceLineCount: lines.length, noticeKo: "Chrome 온디바이스 Summarizer로 회차 한 줄 예고와 핵심 키워드 3개를 정리했어요. 네트워크 전송은 0건이에요." };
    const parsed = await runLanguageModelJson(`한국어 웹툰 대본을 JSON({"logline","keywords":[3개]})으로 요약하세요.\n대본:\n${normalized.slice(0, 1200)}`, LOGLINE_SCHEMA, options);
    if (parsed && typeof parsed.logline === "string" && parsed.logline.trim()) {
      const kws = Array.isArray(parsed.keywords) ? parsed.keywords.filter((k): k is string => typeof k === "string" && k.trim().length > 0).map((k) => k.trim()) : [];
      const merged = [...new Set([...kws, ...fallbackKeywords])];
      return { ok: true, engineUsed: "chrome-gemini-nano", logline: trimToCharBudget(parsed.logline, 90), keywords: [merged[0] ?? fallbackKeywords[0], merged[1] ?? fallbackKeywords[1], merged[2] ?? fallbackKeywords[2]], sourceLineCount: lines.length, noticeKo: "Chrome 온디바이스 Gemini Nano(LanguageModel)로 회차 한 줄 예고를 요약했어요. 네트워크 전송은 0건이에요." };
    }
  } catch (err) { if (isAbortError(err, options?.signal)) throw err; }
  const ranked = [...lines].sort((a, b) => (/[!?…]/u.test(b) ? 2 : 0) + (b.length >= 14 && b.length <= 56 ? 1 : 0) - ((/[!?…]/u.test(a) ? 2 : 0) + (a.length >= 14 && a.length <= 56 ? 1 : 0)));
  const lead = ranked[0] ?? normalized;
  const second = ranked.find((line) => line !== lead);
  const teaser = trimToCharBudget(second && lead.length < 30 ? `${lead} ${second}` : lead, 68) || "핵심 대사를 입력하면 회차 한 줄 예고를 정리해요.";
  return { ok: true, engineUsed: "local-deterministic-fallback", logline: teaser, keywords: fallbackKeywords, sourceLineCount: lines.length, noticeKo: ruleNotice("온디바이스 Summarizer·LanguageModel을 사용할 수 없어 로컬 핵심 문장 추출 규칙(오프라인 ₩0)으로 예고를 정리했어요.") };
}
