/**
 * Whisper 출력 구간(chunk)을 회차 전사 구간으로 바꾼다(REA 15회차, 순수 함수).
 *
 * 1. 텍스트는 앞뒤 공백을 지우고 연속 공백을 하나로 줄인다.
 * 2. 비어 있는 시각을 채운다. 시작이 없으면 앞 구간의 끝(첫 구간은 0), 끝이 없으면 다음 구간의 시작(시작보다 뒤일 때)이나
 *    오디오 길이를 쓴다. 둘 다 [0, 오디오 길이]로 자르고 끝이 시작보다 앞이면 시작에 맞춘다.
 * 3. 무음·음악 구간에서 흔한 출력을 거르고 그 수를 센다. 글자·숫자가 없는 구간, 같은 토큰이나 짧은 단위가 되풀이되는 구간,
 *    같은 문장이 3번 이상 이어질 때 두 번째부터. 2번 이어지는 것은 정상 대사일 수 있어 그대로 둔다.
 * 4. Groq 전사와 같은 정규화(normalizeTranscriptionSegments)로 정렬하고 번호를 다시 매긴다. 여기서 버려진 수도 센다.
 *
 * "알려진 환각 상투 문구" 목록으로 거르지는 않는다. 정상 대사를 지울 수 있어 실측 뒤에 정한다.
 */
import { normalizeTranscriptionSegments, type MotionWebtoonTranscriptSegment } from "../motion-webtoon-transcription";

import type { MotionWebtoonWhisperChunk } from "./motion-webtoon-whisper-worker-protocol";

export interface MotionWebtoonWhisperSegmentMapping {
  readonly segments: readonly MotionWebtoonTranscriptSegment[];
  /** 거르거나 정규화에서 버려 넣지 않은 구간 수. */
  readonly filteredCount: number;
}

interface TimedText {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const HAS_WORD = /[\p{L}\p{N}]/u;
/** 1-4자 단위가 5번 이상 되풀이되는 문자열(공백을 뺀 뒤 검사). */
const UNIT_LOOP = /^(.{1,4})\1{4,}$/u;
const TOKEN_LOOP_MIN_TOKENS = 8;
const TOKEN_LOOP_MAX_UNIQUE_RATIO = 0.3;
const UNIT_LOOP_MIN_LENGTH = 20;
/** 같은 문장이 이만큼 이어지면 첫 번째만 남긴다. */
const REPEAT_RUN_LIMIT = 3;

function cleanText(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

function isLoop(text: string): boolean {
  const tokens = text.split(" ");
  if (tokens.length >= TOKEN_LOOP_MIN_TOKENS && new Set(tokens).size / tokens.length < TOKEN_LOOP_MAX_UNIQUE_RATIO) return true;
  const compact = text.replace(/\s+/gu, "");
  return compact.length >= UNIT_LOOP_MIN_LENGTH && UNIT_LOOP.test(compact);
}

function fillTimes(chunks: readonly MotionWebtoonWhisperChunk[], durationSeconds: number): TimedText[] {
  const duration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  const clamp = (value: number): number => Math.min(Math.max(value, 0), duration);
  const timed: TimedText[] = [];
  let previousEnd = 0;
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    const start = clamp(chunk.start ?? previousEnd);
    const nextStart = index + 1 < chunks.length ? chunks[index + 1].start : null;
    const end = Math.max(start, clamp(chunk.end ?? (nextStart !== null && nextStart > start ? nextStart : duration)));
    timed.push({ start, end, text: cleanText(chunk.text) });
    previousEnd = end;
  }
  return timed;
}

export function mapMotionWebtoonWhisperChunks(
  chunks: readonly MotionWebtoonWhisperChunk[],
  durationSeconds: number,
): MotionWebtoonWhisperSegmentMapping {
  let filteredCount = 0;
  const kept: TimedText[] = [];
  let run: TimedText[] = [];
  const flushRun = (): void => {
    if (run.length >= REPEAT_RUN_LIMIT) {
      kept.push(run[0]);
      filteredCount += run.length - 1;
    } else {
      kept.push(...run);
    }
    run = [];
  };
  for (const segment of fillTimes(chunks, durationSeconds)) {
    if (!HAS_WORD.test(segment.text) || isLoop(segment.text)) {
      filteredCount += 1;
      continue;
    }
    if (run.length > 0 && run[0].text !== segment.text) flushRun();
    run.push(segment);
  }
  flushRun();
  const segments = normalizeTranscriptionSegments(kept.map(({ start, end, text }) => ({ start, end, text })));
  filteredCount += kept.length - segments.length;
  return { segments, filteredCount };
}
