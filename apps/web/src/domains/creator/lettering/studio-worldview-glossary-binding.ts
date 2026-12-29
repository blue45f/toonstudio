/**
 * 역세계관 분석 보고서(`ReverseWorldviewReport`) → 대사 번역 용어집 자동 바인딩 순수 모듈.
 *
 * - `localStorage`(`toonstudio:reverse-worldview-report:default`) 또는 주입된 JSON/보고서를 방어적으로 읽는다.
 * - 인물명·별칭·세력·반복 장소·핵심 소품·말투/호칭 힌트를 `splitStudioGlossaryText`/`serializeStudioGlossaryText`로 병합한다.
 * - 기존 사용자 규칙은 대소문자 무시 `sourceTerm` 중복 제거로 절대 덮어쓰지 않는다.
 * - 인물 카드 번역명이 있으면 `원문: 번역명`으로, 없으면 `원문:`(정본 미정)으로 추가하고 160개 규칙 상한을 지킨다.
 */
import type {
  CharacterVoiceFingerprint,
  ExtractedCharacter,
  NamedFrequencyEntry,
  ReverseWorldviewReport,
  SpeechRegisterBucket,
} from "../storyworld/reverse-analysis/reverse-analysis-types";
import { loadReverseWorldviewReport } from "../storyworld/reverse-analysis/reverse-worldview-report-store";
import {
  STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_RULES,
  STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_TERM_CHARS,
  normalizeCaseInsensitive,
  normalizeStudioTranslationMemoryText,
  serializeStudioGlossaryText,
  splitStudioGlossaryText,
  type StudioTranslationMemoryGlossaryRule,
} from "../studio-translation-glossary";

export const REVERSE_WORLDVIEW_REPORT_STORAGE_KEY = "toonstudio:reverse-worldview-report:default";

const SPEECH_REGISTER_LABELS: Readonly<Record<SpeechRegisterBucket, string>> = Object.freeze({
  banmal: "반말",
  haeyo: "해요체",
  hapsyo: "하십시오체",
  haoche: "하오체",
  archaic: "고어·사극체",
  neutral: "중립",
});

export interface WorldviewCharacterCardTranslationHint {
  readonly name: string;
  readonly targetName?: string;
  readonly fixedTerms?: readonly { readonly source: string; readonly target: string }[];
  readonly addressTerms?: readonly { readonly sourceTerm: string; readonly targetTerm: string }[];
}

export interface BindReverseWorldviewGlossaryInput {
  readonly currentGlossary: string;
  readonly report?: ReverseWorldviewReport | string | unknown;
  readonly storage?: Pick<Storage, "getItem"> | null;
  readonly storageKey?: string;
  readonly characterTranslations?: Readonly<Record<string, string>>;
  readonly characterCards?: readonly WorldviewCharacterCardTranslationHint[];
  readonly maxRules?: number;
}

export interface BindReverseWorldviewGlossaryResult {
  readonly ok: boolean;
  readonly glossaryText: string;
  readonly addedRuleCount: number;
  readonly preservedRuleCount: number;
  readonly addedMemoCount: number;
  readonly truncatedRuleCount: number;
  readonly sourceTitle: string | null;
  readonly reason: "bound" | "no_changes" | "no_report";
}

