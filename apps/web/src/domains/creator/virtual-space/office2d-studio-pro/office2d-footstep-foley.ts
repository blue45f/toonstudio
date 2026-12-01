/**
 * 바닥 재질별 발걸음 폴리(Foley) 이벤트 생성기 및 Web Audio 합성 브리지.
 *
 * - 4종 바닥 재질(원목 마루 · 저소음 카펫 · 스튜디오 타일 · 옥상 테라스 잔디)별 음향 프로파일 + 미등록 재질 안전 폴백
 * - AudioContext.state === "running" 일 때만 노드를 생성해 suspended 큐 폭주 방지 + onended 노드 정리
 * - prefersReducedMotion은 시각 VFX만 억제(emitVfx / vfxSuppressed)하고 음향 재생을 차단하지 않음
 */

export type Office2dFloorMaterial =
  | "wood-atelier"
  | "quiet-carpet"
  | "studio-tile"
  | "terrace-grass";

export type Office2dFootSide = "left" | "right";

export type Office2dFootstepVfxKind =
  | "wood-dust"
  | "carpet-ripple"
  | "tile-spark"
  | "grass-blade";

export interface Office2dFloorMaterialSpec {
  readonly id: Office2dFloorMaterial;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly baseFrequencyHz: number;
  readonly filterFrequencyHz: number;
  readonly filterQ: number;
  readonly decayMs: number;
  readonly baseGain: number;
  readonly cooldownMs: number;
  readonly vfxKind: Office2dFootstepVfxKind;
  /** CSS 시맨틱 토큰(OKLCH/변수) 기반 파동 색상. */
  readonly vfxColorToken: string;
}

export const OFFICE2D_FOOTSTEP_MAX_GAIN = 0.45 as const;

export const OFFICE2D_FLOOR_MATERIAL_SPECS: Readonly<
  Record<Office2dFloorMaterial, Office2dFloorMaterialSpec>
> = Object.freeze({
  "wood-atelier": Object.freeze({
    id: "wood-atelier",
    labelKo: "원목 마루",
    labelEn: "Atelier Hardwood",
    baseFrequencyHz: 188,
    filterFrequencyHz: 1120,
    filterQ: 2.1,
    decayMs: 68,
    baseGain: 0.22,
    cooldownMs: 90,
    vfxKind: "wood-dust",
    vfxColorToken: "oklch(0.76 0.08 72)",
  }),
  "quiet-carpet": Object.freeze({
    id: "quiet-carpet",
    labelKo: "저소음 카펫",
    labelEn: "Quiet Carpet",
    baseFrequencyHz: 112,
    filterFrequencyHz: 390,
    filterQ: 0.9,
    decayMs: 52,
    baseGain: 0.11,
    cooldownMs: 110,
    vfxKind: "carpet-ripple",
    vfxColorToken: "oklch(0.72 0.06 164)",
  }),
  "studio-tile": Object.freeze({
    id: "studio-tile",
    labelKo: "스튜디오 타일",
    labelEn: "Studio Tile",
    baseFrequencyHz: 340,
    filterFrequencyHz: 2450,
    filterQ: 3.4,
    decayMs: 44,
    baseGain: 0.26,
    cooldownMs: 75,
    vfxKind: "tile-spark",
    vfxColorToken: "oklch(0.80 0.06 232)",
  }),
  "terrace-grass": Object.freeze({
    id: "terrace-grass",
    labelKo: "옥상 테라스 잔디",
    labelEn: "Terrace Grass",
    baseFrequencyHz: 146,
    filterFrequencyHz: 940,
    filterQ: 1.5,
    decayMs: 84,
    baseGain: 0.17,
    cooldownMs: 105,
    vfxKind: "grass-blade",
    vfxColorToken: "oklch(0.70 0.14 146)",
  }),
});

/** 미등록/손상된 재질 ID가 들어와도 예외 없이 원목 마루로 안전 폴백한다. */
export function resolveOffice2dFloorMaterialSpec(material: string): Office2dFloorMaterialSpec {
  if (Object.hasOwn(OFFICE2D_FLOOR_MATERIAL_SPECS, material)) {
    return OFFICE2D_FLOOR_MATERIAL_SPECS[material as Office2dFloorMaterial];
  }
  return OFFICE2D_FLOOR_MATERIAL_SPECS["wood-atelier"];
}

