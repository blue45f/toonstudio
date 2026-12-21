/**
 * 한국어 음절·모라(받침·겹받침 조음 하중) 정독 호흡 추정기 및
 * 말풍선 과밀·설명형 독백(Info-Dump) 자동 감지 & 대사 원문 100% 보존 시각 비트 분할 엔진.
 */
import type { PlotrOutputFormat } from "./story-beat-types";

const HANGUL_BASE = 0xac00;
const HANGUL_END = 0xd7a3;

// 겹받침 종성 인덱스(ㄳ=3, ㄵ=5, ㄶ=6, ㄺ=9, ㄻ=10, ㄼ=11, ㄽ=12, ㄾ=13, ㄿ=14, ㅀ=15, ㅄ=18)
const DOUBLE_JONGSEONG_LUT = (() => {
  const lut = new Uint8Array(28);
  for (const idx of [3, 5, 6, 9, 10, 11, 12, 13, 14, 15, 18]) {
    lut[idx] = 1;
  }
  return lut;
})();

const EXPOSITION_MARKER_RE =
  /알다시피|사실은|원래부터|규칙상|정리하자면|다시\s*말해|즉\s*,|기\s*때문|설명하자면|법칙에\s*따르면/u;

const DIALOGUE_LINE_RE =
  /^\s*(?!\[컷\s*\d+\])([가-힣A-Za-z0-9_·\s]{1,16}?)\s*:\s*(.+)$/u;

const VISUAL_INTERLEAVE_CUES = Object.freeze([
  "(시선 교차 · 짧은 침묵과 손끝 클로즈업)",
  "(호흡 전환 · 상대방의 미세한 동공 흔들림 포착)",
  "(구도 전환 · 주변 공간 소품 인서트 컷)",
  "(감정 여운 · 한 박자 멈춘 뒤 이어지는 대사)",
]);

export interface KoreanDialogueTurnReadability {
  readonly lineIndex: number;
  readonly speaker: string;
  readonly text: string;
  readonly syllableCount: number;
  readonly moraicWeight: number;
  readonly closedSyllableRatio: number;
  readonly estimatedDurationSec: number;
  readonly isOverloadedBalloon: boolean;
  readonly isExpositionDump: boolean;
  readonly suggestedBubbleBreaksKo: string;
}

export interface KoreanScriptReadabilityReport {
  readonly totalSyllables: number;
  readonly totalMorae: number;
  readonly closedSyllableRatio: number;
  readonly estimatedReadDurationSec: number;
  readonly cognitiveEaseScore: number;
  readonly targetMoraePerSec: number;
  readonly overloadedBalloonCount: number;
  readonly expositionDumpCount: number;
  readonly turns: readonly KoreanDialogueTurnReadability[];
  readonly summaryKo: string;
}

function formatReadabilityThresholds(format: PlotrOutputFormat): {
  readonly targetMoraePerSec: number;
  readonly maxBalloonSyllables: number;
  readonly maxBalloonMorae: number;
} {
  if (format === "promo-shorts") {
    return { targetMoraePerSec: 6.4, maxBalloonSyllables: 26, maxBalloonMorae: 31 };
  }
  if (format === "webtoon" || format === "cuttoon") {
    return { targetMoraePerSec: 5.8, maxBalloonSyllables: 32, maxBalloonMorae: 38 };
  }
  return { targetMoraePerSec: 5.4, maxBalloonSyllables: 40, maxBalloonMorae: 47 };
}

/**
 * 단일 문자열의 한글 자모 음운 하중(음절 수·모라 가중치·받침 비율·구두점 휴지기)을 무할당 스캔으로 계산한다.
 */
export function measureKoreanTextMoraicLoad(
  text: string,
  outBuf: Float64Array,
  offset = 0,
): void {
  let syllables = 0;
  let closedSyllables = 0;
  let morae = 0;
  let pauseSec = 0;

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= HANGUL_BASE && code <= HANGUL_END) {
      const jong = (code - HANGUL_BASE) % 28;
      syllables += 1;
      if (jong === 0) {
        morae += 1.0;
      } else if ((DOUBLE_JONGSEONG_LUT[jong] ?? 0) === 1) {
        closedSyllables += 1;
        morae += 1.34;
      } else {
        closedSyllables += 1;
        morae += 1.22;
      }
    } else if (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122)
    ) {
      syllables += 1;
      morae += 0.62;
    } else if (code === 46 || code === 33 || code === 63 || code === 0x2026) {
      pauseSec += 0.24;
    } else if (code === 44 || code === 0x00b7) {
      pauseSec += 0.12;
    }
  }

  outBuf[offset] = syllables;
  outBuf[offset + 1] = closedSyllables;
  outBuf[offset + 2] = morae;
  outBuf[offset + 3] = pauseSec;
}