interface ParsedWorldviewReportData {
  readonly projectTitle: string | null;
  readonly characters: readonly (Pick<ExtractedCharacter, "name" | "aliases" | "mentionCount" | "dialogueLineCount"> & {
    readonly inlineTranslation?: string;
  })[];
  readonly factions: readonly Pick<NamedFrequencyEntry, "name" | "count">[];
  readonly locations: readonly Pick<NamedFrequencyEntry, "name" | "count">[];
  readonly props: readonly Pick<NamedFrequencyEntry, "name" | "count">[];
  readonly voiceFingerprints: readonly Pick<
    CharacterVoiceFingerprint,
    "characterName" | "dominantRegister" | "topEndings" | "addressTerms"
  >[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = normalizeStudioTranslationMemoryText(value);
  return trimmed.length > 0 ? trimmed : null;
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asSpeechRegisterBucket(value: unknown): SpeechRegisterBucket {
  if (
    value === "banmal"
    || value === "haeyo"
    || value === "hapsyo"
    || value === "haoche"
    || value === "archaic"
    || value === "neutral"
  ) {
    return value;
  }
  return "neutral";
}

function sanitizeSourceTerm(raw: string): string {
  // 용어집 구분자(`:`, `=`, `=>`)는 sourceTerm 경계를 깨뜨리므로 공백으로 정규화한다.
  return normalizeStudioTranslationMemoryText(raw.replace(/=>|[:=]/gu, " "));
}

function sanitizeMemoSegment(raw: string): string {
  // 메모 줄에 `:`·`=`·`=>`가 들어가면 splitStudioGlossaryText가 규칙 줄로 오인하므로 치환한다.
  return normalizeStudioTranslationMemoryText(raw.replace(/=>|[:=]/gu, " "));
}

function parseNamedList(value: unknown): Pick<NamedFrequencyEntry, "name" | "count">[] {
  if (!Array.isArray(value)) return [];
  const items: Pick<NamedFrequencyEntry, "name" | "count">[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const name = asNonEmptyString(raw.name);
    if (!name) continue;
    items.push({ name, count: asFiniteNumber(raw.count, 1) });
  }
  return items;
}

function parseRankedTerms(value: unknown): { readonly term: string; readonly count: number }[] {
  if (!Array.isArray(value)) return [];
  const terms: { readonly term: string; readonly count: number }[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const term = asNonEmptyString(raw.term);
    if (!term) continue;
    terms.push({ term, count: asFiniteNumber(raw.count, 1) });
  }
  return terms;
}

function extractInlineTranslation(record: Record<string, unknown>): string | undefined {
  for (const key of ["translatedName", "targetName", "canonicalTranslation", "translation", "enName"] as const) {
    const candidate = asNonEmptyString(record[key]);
    if (candidate) return candidate;
  }
  return undefined;
}

/** 저장된 JSON 문자열이나 객체를 방어적으로 해석해 역세계관 핵심 데이터를 꺼낸다. */
export function parseReverseWorldviewReportJson(input: unknown): ParsedWorldviewReportData | null {
  let raw: unknown = input;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      raw = JSON.parse(trimmed) as unknown;
    } catch {
      return null;
    }
  }
  if (!isRecord(raw)) return null;
  const root = isRecord(raw.report) ? raw.report : raw;

  const hasRecognizableSection =
    Array.isArray(root.characters)
    || Array.isArray(root.factions)
    || Array.isArray(root.locations)
    || Array.isArray(root.props)
    || Array.isArray(root.voiceFingerprints);
  if (!hasRecognizableSection) return null;

  const characters: ParsedWorldviewReportData["characters"][number][] = [];
  if (Array.isArray(root.characters)) {
    for (const item of root.characters) {
      if (!isRecord(item)) continue;
      const name = asNonEmptyString(item.name);
      if (!name) continue;
      const aliases = Array.isArray(item.aliases)
        ? item.aliases.map(asNonEmptyString).filter((alias): alias is string => alias !== null)
        : [];
      const inlineTranslation = extractInlineTranslation(item);
      characters.push({
        name,
        aliases,
        mentionCount: asFiniteNumber(item.mentionCount, 0),
        dialogueLineCount: asFiniteNumber(item.dialogueLineCount, 0),
        ...(inlineTranslation ? { inlineTranslation } : {}),
      });
    }
  }

  const voiceFingerprints: ParsedWorldviewReportData["voiceFingerprints"][number][] = [];
  if (Array.isArray(root.voiceFingerprints)) {
    for (const item of root.voiceFingerprints) {
      if (!isRecord(item)) continue;
      const characterName = asNonEmptyString(item.characterName);
      if (!characterName) continue;
      voiceFingerprints.push({
        characterName,
        dominantRegister: asSpeechRegisterBucket(item.dominantRegister),
        topEndings: parseRankedTerms(item.topEndings),
        addressTerms: parseRankedTerms(item.addressTerms),
      });
    }
  }

  return {
    projectTitle: asNonEmptyString(root.projectTitle),
    characters,
    factions: parseNamedList(root.factions),
    locations: parseNamedList(root.locations),
    props: parseNamedList(root.props),
    voiceFingerprints,
  };
}