export interface Office2dFloorMaterialZone {
  readonly id: string;
  readonly material: Office2dFloorMaterial;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export const DEFAULT_OFFICE2D_FLOOR_ZONES: readonly Office2dFloorMaterialZone[] = Object.freeze([
  { id: "floor-review-carpet", material: "quiet-carpet", minX: 468, minY: 24, maxX: 696, maxY: 176 },
  { id: "floor-terrace-grass", material: "terrace-grass", minX: 492, minY: 210, maxX: 704, maxY: 344 },
  { id: "floor-corridor-tile", material: "studio-tile", minX: 296, minY: 168, maxX: 468, maxY: 340 },
  { id: "floor-atelier-wood", material: "wood-atelier", minX: 0, minY: 0, maxX: 720, maxY: 360 },
]);

export function resolveOffice2dFloorMaterialAt(
  x: number,
  y: number,
  zones: readonly Office2dFloorMaterialZone[] = DEFAULT_OFFICE2D_FLOOR_ZONES,
): Office2dFloorMaterial {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return "wood-atelier";
  for (const zone of zones) {
    const minX = Math.min(zone.minX, zone.maxX);
    const maxX = Math.max(zone.minX, zone.maxX);
    const minY = Math.min(zone.minY, zone.maxY);
    const maxY = Math.max(zone.minY, zone.maxY);
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
      return resolveOffice2dFloorMaterialSpec(zone.material).id;
    }
  }
  return "wood-atelier";
}

export interface Office2dFootstepTrackerState {
  readonly strideDistancePx: number;
  readonly stepIndex: number;
  readonly lastFoot: Office2dFootSide;
}

export interface Office2dFootstepEvent {
  readonly stepIndex: number;
  readonly foot: Office2dFootSide;
  readonly material: Office2dFloorMaterial;
  readonly speedRatio: number;
  readonly pitchMultiplier: number;
  readonly gain: number;
  readonly vfxX: number;
  readonly vfxY: number;
  readonly vfxKind: Office2dFootstepVfxKind;
  readonly vfxColorToken: string;
  readonly emitVfx: boolean;
  readonly muted: boolean;
}

export interface Office2dFootstepAdvanceResult {
  readonly tracker: Office2dFootstepTrackerState;
  readonly events: readonly Office2dFootstepEvent[];
}

export const INITIAL_OFFICE2D_FOOTSTEP_TRACKER: Office2dFootstepTrackerState = Object.freeze({
  strideDistancePx: 0,
  stepIndex: 0,
  lastFoot: "right",
});

/** 결정론적 미세 피치/게인 변주용 스플릿믹스 해시 [0, 1). */
function deterministicUnitHash(seed: number): number {
  let z = (seed + 0x9e3779b9) | 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  z = (z ^ (z >>> 16)) >>> 0;
  return z / 0x100000000;
}

/**
 * 아바타 이동 거리를 누적해 보폭 임계값을 넘을 때마다 좌/우 발 교대 폴리 이벤트를 발행한다.
 */
export function advanceOffice2dFootstepTracker(
  tracker: Office2dFootstepTrackerState,
  input: {
    readonly movedDistancePx: number;
    readonly x: number;
    readonly y: number;
    readonly speedRatio: number;
    readonly material: Office2dFloorMaterial;
    readonly strideThresholdPx?: number;
    readonly muted?: boolean;
    readonly prefersReducedMotion?: boolean;
  },
): Office2dFootstepAdvanceResult {
  const moved = Number.isFinite(input.movedDistancePx) && input.movedDistancePx > 0 ? input.movedDistancePx : 0;
  if (moved <= 0) {
    return { tracker, events: [] };
  }

  const speedRatio = Number.isFinite(input.speedRatio)
    ? Math.max(0.25, Math.min(2.0, input.speedRatio))
    : 1.0;
  const baseStride = Number.isFinite(input.strideThresholdPx ?? 34)
    ? Math.max(12, input.strideThresholdPx ?? 34)
    : 34;
  const effectiveStride = baseStride * (speedRatio > 1.15 ? 0.88 : 1.0);
  const spec = resolveOffice2dFloorMaterialSpec(input.material);
  const muted = Boolean(input.muted);
  const reducedMotion = Boolean(input.prefersReducedMotion);

  let accumulated = Math.max(0, Number.isFinite(tracker.strideDistancePx) ? tracker.strideDistancePx : 0) + moved;
  let stepIndex = tracker.stepIndex;
  let lastFoot = tracker.lastFoot;
  const events: Office2dFootstepEvent[] = [];

  let guard = 0;
  while (accumulated >= effectiveStride && guard < 3) {
    accumulated -= effectiveStride;
    stepIndex += 1;
    guard += 1;
    const foot: Office2dFootSide = lastFoot === "left" ? "right" : "left";
    lastFoot = foot;

    const pitchHash = deterministicUnitHash(stepIndex * 31 + (foot === "left" ? 7 : 19));
    const gainHash = deterministicUnitHash(stepIndex * 53 + (foot === "left" ? 11 : 23));
    const footBias = foot === "left" ? 0.985 : 1.015;
    const pitchMultiplier = Number((footBias * (0.94 + pitchHash * 0.12) * (0.95 + speedRatio * 0.08)).toFixed(4));
    const gain = muted
      ? 0
      : Number(
          Math.min(
            OFFICE2D_FOOTSTEP_MAX_GAIN,
            spec.baseGain * (0.88 + gainHash * 0.24) * (0.78 + speedRatio * 0.28),
          ).toFixed(4),
        );
    const lateralOffset = foot === "left" ? -4 : 4;
    const safeX = Number.isFinite(input.x) ? input.x : 0;
    const safeY = Number.isFinite(input.y) ? input.y : 0;

    events.push({
      stepIndex,
      foot,
      material: spec.id,
      speedRatio,
      pitchMultiplier,
      gain,
      vfxX: Math.round(safeX + lateralOffset),
      vfxY: Math.round(safeY + 12),
      vfxKind: spec.vfxKind,
      vfxColorToken: spec.vfxColorToken,
      emitVfx: !reducedMotion,
      muted,
    });
  }

  if (accumulated >= effectiveStride) {
    accumulated %= effectiveStride;
  }

  return {
    tracker: {
      strideDistancePx: accumulated,
      stepIndex,
      lastFoot,
    },
    events,
  };
}

