/**
 * 채팅형 대본 컷 호흡 변환 및 로컬 독자 반응 시뮬레이터 순수 도메인 모듈.
 *
 * 유료 API 호출 없이 브라우저에서 즉시(0원, 오프라인) 메신저 형식 대본을
 * 세로 스크롤 웹툰 가변 컷·여백 리듬으로 변환하고, 4종 독자 페르소나 기준
 * 0~3초 첫 화면 훅 점수·컷별 예상 완독 유지율·개선 액션·AI 랩 프롬프트 팩을 산출한다.
 */

import {
  BEAT_METRICS,
  buildAiLabPromptPack,
  buildImprovementActions,
  buildPersonaComments,
  CHAT_SCRIPT_PRESETS,
  EARLY_CONFLICT_HOOK_LINES,
  GENRE_BASE_DECAY,
  GENRE_HOOK_PATTERNS,
  HIGH_TEXT_DENSITY_CHAR_LIMIT,
  type AiLabPromptPack,
  type ChatScriptPreset,
  type CutLineKind,
  type CutRetentionPoint,
  type EyeFlowSide,
  type ImprovementActionId,
  type ImprovementActionRecommendation,
  type PacedWebtoonCut,
  type PacingBeat,
  type ParsedChatScriptResult,
  type ReaderInsightGenre,
  type ReaderInsightSimulationResult,
  type ReaderPersonaId,
  type ScriptImprovementResult,
  type SimulatedPersonaComment,
} from "./reader-insight-catalog";

export {
  CHAT_SCRIPT_PRESETS,
  HIGH_TEXT_DENSITY_CHAR_LIMIT,
  type AiLabPromptPack,
  type ChatScriptPreset,
  type CutLineKind,
  type CutRetentionPoint,
  type EyeFlowSide,
  type ImprovementActionId,
  type ImprovementActionRecommendation,
  type PacedWebtoonCut,
  type PacingBeat,
  type ParsedChatScriptResult,
  type ReaderInsightGenre,
  type ReaderInsightSimulationResult,
  type ReaderPersonaId,
  type ScriptImprovementResult,
  type SimulatedPersonaComment,
};

const NARRATION_SPEAKERS = new Set(["나레이션", "내레이션", "해설", "지문", "장면", "상황"]);
const SFX_SPEAKERS = new Set(["효과음", "sfx", "SFX", "의성어"]);
const REVEAL_TAG_PATTERN = /\[(?:반전|클리프행어|여백\s*확대)\]/gu;
const TENSION_TAG_PATTERN = /\[(?:긴장|갈등|훅)\]/gu;

const CONFLICT_CUE_PATTERN =
  /(?:지각|조심|위험|멈춰|안\s*돼|설마|들켰|망했|급해|도망|부딪|사고|거짓말|배신|비밀|왜\s|누구|잠깐|끝이야|늦었|큰일|실수|충격|사라졌|심장|고백|이별|검을|각성|계약|금기|경고|!|\?)/u;
const REVEAL_CUE_PATTERN =
  /(?:비밀|정체|거짓말|배신|사라졌|진짜\s*이유|사실은|사실\s*\.\.\.|눈앞에|드러났다|열렸다|마지막|그\s*사람이었다|처음\s*온\s*게\s*아니|뒤돌아|각성|마왕|반전|기억을|알고\s*있었|\?!|\.\.\.|…)/u;

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const roundInt = (value: number): number => Math.round(value);

function normalizeGenre(genre: string | undefined): ReaderInsightGenre {
  return genre === "romance" || genre === "daily-comedy" || genre === "fantasy-twist" || genre === "action"
    ? genre
    : "romance";
}

interface ParsedLineParts {
  readonly speaker: string | null;
  readonly lineKind: CutLineKind;
  readonly cleanText: string;
  readonly explicitReveal: boolean;
  readonly explicitTension: boolean;
}

