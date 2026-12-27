/**
 * 모션 웹툰 BGM 덕킹 엔벨로프 및 컷 전환 오버레이 샘플러.
 *
 * - `CutBgmCue.duckingDb`(음수 dB)를 선형 게인(0~1)으로 변환하고,
 *   회차 전체의 어택·홀드·릴리즈 게인 커브를 순수 함수로 산출한다.
 * - 오프스크린 비디오/GIF 내보내기(`motion-webtoon-export.ts`)가 플레이어의 CSS 전환 연출과
 *   동일한 타이밍으로 `fade`·`flash`·`wipe-left`·`wipe-right`·`blur` 오버레이를 합성할 수 있게
 *   프레임별 전환 상태를 계산한다.
 */

import {
  clampCutDuration,
  type CutTransition,
  type MotionCut,
  type MotionEpisode,
} from "./motion-webtoon-model";

export interface AudioGainKeyframe {
  readonly atSeconds: number;
  readonly gain: number;
  readonly activeDuckingDb: number;
  readonly cutIndex: number;
}

export interface TransitionOverlayRenderState {
  readonly active: boolean;
  readonly kind: CutTransition;
  /** 덮개 사각형 불투명도 (0~1). */
  readonly overlayAlpha: number;
  /** 덮개 색상 (CSS 색 문자열). */
  readonly overlayColor: string;
  /** 와이프 시 덮개 X 오프셋 비율 (-1 ~ 1, 프레임 너비 기준). */
  readonly wipeOffsetRatio: number;
  /** 블러 전환 시 픽셀 반경 (0~18). */
  readonly blurPx: number;
}

export const DUCKING_DB_PRESETS: readonly number[] = [0, -3, -6, -9, -12] as const;

export const STUDIO_SFX_STINGER_KINDS = [
  "impact",
  "dark",
  "soft",
  "bright",
  "heartbeat",
] as const;

export type StudioSfxStingerKind = (typeof STUDIO_SFX_STINGER_KINDS)[number];

const MIN_DUCKING_DB = -24;
const MAX_DUCKING_DB = 0;
const ATTACK_SECONDS = 0.12;
const DEFAULT_HOLD_SECONDS = 0.9;
const MIN_RELEASE_SECONDS = 0.25;

function roundMillis(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** 덕킹 감쇠량(dB)을 [-24, 0] 범위로 정규화한다. 양수·비정상 값은 0(감쇠 없음)으로 처리한다. */
export function clampDuckingDb(duckingDb: number | undefined): number {
  if (duckingDb === undefined || !Number.isFinite(duckingDb)) return 0;
  if (duckingDb >= MAX_DUCKING_DB) return 0;
  if (duckingDb <= MIN_DUCKING_DB) return MIN_DUCKING_DB;
  return Math.round(duckingDb * 10) / 10;
}

/** dB 값을 선형 진폭 배율(10^(dB/20))로 변환한다. 0dB -> 1, -6dB -> ~0.5012. */
export function dbToLinearGain(duckingDb: number | undefined): number {
  const clamped = clampDuckingDb(duckingDb);
  if (clamped === 0) return 1;
  return Math.round(Math.pow(10, clamped / 20) * 10000) / 10000;
}

/** 컷 진입 시 BGM 덕킹을 유지할 시간(밀리초)을 대사·전환 유무에 맞춰 결정한다. */
export function resolveCutDuckHoldMs(cut: MotionCut): number {
  const durationSec = clampCutDuration(cut.direction.durationSeconds);
  const transitionHold = cut.transitionIn === "cut" ? 0.6 : DEFAULT_HOLD_SECONDS;
  const dialogueHold = cut.dialogues.length > 0 ? Math.min(durationSec * 0.68, 2.2) : 0;
  const holdSec = Math.min(durationSec * 0.8, Math.max(transitionHold, dialogueHold));
  return Math.max(250, Math.round(holdSec * 1000));
}

/** 회차 전체의 BGM 덕킹 오토메이션 키프레임 커브를 생성한다. */
export function buildEpisodeAudioAutomationCurve(
  episode: MotionEpisode,
): readonly AudioGainKeyframe[] {
  const keyframes: AudioGainKeyframe[] = [];
  let cursor = 0;

  episode.cuts.forEach((cut, cutIndex) => {
    const duration = clampCutDuration(cut.direction.durationSeconds);
    const duckDb = episode.bgmAutoDucking === false ? 0 : clampDuckingDb(cut.bgm.duckingDb);
    const targetGain = dbToLinearGain(duckDb);

    if (duckDb < 0) {
      const attackEnd = Math.min(cursor + ATTACK_SECONDS, cursor + duration * 0.25);
      const holdSeconds = resolveCutDuckHoldMs(cut) / 1000;
      const holdEnd = Math.min(cursor + holdSeconds, cursor + duration * 0.82);
      const releaseSpan = Math.max(MIN_RELEASE_SECONDS, cut.bgm.crossfadeSeconds || 0.35);
      const releaseEnd = Math.min(cursor + duration, holdEnd + releaseSpan);

      keyframes.push(
        { atSeconds: roundMillis(cursor), gain: 1, activeDuckingDb: 0, cutIndex },
        { atSeconds: roundMillis(attackEnd), gain: targetGain, activeDuckingDb: duckDb, cutIndex },
        { atSeconds: roundMillis(holdEnd), gain: targetGain, activeDuckingDb: duckDb, cutIndex },
        { atSeconds: roundMillis(releaseEnd), gain: 1, activeDuckingDb: 0, cutIndex },
      );
    } else {
      keyframes.push({ atSeconds: roundMillis(cursor), gain: 1, activeDuckingDb: 0, cutIndex });
    }
    cursor += duration;
  });

  if (episode.cuts.length > 0) {
    keyframes.push({
      atSeconds: roundMillis(cursor),
      gain: 1,
      activeDuckingDb: 0,
      cutIndex: episode.cuts.length - 1,
    });
  }

  return keyframes;
}

/** 특정 재생 시각(초)에서의 선형 게인(0~1)과 실효 덕킹(dB)을 보간해 반환한다. */
export function sampleAudioGainAtTime(
  curve: readonly AudioGainKeyframe[],
  timeSeconds: number,
): { readonly gain: number; readonly activeDuckingDb: number } {
  if (curve.length === 0 || timeSeconds <= curve[0]!.atSeconds) {
    const first = curve[0];
    return { gain: first?.gain ?? 1, activeDuckingDb: first?.activeDuckingDb ?? 0 };
  }
  const last = curve[curve.length - 1]!;
  if (timeSeconds >= last.atSeconds) {
    return { gain: last.gain, activeDuckingDb: last.activeDuckingDb };
  }

  for (let index = 0; index < curve.length - 1; index += 1) {
    const a = curve[index]!;
    const b = curve[index + 1]!;
    if (timeSeconds >= a.atSeconds && timeSeconds <= b.atSeconds) {
      const span = b.atSeconds - a.atSeconds;
      const ratio = span <= 1e-6 ? 1 : (timeSeconds - a.atSeconds) / span;
      const gain = a.gain + (b.gain - a.gain) * ratio;
      const activeDuckingDb =
        gain >= 0.995 ? 0 : Math.round(20 * Math.log10(Math.max(1e-4, gain)) * 10) / 10;
      return { gain: Math.round(gain * 10000) / 10000, activeDuckingDb };
    }
  }
  return { gain: 1, activeDuckingDb: 0 };
}

/** 컷 효과음 큐 배열을 큐시트·HUD 표기용 요약 문자열로 직렬화한다. */
export function formatCutSfxCueSummary(cut: MotionCut): string {
  if (!cut.sfxCues || cut.sfxCues.length === 0) return "none";
  return cut.sfxCues
    .map((cue) => `${cue.kind}@${Math.max(0, cue.atSeconds).toFixed(2)}s`)
    .join("|");
}

const INACTIVE_OVERLAY: TransitionOverlayRenderState = {
  active: false,
  kind: "cut",
  overlayAlpha: 0,
  overlayColor: "#000000",
  wipeOffsetRatio: 0,
  blurPx: 0,
};

function easeOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) * (1 - c);
}

