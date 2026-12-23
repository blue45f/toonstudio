/**
 * 한국어 6단계 상대높임법(합쇼체 · 해요체 · 하오체 · 하게체 · 해체 · 해라체) 화자→청자 쌍별(Dyadic) 호응 행렬 &
 * 감정 급변 단서 없는 존비어 혼선(Register Drift) 검출·연기 지문 주석 보강기 및 높임법 매트릭스(`.register.tsv`) 출력기.
 *
 * - 선할당 `Int32Array(S * S * 6)` 3차원 화자×청자×어미 텐서 위에서
 *   동일 인물 쌍 사이의 비일관적 어미 급변(예: 해요체↔해체 무단 혼용)을 대사 손실 없이 진단한다.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { PlotrOutputFormat } from "./story-beat-types";

export type KoreanSpeechLevelId =
  | "hapsyo"
  | "haeyo"
  | "hao"
  | "hage"
  | "hae"
  | "haera";

export interface DyadicRegisterDrift {
  readonly lineIndex: number;
  readonly speaker: string;
  readonly listener: string;
  readonly dominantLevel: KoreanSpeechLevelId;
  readonly driftedLevel: KoreanSpeechLevelId;
  readonly utterancePreview: string;
}

export interface KoreanHonorificMatrixReport {
  readonly speakers: readonly string[];
  readonly totalClassifiedUtterances: number;
  readonly drifts: readonly DyadicRegisterDrift[];
  readonly registerConsistencyScore: number;
  readonly needsRegisterAnnotation: boolean;
  readonly summaryKo: string;
}

export const SPEECH_LEVEL_LABEL_KO: Readonly<Record<KoreanSpeechLevelId, string>> =
  Object.freeze({
    hapsyo: "합쇼체",
    haeyo: "해요체",
    hao: "하오체",
    hage: "하게체",
    hae: "해체",
    haera: "해라체",
  });

const LEVEL_INDEX: Readonly<Record<KoreanSpeechLevelId, number>> = Object.freeze({
  hapsyo: 0,
  haeyo: 1,
  hao: 2,
  hage: 3,
  hae: 4,
  haera: 5,
});

const INDEX_TO_LEVEL: readonly KoreanSpeechLevelId[] = [
  "hapsyo",
  "haeyo",
  "hao",
  "hage",
  "hae",
  "haera",
];

const DIALOGUE_LINE_RE = /^\s*([가-힣A-Za-z0-9_·\s]{1,16})\s*[:：]\s*(.+)$/u;
const EMOTIONAL_SHIFT_CUE_RE =
  /분노|배신|폭발|본색|비웃|격앙|속삭|일갈|싸늘|돌변|반말|경어\s*해제|감정\s*전환/u;

export function classifyKoreanSpeechLevel(utteranceRaw: string): KoreanSpeechLevelId | null {
  const clean = utteranceRaw
    .replace(/^["'“”‘’]+|["'“”‘’]+$/gu, "")
    .replace(/[.!?…~,\s]+$/gu, "")
    .trim();
  if (!clean) return null;

  if (/(?:습니다|ㅂ니다|습니까|ㅂ니까|시오|소서|십니다|시죠)$/u.test(clean)) {
    return "hapsyo";
  }
  if (/(?:어요|아요|여요|예요|이에요|네요|군요|잖아요|할게요|볼게요|드릴게요|세요|시죠|죠|요)$/u.test(clean)) {
    return "haeyo";
  }
  if (/(?:하오|겠소|있소|없소|고맙소|좋소|맞소|그렇소|반갑소|옳소|이오|아니오|마오|보오|구려)$/u.test(clean)) {
    return "hao";
  }
  if (/(?:하게|하네|겠네|있네|없네|보게|주게|인가)$/u.test(clean)) {
    return "hage";
  }
  if (/(?:한다|는다|았다|었다|였다|겠다|[가-힣]다|느냐|거라|어라|아라|리라|구나|도다|냐)$/u.test(clean)) {
    return "haera";
  }
  if (/[가-힣]$/u.test(clean)) {
    return "hae";
  }
  return null;
}

function isFormalTier(level: KoreanSpeechLevelId): boolean {
  return level === "hapsyo" || level === "haeyo" || level === "hao";
}

interface ParsedTurn {
  readonly lineIndex: number;
  readonly speaker: string;
  readonly listener: string;
  readonly utterance: string;
  readonly level: KoreanSpeechLevelId;
  readonly hasShiftCueNearby: boolean;
}

function parseDialogueTurns(rawScript: string): {
  readonly speakers: readonly string[];
  readonly turns: readonly ParsedTurn[];
} {
  const lines = rawScript.split(/\r?\n/u);
  const rawTurns: {
    readonly lineIndex: number;
    readonly speaker: string;
    readonly utterance: string;
    readonly level: KoreanSpeechLevelId;
    readonly prevContext: string;
  }[] = [];
  const speakerSet = new Set<string>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (/^\s*\[컷/u.test(line)) continue;
    const m = DIALOGUE_LINE_RE.exec(line);
    if (!m) continue;
    const speaker = (m[1] ?? "").trim();
    const utterance = (m[2] ?? "").trim();
    if (!speaker || speaker === "내레이션" || speaker === "해설") continue;
    const level = classifyKoreanSpeechLevel(utterance);
    if (!level) continue;
    speakerSet.add(speaker);
    const prevContext = `${lines[Math.max(0, i - 1)] ?? ""} ${line}`;
    rawTurns.push({ lineIndex: i, speaker, utterance, level, prevContext });
  }

  const speakers = Array.from(speakerSet);
  const turns: ParsedTurn[] = [];

  for (let t = 0; t < rawTurns.length; t += 1) {
    const curr = rawTurns[t]!;
    let listener = "";
    for (let back = t - 1; back >= 0; back -= 1) {
      if (rawTurns[back]!.speaker !== curr.speaker) {
        listener = rawTurns[back]!.speaker;
        break;
      }
    }
    if (!listener) {
      for (let fwd = t + 1; fwd < rawTurns.length; fwd += 1) {
        if (rawTurns[fwd]!.speaker !== curr.speaker) {
          listener = rawTurns[fwd]!.speaker;
          break;
        }
      }
    }
    if (!listener) continue;
    turns.push({
      lineIndex: curr.lineIndex,
      speaker: curr.speaker,
      listener,
      utterance: curr.utterance,
      level: curr.level,
      hasShiftCueNearby: EMOTIONAL_SHIFT_CUE_RE.test(curr.prevContext),
    });
  }

  return { speakers, turns };
}

export function auditKoreanHonorificRegisterMatrix(
  rawScript: string,
  _format: PlotrOutputFormat = "webtoon",
): KoreanHonorificMatrixReport {
  const { speakers, turns } = parseDialogueTurns(rawScript);
  const sCount = speakers.length;
  if (sCount < 2 || turns.length === 0) {
    return {
      speakers,
      totalClassifiedUtterances: turns.length,
      drifts: [],
      registerConsistencyScore: 100,
      needsRegisterAnnotation: false,
      summaryKo: "존비어 호응 정상 (대화 쌍 부족 또는 단일 화법)",
    };
  }

  const idxBySpeaker = new Map<string, number>();
  speakers.forEach((s, idx) => idxBySpeaker.set(s, idx));

  // 선할당 Int32Array: [speakerIdx * sCount * 6 + listenerIdx * 6 + levelIdx]
  const tensor = new Int32Array(sCount * sCount * 6);
  for (const turn of turns) {
    const si = idxBySpeaker.get(turn.speaker);
    const li = idxBySpeaker.get(turn.listener);
    if (si === undefined || li === undefined) continue;
    const cell = (si * sCount + li) * 6 + LEVEL_INDEX[turn.level];
    tensor[cell] = (tensor[cell] ?? 0) + 1;
  }

  // 각 (speaker -> listener) 쌍의 주류 어미 등급 추출
  const dominantByPair = new Int32Array(sCount * sCount).fill(-1);
  for (let s = 0; s < sCount; s += 1) {
    for (let l = 0; l < sCount; l += 1) {
      if (s === l) continue;
      let bestLevel = -1;
      let bestCount = 0;
      const base = (s * sCount + l) * 6;
      for (let k = 0; k < 6; k += 1) {
        const cnt = tensor[base + k] ?? 0;
        if (cnt > bestCount) {
          bestCount = cnt;
          bestLevel = k;
        }
      }
      dominantByPair[s * sCount + l] = bestLevel;
    }
  }

  const drifts: DyadicRegisterDrift[] = [];
  for (const turn of turns) {
    if (turn.hasShiftCueNearby) continue;
    const si = idxBySpeaker.get(turn.speaker);
    const li = idxBySpeaker.get(turn.listener);
    if (si === undefined || li === undefined) continue;
    const domIdx = dominantByPair[si * sCount + li] ?? -1;
    if (domIdx < 0) continue;
    const domLevel = INDEX_TO_LEVEL[domIdx]!;
    // 존댓말(합쇼/해요/하오) ↔ 반말(해/해라) 급변이 감정 전환 지문 없이 발생한 경우만 적발
    if (isFormalTier(domLevel) !== isFormalTier(turn.level)) {
      drifts.push({
        lineIndex: turn.lineIndex,
        speaker: turn.speaker,
        listener: turn.listener,
        dominantLevel: domLevel,
        driftedLevel: turn.level,
        utterancePreview: turn.utterance.slice(0, 28),
      });
    }
  }

  const registerConsistencyScore = Math.max(0, Math.min(100, 100 - drifts.length * 18));
  const needsRegisterAnnotation = drifts.length > 0;
  const summaryKo = needsRegisterAnnotation
    ? `존비어 급변 주의 ${drifts.length}곳 (높임법 일관성 ${registerConsistencyScore}점)`
    : `화자·청자 존비어 호응 ${registerConsistencyScore}점 (${turns.length}문장 검증)`;

  return {
    speakers,
    totalClassifiedUtterances: turns.length,
    drifts,
    registerConsistencyScore,
    needsRegisterAnnotation,
    summaryKo,
  };
}

/**
 * 대사 원문은 단 한 글자도 바꾸지 않고, 존비어 급변 직전 줄에 의도된 감정 전환 연기 지문을 주석으로 보강한다.
 */
