/**
 * 구인 광장 Web Audio 효과음 엔진(지연 단일 AudioContext).
 * - 기본 꺼짐(soundEnabled === true일 때만 재생) 계약을 엄격히 따른다.
 * - 8ms 부드러운 어택 램프로 클릭 잡음을 없애고, 반응 6종·명소·구역 도착·효과음 켜짐 확인에
 *   서로 다른 2음 펜타토닉 모티프를 재생한다.
 */

import type { PlazaEmoteId, PlazaLandmarkId } from "../plaza-types";

export type PentatonicMotif = readonly [number, number];

/** 6개 반응별 고유 2음 펜타토닉 모티프(Hz). */
export const PLAZA_EMOTE_MOTIFS: Readonly<Record<PlazaEmoteId, PentatonicMotif>> = Object.freeze({
  "sparkle-focus": Object.freeze([659.25, 1046.5] as const),
  "ink-slash": Object.freeze([880.0, 587.33] as const),
  "coffee-cheers": Object.freeze([523.25, 659.25] as const),
  "heart-synergy": Object.freeze([587.33, 880.0] as const),
  "victory-jump": Object.freeze([523.25, 1046.5] as const),
  "pd-stamp": Object.freeze([392.0, 523.25] as const),
});

/** 4개 명소별 고유 2음 펜타토닉 모티프(Hz). */
export const PLAZA_LANDMARK_MOTIFS: Readonly<Record<PlazaLandmarkId, PentatonicMotif>> = Object.freeze({
  "inspiration-fountain": Object.freeze([523.25, 783.99] as const),
  "campfire-coffee": Object.freeze([440.0, 659.25] as const),
  "fortune-capsule": Object.freeze([659.25, 880.0] as const),
  "interview-conservatory": Object.freeze([587.33, 783.99] as const),
});

export const PLAZA_ZONE_ARRIVAL_MOTIF: PentatonicMotif = Object.freeze([440.0, 523.25] as const);
export const PLAZA_SOUND_ON_MOTIF: PentatonicMotif = Object.freeze([523.25, 783.99] as const);

const SOFT_ATTACK_SEC = 0.008;
const NOTE_STEP_SEC = 0.085;
const NOTE_DECAY_SEC = 0.16;
const MIN_GAP_MS = 80;

let sharedCtx: AudioContext | null = null;
let lastPlayedAtMs = 0;

function resolveAudioContextCtor(): (typeof AudioContext) | null {
  if (typeof window === "undefined") return null;
  const candidate =
    window.AudioContext ??
    (window as unknown as { readonly webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return typeof candidate === "function" ? candidate : null;
}

function getSharedAudioContext(): AudioContext | null {
  if (sharedCtx && sharedCtx.state !== "closed") {
    return sharedCtx;
  }
  const AudioCtx = resolveAudioContextCtor();
  if (!AudioCtx) return null;
  try {
    sharedCtx = new AudioCtx();
    return sharedCtx;
  } catch {
    return null;
  }
}

async function resumeIfSuspended(ctx: AudioContext): Promise<void> {
  if (ctx.state !== "suspended") return;
  try {
    await ctx.resume();
  } catch {
    // 자동재생 정책으로 막힌 환경에서는 무음으로 유지한다.
  }
}

function playPentatonicMotif(
  enabled: boolean,
  motif: PentatonicMotif,
  peakGain = 0.032,
  bypassThrottle = false,
): boolean {
  if (!enabled || typeof window === "undefined") return false;
  const nowMs = Date.now();
  if (!bypassThrottle && nowMs - lastPlayedAtMs < MIN_GAP_MS) return false;
  const ctx = getSharedAudioContext();
  if (!ctx) return false;
  lastPlayedAtMs = nowMs;

  if (ctx.state === "suspended") {
    void resumeIfSuspended(ctx);
  }

  try {
    const baseTime = ctx.currentTime;
    motif.forEach((hz, idx) => {
      const startAt = baseTime + idx * NOTE_STEP_SEC;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hz, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(peakGain, startAt + SOFT_ATTACK_SEC);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + NOTE_DECAY_SEC);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + NOTE_DECAY_SEC + 0.015);
    });
    return true;
  } catch {
    return false;
  }
}

export function playPlazaEmoteSound(enabled: boolean, emoteId: PlazaEmoteId): boolean {
  return playPentatonicMotif(enabled, PLAZA_EMOTE_MOTIFS[emoteId], 0.034);
}

export function playPlazaLandmarkSound(enabled: boolean, landmarkId: PlazaLandmarkId): boolean {
  return playPentatonicMotif(enabled, PLAZA_LANDMARK_MOTIFS[landmarkId], 0.03);
}

export function playPlazaZoneArrivalSound(enabled: boolean): boolean {
  return playPentatonicMotif(enabled, PLAZA_ZONE_ARRIVAL_MOTIF, 0.022);
}

export function playPlazaSoundOnChime(enabled: boolean): boolean {
  return playPentatonicMotif(enabled, PLAZA_SOUND_ON_MOTIF, 0.034, true);
}

/** 시험·언마운트 정리용 AudioContext 초기화. */
export function resetPlazaSoundEngine(): void {
  const ctx = sharedCtx;
  sharedCtx = null;
  lastPlayedAtMs = 0;
  if (ctx && ctx.state !== "closed") {
    void closeAudioContextSafely(ctx);
  }
}

async function closeAudioContextSafely(ctx: AudioContext): Promise<void> {
  try {
    await ctx.close();
  } catch {
    // 이미 닫힌 컨텍스트 정리는 무시한다.
  }
}
