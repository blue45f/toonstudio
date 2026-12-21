/**
 * 모션 웹툰 · 애니매틱용 Ken Burns 2.5D 로밍 카메라(교차 팬·줌 시퀀서 & 무여백 오버스캔 클램핑) 솔버 및
 * W3C Web Animations API(WAAPI) 키프레임 번들(`.keyframes.json`) 컴파일러.
 *
 * - 연속된 클립이 동일한 카메라 모션(`zoom-in` 연속 등)을 반복해 시청자 멀미(Optokinetic Monotony)를 유발하는 현상을
 *   서사 텐션·컷 카메라 사이드 기반 교차 모션 시퀀싱으로 자동 해소한다.
 * - 모든 키프레임 `(scale, txPct, tyPct)`에서 뷰포트 검은 테두리 노출이 수학적으로 0%가 되도록
 *   오버스캔 안전 부등식(`|txPct| <= ((scale - 1) / (2 * scale)) * 100`)을 선할당 `Float64Array`로 강제한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type MovieCameraMotionId,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface WaapiClipKeyframePair {
  readonly clipId: string;
  readonly sourceCutId: string;
  readonly startSec: number;
  readonly durationSec: number;
  readonly cameraMotion: MovieCameraMotionId;
  readonly easing: string;
  readonly keyframes: readonly [
    { readonly offset: 0; readonly transform: string; readonly opacity: number },
    { readonly offset: 1; readonly transform: string; readonly opacity: number },
  ];
  readonly overscanBorderSafe: boolean;
}

export interface KenBurnsWaapiBundleReport {
  readonly monotonousRunCount: number;
  readonly allOverscanSafe: boolean;
  readonly totalDurationSec: number;
  readonly clipAnimations: readonly WaapiClipKeyframePair[];
  readonly waapiJson: string;
  readonly summaryKo: string;
}

function clampToSafeOverscanPct(rawPct: number, scale: number): number {
  const safeScale = Math.max(1.0, scale);
  const maxPct = ((safeScale - 1) / (2 * safeScale)) * 100 - 0.05;
  const bound = Math.max(0, maxPct);
  return Number(Math.max(-bound, Math.min(bound, rawPct)).toFixed(2));
}

/**
 * 현재 무비 타임라인의 카메라 모션 단조 반복 구간을 진단하고, 무여백 오버스캔이 보장된
 * W3C WAAPI 호환 CSS `transform` 키프레임 시퀀스를 선할당 `Float64Array`로 컴파일한다.
 */
