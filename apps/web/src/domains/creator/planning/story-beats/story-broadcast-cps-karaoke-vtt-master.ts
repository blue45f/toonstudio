/**
 * 글로벌 OTT·방송 송출 자막 가독 속도(CPS <= 16자/초 · 최소 노출 20프레임 · 24fps 컷 경계 2프레임 가드밴드) 감사기,
 * 과속 자막 시간폭 자동 이완(CPS Auto-Relaxer) 및
 * 한국어 음절·모라(받침 하중) 비례 어절 타임태그 내장 Enhanced Karaoke WebVTT(`.karaoke.vtt`) 컴파일러.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface BroadcastSubtitleCueDiagnostic {
  readonly cueIndex: number;
  readonly clipId: string | null;
  readonly speaker: string;
  readonly beginSec: number;
  readonly endSec: number;
  readonly charCount: number;
  readonly charsPerSecond: number;
  readonly exceedsBroadcastCpsLimit: boolean;
}

export interface BroadcastKaraokeVttResult {
  readonly karaokeVtt: string;
  readonly cueCount: number;
  readonly wordTimestampTagCount: number;
  readonly maxCharsPerSecond: number;
  readonly violationCueCount: number;
  readonly guardbandFramesAt24Fps: number;
  readonly diagnostics: readonly BroadcastSubtitleCueDiagnostic[];
}

const FPS = 24;
const TWO_FRAME_GUARDBAND_SEC = 2 / FPS;
const MIN_CUE_DURATION_SEC = 20 / FPS;
const MAX_KOREAN_BROADCAST_CPS = 16.0;

function formatWebVttTimestamp(secRaw: number): string {
  const safe = Math.max(0, secRaw);
  const totalMs = Math.round(safe * 1000);
  const hh = Math.floor(totalMs / 3_600_000);
  const mm = Math.floor((totalMs % 3_600_000) / 60_000);
  const ss = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

/** 한국어 어절의 발화 모라(받침 종성 +0.35, 문장부호 휴지 +0.65) 하중을 계산한다. */
function computeTokenMoraWeight(token: string): number {
  let weight = 0;
  for (let i = 0; i < token.length; i += 1) {
    const code = token.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const jong = (code - 0xac00) % 28;
      weight += jong === 0 ? 1.0 : 1.35;
    } else if (/[.,!?;:…]/u.test(token[i] ?? "")) {
      weight += 0.65;
    } else {
      weight += 0.75;
    }
  }
  return Math.max(0.5, weight);
}