export function annotateIntentionalRegisterShifts(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): {
  readonly transformedScript: string;
  readonly annotatedCount: number;
  readonly afterReport: KoreanHonorificMatrixReport;
} {
  const before = auditKoreanHonorificRegisterMatrix(rawScript, format);
  if (before.drifts.length === 0) {
    return {
      transformedScript: rawScript,
      annotatedCount: 0,
      afterReport: before,
    };
  }

  const driftByLine = new Map<number, DyadicRegisterDrift>();
  for (const d of before.drifts) {
    driftByLine.set(d.lineIndex, d);
  }

  const lines = rawScript.split(/\r?\n/u);
  const out: string[] = [];
  let annotatedCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const drift = driftByLine.get(i);
    if (drift) {
      out.push(
        resolveJosa(`[감정 전환 지문: ${drift.speaker}, ${drift.listener}을(를) 향한 거리감을 허물며 ${SPEECH_LEVEL_LABEL_KO[drift.dominantLevel]}에서 ${SPEECH_LEVEL_LABEL_KO[drift.driftedLevel]}로 어조가 돌변한다.]`),
      );
      annotatedCount += 1;
    }
    out.push(lines[i] ?? "");
  }

  const transformedScript = out.join("\n");
  return {
    transformedScript,
    annotatedCount,
    afterReport: auditKoreanHonorificRegisterMatrix(transformedScript, format),
  };
}

