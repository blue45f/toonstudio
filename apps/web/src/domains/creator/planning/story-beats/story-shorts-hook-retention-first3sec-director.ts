/**
 * 세로형 홍보 쇼츠 첫 3초 썸스톱(Thumb-Stop) 초동 속도 & 무한 반복 루프 이음새(Loop-Seam) 감사·조율기.
 *
 * - 선할당 `Float64Array(n * 4)` `[startSec, durationSec, startScale, endScale]` 위에서
 *   첫 `3.0초` 구간 안에 최소 2회 이상의 시각 전환 비트(`first3SecClipCount >= 2`)가 배치되었는지와
 *   마지막 클립 종점 배율이 첫 클립 시작 배율과 매끄럽게 맞물리는지(`loopSeamZoomGap <= 0.08`) 진단한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type StoryMovieClip,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface ShortsFirst3SecLoopReport {
  readonly first3SecClipCount: number;
  readonly openingClipDurationSec: number;
  readonly loopSeamZoomGap: number;
  readonly thumbStopScore: number;
  readonly isThumbStopAndLoopOptimal: boolean;
  readonly summaryKo: string;
}

function estimateClipStartEndScale(clip: StoryMovieClip): readonly [number, number] {
  if (clip.cameraMotion === "zoom-in") {
    return clip.reversed ? [1.14, 1.0] : [1.0, 1.14];
  }
  if (clip.cameraMotion === "pan-down") return [1.12, 1.12];
  if (clip.cameraMotion === "shake") return [1.05, 1.05];
  return [1.0, 1.0];
}

export function auditShortsFirst3SecAndLoopSeam(
  timeline: StoryMovieTimelineState,
): ShortsFirst3SecLoopReport {
  const clips = timeline.clips;
  const n = clips.length;
  if (n === 0) {
    return {
      first3SecClipCount: 0,
      openingClipDurationSec: 0,
      loopSeamZoomGap: 0,
      thumbStopScore: 100,
      isThumbStopAndLoopOptimal: true,
      summaryKo: "쇼츠 초동 3초 · 루프 이음새 대기 중",
    };
  }

  // 선할당 Float64Array(n * 4): [startSec, durSec, startScale, endScale]
  const buf = new Float64Array(n * 4);
  let cursor = 0;
  let first3SecClipCount = 0;

  for (let i = 0; i < n; i += 1) {
    const clip = clips[i]!;
    const dur = effectiveClipDurationSec(clip);
    const [z0, z1] = estimateClipStartEndScale(clip);
    const base = i * 4;
    buf[base] = cursor;
    buf[base + 1] = dur;
    buf[base + 2] = z0;
    buf[base + 3] = z1;
    if (cursor < 2.999) {
      first3SecClipCount += 1;
    }
    cursor += dur;
  }

  const openingClipDurationSec = Number((buf[1] ?? 0).toFixed(2));
  const firstStartZoom = buf[2] ?? 1;
  const lastEndZoom = buf[(n - 1) * 4 + 3] ?? 1;
  const loopSeamZoomGap = Number(Math.abs(lastEndZoom - firstStartZoom).toFixed(3));

  const sluggishOpening = n >= 2 && first3SecClipCount < 2;
  const harshLoopSeam = n >= 2 && loopSeamZoomGap > 0.08;
  const isThumbStopAndLoopOptimal = !sluggishOpening && !harshLoopSeam;

  let score = 100;
  if (sluggishOpening) score -= 24;
  if (openingClipDurationSec > 2.4) score -= 12;
  if (harshLoopSeam) score -= 16;
  const thumbStopScore = Math.max(30, Math.min(100, score));

  const summaryKo = isThumbStopAndLoopOptimal
    ? `첫 3초 ${first3SecClipCount}컷 타격 · 루프 편차 ${loopSeamZoomGap}`
    : `초동 3초 ${first3SecClipCount}컷(오프닝 ${openingClipDurationSec}초) · 루프 편차 ${loopSeamZoomGap}`;

  return {
    first3SecClipCount,
    openingClipDurationSec,
    loopSeamZoomGap,
    thumbStopScore,
    isThumbStopAndLoopOptimal,
    summaryKo,
  };
}

/**
 * 첫 클립을 1.45초 콜드오픈 훅 호흡으로 압축해 첫 3초 내 2컷 이상의 시각 타격을 확보하고,
 * 마지막 클립 종점 배율을 첫 클립 시작 배율(1.0)과 일치시켜 무한 재생 루프 이음새를 만든다.
 */
export function optimizeShortsFirst3SecThumbStopAndLoop(
  timeline: StoryMovieTimelineState,
): {
  readonly timeline: StoryMovieTimelineState;
  readonly afterReport: ShortsFirst3SecLoopReport;
} {
  const n = timeline.clips.length;
  if (n <= 1) {
    return {
      timeline,
      afterReport: auditShortsFirst3SecAndLoopSeam(timeline),
    };
  }

  const nextClips: StoryMovieClip[] = timeline.clips.map((clip, idx) => {
    if (idx === 0) {
      return {
        ...clip,
        durationSec: Math.min(clip.durationSec, 1.45),
        speed: 1,
        reversed: false,
        cameraMotion: "zoom-in",
      };
    }
    if (idx === 1) {
      return {
        ...clip,
        durationSec: Math.min(clip.durationSec, 1.45),
        speed: 1,
      };
    }
    if (idx === n - 1) {
      // 역방향 zoom-in(1.14 -> 1.0)으로 첫 클립 시작 배율(1.0)과 무이음 루프 형성
      return {
        ...clip,
        cameraMotion: "zoom-in",
        reversed: true,
        fadeOut: false,
      };
    }
    return clip;
  });

  const nextTimeline: StoryMovieTimelineState = {
    ...timeline,
    clips: nextClips,
  };

  return {
    timeline: nextTimeline,
    afterReport: auditShortsFirst3SecAndLoopSeam(nextTimeline),
  };
}

export function exportShortsFirst3SecLoopJson(
  title: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const report = auditShortsFirst3SecAndLoopSeam(timeline);
  return JSON.stringify(
    {
      standard: "ToonStudio-Shorts-First3Sec-LoopSeam-v1",
      title: title || doc?.title || "홍보 쇼츠",
      format: doc?.format ?? "promo-shorts",
      clipCount: timeline.clips.length,
      ...report,
    },
    null,
    2,
  );
}