function splitSpeakerAndUtterance(rawSubtitle: string): {
  readonly speaker: string;
  readonly text: string;
} {
  const m = /^([^:]{1,14}):\s*(.+)$/u.exec(rawSubtitle.trim());
  if (!m) return { speaker: "나레이션", text: rawSubtitle.trim() };
  return {
    speaker: (m[1] ?? "화자").trim(),
    text: (m[2] ?? "").trim().replace(/^["']|["']$/gu, ""),
  };
}

function sanitizeVttCueText(raw: string): string {
  return raw.replaceAll("--!>", "-").replaceAll("-->", "-").replace(/[<>]/gu, "").trim();
}

/**
 * 무비 타임라인 자막을 24fps 하드 컷 경계 2프레임(83ms) 가드밴드와 한국어 모라 비례 어절 타임태그로 정렬해
 * 표준 Enhanced Karaoke WebVTT(`<v 화자>어절1 <00:00:01.240><c>어절2</c>`)로 컴파일한다.
 */
export function compileBroadcastKaraokeWebVtt(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): BroadcastKaraokeVttResult {
  void doc;
  const blocks: string[] = [
    "WEBVTT",
    `NOTE ToonStudio Broadcast Karaoke Timed-Text (${sanitizeVttCueText(projectTitle || "Episode")} · 24fps 2f-Guardband)`,
    "",
    "STYLE",
    "::cue(c.past) { opacity: 1; }",
    "",
  ];

  const diagnostics: BroadcastSubtitleCueDiagnostic[] = [];
  let cursorSec = 0;
  let maxCps = 0;
  let violationCueCount = 0;
  let wordTimestampTagCount = 0;

  timeline.clips.forEach((clip) => {
    const dur = effectiveClipDurationSec(clip);
    const clipStart = cursorSec;
    const clipEnd = cursorSec + dur;
    cursorSec = clipEnd;

    if (!clip.cutSubtitleKo.trim()) return;
    const { speaker, text } = splitSpeakerAndUtterance(clip.cutSubtitleKo);
    const cleanText = sanitizeVttCueText(text);
    if (!cleanText) return;

    const rawBegin = clipStart + TWO_FRAME_GUARDBAND_SEC;
    const maxAllowedEnd = Math.max(rawBegin + 0.25, clipEnd - TWO_FRAME_GUARDBAND_SEC);
    const cueBegin = Number(rawBegin.toFixed(3));
    const cueEnd = Number(Math.min(clipEnd, Math.max(rawBegin + MIN_CUE_DURATION_SEC, maxAllowedEnd)).toFixed(3));
    const cueSpan = Math.max(0.25, cueEnd - cueBegin);

    const visibleChars = cleanText.replace(/\s+/gu, "").length;
    const cps = Number((visibleChars / cueSpan).toFixed(2));
    if (cps > maxCps) maxCps = cps;
    const exceeds = cps > MAX_KOREAN_BROADCAST_CPS;
    if (exceeds) violationCueCount += 1;

    // 선할당 Float64Array로 어절별 모라 가중 인라인 타임태그 계산
    const tokens = cleanText.split(/\s+/u).filter(Boolean);
    const weights = new Float64Array(tokens.length);
    let weightSum = 0;
    for (let i = 0; i < tokens.length; i += 1) {
      const w = computeTokenMoraWeight(tokens[i]!);
      weights[i] = w;
      weightSum += w;
    }

    const karaokeParts: string[] = [];
    let wordCursor = cueBegin;
    for (let i = 0; i < tokens.length; i += 1) {
      const share = (weights[i]! / Math.max(1e-6, weightSum)) * cueSpan;
      if (i === 0) {
        karaokeParts.push(tokens[i]!);
      } else {
        wordTimestampTagCount += 1;
        karaokeParts.push(`<${formatWebVttTimestamp(wordCursor)}><c>${tokens[i]!}</c>`);
      }
      wordCursor += share;
    }

    const cueIdx = diagnostics.length + 1;
    diagnostics.push({
      cueIndex: cueIdx,
      clipId: clip.id,
      speaker,
      beginSec: cueBegin,
      endSec: cueEnd,
      charCount: visibleChars,
      charsPerSecond: cps,
      exceedsBroadcastCpsLimit: exceeds,
    });

    const safeSpeaker = sanitizeVttCueText(speaker) || "나레이션";
    blocks.push(
      `cue-${cueIdx}`,
      `${formatWebVttTimestamp(cueBegin)} --> ${formatWebVttTimestamp(cueEnd)} line:86% position:50% align:center`,
      `<v ${safeSpeaker}>${karaokeParts.join(" ")}</v>`,
      "",
    );
  });

  timeline.globalSubtitles.forEach((gsub) => {
    const clean = sanitizeVttCueText(gsub.textKo);
    if (!clean) return;
    const cueIdx = diagnostics.length + 1;
    const span = Math.max(0.5, gsub.endSec - gsub.startSec);
    const chars = clean.replace(/\s+/gu, "").length;
    const cps = Number((chars / span).toFixed(2));
    if (cps > maxCps) maxCps = cps;
    const exceeds = cps > MAX_KOREAN_BROADCAST_CPS;
    if (exceeds) violationCueCount += 1;

    diagnostics.push({
      cueIndex: cueIdx,
      clipId: null,
      speaker: "전역자막",
      beginSec: gsub.startSec,
      endSec: gsub.endSec,
      charCount: chars,
      charsPerSecond: cps,
      exceedsBroadcastCpsLimit: exceeds,
    });

    blocks.push(
      `cue-${cueIdx}`,
      `${formatWebVttTimestamp(gsub.startSec)} --> ${formatWebVttTimestamp(gsub.endSec)} line:12% position:50% align:center`,
      clean,
      "",
    );
  });

  return {
    karaokeVtt: blocks.join("\n"),
    cueCount: diagnostics.length,
    wordTimestampTagCount,
    maxCharsPerSecond: maxCps,
    violationCueCount,
    guardbandFramesAt24Fps: 2,
    diagnostics,
  };
}

/**
 * 방송 가독 속도(`16 CPS`)를 초과하는 과속 대사 클립의 재생 길이를 최소 가독 안전 길이로 자동 이완한다.
 */
export function relaxTimelineForBroadcastCpsCompliance(
  timeline: StoryMovieTimelineState,
): {
  readonly nextTimeline: StoryMovieTimelineState;
  readonly relaxedClipCount: number;
  readonly afterCompile: BroadcastKaraokeVttResult;
} {
  let relaxedClipCount = 0;
  const nextClips = timeline.clips.map((clip) => {
    if (!clip.cutSubtitleKo.trim()) return clip;
    const { text } = splitSpeakerAndUtterance(clip.cutSubtitleKo);
    const visibleChars = sanitizeVttCueText(text).replace(/\s+/gu, "").length;
    if (visibleChars === 0) return clip;

    const minSafeEffSec =
      Math.max(MIN_CUE_DURATION_SEC, visibleChars / MAX_KOREAN_BROADCAST_CPS) +
      TWO_FRAME_GUARDBAND_SEC * 2 +
      0.06;
    const currEffSec = effectiveClipDurationSec(clip);
    if (currEffSec >= minSafeEffSec) return clip;

    relaxedClipCount += 1;
    const safeSpeed = Math.max(0.25, Math.min(4, clip.speed));
    const neededDuration = Number(Math.min(18, Math.ceil(minSafeEffSec * safeSpeed * 10) / 10).toFixed(1));
    return Object.freeze({
      ...clip,
      durationSec: neededDuration,
    });
  });

  const nextTimeline: StoryMovieTimelineState = {
    ...timeline,
    clips: Object.freeze(nextClips),
  };

  return {
    nextTimeline,
    relaxedClipCount,
    afterCompile: compileBroadcastKaraokeWebVtt("Broadcast Relaxed", nextTimeline),
  };
}

export interface VerifiedKaraokeVttSummary {
  readonly valid: boolean;
  readonly cueArrowCount: number;
  readonly voiceSpanCount: number;
  readonly inlineTimestampCount: number;
  readonly monotonicTimestamps: boolean;
}

/** 생성된 `.karaoke.vtt` 문서의 헤더·큐 타임스탬프 단조 증가성·`<v>` 및 인라인 타임태그 구조를 검증한다. */
export function verifyKaraokeWebVttDocument(vttText: string): VerifiedKaraokeVttSummary {
  const startsClean = vttText.startsWith("WEBVTT");
  const arrowLines = vttText.split("\n").filter((ln) => ln.includes("-->"));
  const voiceMatches = vttText.match(/<v\s+[^>]+>/gu) ?? [];
  const inlineMatches = vttText.match(/<\d{2}:\d{2}:\d{2}\.\d{3}><c>/gu) ?? [];

  let monotonic = true;
  let prevStart = -1;
  for (const ln of arrowLines) {
    const m = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})\.(\d{3})/u.exec(ln.trim());
    if (!m) {
      monotonic = false;
      continue;
    }
    const t0 = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
    const t1 = Number(m[5]) * 3600 + Number(m[6]) * 60 + Number(m[7]) + Number(m[8]) / 1000;
    if (t1 <= t0 || t0 < prevStart - 1e-4) monotonic = false;
    prevStart = t0;
  }

  return {
    valid: startsClean && arrowLines.length > 0 && monotonic,
    cueArrowCount: arrowLines.length,
    voiceSpanCount: voiceMatches.length,
    inlineTimestampCount: inlineMatches.length,
    monotonicTimestamps: monotonic,
  };
}