function classifyNamedSpeaker(
  rawSpeaker: string,
  body: string,
  explicitReveal: boolean,
  explicitTension: boolean,
): ParsedLineParts {
  if (SFX_SPEAKERS.has(rawSpeaker) || SFX_SPEAKERS.has(rawSpeaker.toLowerCase())) {
    return { speaker: null, lineKind: "sfx", cleanText: body, explicitReveal, explicitTension };
  }
  if (NARRATION_SPEAKERS.has(rawSpeaker)) {
    return { speaker: null, lineKind: "narration", cleanText: body, explicitReveal, explicitTension };
  }
  return { speaker: rawSpeaker, lineKind: "dialogue", cleanText: body, explicitReveal, explicitTension };
}

function parseRawLine(rawLine: string): ParsedLineParts {
  const trimmed = rawLine.trim();
  const explicitReveal = REVEAL_TAG_PATTERN.test(trimmed);
  REVEAL_TAG_PATTERN.lastIndex = 0;
  const explicitTension = TENSION_TAG_PATTERN.test(trimmed);
  TENSION_TAG_PATTERN.lastIndex = 0;
  const withoutTags = trimmed
    .replace(REVEAL_TAG_PATTERN, "")
    .replace(TENSION_TAG_PATTERN, "")
    .replace(/\s{2,}/gu, " ")
    .trim();

  if (withoutTags.startsWith("*") && withoutTags.endsWith("*") && withoutTags.length > 2) {
    return { speaker: null, lineKind: "sfx", cleanText: withoutTags.slice(1, -1).trim(), explicitReveal, explicitTension };
  }
  if (withoutTags.startsWith("(") && withoutTags.endsWith(")") && withoutTags.length > 2) {
    return { speaker: null, lineKind: "narration", cleanText: withoutTags.slice(1, -1).trim(), explicitReveal, explicitTension };
  }
  const bracketMatch = /^\[([^[\]]{1,16})\]\s*(.+)$/u.exec(withoutTags);
  if (bracketMatch) {
    return classifyNamedSpeaker((bracketMatch[1] ?? "").trim(), (bracketMatch[2] ?? "").trim(), explicitReveal, explicitTension);
  }
  const colonMatch = /^([^:：\n]{1,16})\s*[:：]\s*(.+)$/u.exec(withoutTags);
  if (colonMatch) {
    const candidateSpeaker = (colonMatch[1] ?? "").trim();
    const body = (colonMatch[2] ?? "").trim();
    if (!/^https?$/iu.test(candidateSpeaker) && candidateSpeaker.length > 0 && body.length > 0) {
      return classifyNamedSpeaker(candidateSpeaker, body, explicitReveal, explicitTension);
    }
  }
  return { speaker: null, lineKind: "narration", cleanText: withoutTags, explicitReveal, explicitTension };
}

function classifyCutBeat(
  lineKind: CutLineKind,
  cleanText: string,
  charCount: number,
  index: number,
  total: number,
  genre: ReaderInsightGenre,
  explicitReveal: boolean,
  explicitTension: boolean,
  hasConflictCue: boolean,
  hasRevealCue: boolean,
): { readonly beat: PacingBeat; readonly cutHeightPx: number; readonly gutterPx: number } {
  const isLastCut = index === total - 1;
  const endsWithCliffPunctuation = /(?:\?!|\.\.\.|…)$/u.test(cleanText);
  if (
    explicitReveal ||
    (isLastCut && total >= 3 && (hasRevealCue || endsWithCliffPunctuation)) ||
    (hasRevealCue && (lineKind === "narration" || charCount >= 22 || endsWithCliffPunctuation))
  ) {
    return { beat: "reveal", cutHeightPx: BEAT_METRICS.reveal.heightPx, gutterPx: BEAT_METRICS.reveal.gutterPx };
  }
  if (lineKind === "sfx") {
    return { beat: "tension", cutHeightPx: 760, gutterPx: 180 };
  }
  if (
    lineKind === "dialogue" &&
    charCount <= 24 &&
    !explicitTension &&
    !(isLastCut && genre === "fantasy-twist" && hasConflictCue)
  ) {
    return { beat: "banter", cutHeightPx: BEAT_METRICS.banter.heightPx, gutterPx: BEAT_METRICS.banter.gutterPx };
  }
  if (explicitTension || (hasConflictCue && (charCount >= 20 || genre === "action" || genre === "fantasy-twist"))) {
    return { beat: "tension", cutHeightPx: BEAT_METRICS.tension.heightPx, gutterPx: BEAT_METRICS.tension.gutterPx };
  }
  return { beat: "narrative", cutHeightPx: BEAT_METRICS.narrative.heightPx, gutterPx: BEAT_METRICS.narrative.gutterPx };
}

