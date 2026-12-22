/**
 * 24fps 시네마 셔터 개방각(`45°~360°`) 모션블러 케이던스 &
 * 작화(Sakuga) 타격 히트스톱(2~4프레임 정지 후 고속 릴리스) 애니매틱 디렉터(`.sakuga-timing.json`).
 *
 * - 선할당 `Float64Array(n * 4)` `[tension, shutterDeg, hitStopFrames, targetSpeed]` 위에서
 *   고긴장 액션·충격 컷(`tension >= 74` 또는 타격 효과음)의 셔터 개방각(`45°` 스타카토 vs `180°` 표준 vs `300°` 잔상)과
 *   24fps 기준 히트스톱 홀드 프레임을 정밀 계산하고 타임라인 호흡을 1클릭 조율한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import type { StoryMovieClip, StoryMovieTimelineState } from "./story-movie-timeline";

export interface ClipShutterSakugaSpec {
  readonly clipId: string;
  readonly cutId: string;
  readonly tensionScore: number;
  readonly shutterAngleDeg: number;
  readonly exposureTimeMsAt24Fps: number;
  readonly hitStopFramesAt24Fps: number;
  readonly recommendedSpeed: number;
  readonly cadenceRole: "staccato-impact" | "standard-180" | "dream-trail";
}

export interface ShutterSakugaTimingReport {
  readonly specs: readonly ClipShutterSakugaSpec[];
  readonly impactClipCount: number;
  readonly unaccentedImpactCount: number;
  readonly isSakugaCadenceReady: boolean;
  readonly summaryKo: string;
}

export function analyzeMovieShutterAndSakugaImpact(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): ShutterSakugaTimingReport {
  const clips = timeline.clips;
  const n = clips.length;
  if (n === 0) {
    return {
      specs: [],
      impactClipCount: 0,
      unaccentedImpactCount: 0,
      isSakugaCadenceReady: true,
      summaryKo: "셔터각·히트스톱 대기 중",
    };
  }

  const cutById = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));
  // 선할당 Float64Array(n * 4): [tension, shutterAngleDeg, hitStopFrames, recommendedSpeed]
  const buf = new Float64Array(n * 4);
  const specs: ClipShutterSakugaSpec[] = [];
  let impactClipCount = 0;
  let unaccentedImpactCount = 0;

  for (let i = 0; i < n; i += 1) {
    const clip = clips[i]!;
    const cut = cutById.get(clip.sourceCutId);
    const tension = cut?.tensionScore ?? (clip.sfxPresetId === "impact" || clip.cameraMotion === "shake" ? 84 : 52);
    const isFlashback = Boolean(cut?.isFlashback);
    const isHighImpact = tension >= 74 || clip.sfxPresetId === "impact" || cut?.effectLine === "flash";

    const shutterAngleDeg = isHighImpact ? 45 : isFlashback ? 300 : 180;
    const hitStopFrames = isHighImpact ? (tension >= 88 ? 4 : 3) : 0;
    const recommendedSpeed = isHighImpact ? 1.25 : isFlashback ? 0.88 : clip.speed;

    const base = i * 4;
    buf[base] = tension;
    buf[base + 1] = shutterAngleDeg;
    buf[base + 2] = hitStopFrames;
    buf[base + 3] = recommendedSpeed;

    if (isHighImpact) {
      impactClipCount += 1;
      if (clip.speed < 1.15 || clip.cameraMotion === "static") {
        unaccentedImpactCount += 1;
      }
    }

    const exposureTimeMsAt24Fps = Number(
      (((shutterAngleDeg / 360) * (1 / 24)) * 1000).toFixed(2),
    );
    const cadenceRole: ClipShutterSakugaSpec["cadenceRole"] = isHighImpact
      ? "staccato-impact"
      : isFlashback
        ? "dream-trail"
        : "standard-180";

    specs.push({
      clipId: clip.id,
      cutId: clip.sourceCutId,
      tensionScore: tension,
      shutterAngleDeg,
      exposureTimeMsAt24Fps,
      hitStopFramesAt24Fps: hitStopFrames,
      recommendedSpeed,
      cadenceRole,
    });
  }

  const isSakugaCadenceReady = unaccentedImpactCount === 0;
  const summaryKo = isSakugaCadenceReady
    ? `셔터·히트스톱 정합 (${impactClipCount}타격 · 45°/180°)`
    : `타격 히트스톱 보강 가능 ${unaccentedImpactCount}컷`;

  return {
    specs,
    impactClipCount,
    unaccentedImpactCount,
    isSakugaCadenceReady,
    summaryKo,
  };
}

export function applySakugaHitStopCadenceToTimeline(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): {
  readonly timeline: StoryMovieTimelineState;
  readonly updatedClipCount: number;
  readonly afterReport: ShutterSakugaTimingReport;
} {
  const before = analyzeMovieShutterAndSakugaImpact(timeline, doc);
  let updatedClipCount = 0;

  const nextClips: StoryMovieClip[] = timeline.clips.map((clip, idx) => {
    const spec = before.specs[idx];
    if (!spec || spec.cadenceRole !== "staccato-impact") return clip;

    const holdBonusSec = Number((spec.hitStopFramesAt24Fps / 24).toFixed(2));
    const nextMotion = clip.cameraMotion === "static" ? "shake" : clip.cameraMotion;
    const nextSpeed = Math.max(clip.speed, spec.recommendedSpeed);
    if (nextMotion === clip.cameraMotion && Math.abs(nextSpeed - clip.speed) < 0.01) {
      return clip;
    }
    updatedClipCount += 1;
    return {
      ...clip,
      cameraMotion: nextMotion,
      speed: Number(nextSpeed.toFixed(2)),
      durationSec: Number(Math.max(0.6, clip.durationSec + holdBonusSec).toFixed(2)),
    };
  });

  const nextTimeline: StoryMovieTimelineState = {
    ...timeline,
    clips: nextClips,
  };

  return {
    timeline: nextTimeline,
    updatedClipCount,
    afterReport: analyzeMovieShutterAndSakugaImpact(nextTimeline, doc),
  };
}

export function exportShutterSakugaTimingJson(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const report = analyzeMovieShutterAndSakugaImpact(timeline, doc);
  return JSON.stringify(
    {
      schema: "toonstudio.shutter-sakuga-impact-timing/1.0",
      projectTitle: projectTitle.trim() || "제목 없는 애니매틱",
      frameRate: 24,
      ...report,
    },
    null,
    2,
  );
}