/**
 * 컷 로컬 시각(초)에서의 전환 오버레이 상태를 계산한다.
 * `motion-webtoon.css`의 `.mw-tr-*` 키프레임 지속시간·색상과 1:1 일치한다.
 */
export function computeTransitionOverlayState(
  transition: CutTransition,
  cutLocalSeconds: number,
): TransitionOverlayRenderState {
  const local = Math.max(0, cutLocalSeconds);
  if (transition === "cut") return INACTIVE_OVERLAY;

  if (transition === "fade") {
    const duration = 0.6;
    if (local >= duration) return INACTIVE_OVERLAY;
    const progress = easeOutQuad(local / duration);
    return {
      active: true,
      kind: "fade",
      overlayAlpha: Math.round((1 - progress) * 1000) / 1000,
      overlayColor: "#000000",
      wipeOffsetRatio: 0,
      blurPx: 0,
    };
  }

  if (transition === "flash") {
    const duration = 0.4;
    if (local >= duration) return INACTIVE_OVERLAY;
    const progress = easeOutQuad(local / duration);
    return {
      active: true,
      kind: "flash",
      overlayAlpha: Math.round(0.9 * (1 - progress) * 1000) / 1000,
      overlayColor: "#ffffff",
      wipeOffsetRatio: 0,
      blurPx: 0,
    };
  }

  if (transition === "wipe-left" || transition === "wipe-right") {
    const duration = 0.5;
    if (local >= duration) return INACTIVE_OVERLAY;
    const progress = easeOutQuad(local / duration);
    const directionSign = transition === "wipe-left" ? -1 : 1;
    return {
      active: true,
      kind: transition,
      overlayAlpha: 1,
      overlayColor: "#000000",
      wipeOffsetRatio: Math.round(directionSign * progress * 1000) / 1000,
      blurPx: 0,
    };
  }

  // blur (회상 안개) — 0.6초 동안 18px -> 0px + 은은한 안개 베일 감쇠
  const duration = 0.6;
  if (local >= duration) return INACTIVE_OVERLAY;
  const progress = easeOutQuad(local / duration);
  return {
    active: true,
    kind: "blur",
    overlayAlpha: Math.round(0.32 * (1 - progress) * 1000) / 1000,
    overlayColor: "#e2e8f0",
    wipeOffsetRatio: 0,
    blurPx: Math.round(18 * (1 - progress) * 100) / 100,
  };
}