function computeEyeFlowAndVariety(cuts: readonly PacedWebtoonCut[]): {
  readonly eyeFlowBalanceScore: number;
  readonly rhythmVarietyScore: number;
} {
  if (cuts.length === 0) return { eyeFlowBalanceScore: 0, rhythmVarietyScore: 0 };
  if (cuts.length === 1) {
    return { eyeFlowBalanceScore: cuts[0]?.isHighTextDensity ? 56 : 72, rhythmVarietyScore: 50 };
  }
  const distinctHeights = new Set(cuts.map((cut) => cut.cutHeightPx)).size;
  const distinctGutters = new Set(cuts.map((cut) => cut.gutterPx)).size;
  let dialogueTransitions = 0;
  let speakerAlternations = 0;
  let sameSideStreak = 1;
  let streakPenalties = 0;
  let denseCount = 0;

  for (let i = 0; i < cuts.length; i += 1) {
    const current = cuts[i]!;
    if (current.isHighTextDensity) denseCount += 1;
    if (i === 0) continue;
    const prev = cuts[i - 1]!;
    if (current.eyeFlowSide === prev.eyeFlowSide) {
      sameSideStreak += 1;
      if (sameSideStreak >= 3) streakPenalties += 1;
    } else {
      sameSideStreak = 1;
    }
    if (current.lineKind === "dialogue" && prev.lineKind === "dialogue") {
      dialogueTransitions += 1;
      if (current.speaker !== prev.speaker || current.eyeFlowSide !== prev.eyeFlowSide) {
        speakerAlternations += 1;
      }
    }
  }
  const alternationRatio = dialogueTransitions > 0 ? speakerAlternations / dialogueTransitions : 0.65;
  const rhythmBonus = distinctHeights >= 2 ? 7 : cuts.length >= 4 ? -9 : 0;
  return {
    eyeFlowBalanceScore: clamp(roundInt(72 + alternationRatio * 18 + rhythmBonus - streakPenalties * 7 - denseCount * 9), 18, 100),
    rhythmVarietyScore: clamp(roundInt(Math.min(100, 35 + distinctHeights * 20 + distinctGutters * 12)), 20, 100),
  };
}