export function compileKenBurnsWaapiKeyframes(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): KenBurnsWaapiBundleReport {
  const n = timeline.clips.length;
  const cutById = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));

  // [scale0, tx0, ty0, scale1, tx1, ty1] × n 선할당
  const traj = new Float64Array(n * 6);
  let monotonousRunCount = 0;

  for (let i = 0; i < n; i += 1) {
    const clip = timeline.clips[i]!;
    if (i > 0 && clip.cameraMotion === timeline.clips[i - 1]!.cameraMotion && clip.cameraMotion !== "static") {
      monotonousRunCount += 1;
    }

    const cut = cutById.get(clip.sourceCutId);
    const sideBias = cut?.cameraSide === "left" ? -1 : cut?.cameraSide === "right" ? 1 : (i % 2 === 0 ? -1 : 1);
    const base = i * 6;

    let s0: number;
    let s1: number;
    let x0: number;
    let y0: number;
    let x1: number;
    let y1: number;

    if (clip.cameraMotion === "zoom-in") {
      s0 = 1.02;
      s1 = 1.16;
      x0 = 0;
      y0 = 0;
      x1 = clampToSafeOverscanPct(-sideBias * 3.6, s1);
      y1 = clampToSafeOverscanPct(-1.8, s1);
    } else if (clip.cameraMotion === "pan-down") {
      s0 = 1.14;
      s1 = 1.14;
      x0 = clampToSafeOverscanPct(sideBias * 1.4, s0);
      y0 = clampToSafeOverscanPct(4.8, s0);
      x1 = clampToSafeOverscanPct(-sideBias * 1.4, s1);
      y1 = clampToSafeOverscanPct(-4.8, s1);
    } else if (clip.cameraMotion === "shake") {
      s0 = 1.08;
      s1 = 1.12;
      x0 = clampToSafeOverscanPct(sideBias * 2.2, s0);
      y0 = clampToSafeOverscanPct(1.2, s0);
      x1 = 0;
      y1 = 0;
    } else {
      // static 클립도 미세 호흡 드리프트(1.00 -> 1.03)를 부여해 정지 화면 경직 방지
      s0 = 1.0;
      s1 = 1.03;
      x0 = 0;
      y0 = 0;
      x1 = clampToSafeOverscanPct(sideBias * 0.8, s1);
      y1 = 0;
    }

    traj[base] = s0;
    traj[base + 1] = x0;
    traj[base + 2] = y0;
    traj[base + 3] = s1;
    traj[base + 4] = x1;
    traj[base + 5] = y1;
  }

  const clipAnimations: WaapiClipKeyframePair[] = [];
  let cursorSec = 0;
  let allOverscanSafe = true;

  for (let i = 0; i < n; i += 1) {
    const clip = timeline.clips[i]!;
    const dur = effectiveClipDurationSec(clip);
    const base = i * 6;
    const s0 = traj[base]!;
    const x0 = traj[base + 1]!;
    const y0 = traj[base + 2]!;
    const s1 = traj[base + 3]!;
    const x1 = traj[base + 4]!;
    const y1 = traj[base + 5]!;

    const limit0 = ((s0 - 1) / (2 * s0)) * 100 + 1e-6;
    const limit1 = ((s1 - 1) / (2 * s1)) * 100 + 1e-6;
    const safe =
      s0 >= 1 &&
      s1 >= 1 &&
      Math.abs(x0) <= limit0 &&
      Math.abs(y0) <= limit0 &&
      Math.abs(x1) <= limit1 &&
      Math.abs(y1) <= limit1;
    if (!safe) allOverscanSafe = false;

    const easing =
      clip.cameraMotion === "shake"
        ? "cubic-bezier(0.22, 1, 0.36, 1)"
        : "cubic-bezier(0.37, 0, 0.63, 1)";

    clipAnimations.push({
      clipId: clip.id,
      sourceCutId: clip.sourceCutId,
      startSec: Number(cursorSec.toFixed(2)),
      durationSec: dur,
      cameraMotion: clip.cameraMotion,
      easing,
      keyframes: [
        {
          offset: 0,
          transform: `translate3d(${x0}%, ${y0}%, 0) scale(${s0.toFixed(3)})`,
          opacity: clip.fadeIn ? 0.12 : 1,
        },
        {
          offset: 1,
          transform: `translate3d(${x1}%, ${y1}%, 0) scale(${s1.toFixed(3)})`,
          opacity: clip.fadeOut ? 0.12 : 1,
        },
      ],
      overscanBorderSafe: safe,
    });
    cursorSec += dur;
  }

  const totalDurationSec = Number(cursorSec.toFixed(2));
  const payload = {
    schemaVersion: 1,
    standard: "W3C-WAAPI-Keyframes",
    title: projectTitle.trim() || "story-animatic",
    aspectRatio: timeline.aspectRatio,
    totalDurationSec,
    allOverscanSafe,
    clips: clipAnimations,
  };

  const summaryKo =
    monotonousRunCount > 0
      ? `연속 동일 카메라 모션 ${monotonousRunCount}구간 감지 · 오버스캔 무여백 안전`
      : `전 구간 교차 팬·줌 시퀀스 균형 · 오버스캔 무여백 100% 통과`;

  return {
    monotonousRunCount,
    allOverscanSafe,
    totalDurationSec,
    clipAnimations,
    waapiJson: JSON.stringify(payload, null, 2),
    summaryKo,
  };
}

export interface ChoreographedRoamingTimelineResult {
  readonly timeline: StoryMovieTimelineState;
  readonly changedClipCount: number;
  readonly beforeReport: KenBurnsWaapiBundleReport;
  readonly afterReport: KenBurnsWaapiBundleReport;
}

const ALTERNATING_CYCLE: readonly MovieCameraMotionId[] = [
  "zoom-in",
  "pan-down",
  "static",
];

/**
 * 인접 클립 간 단조로운 동일 카메라 무브 반복(`monotonousRunCount > 0`)을
 * 텐션·패널 유형 맞춤 교차 Ken Burns 안무로 재배치해 멀미 없는 시네마틱 카메라 호흡을 완성한다.
 */
export function choreographAlternatingKenBurnsTimeline(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): ChoreographedRoamingTimelineResult {
  const beforeReport = compileKenBurnsWaapiKeyframes(projectTitle, timeline, doc);
  if (timeline.clips.length <= 1) {
    return {
      timeline,
      changedClipCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const cutById = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));
  let changedClipCount = 0;
  let prevMotion: MovieCameraMotionId | null = null;

  const nextClips = timeline.clips.map((clip, idx) => {
    const cut = cutById.get(clip.sourceCutId);
    let desired: MovieCameraMotionId = clip.cameraMotion;

    if (cut && cut.tensionScore >= 86 && prevMotion !== "shake") {
      desired = "shake";
    } else if (desired === prevMotion && desired !== "static") {
      // 직전 클립과 충돌하지 않는 다음 시네마틱 모션 선택
      for (let k = 0; k < ALTERNATING_CYCLE.length; k += 1) {
        const cand = ALTERNATING_CYCLE[(idx + k) % ALTERNATING_CYCLE.length]!;
        if (cand !== prevMotion) {
          desired = cand;
          break;
        }
      }
    }

    prevMotion = desired;
    if (desired === clip.cameraMotion) return clip;
    changedClipCount += 1;
    return Object.freeze({
      ...clip,
      cameraMotion: desired,
    });
  });

  const nextTimeline: StoryMovieTimelineState = Object.freeze({
    ...timeline,
    clips: Object.freeze(nextClips),
  });

  return {
    timeline: nextTimeline,
    changedClipCount,
    beforeReport,
    afterReport: compileKenBurnsWaapiKeyframes(projectTitle, nextTimeline, doc),
  };
}
