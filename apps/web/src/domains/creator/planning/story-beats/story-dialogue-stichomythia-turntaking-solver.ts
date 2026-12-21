/**
 * 한국어 대사 턴테이킹(Turn-Taking) 교차 역학 · 스티코미티아(Stichomythia) 공방 템포 분석기 &
 * 연속 독점 발화 구간 리액션 비트 삽입기 · 티키타카 공방 파형(`.turntaking.svg`) 출력기.
 *
 * - 선할당 `Int32Array` 발화 테이블 `[speakerIdx, syllableLen, blockNumber]` 위에서
 *   화자 전환율($R_{\text{switch}}$)과 동일 인물 3연속 이상 독점 발화 병목을 계산한다.
 * - 대사 원문은 글자 하나 바꾸지 않고 동일 화자 연속 독점 발화 사이에 상대방 무언 리액션 비트를 삽입한다.
 */
import type { PlotrOutputFormat } from "./story-beat-types";

export interface ScriptDialogueTurnEntry {
  readonly turnIndex: number;
  readonly blockNumber: number;
  readonly speaker: string;
  readonly text: string;
  readonly syllableCount: number;
}

export interface MonologueStreakFinding {
  readonly speaker: string;
  readonly startTurnIndex: number;
  readonly streakLength: number;
  readonly blockNumber: number;
}

export interface DialogueTurnTakingReport {
  readonly turns: readonly ScriptDialogueTurnEntry[];
  readonly uniqueSpeakerCount: number;
  readonly switchingRate: number;
  readonly stichomythiaScore: number;
  readonly monologueStreaks: readonly MonologueStreakFinding[];
  readonly needsTurnPacingBreak: boolean;
  readonly summaryKo: string;
}