/** 메신저형 대본 문자열을 웹툰 가변 컷·여백 리듬 구조로 파싱한다. */
export function parseChatScriptToPacedCuts(
  chatText: string,
  genre: ReaderInsightGenre = "romance",
): ParsedChatScriptResult {
  const resolvedGenre = normalizeGenre(genre);
  const rawLines = chatText
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^[-=_*]{3,}$/u.test(line));

  const speakerOrder: string[] = [];
  const speakerSideMap = new Map<string, EyeFlowSide>();
  const cuts: PacedWebtoonCut[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const rawLine = rawLines[i]!;
    const parsed = parseRawLine(rawLine);
    if (!parsed.cleanText) continue;

    let eyeFlowSide: EyeFlowSide = "center";
    if (parsed.speaker) {
      if (!speakerSideMap.has(parsed.speaker)) {
        speakerSideMap.set(parsed.speaker, speakerOrder.length % 2 === 0 ? "left" : "right");
        speakerOrder.push(parsed.speaker);
      }
      eyeFlowSide = speakerSideMap.get(parsed.speaker) ?? "left";
    }

    const charCount = parsed.cleanText.length;
    const hasConflictCue =
      parsed.explicitTension || CONFLICT_CUE_PATTERN.test(parsed.cleanText) || parsed.lineKind === "sfx";
    const hasRevealCue = parsed.explicitReveal || REVEAL_CUE_PATTERN.test(parsed.cleanText);
    const { beat, cutHeightPx, gutterPx } = classifyCutBeat(
      parsed.lineKind,
      parsed.cleanText,
      charCount,
      i,
      rawLines.length,
      resolvedGenre,
      parsed.explicitReveal,
      parsed.explicitTension,
      hasConflictCue,
      hasRevealCue,
    );

    cuts.push({
      index: cuts.length + 1,
      id: `cut-${cuts.length + 1}`,
      speaker: parsed.speaker,
      lineKind: parsed.lineKind,
      text: parsed.cleanText,
      rawLine,
      charCount,
      lineCount: Math.max(1, Math.ceil(charCount / 22)),
      beat,
      beatLabel: BEAT_METRICS[beat].label,
      cutHeightPx,
      gutterPx,
      eyeFlowSide,
      hasConflictCue,
      hasRevealCue,
      isHighTextDensity: charCount > HIGH_TEXT_DENSITY_CHAR_LIMIT,
    });
  }

  const totalScrollHeightPx = cuts.reduce(
    (sum, cut, idx) => sum + cut.cutHeightPx + (idx < cuts.length - 1 ? cut.gutterPx : 0),
    0,
  );
  const { eyeFlowBalanceScore, rhythmVarietyScore } = computeEyeFlowAndVariety(cuts);
  const lastCut = cuts[cuts.length - 1];

  return {
    genre: resolvedGenre,
    cuts,
    speakerCount: speakerOrder.length,
    speakers: speakerOrder,
    totalScrollHeightPx,
    averageCutHeightPx: cuts.length > 0 ? roundInt(cuts.reduce((s, c) => s + c.cutHeightPx, 0) / cuts.length) : 0,
    averageGutterPx: cuts.length > 0 ? roundInt(cuts.reduce((s, c) => s + c.gutterPx, 0) / cuts.length) : 0,
    rhythmVarietyScore,
    eyeFlowBalanceScore,
    denseCutIndices: cuts.filter((cut) => cut.isHighTextDensity).map((cut) => cut.index),
    earlyConflictDetected: cuts.slice(0, 3).some((cut) => cut.hasConflictCue || cut.hasRevealCue),
    hasCliffhangerEnding: Boolean(lastCut && lastCut.beat === "reveal" && lastCut.gutterPx >= BEAT_METRICS.reveal.gutterPx),
  };
}

function computeHookScore(cuts: readonly PacedWebtoonCut[], genre: ReaderInsightGenre): number {
  if (cuts.length === 0) return 0;
  const opening = cuts.slice(0, 3);
  const avgChars = opening.reduce((sum, cut) => sum + cut.charCount, 0) / opening.length;
  let score = 46;
  if (opening.some((cut) => cut.hasConflictCue || cut.hasRevealCue)) score += 20;
  if (opening[0] && (opening[0].hasConflictCue || opening[0].hasRevealCue)) score += 6;
  if (avgChars <= 34) score += 12;
  else if (avgChars <= 48) score += 5;
  if (opening.some((cut) => cut.isHighTextDensity)) score -= 18;
  const openingSpeakers = new Set(opening.map((cut) => cut.speaker).filter(Boolean)).size;
  if (openingSpeakers >= 2 || new Set(opening.map((cut) => cut.lineKind)).size >= 2) score += 8;
  if (new Set(opening.map((cut) => cut.cutHeightPx)).size >= 2) score += 6;
  if (opening.some((cut) => GENRE_HOOK_PATTERNS[genre].test(cut.text))) score += 6;
  return clamp(roundInt(score), 15, 100);
}