export function exportKoreanHonorificMatrixTsv(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): string {
  const { speakers, turns } = parseDialogueTurns(rawScript);
  const report = auditKoreanHonorificRegisterMatrix(rawScript, format);
  const header = [
    "speaker",
    "listener",
    "utterance_count",
    "dominant_register",
    "drift_count",
  ].join("\t");

  const rows: string[] = [];
  for (const sp of speakers) {
    for (const ls of speakers) {
      if (sp === ls) continue;
      const pairTurns = turns.filter((t) => t.speaker === sp && t.listener === ls);
      if (pairTurns.length === 0) continue;
      const counts = new Map<KoreanSpeechLevelId, number>();
      for (const pt of pairTurns) {
        counts.set(pt.level, (counts.get(pt.level) ?? 0) + 1);
      }
      let dom: KoreanSpeechLevelId = "haeyo";
      let max = 0;
      for (const [lvl, cnt] of counts) {
        if (cnt > max) {
          max = cnt;
          dom = lvl;
        }
      }
      const driftCnt = report.drifts.filter(
        (d) => d.speaker === sp && d.listener === ls,
      ).length;
      rows.push(
        [sp, ls, pairTurns.length, SPEECH_LEVEL_LABEL_KO[dom], driftCnt].join("\t"),
      );
    }
  }

  return [header, ...rows].join("\n");
}
