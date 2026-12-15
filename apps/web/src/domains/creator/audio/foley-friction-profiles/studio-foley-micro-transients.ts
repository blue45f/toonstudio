/**
 * Undo / Redo / Panel Cut / Stamp / Tool Switch 전용 초단기(< 35ms) 스튜디오 촉각 마이크로 Foley.
 *
 * - 날카로운 사각파·사인 비프 대신 감쇠된 종이 탭·목재 펜대 클릭·커터 스냅 필터링 노이즈로 합성한다.
 * - 모든 `AudioParam`·`AudioNode` 접근을 유한값 클램프 및 `try/catch`로 방어하고 종료 시 노드를 해제한다.
 */
import { buildHannTransientCurve, STUDIO_LIVE_MAX_STEREO_PAN } from "./studio-live-friction-voice";

export type StudioUiMicroFoleyKind = "undo" | "redo" | "panel-cut" | "stamp" | "tool-switch";

export const STUDIO_UI_MICRO_FOLEY_KINDS: readonly StudioUiMicroFoleyKind[] = Object.freeze([
  "undo",
  "redo",
  "panel-cut",
  "stamp",
  "tool-switch",
]);

export interface StudioUiMicroFoleySpec {
  readonly kind: StudioUiMicroFoleyKind;
  readonly durationMs: number;
  readonly startFrequencyHz: number;
  readonly endFrequencyHz: number;
  readonly filterQ: number;
  readonly bodyFrequencyHz: number;
  readonly bodyGainRatio: number;
  readonly peakGain: number;
}

export const STUDIO_UI_MICRO_FOLEY_SPECS: Readonly<Record<StudioUiMicroFoleyKind, StudioUiMicroFoleySpec>> =
  Object.freeze({
    // 종이를 살짝 뒤로 넘기는 따뜻한 하향 종이 탭 (28ms)
    undo: Object.freeze({
      kind: "undo",
      durationMs: 28,
      startFrequencyHz: 1020,
      endFrequencyHz: 540,
      filterQ: 1.9,
      bodyFrequencyHz: 235,
      bodyGainRatio: 0.34,
      peakGain: 0.16,
    }),
    // 종이를 앞으로 되돌리는 부드러운 상향 종이 탭 (26ms)
    redo: Object.freeze({
      kind: "redo",
      durationMs: 26,
      startFrequencyHz: 620,
      endFrequencyHz: 1120,
      filterQ: 1.85,
      bodyFrequencyHz: 270,
      bodyGainRatio: 0.32,
      peakGain: 0.16,
    }),
    // 자와 커터칼로 원고지를 정밀하게 가르는 컷 스냅 (30ms)
    "panel-cut": Object.freeze({
      kind: "panel-cut",
      durationMs: 30,
      startFrequencyHz: 2150,
      endFrequencyHz: 680,
      filterQ: 2.6,
      bodyFrequencyHz: 195,
      bodyGainRatio: 0.48,
      peakGain: 0.21,
    }),
    // 고무 도장을 종이에 눌러 찍는 묵직하고 짧은 스탬프 임펄스 (32ms)
    stamp: Object.freeze({
      kind: "stamp",
      durationMs: 32,
      startFrequencyHz: 780,
      endFrequencyHz: 320,
      filterQ: 1.4,
      bodyFrequencyHz: 168,
      bodyGainRatio: 0.62,
      peakGain: 0.2,
    }),
    // 나무 펜 트레이에서 펜을 바꿔 드는 절제된 초단기 디텐트 클릭 (18ms)
    "tool-switch": Object.freeze({
      kind: "tool-switch",
      durationMs: 18,
      startFrequencyHz: 1480,
      endFrequencyHz: 840,
      filterQ: 2.4,
      bodyFrequencyHz: 340,
      bodyGainRatio: 0.28,
      peakGain: 0.12,
    }),
  });