function buildCutRetentionCurve(
  cuts: readonly PacedWebtoonCut[],
  genre: ReaderInsightGenre,
): readonly CutRetentionPoint[] {
  if (cuts.length === 0) return [];
  const baseDecay = GENRE_BASE_DECAY[genre];
  const earlyConflictPresent = cuts.slice(0, 3).some((cut) => cut.hasConflictCue || cut.hasRevealCue);
  let currentRetention = 100;
  let samePaceStreak = 1;
  const curve: CutRetentionPoint[] = [];

  for (let i = 0; i < cuts.length; i += 1) {
    const cut = cuts[i]!;
    const prev = i > 0 ? cuts[i - 1]! : null;
    const riskReasons: string[] = [];
    samePaceStreak = prev && prev.beat === cut.beat && prev.cutHeightPx === cut.cutHeightPx ? samePaceStreak + 1 : 1;

    let drop = 0;
    if (i === 0) {
      if (cut.isHighTextDensity) {
        drop = 8.5;
        riskReasons.push(`첫 컷 대사 밀도 과다(${cut.charCount}자)`);
      } else if (cut.charCount > 45) {
        drop = 2.5;
      }
    } else {
      drop = baseDecay;
      if (cut.beat === "reveal") drop = Math.max(0.8, baseDecay - 1.4);
      else if (cut.beat === "tension") drop = Math.max(1.1, baseDecay - 0.9);
      else if (cut.beat === "banter" && cut.charCount <= 22) drop = Math.max(1.2, baseDecay - 0.7);

      if (cut.isHighTextDensity) {
        drop += Math.min(13, 7.5 + (cut.charCount - HIGH_TEXT_DENSITY_CHAR_LIMIT) * 0.14);
        riskReasons.push(`대사 밀도 과다(${cut.charCount}자 · 65자 초과)`);
      }
      if (samePaceStreak >= 3) {
        drop += 6.5;
        riskReasons.push(`동일 호흡 ${samePaceStreak}컷 연속 정체`);
      }
      if (i === 2 && !earlyConflictPresent) {
        drop += 6;
        riskReasons.push("초반 3컷 내 갈등·궁금증 부재");
      }
    }

    const nextRetention = clamp(currentRetention - drop, 12, 100);
    curve.push({
      cutIndex: cut.index,
      cutId: cut.id,
      retentionPct: roundInt(nextRetention),
      dropDeltaPct: roundInt(nextRetention - currentRetention),
      highDropOff: riskReasons.length > 0 || drop >= 6.5,
      riskReasons,
      beat: cut.beat,
      cutHeightPx: cut.cutHeightPx,
      gutterPx: cut.gutterPx,
    });
    currentRetention = nextRetention;
  }
  return curve;
}

/** 파싱된 웹툰 컷 배열에 대해 0원 로컬 결정론 독자 반응 시뮬레이션을 실행한다. */
export function simulateReaderRetentionAndComments(
  cuts: readonly PacedWebtoonCut[],
  genre: ReaderInsightGenre = "romance",
): ReaderInsightSimulationResult {
  const resolvedGenre = normalizeGenre(genre);
  const hookScore = computeHookScore(cuts, resolvedGenre);
  const cutRetention = buildCutRetentionCurve(cuts, resolvedGenre);
  const { eyeFlowBalanceScore } = computeEyeFlowAndVariety(cuts);
  const expectedCompletionRate = cutRetention.length > 0 ? cutRetention[cutRetention.length - 1]!.retentionPct : 0;
  const averageRetentionPct =
    cutRetention.length > 0 ? roundInt(cutRetention.reduce((s, p) => s + p.retentionPct, 0) / cutRetention.length) : 0;
  const highDropOffCutIndices = cutRetention.filter((p) => p.highDropOff).map((p) => p.cutIndex);
  const denseCutIndices = cuts.filter((cut) => cut.isHighTextDensity).map((cut) => cut.index);
  const earlyConflictDetected = cuts.slice(0, 3).some((cut) => cut.hasConflictCue || cut.hasRevealCue);
  const lastCut = cuts[cuts.length - 1];
  const hasCliffhangerEnding = Boolean(lastCut && lastCut.beat === "reveal" && lastCut.gutterPx >= BEAT_METRICS.reveal.gutterPx);

  const personaComments = buildPersonaComments(
    cuts, resolvedGenre, hookScore, expectedCompletionRate, highDropOffCutIndices,
    denseCutIndices, earlyConflictDetected, hasCliffhangerEnding,
  );
  const improvementActions = buildImprovementActions(
    cuts, denseCutIndices, earlyConflictDetected, hasCliffhangerEnding, hookScore,
  );
  const promptPack = buildAiLabPromptPack(
    cuts, resolvedGenre, hookScore, expectedCompletionRate, eyeFlowBalanceScore, cutRetention, personaComments,
  );

  return {
    genre: resolvedGenre,
    hookScore,
    expectedCompletionRate,
    averageRetentionPct,
    eyeFlowBalanceScore,
    cutRetention,
    highDropOffCutIndices,
    personaComments,
    improvementActions,
    promptPack,
  };
}