const CUT_HEADER_RE = /^\s*\[?\s*(?:컷|cut|장면|scene)\s*(\d+)\s*\]?/iu;
const DIALOGUE_LINE_RE = /^\s*([가-힣A-Za-z0-9_·\s]{1,18}?)\s*[:：]\s*(.+)$/u;
const STAGE_BRACKET_RE = /^\s*\[.*\]\s*$/u;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function countVisibleSyllables(text: string): number {
  const stripped = text.replace(/["'“”‘’\s.,!?…—~()[\]]+/gu, "");
  return stripped.length;
}

export function analyzeScriptTurnTakingCadence(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): DialogueTurnTakingReport {
  const lines = rawScript.split(/\r?\n/u);
  const turns: ScriptDialogueTurnEntry[] = [];
  const speakerIds = new Map<string, number>();
  // 시각 지문 브레이크가 끼어들면 연속 독점 카운트를 끊기 위해 가상 화자 토큰(-1) 경계를 기록
  const sequenceTokens: number[] = [];

  let currentBlock = 1;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cutMatch = CUT_HEADER_RE.exec(trimmed);
    if (cutMatch) {
      currentBlock = Math.max(1, Number(cutMatch[1]!));
      continue;
    }
    if (STAGE_BRACKET_RE.test(trimmed)) {
      sequenceTokens.push(-1);
      continue;
    }
    const dlgMatch = DIALOGUE_LINE_RE.exec(trimmed);
    if (dlgMatch) {
      const speaker = dlgMatch[1]!.trim();
      const text = dlgMatch[2]!.trim();
      if (speaker === "내레이션" || speaker === "해설" || speaker === "효과음" || speaker === "SFX") {
        sequenceTokens.push(-1);
        continue;
      }
      let spId = speakerIds.get(speaker);
      if (spId === undefined) {
        spId = speakerIds.size;
        speakerIds.set(speaker, spId);
      }
      const turnIdx = turns.length;
      turns.push({
        turnIndex: turnIdx,
        blockNumber: currentBlock,
        speaker,
        text,
        syllableCount: Math.max(1, countVisibleSyllables(text)),
      });
      sequenceTokens.push(turnIdx);
    } else {
      // 일반 서술 지문이 있으면 무언 행동 브레이크로 인정
      sequenceTokens.push(-1);
    }
  }

  const m = turns.length;
  if (m === 0) {
    return {
      turns: [],
      uniqueSpeakerCount: 0,
      switchingRate: 1,
      stichomythiaScore: 100,
      monologueStreaks: [],
      needsTurnPacingBreak: false,
      summaryKo: "분석할 발화 턴이 아직 없어요.",
    };
  }

  // 선할당 Int32Array: [speakerId, syllableCount, blockNumber]
  const turnBuf = new Int32Array(m * 3);
  for (let i = 0; i < m; i += 1) {
    const t = turns[i]!;
    turnBuf[i * 3] = speakerIds.get(t.speaker) ?? 0;
    turnBuf[i * 3 + 1] = t.syllableCount;
    turnBuf[i * 3 + 2] = t.blockNumber;
  }

  let switchCount = 0;
  let rapidVolleyPairs = 0;
  for (let i = 1; i < m; i += 1) {
    const prevSp = turnBuf[(i - 1) * 3]!;
    const currSp = turnBuf[i * 3]!;
    if (currSp !== prevSp) {
      switchCount += 1;
      if (turnBuf[(i - 1) * 3 + 1]! <= 26 && turnBuf[i * 3 + 1]! <= 26) {
        rapidVolleyPairs += 1;
      }
    }
  }

  // 지문 브레이크 없이 동일 화자가 연속으로 3회 이상 발화하는 독점 구간 검출
  const monologueStreaks: MonologueStreakFinding[] = [];
  let activeSpeakerId = -2;
  let activeStartTurn = 0;
  let activeRunLen = 0;

  const flushStreak = () => {
    if (activeRunLen >= 3 && activeSpeakerId >= 0) {
      const startEntry = turns[activeStartTurn]!;
      monologueStreaks.push({
        speaker: startEntry.speaker,
        startTurnIndex: activeStartTurn,
        streakLength: activeRunLen,
        blockNumber: startEntry.blockNumber,
      });
    }
    activeSpeakerId = -2;
    activeRunLen = 0;
  };

  for (const tok of sequenceTokens) {
    if (tok < 0) {
      flushStreak();
      continue;
    }
    const spId = turnBuf[tok * 3]!;
    if (spId === activeSpeakerId) {
      activeRunLen += 1;
    } else {
      flushStreak();
      activeSpeakerId = spId;
      activeStartTurn = tok;
      activeRunLen = 1;
    }
  }
  flushStreak();

  const switchingRate = m <= 1 ? 1 : Number((switchCount / (m - 1)).toFixed(3));
  const targetMinSwitch = format === "promo-shorts" || format === "cuttoon" ? 0.65 : 0.5;
  const volleyBonus = m <= 1 ? 12 : Math.round((rapidVolleyPairs / (m - 1)) * 18);
  const streakPenalty = monologueStreaks.reduce((acc, s) => acc + 18 + (s.streakLength - 3) * 6, 0);
  const switchScore = Math.round(Math.min(1, switchingRate / Math.max(0.2, targetMinSwitch)) * 84);
  const stichomythiaScore = Math.max(0, Math.min(100, switchScore + volleyBonus - streakPenalty));
  const needsTurnPacingBreak = monologueStreaks.length > 0;

  const summaryKo = needsTurnPacingBreak
    ? `동일 인물 연속 독점 발화 ${monologueStreaks.length}구간 (${monologueStreaks[0]!.speaker} ${monologueStreaks[0]!.streakLength}연속) · 화자 전환율 ${Math.round(switchingRate * 100)}%`
    : `대사 티키타카 ${stichomythiaScore}점 · 화자 전환율 ${Math.round(switchingRate * 100)}% (${speakerIds.size}인 공방 균형)`;

  return {
    turns,
    uniqueSpeakerCount: speakerIds.size,
    switchingRate,
    stichomythiaScore,
    monologueStreaks,
    needsTurnPacingBreak,
    summaryKo,
  };
}

const REACTION_BEAT_CUES: readonly string[] = [
  "[상대 리액션 비트: 굳어지는 눈매와 짧게 삼키는 숨결 클로즈업]",
  "[상대 리액션 비트: 시선을 피하지 않고 손끝에 힘을 주는 정적]",
  "[상대 리액션 비트: 미세하게 흔들리는 동공과 팽팽한 침묵의 여백]",
];

/**
 * 발화 대사 원문은 100% 보존하면서 동일 화자의 3연속 이상 독점 발화 사이에 상대 무언 리액션 비트를 교차 삽입한다.
 */
export function interleaveCounterReactionBeatsInMonologues(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): {
  readonly transformedScript: string;
  readonly insertedReactionCount: number;
  readonly beforeReport: DialogueTurnTakingReport;
  readonly afterReport: DialogueTurnTakingReport;
} {
  const beforeReport = analyzeScriptTurnTakingCadence(rawScript, format);
  if (!beforeReport.needsTurnPacingBreak) {
    return {
      transformedScript: rawScript,
      insertedReactionCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const lines = rawScript.split(/\r?\n/u);
  const outLines: string[] = [];
  let consecutiveSpeaker = "";
  let consecutiveCount = 0;
  let insertedReactionCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      outLines.push(line);
      continue;
    }
    if (CUT_HEADER_RE.test(trimmed) || STAGE_BRACKET_RE.test(trimmed)) {
      consecutiveSpeaker = "";
      consecutiveCount = 0;
      outLines.push(line);
      continue;
    }
    const dlgMatch = DIALOGUE_LINE_RE.exec(trimmed);
    if (dlgMatch) {
      const sp = dlgMatch[1]!.trim();
      if (sp === "내레이션" || sp === "해설" || sp === "효과음" || sp === "SFX") {
        consecutiveSpeaker = "";
        consecutiveCount = 0;
        outLines.push(line);
        continue;
      }
      if (sp === consecutiveSpeaker) {
        consecutiveCount += 1;
        if (consecutiveCount >= 3) {
          const cue = REACTION_BEAT_CUES[insertedReactionCount % REACTION_BEAT_CUES.length]!;
          outLines.push(cue);
          insertedReactionCount += 1;
          consecutiveCount = 1;
        }
      } else {
        consecutiveSpeaker = sp;
        consecutiveCount = 1;
      }
      outLines.push(line);
    } else {
      consecutiveSpeaker = "";
      consecutiveCount = 0;
      outLines.push(line);
    }
  }

  const transformedScript = outLines.join("\n");
  const afterReport = analyzeScriptTurnTakingCadence(transformedScript, format);
  return {
    transformedScript,
    insertedReactionCount,
    beforeReport,
    afterReport,
  };
}

export function exportDialogueTurnCadenceChartSvg(
  title: string,
  report: DialogueTurnTakingReport,
): string {
  const width = 540;
  const visibleTurns = report.turns.slice(0, 20);
  const rowH = 22;
  const height = 78 + Math.max(1, visibleTurns.length) * rowH + 16;
  const huePalette = [245, 28, 155, 305, 78];
  const speakerOrder = new Map<string, number>();

  const barsSvg = visibleTurns
    .map((turn, idx) => {
      let spRank = speakerOrder.get(turn.speaker);
      if (spRank === undefined) {
        spRank = speakerOrder.size;
        speakerOrder.set(turn.speaker, spRank);
      }
      const hue = huePalette[spRank % huePalette.length]!;
      const y = 72 + idx * rowH;
      const barW = Math.max(18, Math.min(340, turn.syllableCount * 7.5));
      const isLeft = spRank % 2 === 0;
      const x = isLeft ? 128 : 512 - barW;

      return `<g data-turn-index="${turn.turnIndex}">
  <text x="16" y="${y + 14}" font-size="10.5" font-weight="700" fill="oklch(0.88 0.02 255)">#${idx + 1} ${escapeXml(turn.speaker)}</text>
  <rect x="${x.toFixed(1)}" y="${y + 2}" width="${barW.toFixed(1)}" height="15" rx="4" fill="oklch(0.65 0.17 ${hue})" />
  <text x="${(isLeft ? x + barW + 6 : x - 6).toFixed(1)}" y="${y + 13}" text-anchor="${isLeft ? "start" : "end"}" font-size="9.5" fill="oklch(0.76 0.02 255)">${turn.syllableCount}음절</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-stichomythia-cadence-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="16" y="26" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "회차 대본")} · 스티코미티아 대사 공방 파형</text>`,
    `  <text x="16" y="44" font-size="10.5" fill="oklch(0.75 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="320" y1="62" x2="320" y2="${height - 12}" stroke="oklch(0.32 0.03 255)" stroke-dasharray="3 3" />`,
    barsSvg,
    `</svg>`,
  ].join("\n");
}