/** `localStorage`와 메모리 폴백 캐시에서 역세계관 분석 보고서를 안전하게 읽어온다. */
export function loadSavedReverseWorldviewReport(
  storage?: Pick<Storage, "getItem"> | null,
  storageKey = REVERSE_WORLDVIEW_REPORT_STORAGE_KEY,
): ParsedWorldviewReportData | null {
  try {
    if (storage === undefined && storageKey === REVERSE_WORLDVIEW_REPORT_STORAGE_KEY) {
      const shared = loadReverseWorldviewReport();
      if (shared) return parseReverseWorldviewReportJson(shared);
    }
    const resolvedStorage =
      storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
    if (!resolvedStorage) return null;
    const raw = resolvedStorage.getItem(storageKey);
    return raw ? parseReverseWorldviewReportJson(raw) : null;
  } catch {
    return null;
  }
}

function buildTranslationHintMap(
  report: ParsedWorldviewReportData,
  characterTranslations?: Readonly<Record<string, string>>,
  characterCards?: readonly WorldviewCharacterCardTranslationHint[],
): Map<string, string> {
  const hints = new Map<string, string>();
  const register = (source: string, target: string | undefined) => {
    const cleanSource = sanitizeSourceTerm(source);
    const cleanTarget = target ? normalizeStudioTranslationMemoryText(target) : "";
    if (!cleanSource || !cleanTarget) return;
    const key = normalizeCaseInsensitive(cleanSource);
    if (!hints.has(key)) hints.set(key, cleanTarget);
  };

  if (characterTranslations) {
    for (const [source, target] of Object.entries(characterTranslations)) {
      register(source, target);
    }
  }
  for (const card of characterCards ?? []) {
    register(card.name, card.targetName);
    for (const fixed of card.fixedTerms ?? []) register(fixed.source, fixed.target);
    for (const addr of card.addressTerms ?? []) register(addr.sourceTerm, addr.targetTerm);
  }
  for (const character of report.characters) {
    if (character.inlineTranslation) register(character.name, character.inlineTranslation);
  }
  return hints;
}

function buildVoiceMemoLine(fp: ParsedWorldviewReportData["voiceFingerprints"][number]): string | null {
  const name = sanitizeMemoSegment(fp.characterName);
  if (!name) return null;
  const registerLabel = SPEECH_REGISTER_LABELS[fp.dominantRegister];
  const addresses = fp.addressTerms
    .map((entry) => sanitizeMemoSegment(entry.term))
    .filter((term) => term.length > 0)
    .slice(0, 4);
  const endings = fp.topEndings
    .map((entry) => sanitizeMemoSegment(entry.term))
    .filter((term) => term.length > 0)
    .slice(0, 3);
  if (fp.dominantRegister === "neutral" && addresses.length === 0 && endings.length === 0) return null;
  const parts = [`# [말투·호칭] ${name} — ${registerLabel}`];
  if (addresses.length > 0) parts.push(`호칭(${addresses.join(", ")})`);
  if (endings.length > 0) parts.push(`어미(${endings.join(", ")})`);
  return parts.join(" · ");
}

/**
 * 저장된 역세계관 보고서의 고유명사(인물·별칭·세력·반복 장소·소품)와 말투/호칭 힌트를
 * 기존 용어집 텍스트에 비파괴적으로 병합한다.
 */
