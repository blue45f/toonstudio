/**
 * 100% 오프라인 결정론 한·영 자연어 실행 의도 파서.
 *
 * - 네트워크 호출(`fetch`) 0건, 외부 모델 의존 없이 창작자의 일상 문장을
 *   실제 스튜디오 명령·프리셋·정본 라우트 상위 1~3개 후보로 즉시 해석한다.
 * - 삭제·초기화·비우기 등 파괴적 명령은 절대 자동 실행하지 않고
 *   `safety: "confirm-required"`(`requiresConfirmation: true`)로 분리한다.
 */

import {
  routeNaturalLanguageIntent,
  type StudioIntentRouteMatch,
} from "@/shared/architecture/studio-feature-graph";

import { INTENT_EN } from "../command-palette-copy-en";
import {
  NATURAL_COMMAND_INTENT_SPECS,
  type NaturalCommandIntentSpec,
} from "./natural-command-intent-catalog";

type NaturalIntentSafety = "safe" | "confirm-required";
type NaturalIntentResolutionSource = "deterministic" | "on-device-gemini-nano";

export interface NaturalIntentActionCandidate {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly actionLabelKo: string;
  readonly actionLabelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly route: string;
  readonly studioCommandId?: string;
  readonly toolIds: readonly string[];
  readonly safety: NaturalIntentSafety;
  readonly requiresConfirmation: boolean;
  readonly confirmationNoteKo?: string;
  readonly confirmationNoteEn?: string;
  readonly score: number;
  readonly confidence: number;
  readonly matchedSignals: readonly string[];
  readonly source: NaturalIntentResolutionSource;
  readonly featureNodeId?: string;
  readonly compiledPrompt?: string;
}

export interface NaturalCommandParseResult {
  readonly query: string;
  readonly normalizedQuery: string;
  readonly isDestructive: boolean;
  readonly destructiveReasonKo: string | null;
  readonly destructiveReasonEn: string | null;
  readonly candidates: readonly NaturalIntentActionCandidate[];
  readonly ambiguous: boolean;
}

const SPEC_BY_ID: ReadonlyMap<string, NaturalCommandIntentSpec> = new Map(
  NATURAL_COMMAND_INTENT_SPECS.map((spec) => [spec.id, spec]),
);

const SAFE_ERASER_TOOL_RE = /(?:벡터\s*지우개|교점\s*지우개|지우개\s*도구|지우개|vector\s+eraser|eraser\s+tool|\beraser\b)/giu;
const DESTRUCTIVE_KO_RE =
  /(?:삭제|지워|지우기|초기화|리셋|비워|비우기|폐기|파기|날려|날리기|제거|휴지통\s*비|전부\s*지|다\s*지|전체\s*지)/u;
const DESTRUCTIVE_EN_RE =
  /\b(?:delete|reset|clear|wipe|purge|destroy|drop|truncate|remove\s+all|erase\s+all|empty\s+trash)\b/iu;

const KOREAN_TRAILING_REQUEST_RE = /(?:해\s*줘|해줘|열어\s*줘|열어줘|보여\s*줘|보여줘|켜\s*줘|켜줘|바꿔\s*줘|바꿔줘|해\s*주세요|해주세요|주세요)$/u;
const KOREAN_PARTICLE_RE =
  /(?:에서|으로|에게|한테|까지|부터|처럼|보다|하고|이랑|랑|와|과|은|는|이|가|을|를|에|의|로|도|만)$/u;

function normalizeNaturalQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[~!@#$%^&*()_=+[\]{}|;:'",.<>?/\\]+/gu, " ")
    .replace(/-/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function tokenizeNaturalQuery(normalized: string): readonly string[] {
  if (!normalized) return [];
  const rawTokens = normalized.split(" ").filter(Boolean);
  const tokens = new Set<string>();
  for (let i = 0; i < rawTokens.length; i += 1) {
    const token = rawTokens[i]!;
    tokens.add(token);
    const withoutRequest = token.replace(KOREAN_TRAILING_REQUEST_RE, "");
    if (withoutRequest.length >= 2) tokens.add(withoutRequest);
    const withoutParticle = withoutRequest.replace(KOREAN_PARTICLE_RE, "");
    if (withoutParticle.length >= 2) tokens.add(withoutParticle);
    if (i + 1 < rawTokens.length && /^\d+$/u.test(token)) {
      tokens.add(`${token}${rawTokens[i + 1]}`);
    }
  }
  return [...tokens];
}

/**
 * 삭제·초기화·비우기 등 파괴적 의도를 판별한다.
 * 그리기 도구인 "지우개 / eraser"는 오탐하지 않는다.
 */
export function isDestructiveNaturalCommand(query: string): boolean {
  const sanitized = query.replace(SAFE_ERASER_TOOL_RE, " ").trim();
  if (!sanitized) return false;
  return DESTRUCTIVE_KO_RE.test(sanitized) || DESTRUCTIVE_EN_RE.test(sanitized);
}

function buildDestructiveCandidates(
  query: string,
  normalizedQuery: string,
): readonly NaturalIntentActionCandidate[] {
  const mentionsHistory = /(?:검색|기록|최근|history|recent|search)/iu.test(normalizedQuery);
  const mentionsTrashOrDraft = /(?:원고|작품|프로젝트|문서|휴지통|초안|project|draft|manuscript|trash|work)/iu.test(normalizedQuery);

  if (mentionsHistory) {
    return [
      {
        id: "guarded-clear-search-history",
        titleKo: "최근 검색 기록 비우기 (확인 필요)",
        titleEn: "Clear recent searches (confirmation required)",
        actionLabelKo: "확인 후 진행",
        actionLabelEn: "Confirm first",
        summaryKo: "삭제 명령은 Enter로 바로 실행되지 않아요. 확인 버튼을 누른 뒤에만 비워요.",
        summaryEn: "Delete commands never auto-run on Enter. Click the confirmation button to proceed.",
        route: "",
        studioCommandId: "cmd-clear-history",
        toolIds: [],
        safety: "confirm-required",
        requiresConfirmation: true,
        confirmationNoteKo: "이 기기에 저장된 최근 검색 기록을 모두 지워요. 계속하려면 아래 확인 버튼을 눌러 주세요.",
        confirmationNoteEn: "This clears recent searches saved on this device. Click confirm below to proceed.",
        score: 180,
        confidence: 0.95,
        matchedSignals: [query.trim()],
        source: "deterministic",
      },
    ];
  }

  if (mentionsTrashOrDraft) {
    return [
      {
        id: "guarded-manage-trash",
        titleKo: "휴지통에서 직접 확인 후 정리",
        titleEn: "Review in Trash before deleting",
        actionLabelKo: "확인 후 이동",
        actionLabelEn: "Confirm to open",
        summaryKo: "원고 삭제·초기화는 바로 실행하지 않아요. 확인 후 휴지통 화면에서 직접 점검해요.",
        summaryEn: "Manuscript deletion never auto-runs. Confirm to open Trash and review items directly.",
        route: "/studio?view=trash",
        toolIds: [],
        safety: "confirm-required",
        requiresConfirmation: true,
        confirmationNoteKo: "바로 삭제하지 않고 휴지통 화면으로만 이동해요. 이동하려면 아래 확인 버튼을 눌러 주세요.",
        confirmationNoteEn: "Nothing is deleted automatically. Click confirm below to open the Trash view.",
        score: 175,
        confidence: 0.94,
        matchedSignals: [query.trim()],
        source: "deterministic",
      },
    ];
  }

  return [
    {
      id: "guarded-destructive-block",
      titleKo: "삭제 · 초기화 명령은 자동 실행 차단됨",
      titleEn: "Delete and reset commands require manual confirmation",
      actionLabelKo: "자동 실행 차단",
      actionLabelEn: "Auto-run blocked",
      summaryKo: "원고와 작업 데이터를 지키기 위해 삭제·초기화 명령은 해당 화면에서 직접 확인 후 실행해 주세요.",
      summaryEn: "To protect your manuscripts and local data, run delete or reset actions directly on the target screen.",
      route: "",
      toolIds: [],
      safety: "confirm-required",
      requiresConfirmation: true,
      confirmationNoteKo: "삭제·초기화·비우기 명령은 한 줄 실행 바에서 Enter로 자동 실행되지 않아요.",
      confirmationNoteEn: "Delete, reset, and wipe commands never auto-execute from the command bar.",
      score: 170,
      confidence: 0.95,
      matchedSignals: [query.trim()],
      source: "deterministic",
    },
  ];
}

function scoreIntentSpec(
  spec: NaturalCommandIntentSpec,
  normalizedQuery: string,
  compactQuery: string,
  tokens: readonly string[],
): { readonly score: number; readonly signals: readonly string[] } {
  let score = 0;
  const signals: string[] = [];
  const strippedRequestQuery = normalizedQuery.replace(KOREAN_TRAILING_REQUEST_RE, "").trim();
  const compactStripped = strippedRequestQuery.replace(/\s+/gu, "");

  for (const phrase of spec.phrases) {
    const cleanPhrase = normalizeNaturalQuery(phrase);
    const compactPhrase = cleanPhrase.replace(/\s+/gu, "");
    if (
      cleanPhrase === normalizedQuery
      || compactPhrase === compactQuery
      || (strippedRequestQuery.length >= 3 && (cleanPhrase === strippedRequestQuery || compactPhrase === compactStripped))
    ) {
      score += 145;
      signals.push(phrase);
      break;
    }
    if (
      normalizedQuery.includes(cleanPhrase)
      || compactQuery.includes(compactPhrase)
      || (normalizedQuery.length >= 4 && cleanPhrase.includes(normalizedQuery))
    ) {
      score += 86;
      signals.push(phrase);
      break;
    }
  }

  let keywordHits = 0;
  for (const kw of spec.keywords) {
    const cleanKw = normalizeNaturalQuery(kw);
    if (!cleanKw) continue;
    const compactKw = cleanKw.replace(/\s+/gu, "");
    if (tokens.some((tok) => tok === cleanKw || tok === compactKw)) {
      score += cleanKw.length >= 3 ? 28 : 22;
      keywordHits += 1;
      if (!signals.includes(kw)) signals.push(kw);
    } else if (
      cleanKw.length >= 2
      && (compactQuery.includes(compactKw) || tokens.some((tok) => tok.length >= 2 && (tok.includes(compactKw) || compactKw.includes(tok))))
    ) {
      score += 14;
      keywordHits += 1;
      if (!signals.includes(kw)) signals.push(kw);
    }
  }

  if (keywordHits >= 2) score += Math.min(52, keywordHits * 12);

  if (spec.comboGroups && spec.comboGroups.length >= 2) {
    const allGroupsMatched = spec.comboGroups.every((group) =>
      group.some((member) => {
        const cleanMember = normalizeNaturalQuery(member);
        const compactMember = cleanMember.replace(/\s+/gu, "");
        return tokens.some((tok) => tok === cleanMember || tok === compactMember || (compactMember.length >= 2 && tok.includes(compactMember)))
          || (compactMember.length >= 2 && compactQuery.includes(compactMember));
      }),
    );
    if (allGroupsMatched) score += 56;
  }

  return { score, signals: signals.slice(0, 4) };
}

function candidateFromFeatureMatch(match: StudioIntentRouteMatch): NaturalIntentActionCandidate {
  const { node } = match;
  const english = INTENT_EN[node.id];
  return {
    id: node.id,
    titleKo: node.titleKo,
    titleEn: english?.title ?? node.titleEn,
    actionLabelKo: node.actionLabelKo,
    actionLabelEn: english?.action ?? node.titleEn,
    summaryKo: match.reasonKo,
    summaryEn: english?.summary ?? node.titleEn,
    route: node.route,
    studioCommandId: node.studioCommandId,
    toolIds: node.toolIds,
    safety: "safe",
    requiresConfirmation: false,
    score: match.score,
    confidence: match.confidence,
    matchedSignals: match.matchedSignals,
    source: "deterministic",
    featureNodeId: node.id,
    compiledPrompt: match.compiledPrompt,
  };
}

/**
 * 닫힌 안전한 인텐트 ID로 구체적인 실행 후보를 생성한다(온디바이스 보조 허용 목록 전용).
 */
export function buildNaturalIntentCandidateById(
  id: string,
  query: string,
  source: NaturalIntentResolutionSource,
): NaturalIntentActionCandidate | null {
  const spec = SPEC_BY_ID.get(id);
  if (!spec) return null;
  return {
    id: spec.id,
    titleKo: spec.titleKo,
    titleEn: spec.titleEn,
    actionLabelKo: spec.actionLabelKo,
    actionLabelEn: spec.actionLabelEn,
    summaryKo: spec.summaryKo,
    summaryEn: spec.summaryEn,
    route: spec.route,
    studioCommandId: spec.studioCommandId,
    toolIds: spec.toolIds,
    safety: "safe",
    requiresConfirmation: false,
    score: 72,
    confidence: 0.74,
    matchedSignals: query.trim() ? [query.trim()] : [],
    source,
  };
}

/**
 * 한·영 자연어 문장을 상위 1~3개 실행 후보로 결정론적으로 해석한다.
 */
export function parseNaturalCommandIntent(
  query: string,
  options: { readonly limit?: number } = {},
): NaturalCommandParseResult {
  const trimmed = query.trim();
  const normalizedQuery = normalizeNaturalQuery(trimmed);
  if (!normalizedQuery) {
    return {
      query: trimmed,
      normalizedQuery,
      isDestructive: false,
      destructiveReasonKo: null,
      destructiveReasonEn: null,
      candidates: [],
      ambiguous: false,
    };
  }

  if (isDestructiveNaturalCommand(trimmed)) {
    return {
      query: trimmed,
      normalizedQuery,
      isDestructive: true,
      destructiveReasonKo: "삭제·초기화 명령은 실수를 막기 위해 한 줄 바로 실행에서 자동 실행되지 않아요.",
      destructiveReasonEn: "Delete and reset commands never auto-run from the command bar to prevent accidental data loss.",
      candidates: buildDestructiveCandidates(trimmed, normalizedQuery),
      ambiguous: false,
    };
  }

  const limit = Math.max(1, Math.min(3, Math.floor(options.limit ?? 3)));
  const compactQuery = normalizedQuery.replace(/\s+/gu, "");
  const tokens = tokenizeNaturalQuery(normalizedQuery);
  const rawCandidates: NaturalIntentActionCandidate[] = [];

  for (const spec of NATURAL_COMMAND_INTENT_SPECS) {
    const { score, signals } = scoreIntentSpec(spec, normalizedQuery, compactQuery, tokens);
    if (score >= 36) {
      rawCandidates.push({
        id: spec.id,
        titleKo: spec.titleKo,
        titleEn: spec.titleEn,
        actionLabelKo: spec.actionLabelKo,
        actionLabelEn: spec.actionLabelEn,
        summaryKo: spec.summaryKo,
        summaryEn: spec.summaryEn,
        route: spec.route,
        studioCommandId: spec.studioCommandId,
        toolIds: spec.toolIds,
        safety: "safe",
        requiresConfirmation: false,
        score,
        confidence: Math.min(0.99, Math.round((score / 180) * 100) / 100),
        matchedSignals: signals,
        source: "deterministic",
      });
    }
  }

  const graphMatches = routeNaturalLanguageIntent(trimmed, { limit: 4, minScore: 22 });
  for (const match of graphMatches) {
    rawCandidates.push(candidateFromFeatureMatch(match));
  }

  rawCandidates.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.id.localeCompare(b.id)));

  const deduped: NaturalIntentActionCandidate[] = [];
  const seenTargets = new Set<string>();
  const seenIds = new Set<string>();
  for (const candidate of rawCandidates) {
    if (seenIds.has(candidate.id)) continue;
    const targetKey = `${candidate.route}::${candidate.studioCommandId ?? ""}`;
    if (seenTargets.has(targetKey)) continue;
    seenIds.add(candidate.id);
    seenTargets.add(targetKey);
    deduped.push(candidate);
    if (deduped.length >= limit) break;
  }

  const top = deduped[0];
  const second = deduped[1];
  const looksLikeNaturalPhrase = tokens.length >= 2 || normalizedQuery.length >= 6;
  const ambiguous = looksLikeNaturalPhrase && (
    !top
    || top.confidence < 0.72
    || (Boolean(second) && top.score - (second?.score ?? 0) <= 12)
  );

  return {
    query: trimmed,
    normalizedQuery,
    isDestructive: false,
    destructiveReasonKo: null,
    destructiveReasonEn: null,
    candidates: deduped,
    ambiguous,
  };
}