export interface StudioUiMicroFoleyTriggerOptions {
  readonly intensity01?: number;
  readonly panNorm?: number;
  readonly bufferOffsetSec?: number;
  readonly registerCleanup?: (cleanup: () => void) => () => void;
}

export interface StudioUiMicroFoleyResult {
  readonly played: boolean;
  readonly kind: StudioUiMicroFoleyKind;
  readonly durationMs: number;
  readonly effectiveGain: number;
  readonly reason: "played" | "muted" | "zero-gain" | "no-audio-context" | "rate-limited" | "suspended";
}

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;

export function synthesizeStudioUiMicroFoley(
  ctx: AudioContext,
  destination: GainNode,
  noiseBuffer: AudioBuffer,
  kind: StudioUiMicroFoleyKind,
  options: StudioUiMicroFoleyTriggerOptions = {},
): boolean {
  const spec = STUDIO_UI_MICRO_FOLEY_SPECS[kind] ?? STUDIO_UI_MICRO_FOLEY_SPECS["tool-switch"];
  const intensity = clamp(options.intensity01 ?? 0.72, 0.15, 1);
  const peak = clamp(spec.peakGain * intensity, 0.01, 0.35);
  const durSec = clamp(spec.durationMs, 8, 34) / 1000;
  const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  const safeOffset = clamp(options.bufferOffsetSec ?? 0.08, 0, Math.max(0, (noiseBuffer.duration || 2) - durSec - 0.02));
  const safePan = clamp(options.panNorm ?? 0, -STUDIO_LIVE_MAX_STEREO_PAN, STUDIO_LIVE_MAX_STEREO_PAN);

  try {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const tapFilter = ctx.createBiquadFilter();
    tapFilter.type = "bandpass";
    tapFilter.frequency.setValueAtTime(spec.startFrequencyHz, now);
    tapFilter.frequency.exponentialRampToValueAtTime(Math.max(80, spec.endFrequencyHz), now + durSec);
    tapFilter.Q.setValueAtTime(spec.filterQ, now);

    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = "bandpass";
    bodyFilter.frequency.setValueAtTime(spec.bodyFrequencyHz, now);
    bodyFilter.Q.setValueAtTime(2.8, now);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(spec.bodyGainRatio, now);

    const env = ctx.createGain();
    const curve = buildHannTransientCurve(peak, 20, 0);
    if (typeof env.gain.setValueCurveAtTime === "function") {
      try {
        env.gain.setValueCurveAtTime(curve, now, durSec);
      } catch {
        env.gain.setValueAtTime(0, now);
        env.gain.linearRampToValueAtTime(peak, now + durSec * 0.32);
        env.gain.linearRampToValueAtTime(0, now + durSec);
      }
    } else {
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(peak, now + durSec * 0.32);
      env.gain.linearRampToValueAtTime(0, now + durSec);
    }

    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === "function") {
      try {
        panner = ctx.createStereoPanner();
        if (panner.pan && typeof panner.pan.setValueAtTime === "function") panner.pan.setValueAtTime(safePan, now);
        else if (panner.pan) panner.pan.value = safePan;
      } catch {
        panner = null;
      }
    }

    source.connect(tapFilter);
    tapFilter.connect(env);
    source.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    bodyGain.connect(env);
    if (panner) {
      env.connect(panner);
      panner.connect(destination);
    } else {
      env.connect(destination);
    }

    const owned: readonly (AudioNode | null)[] = [source, tapFilter, bodyFilter, bodyGain, env, panner];
    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      unregister = null;
      source.onended = null;
      for (const node of owned) {
        if (!node) continue;
        try { node.disconnect(); } catch { /* 이미 해제됨 */ }
      }
    };
    unregister = options.registerCleanup?.(cleanup) ?? null;
    source.onended = cleanup;
    source.start(now, safeOffset);
    source.stop(now + durSec + 0.004);
    return true;
  } catch {
    return false;
  }
}
