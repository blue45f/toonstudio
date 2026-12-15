/**
 * 셀 애니메이션 사운드트랙(`StudioFrameSoundtrackBar`) 실시간 박자 마커 덕킹 및 스팅어 샘플러.
 *
 * `CelFrameSoundtrackBeatPlan`의 `beatMarkers`(`atMs`, `holdMs`, `bgmDuckingDb`, `sfxKind`)를 기준으로
 * `HTMLAudioElement.ontimeupdate` 시점의 목표 볼륨(0~1), 실효 덕킹 감쇠량(dB), 중복 방지 효과음 트리거 키를 계산한다.
 */

import type { CelFrameBeatMarker, CelFrameSoundtrackBeatPlan } from "../editorial-remix/storyboard/cel-soundtrack-beats";
import type { StudioMotionSfxKind } from "../motion-webtoon/motion-webtoon-sfx-auto";

export interface SoundtrackBeatDuckSample {
  /** HTMLAudioElement.volume 에 대입할 선형 볼륨 (0~1). */
  readonly volume: number;
  /** 현재 시점의 실효 덕킹 감쇠량 (0 또는 음수 dB). */
  readonly activeDuckingDb: number;
  /** 현재 진입 중인 마커의 컷 번호 (없으면 null). */
  readonly activeCutNumber: number | null;
  /** 마커 진입 초반(240ms 이내)일 때 1회 재생할 중복 방지 키. */
  readonly triggerSfxKey: string | null;
  /** 트리거할 효과음 스팅어 종류. */
  readonly sfxKind: StudioMotionSfxKind | null;
}

const MIN_DUCK_DB = -24;
const ATTACK_MS = 80;
const SFX_TRIGGER_WINDOW_MS = 240;

function clampBeatDuckDb(db: number | undefined): number {
  if (db === undefined || !Number.isFinite(db) || db >= 0) return 0;
  return Math.max(MIN_DUCK_DB, Math.round(db * 10) / 10);
}

function dbToLinearVolume(db: number): number {
  const clamped = clampBeatDuckDb(db);
  if (clamped === 0) return 1;
  return Math.round(Math.pow(10, clamped / 20) * 10000) / 10000;
}

function resolveActiveMarker(
  markers: readonly CelFrameBeatMarker[],
  normalizedMs: number,
): CelFrameBeatMarker | null {
  for (let index = markers.length - 1; index >= 0; index -= 1) {
    const marker = markers[index]!;
    if (normalizedMs >= marker.atMs && normalizedMs < marker.atMs + Math.max(40, marker.holdMs)) {
      return marker;
    }
  }
  return null;
}

/**
 * 사운드트랙 경과 시각(`elapsedMs`)에 대응하는 실시간 볼륨·덕킹·스팅어 트리거 상태를 반환한다.
 */
export function sampleSoundtrackBeatDucking(
  beatPlan: CelFrameSoundtrackBeatPlan | null | undefined,
  elapsedMs: number,
  loop: boolean,
  baseVolume = 1,
): SoundtrackBeatDuckSample {
  const safeBase = Math.max(0, Math.min(1, Number.isFinite(baseVolume) ? baseVolume : 1));
  if (!beatPlan || beatPlan.beatMarkers.length === 0 || !Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return {
      volume: safeBase,
      activeDuckingDb: 0,
      activeCutNumber: null,
      triggerSfxKey: null,
      sfxKind: null,
    };
  }

  const totalMs = Math.max(16, beatPlan.soundtrackDurationMs);
  const loopCycle = loop ? Math.floor(elapsedMs / totalMs) : 0;
  const normalizedMs = loop ? elapsedMs % totalMs : Math.min(totalMs, elapsedMs);
  const marker = resolveActiveMarker(beatPlan.beatMarkers, normalizedMs);

  if (!marker) {
    return {
      volume: safeBase,
      activeDuckingDb: 0,
      activeCutNumber: null,
      triggerSfxKey: null,
      sfxKind: null,
    };
  }

  const localMs = Math.max(0, normalizedMs - marker.atMs);
  const holdSpanMs = Math.max(80, marker.holdMs);
  const duckDb = clampBeatDuckDb(marker.bgmDuckingDb);
  let gain = 1;

  if (duckDb < 0) {
    const targetGain = dbToLinearVolume(duckDb);
    const attackEndMs = Math.min(ATTACK_MS, holdSpanMs * 0.25);
    const holdEndMs = Math.min(holdSpanMs * 0.72, Math.max(attackEndMs + 40, 1400));
    const releaseEndMs = Math.min(holdSpanMs, holdEndMs + Math.max(120, holdSpanMs * 0.28));

    if (localMs <= attackEndMs) {
      const ratio = attackEndMs <= 1 ? 1 : localMs / attackEndMs;
      gain = 1 + (targetGain - 1) * ratio;
    } else if (localMs <= holdEndMs) {
      gain = targetGain;
    } else if (localMs < releaseEndMs) {
      const ratio = (localMs - holdEndMs) / Math.max(1, releaseEndMs - holdEndMs);
      gain = targetGain + (1 - targetGain) * ratio;
    } else {
      gain = 1;
    }
  }

  const effectiveVolume = Math.round(safeBase * gain * 10000) / 10000;
  const activeDuckingDb =
    gain >= 0.995 ? 0 : Math.round(20 * Math.log10(Math.max(1e-4, gain)) * 10) / 10;

  const sfxWindowMs = Math.min(SFX_TRIGGER_WINDOW_MS, holdSpanMs * 0.6);
  const shouldTriggerSfx = Boolean(marker.sfxKind && localMs <= sfxWindowMs);

  return {
    volume: effectiveVolume,
    activeDuckingDb,
    activeCutNumber: marker.cutNumber,
    triggerSfxKey: shouldTriggerSfx ? `${beatPlan.packetId}:cut-${marker.cutNumber}:cycle-${loopCycle}` : null,
    sfxKind: shouldTriggerSfx && marker.sfxKind ? marker.sfxKind : null,
  };
}