export function bindReverseWorldviewToGlossary(
  input: BindReverseWorldviewGlossaryInput,
): BindReverseWorldviewGlossaryResult {
  const existing = splitStudioGlossaryText(input.currentGlossary);
  const parsed =
    input.report !== undefined
      ? parseReverseWorldviewReportJson(input.report)
      : loadSavedReverseWorldviewReport(input.storage, input.storageKey);

  if (!parsed) {
    return {
      ok: false,
      glossaryText: input.currentGlossary,
      addedRuleCount: 0,
      preservedRuleCount: existing.rules.length,
      addedMemoCount: 0,
      truncatedRuleCount: 0,
      sourceTitle: null,
      reason: "no_report",
    };
  }

  const maxRules = Math.min(
    STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_RULES,
    Math.max(1, Math.floor(input.maxRules ?? STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_RULES)),
  );
  const translationHints = buildTranslationHintMap(parsed, input.characterTranslations, input.characterCards);

  const mergedRules: StudioTranslationMemoryGlossaryRule[] = [...existing.rules];
  const seenSources = new Set(existing.rules.map((rule) => normalizeCaseInsensitive(rule.sourceTerm)));
  let addedRuleCount = 0;
  let truncatedRuleCount = 0;

  const candidateTerms: { readonly sourceTerm: string; readonly targetTerm: string }[] = [];
  const pushCandidate = (rawSource: string, explicitTarget?: string) => {
    const sourceTerm = sanitizeSourceTerm(rawSource);
    if (!sourceTerm || sourceTerm.length > STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_TERM_CHARS) return;
    const key = normalizeCaseInsensitive(sourceTerm);
    const resolvedTarget = normalizeStudioTranslationMemoryText(
      explicitTarget ?? translationHints.get(key) ?? "",
    );
    const targetTerm =
      resolvedTarget.length <= STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_TERM_CHARS ? resolvedTarget : "";
    candidateTerms.push({ sourceTerm, targetTerm });
  };

  // 1. 인물명·별칭(언급·대사 비중 우선)
  const rankedCharacters = [...parsed.characters].sort(
    (a, b) => (b.mentionCount + b.dialogueLineCount) - (a.mentionCount + a.dialogueLineCount),
  );
  for (const character of rankedCharacters) {
    pushCandidate(character.name);
    for (const alias of character.aliases) pushCandidate(alias);
  }

  // 2. 인물 카드의 고정어·호칭 번역 규칙(번역 정본이 있는 항목)
  for (const card of input.characterCards ?? []) {
    for (const fixed of card.fixedTerms ?? []) {
      if (fixed.source.trim() && fixed.target.trim()) pushCandidate(fixed.source, fixed.target);
    }
    for (const addr of card.addressTerms ?? []) {
      if (addr.sourceTerm.trim() && addr.targetTerm.trim()) pushCandidate(addr.sourceTerm, addr.targetTerm);
    }
  }

  // 3. 세력·반복 장소(2회 이상 우선)·핵심 소품
  for (const faction of [...parsed.factions].sort((a, b) => b.count - a.count)) {
    pushCandidate(faction.name);
  }
  const recurringLocations = [...parsed.locations].sort((a, b) => b.count - a.count);
  for (const location of recurringLocations.filter((entry) => entry.count >= 2)) {
    pushCandidate(location.name);
  }
  for (const prop of [...parsed.props].sort((a, b) => b.count - a.count)) {
    pushCandidate(prop.name);
  }
  for (const location of recurringLocations.filter((entry) => entry.count < 2)) {
    pushCandidate(location.name);
  }

  for (const candidate of candidateTerms) {
    const key = normalizeCaseInsensitive(candidate.sourceTerm);
    if (seenSources.has(key)) continue;
    seenSources.add(key);
    if (mergedRules.length >= maxRules) {
      truncatedRuleCount += 1;
      continue;
    }
    mergedRules.push({ sourceTerm: candidate.sourceTerm, targetTerm: candidate.targetTerm });
    addedRuleCount += 1;
  }

  const mergedMemos = [...existing.memoLines];
  const seenMemos = new Set(existing.memoLines.map((line) => normalizeCaseInsensitive(line)));
  let addedMemoCount = 0;

  for (const fp of parsed.voiceFingerprints) {
    const memoLine = buildVoiceMemoLine(fp);
    if (!memoLine) continue;
    const key = normalizeCaseInsensitive(memoLine);
    if (seenMemos.has(key)) continue;
    seenMemos.add(key);
    mergedMemos.push(memoLine);
    addedMemoCount += 1;
  }

  if (addedRuleCount === 0 && addedMemoCount === 0) {
    return {
      ok: true,
      glossaryText: input.currentGlossary,
      addedRuleCount: 0,
      preservedRuleCount: existing.rules.length,
      addedMemoCount: 0,
      truncatedRuleCount,
      sourceTitle: parsed.projectTitle,
      reason: "no_changes",
    };
  }

  return {
    ok: true,
    glossaryText: serializeStudioGlossaryText(mergedRules, mergedMemos),
    addedRuleCount,
    preservedRuleCount: existing.rules.length,
    addedMemoCount,
    truncatedRuleCount,
    sourceTitle: parsed.projectTitle,
    reason: "bound",
  };
}