function splitLongBodyText(body: string, maxChunkLength = 46): readonly string[] {
  const trimmed = body.trim();
  if (trimmed.length <= maxChunkLength) return [trimmed];
  const chunks: string[] = [];
  let remaining = trimmed;

  while (remaining.length > maxChunkLength && chunks.length < 4) {
    const half = Math.floor(remaining.length / 2);
    const searchStart = Math.max(12, Math.floor(remaining.length * 0.34));
    const searchEnd = Math.min(remaining.length - 10, maxChunkLength + 4);
    let splitAt = -1;
    for (let i = Math.min(searchEnd, remaining.length - 2); i >= searchStart; i -= 1) {
      if (remaining[i] === "." || remaining[i] === "?" || remaining[i] === "!" || remaining[i] === ",") {
        splitAt = i + 1;
        break;
      }
    }
    if (splitAt === -1) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = searchStart; i <= searchEnd; i += 1) {
        if (remaining[i] === " " && Math.abs(i - half) < bestDist) {
          bestDist = Math.abs(i - half);
          splitAt = i;
        }
      }
    }
    if (splitAt <= 0 || splitAt >= remaining.length - 2) splitAt = Math.min(maxChunkLength, half);
    const head = remaining.slice(0, splitAt).trim();
    const tail = remaining.slice(splitAt).trim();
    if (!head || !tail) break;
    chunks.push(head);
    remaining = tail;
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

