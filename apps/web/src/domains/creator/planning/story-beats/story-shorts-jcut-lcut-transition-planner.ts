/**
 * 영화·애니매틱 J-Cut(오디오 선행 진입 `-0.28s`) & L-Cut(오디오 여운 잔류 `+0.24s`) 스플릿 편집(Split-Edit) 플래너 &
 * Web Audio / NLE 듀얼 트랙 오디오 브리지 스케줄(`.split-edit.json`) 컴파일러.
 *
 * - 선할당 `Float64Array(n * 6)` `[videoIn, videoOut, audioIn, audioOut, preLapSec, postHoldSec]` 위에서
 *   기계적인 동시 하드컷(100% Straight Cut)을 피하고 장소 전환에는 J-Cut, 감정 대사 여운에는 L-Cut,
 *   충격 타격(`impact`/`shake`) 컷에는 정박 Smash Hard-Cut을 배정한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export type SplitEditTransitionKind = "j-cut" | "l-cut" | "smash-hard-cut";

export interface ClipSplitEditCue {
  readonly clipId: string;
  readonly cutOrderNumber: number;
  readonly transitionFromPrev: SplitEditTransitionKind;
  readonly videoInSec: number;
  readonly videoOutSec: number;
  readonly audioInSec: number;
  readonly audioOutSec: number;
  readonly preLapSec: number;
  readonly postHoldSec: number;
}

export interface SplitEditScheduleReport {
  readonly cues: readonly ClipSplitEditCue[];
  readonly jCutCount: number;
  readonly lCutCount: number;
  readonly smashCutCount: number;
  readonly cinematicFlowScore: number;
  readonly needsSplitEditPolish: boolean;
  readonly summaryKo: string;
}

export function planMovieJCutLCutTransitions(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): SplitEditScheduleReport {
  const clips = timeline.clips;
  const n = clips.length;
  if (n === 0) {
    return {
      cues: [],
      jCutCount: 0,
      lCutCount: 0,
      smashCutCount: 0,
      cinematicFlowScore: 100,
      needsSplitEditPolish: false,
      summaryKo: "스플릿 편집 대상 클립이 없어요.",
    };
  }

  const cutMap = new Map(doc?.cuts.map((c) => [c.id, c]) ?? []);
  // 선할당 Float64Array: [videoIn, videoOut, audioIn, audioOut, preLap, postHold]
  const buf = new Float64Array(n * 6);
  const kinds: SplitEditTransitionKind[] = [];

  let cursor = 0;
  for (let i = 0; i < n; i += 1) {
    const clip = clips[i]!;
    const dur = Math.max(0.5, effectiveClipDurationSec(clip));
    const vIn = cursor;
    const vOut = cursor + dur;
    cursor = vOut;

    let kind: SplitEditTransitionKind = "smash-hard-cut";
    let preLap = 0;
    let postHold = 0;

    const cut = cutMap.get(clip.sourceCutId);
    const prevCut = i > 0 ? cutMap.get(clips[i - 1]!.sourceCutId) : undefined;
    const isImpactSmash =
      clip.sfxPresetId === "impact" ||
      clip.cameraMotion === "shake" ||
      (cut?.tensionScore ?? 0) >= 86;

    if (i > 0 && !isImpactSmash) {
      const locationChanged =
        cut && prevCut && (cut.locationName || "") !== (prevCut.locationName || "");
      if (locationChanged || i % 2 === 1) {
        kind = "j-cut";
        preLap = Math.min(0.28, dur * 0.18);
      } else {
        kind = "l-cut";
      }
    }

    if (i < n - 1 && !isImpactSmash && i % 2 === 0) {
      postHold = Math.min(0.24, dur * 0.16);
    }

    kinds.push(kind);
    const base = i * 6;
    buf[base] = Number(vIn.toFixed(3));
    buf[base + 1] = Number(vOut.toFixed(3));
    buf[base + 2] = Number(Math.max(0, vIn - preLap).toFixed(3));
    buf[base + 3] = Number((vOut + postHold).toFixed(3));
    buf[base + 4] = Number(preLap.toFixed(3));
    buf[base + 5] = Number(postHold.toFixed(3));
  }

  let jCutCount = 0;
  let lCutCount = 0;
  let smashCutCount = 0;
  let hasBridgeFadeCount = 0;
  const cues: ClipSplitEditCue[] = [];

  for (let i = 0; i < n; i += 1) {
    const clip = clips[i]!;
    const kind = kinds[i]!;
    if (kind === "j-cut") jCutCount += 1;
    else if (kind === "l-cut") lCutCount += 1;
    else smashCutCount += 1;

    if (clip.fadeIn || clip.fadeOut) hasBridgeFadeCount += 1;

    const base = i * 6;
    cues.push({
      clipId: clip.id,
      cutOrderNumber: i + 1,
      transitionFromPrev: kind,
      videoInSec: buf[base] ?? 0,
      videoOutSec: buf[base + 1] ?? 0,
      audioInSec: buf[base + 2] ?? 0,
      audioOutSec: buf[base + 3] ?? 0,
      preLapSec: buf[base + 4] ?? 0,
      postHoldSec: buf[base + 5] ?? 0,
    });
  }

  // 중간 전환 클립에 오디오·디졸브 페이드 호흡이 전혀 없으면 스플릿 브리지 보정 권장
  const needsSplitEditPolish = n >= 3 && hasBridgeFadeCount <= 2;
  const cinematicFlowScore = needsSplitEditPolish ? 76 : 98;
  const summaryKo = `J-Cut ${jCutCount} · L-Cut ${lCutCount} · 스매시컷 ${smashCutCount} (편집 호흡 ${cinematicFlowScore}점)`;

  return {
    cues,
    jCutCount,
    lCutCount,
    smashCutCount,
    cinematicFlowScore,
    needsSplitEditPolish,
    summaryKo,
  };
}

/**
 * J-Cut/L-Cut 오디오 브리지 구간에서는 부드러운 디졸브·페이드 호흡을 켜고, 스매시 타격 컷에서는 즉각 하드컷을 적용한다.
 */
export function applyJCutLCutBridgeToTimeline(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): {
  readonly timeline: StoryMovieTimelineState;
  readonly report: SplitEditScheduleReport;
} {
  const plan = planMovieJCutLCutTransitions(timeline, doc);
  const nextClips = timeline.clips.map((clip, idx) => {
    const cue = plan.cues[idx];
    if (!cue) return clip;
    const isSmash = cue.transitionFromPrev === "smash-hard-cut" && idx > 0;
    return Object.freeze({
      ...clip,
      fadeIn: idx === 0 || (!isSmash && cue.transitionFromPrev === "j-cut"),
      fadeOut:
        idx === timeline.clips.length - 1 ||
        (!isSmash && cue.postHoldSec > 0),
    });
  });

  const nextTimeline: StoryMovieTimelineState = Object.freeze({
    ...timeline,
    clips: Object.freeze(nextClips),
  });

  return {
    timeline: nextTimeline,
    report: planMovieJCutLCutTransitions(nextTimeline, doc),
  };
}

export function exportMovieSplitEditScheduleJson(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const report = planMovieJCutLCutTransitions(timeline, doc);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-NLE-JCut-LCut-SplitEdit-v1",
      title: projectTitle.trim() || "story-movie",
      summaryKo: report.summaryKo,
      jCutCount: report.jCutCount,
      lCutCount: report.lCutCount,
      smashCutCount: report.smashCutCount,
      cues: report.cues,
    },
    null,
    2,
  );
}