function stripOuterQuotes(raw: string): {
  readonly inner: string;
  readonly quotePair: readonly [string, string] | null;
} {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return { inner: trimmed.slice(1, -1).trim(), quotePair: ['"', '"'] };
  }
  if (trimmed.length >= 2 && trimmed.startsWith("“") && trimmed.endsWith("”")) {
    return { inner: trimmed.slice(1, -1).trim(), quotePair: ["“", "”"] };
  }
  return { inner: trimmed, quotePair: null };
}

function buildBubbleLineBreakPreview(text: string, targetLineChars = 13): string {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  if (words.length <= 1) return text.trim();
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= targetLineChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.join(" / ");
}

function countExplanatoryClauses(text: string): number {
  const matches = text.match(/(?:거든|잖아|때문|셈이|것이|거지|니다|어요|네요)(?:[.?!…,\s]|$)/gu);
  return matches ? matches.length : 0;
}

/**
 * 대본 전체의 한국어 음절·모라 정독 시간, 가독성 점수(0..100), 말풍선 과밀 대사 및 설명형 독백을 진단한다.
 */
export function analyzeKoreanReadabilityAndExposition(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): KoreanScriptReadabilityReport {
  const lines = rawScript.split(/\r?\n/u);
  const { targetMoraePerSec, maxBalloonSyllables, maxBalloonMorae } =
    formatReadabilityThresholds(format);

  const lineCount = lines.length;
  const metricsBuf = new Float64Array(Math.max(4, lineCount * 4));
  const scratch = new Float64Array(4);

  let totalSyllables = 0;
  let totalClosed = 0;
  let totalMorae = 0;
  let totalPauseSec = 0;
  let overloadedBalloonCount = 0;
  let expositionDumpCount = 0;
  const turns: KoreanDialogueTurnReadability[] = [];

  for (let i = 0; i < lineCount; i += 1) {
    const line = (lines[i] ?? "").trim();
    if (!line) continue;
    const dlgMatch = DIALOGUE_LINE_RE.exec(line);
    if (dlgMatch) {
      const speaker = (dlgMatch[1] ?? "").trim();
      const { inner } = stripOuterQuotes(dlgMatch[2] ?? "");
      const off = i * 4;
      measureKoreanTextMoraicLoad(inner, metricsBuf, off);
      const syl = metricsBuf[off] ?? 0;
      const closed = metricsBuf[off + 1] ?? 0;
      const mor = metricsBuf[off + 2] ?? 0;
      const pause = metricsBuf[off + 3] ?? 0;

      totalSyllables += syl;
      totalClosed += closed;
      totalMorae += mor;
      totalPauseSec += pause;

      const durSec = Number((mor / targetMoraePerSec + Math.min(1.4, pause) + 0.35).toFixed(2));
      const isOverloaded = syl > maxBalloonSyllables || mor > maxBalloonMorae;
      const isExposition =
        syl >= 28 && (EXPOSITION_MARKER_RE.test(inner) || countExplanatoryClauses(inner) >= 3);

      if (isOverloaded) overloadedBalloonCount += 1;
      if (isExposition) expositionDumpCount += 1;

      turns.push(
        Object.freeze({
          lineIndex: i,
          speaker,
          text: inner,
          syllableCount: syl,
          moraicWeight: Number(mor.toFixed(2)),
          closedSyllableRatio: syl > 0 ? Number((closed / syl).toFixed(3)) : 0,
          estimatedDurationSec: durSec,
          isOverloadedBalloon: isOverloaded,
          isExpositionDump: isExposition,
          suggestedBubbleBreaksKo: buildBubbleLineBreakPreview(inner),
        }),
      );
    } else if (!/^\[컷\s*\d+\]/u.test(line)) {
      // 지문은 시각 스캔 속도(대사 대비 2.1배 빠름)로 정독 호흡에 반영
      measureKoreanTextMoraicLoad(line, scratch, 0);
      totalSyllables += scratch[0] ?? 0;
      totalClosed += scratch[1] ?? 0;
      totalMorae += (scratch[2] ?? 0) * 0.48;
    }
  }

  const closedSyllableRatio =
    totalSyllables > 0 ? Number((totalClosed / totalSyllables).toFixed(3)) : 0;
  const estimatedReadDurationSec =
    totalSyllables === 0
      ? 0
      : Number((totalMorae / targetMoraePerSec + Math.min(8, totalPauseSec * 0.65)).toFixed(1));

  const penalty =
    overloadedBalloonCount * 13 +
    expositionDumpCount * 15 +
    Math.max(0, (closedSyllableRatio - 0.42) * 55);
  const cognitiveEaseScore =
    totalSyllables === 0 ? 100 : Math.max(18, Math.min(100, Math.round(100 - penalty)));

  const summaryKo =
    totalSyllables === 0
      ? "대본을 입력하면 음절·모라 호흡과 말풍선 가독성을 실시간 계산해요."
      : overloadedBalloonCount === 0 && expositionDumpCount === 0
        ? `정독 호흡 약 ${estimatedReadDurationSec}초 · 말풍선 모라 밀도와 대사 호흡이 쾌적해요 (${cognitiveEaseScore}점).`
        : `정독 호흡 ${estimatedReadDurationSec}초 · 과밀 말풍선 ${overloadedBalloonCount}곳 / 설명형 독백 ${expositionDumpCount}곳을 시각 비트로 나눌 수 있어요.`;

  return Object.freeze({
    totalSyllables,
    totalMorae: Number(totalMorae.toFixed(2)),
    closedSyllableRatio,
    estimatedReadDurationSec,
    cognitiveEaseScore,
    targetMoraePerSec,
    overloadedBalloonCount,
    expositionDumpCount,
    turns: Object.freeze(turns),
    summaryKo,
  });
}