/** 선택한 개선 액션 1종을 채팅형 대본에 결정론적으로 반영한다. */
export function applyImprovementActionToChatScript(
  chatText: string,
  actionId: ImprovementActionId,
  genre: ReaderInsightGenre = "romance",
): ScriptImprovementResult {
  const resolvedGenre = normalizeGenre(genre);
  const lines = chatText.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines.length === 0) {
    return { nextChatText: chatText, appliedActions: [], summary: "먼저 채팅형 대본을 입력해 주세요.", changed: false };
  }

  if (actionId === "split-dialogue") {
    let splitCount = 0;
    const nextLines: string[] = [];
    for (const line of lines) {
      const parsed = parseRawLine(line);
      if (parsed.cleanText.length <= HIGH_TEXT_DENSITY_CHAR_LIMIT) {
        nextLines.push(line);
        continue;
      }
      const chunks = splitLongBodyText(parsed.cleanText);
      if (chunks.length <= 1) {
        nextLines.push(line);
        continue;
      }
      splitCount += 1;
      const prefix = parsed.speaker ? `${parsed.speaker}: ` : parsed.lineKind === "narration" ? "나레이션: " : "";
      for (const chunk of chunks) nextLines.push(`${prefix}${chunk}`);
    }
    return {
      nextChatText: nextLines.join("\n"),
      appliedActions: splitCount > 0 ? ["split-dialogue"] : [],
      summary: splitCount > 0 ? `65자 초과 대사 ${splitCount}곳을 짧은 2줄 호흡으로 나눴어요.` : "이미 모든 대사가 65자 이하로 깔끔하게 정리돼 있어요.",
      changed: splitCount > 0,
    };
  }

  if (actionId === "expand-cliffhanger-gutter") {
    const parsedBefore = parseChatScriptToPacedCuts(lines.join("\n"), resolvedGenre);
    if (parsedBefore.hasCliffhangerEnding) {
      return {
        nextChatText: lines.join("\n"),
        appliedActions: [],
        summary: "마지막 컷이 이미 클리프행어 여백(1120px / 260px)으로 설정돼 있어요.",
        changed: false,
      };
    }
    const nextLines = [...lines];
    const lastIdx = nextLines.length - 1;
    const parsedLast = parseRawLine(nextLines[lastIdx]!);
    const prefix = parsedLast.speaker ? `${parsedLast.speaker}: ` : parsedLast.lineKind === "narration" ? "나레이션: " : "";
    const endingBody = /(?:\?!|\.\.\.|…)$/u.test(parsedLast.cleanText)
      ? parsedLast.cleanText
      : `${parsedLast.cleanText.replace(/[.。]+$/u, "")}...`;
    nextLines[lastIdx] = `${prefix}[클리프행어] ${endingBody}`;
    return {
      nextChatText: nextLines.join("\n"),
      appliedActions: ["expand-cliffhanger-gutter"],
      summary: "마지막 컷에 클리프행어 강조(1120px · 여백 260px)를 적용했어요.",
      changed: true,
    };
  }

  const parsedBefore = parseChatScriptToPacedCuts(lines.join("\n"), resolvedGenre);
  const simBefore = simulateReaderRetentionAndComments(parsedBefore.cuts, resolvedGenre);
  if (parsedBefore.earlyConflictDetected && simBefore.hookScore >= 72) {
    return {
      nextChatText: lines.join("\n"),
      appliedActions: [],
      summary: "이미 초반 3컷 안에 갈등·긴장 훅이 충분히 배치돼 있어요.",
      changed: false,
    };
  }
  const hookLine = EARLY_CONFLICT_HOOK_LINES[resolvedGenre];
  const alreadyInserted = lines[0] === hookLine;
  const nextLines = alreadyInserted ? lines : [hookLine, ...lines];
  return {
    nextChatText: nextLines.join("\n"),
    appliedActions: alreadyInserted ? [] : ["frontload-early-conflict"],
    summary: alreadyInserted ? "이미 첫 화면에 갈등 훅이 반영돼 있어요." : "첫 화면(1컷)에 긴장 훅을 배치해 0~3초 이탈을 줄였어요.",
    changed: !alreadyInserted,
  };
}

/** 현재 시뮬레이션에서 권장된 모든 개선안을 한 번에 순서대로 반영한다. */
export function applyAllRecommendedImprovements(
  chatText: string,
  genre: ReaderInsightGenre = "romance",
): ScriptImprovementResult {
  const resolvedGenre = normalizeGenre(genre);
  const orderedActions: readonly ImprovementActionId[] = [
    "split-dialogue",
    "frontload-early-conflict",
    "expand-cliffhanger-gutter",
  ];
  let currentText = chatText;
  const applied: ImprovementActionId[] = [];
  const notes: string[] = [];

  for (const actionId of orderedActions) {
    const parsedStep = parseChatScriptToPacedCuts(currentText, resolvedGenre);
    const simStep = simulateReaderRetentionAndComments(parsedStep.cuts, resolvedGenre);
    if (!simStep.improvementActions.some((action) => action.id === actionId && action.recommended)) continue;
    const step = applyImprovementActionToChatScript(currentText, actionId, resolvedGenre);
    if (step.changed) {
      currentText = step.nextChatText;
      applied.push(actionId);
      notes.push(step.summary);
    }
  }
  if (applied.length === 0) {
    return { nextChatText: chatText, appliedActions: [], summary: "이미 권장된 호흡·여백·훅 기준을 모두 충족하고 있어요.", changed: false };
  }
  return { nextChatText: currentText, appliedActions: applied, summary: notes.join(" "), changed: true };
}