export interface Office2dAudioContextLike {
  readonly currentTime: number;
  readonly state?: string;
  readonly destination: AudioNode;
  createOscillator(): OscillatorNode;
  createBiquadFilter(): BiquadFilterNode;
  createGain(): GainNode;
  resume?: () => Promise<void> | void;
  close?: () => Promise<void> | void;
}

export interface Office2dFootstepSynthResult {
  readonly played: boolean;
  readonly reason: "played" | "muted" | "unavailable";
  readonly frequencyHz: number;
  readonly gain: number;
  readonly vfxSuppressed: boolean;
}

/**
 * 발걸음 폴리 이벤트를 Web Audio API로 경량 합성한다.
 * - AudioContext.state === "running"일 때만 노드를 생성해 suspended 큐 폭주를 방지한다.
 * - 재생 종료 시 onended에서 모든 노드를 disconnect하여 누수를 방지한다.
 * - prefersReducedMotion은 시각 VFX 억제(vfxSuppressed)에만 반영하며 오디오를 음소거하지 않는다.
 */
export function playOffice2dFootstepFoley(
  event: Office2dFootstepEvent,
  options?: {
    readonly audioContext?: Office2dAudioContextLike | null;
    readonly muted?: boolean;
    readonly prefersReducedMotion?: boolean;
  },
): Office2dFootstepSynthResult {
  const spec = resolveOffice2dFloorMaterialSpec(event.material);
  const safePitch = Number.isFinite(event.pitchMultiplier) && event.pitchMultiplier > 0 ? event.pitchMultiplier : 1;
  const frequencyHz = Math.round(spec.baseFrequencyHz * safePitch);
  const clampedGain = Number.isFinite(event.gain)
    ? Math.max(0, Math.min(OFFICE2D_FOOTSTEP_MAX_GAIN, event.gain))
    : 0;
  const isMuted = Boolean(options?.muted) || Boolean(event.muted);
  const vfxSuppressed = Boolean(options?.prefersReducedMotion) || !event.emitVfx;

  if (isMuted || clampedGain <= 0) {
    return {
      played: false,
      reason: "muted",
      frequencyHz,
      gain: 0,
      vfxSuppressed,
    };
  }

  const ctx = options?.audioContext ?? null;
  if (!ctx || ctx.state !== "running") {
    return {
      played: false,
      reason: "unavailable",
      frequencyHz,
      gain: clampedGain,
      vfxSuppressed,
    };
  }

  try {
    const now = ctx.currentTime;
    const decaySec = Math.max(0.025, spec.decayMs / 1000);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gainNode = ctx.createGain();

    osc.type = spec.id === "studio-tile" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(frequencyHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(48, frequencyHz * 0.55), now + decaySec);

    filter.type = spec.id === "terrace-grass" ? "bandpass" : "lowpass";
    filter.frequency.setValueAtTime(spec.filterFrequencyHz, now);
    filter.Q.setValueAtTime(spec.filterQ, now);

    gainNode.gain.setValueAtTime(Math.max(0.0001, clampedGain), now);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    osc.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.onended = () => {
      try {
        osc.disconnect();
        filter.disconnect();
        gainNode.disconnect();
      } catch {
        /* already disconnected */
      }
    };

    osc.start(now);
    osc.stop(now + decaySec + 0.01);

    return {
      played: true,
      reason: "played",
      frequencyHz,
      gain: clampedGain,
      vfxSuppressed,
    };
  } catch {
    return {
      played: false,
      reason: "unavailable",
      frequencyHz,
      gain: clampedGain,
      vfxSuppressed,
    };
  }
}