function splitSpokenTextVerbatim(inner: string, maxChunkChars: number): readonly string[] {
  const sentenceParts = inner
    .split(/(?<=[.?!…])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  const pushFurtherSplit = (segment: string) => {
    if (segment.length <= maxChunkChars) {
      chunks.push(segment);
      return;
    }
    const clauseParts = segment
      .split(/(?<=,|(?:는데|지만|거든|니까|면서|아서|어서))\s+/u)
      .map((s) => s.trim())
      .filter(Boolean);
    if (clauseParts.length > 1) {
      let acc = "";
      for (const cl of clauseParts) {
        if (!acc) acc = cl;
        else if (acc.length + 1 + cl.length <= maxChunkChars) acc = `${acc} ${cl}`;
        else {
          chunks.push(acc);
          acc = cl;
        }
      }
      if (acc) chunks.push(acc);
      return;
    }
    // 어절 경계 기준 정확히 반분해 단어 변형을 원천 차단
    const words = segment.split(/\s+/u).filter(Boolean);
    if (words.length <= 1) {
      chunks.push(segment);
      return;
    }
    const mid = Math.ceil(words.length / 2);
    chunks.push(words.slice(0, mid).join(" "), words.slice(mid).join(" "));
  };

  let buffer = "";
  for (const part of sentenceParts) {
    if (!buffer) {
      if (part.length > maxChunkChars) pushFurtherSplit(part);
      else buffer = part;
    } else if (buffer.length + 1 + part.length <= maxChunkChars) {
      buffer = `${buffer} ${part}`;
    } else {
      chunks.push(buffer);
      if (part.length > maxChunkChars) {
        buffer = "";
        pushFurtherSplit(part);
      } else {
        buffer = part;
      }
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks.length > 0 ? chunks : [inner];
}

/**
 * 과밀 말풍선 및 설명형 장문 독백을 대사 원문 어절 100% 보존 조건 아래
 * 자연스러운 문장·절 호흡과 시각 리액션 지문으로 분할한다.
 */
export function splitOverloadedDialogueIntoVisualBeats(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): {
  readonly transformedScript: string;
  readonly splitTurnCount: number;
  readonly insertedBeatCount: number;
} {
  const { maxBalloonSyllables, maxBalloonMorae } = formatReadabilityThresholds(format);
  const lines = rawScript.split(/\r?\n/u);
  const scratch = new Float64Array(4);
  const outLines: string[] = [];
  let splitTurnCount = 0;
  let insertedBeatCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? "";
    const trimmed = rawLine.trim();
    const dlgMatch = DIALOGUE_LINE_RE.exec(trimmed);
    if (!dlgMatch) {
      outLines.push(rawLine);
      continue;
    }

    const speaker = (dlgMatch[1] ?? "").trim();
    const { inner, quotePair } = stripOuterQuotes(dlgMatch[2] ?? "");
    measureKoreanTextMoraicLoad(inner, scratch, 0);
    const syl = scratch[0] ?? 0;
    const mor = scratch[2] ?? 0;
    const needsSplit =
      syl > maxBalloonSyllables ||
      mor > maxBalloonMorae ||
      (syl >= 28 && EXPOSITION_MARKER_RE.test(inner));

    if (!needsSplit) {
      outLines.push(rawLine);
      continue;
    }

    const chunks = splitSpokenTextVerbatim(inner, Math.max(20, maxBalloonSyllables - 4));
    if (chunks.length <= 1) {
      outLines.push(rawLine);
      continue;
    }

    splitTurnCount += 1;
    const openQ = quotePair ? quotePair[0] : '"';
    const closeQ = quotePair ? quotePair[1] : '"';

    chunks.forEach((chunk, idx) => {
      outLines.push(`${speaker}: ${openQ}${chunk}${closeQ}`);
      if (idx < chunks.length - 1) {
        const cue = VISUAL_INTERLEAVE_CUES[(splitTurnCount + idx) % VISUAL_INTERLEAVE_CUES.length]!;
        outLines.push(cue);
        insertedBeatCount += 1;
      }
    });
  }

  return Object.freeze({
    transformedScript: outLines.join("\n"),
    splitTurnCount,
    insertedBeatCount,
  });
}

function formatPaceTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = (safe - mins * 60).toFixed(1).padStart(4, "0");
  return `${String(mins).padStart(2, "0")}:${rem}`;
}

function escapeMarkdownTableCell(value: string): string {
  return value
    .replace(/\\/gu, "\\\\")
    .replace(/\|/gu, "\\|")
    .replace(/\r?\n/gu, " ");
}

/**
 * 성우 테이블리딩 및 웹툰 식자(레터링) 줄바꿈 검수용 한국어 모라 호흡 큐시트(`.md`)를 출고한다.
 */
export function exportKoreanReadingPaceCueMarkdown(
  title: string,
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): string {
  const report = analyzeKoreanReadabilityAndExposition(rawScript, format);
  const cleanTitle = title.trim() || "제목 없는 회차";
  const rows: string[] = [
    `# ${cleanTitle} — 한국어 음절·모라 식자 & 정독 호흡 큐시트`,
    "",
    `- **가독성 지수**: ${report.cognitiveEaseScore} / 100점`,
    `- **총 음절 / 모라 하중**: ${report.totalSyllables}음절 / ${report.totalMorae}모라 (받침 비율 ${Math.round(report.closedSyllableRatio * 100)}%)`,
    `- **예상 정독·낭독 시간**: ${report.estimatedReadDurationSec}초 (목표 ${report.targetMoraePerSec}모라/초)`,
    `- **과밀 말풍선 / 설명형 독백**: ${report.overloadedBalloonCount}곳 / ${report.expositionDumpCount}곳`,
    "",
    "| 누적 시각 | 화자 | 음절·모라 | 진단 | 권장 식자 줄바꿈 (`/`) |",
    "| --- | --- | --- | --- | --- |",
  ];

  let cursorSec = 0;
  for (const turn of report.turns) {
    const startLabel = formatPaceTimestamp(cursorSec);
    cursorSec += turn.estimatedDurationSec;
    const flags: string[] = [];
    if (turn.isOverloadedBalloon) flags.push("말풍선 과밀");
    if (turn.isExpositionDump) flags.push("설명 과부하");
    const statusLabel = flags.length > 0 ? flags.join("·") : "적정 호흡";
    const escapedSpeaker = escapeMarkdownTableCell(turn.speaker);
    const escapedPreview = escapeMarkdownTableCell(turn.suggestedBubbleBreaksKo);
    rows.push(
      `| ${startLabel} | ${escapedSpeaker} | ${turn.syllableCount}자 (${turn.moraicWeight}m) | ${statusLabel} | ${escapedPreview} |`,
    );
  }

  return rows.join("\n");
}
