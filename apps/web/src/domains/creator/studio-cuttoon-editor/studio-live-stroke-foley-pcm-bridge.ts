/**
 * 라이브 포인터 스트로크 입력(`StudioLiveStrokeSampleInput`)과
 * Track-14 실물 Rust WASM64 `toonstudio_foley_biquad_friction_block` DSP를 직결하는 PCM 블록 브리지.
 *
 * - `studio-live-stroke-foley-bridge.ts`의 필압 커브·기판 거칠기 규약을 그대로 재사용하며
 *   기존 파일의 420줄 상한과 순환 참조 없는 단방향 의존성을 유지한다.
 */

import type { StudioWritingSubstrateId } from "../audio/foley-friction-profiles/studio-live-friction-voice";
import {
  applyStudioPressureCurve,
  type StudioLiveStrokeSampleInput,
} from "./studio-live-stroke-foley-bridge";

const PCM_SUBSTRATE_ROUGHNESS: Readonly<Record<StudioWritingSubstrateId, number>> = Object.freeze({
  "arches-300g": 0.88,
  "hanji-mulberry": 0.68,
  "manga-kent": 0.38,
  "cintiq-matte": 0.24,
  "wood-drawing-board": 0.62,
});

const clamp01 = (v: unknown, fb = 0): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fb;
const finiteOr = (v: unknown, fb: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fb;
const computeTilt01 = (tx?: number, ty?: number): number =>
  clamp01(Math.hypot(finiteOr(tx, 0), finiteOr(ty, 0)) / 70, 0);

/** 선택적 Rust WASM64(`memory64`/`wasm32`) 실시간 Foley 마찰 Biquad DSP 가속기 인터페이스. */
export interface StudioFoleyFrictionWasm64Accelerator {
  readonly backend: "wasm64" | "wasm32" | "js";
  readonly foleyBiquadFrictionBlock: (
    out: Float32Array,
    state: Float32Array,
    sampleCount: number,
    channels: 1 | 2,
    strokeSpeed: number,
    pressure: number,
    tiltRad: number,
    substrateRoughness: number,
    sampleRate: number,
  ) => number;
}

export interface StudioLiveFoleyPcmBlockOptions {
  readonly channels?: 1 | 2;
  readonly sampleRate?: number;
  readonly speedPxPerMs?: number;
  readonly state?: Float32Array;
  readonly accelerator?: StudioFoleyFrictionWasm64Accelerator | null;
}

export interface StudioLiveFoleyPcmBlockResult {
  readonly pcm: Float32Array;
  readonly state: Float32Array;
  readonly renderedFrames: number;
  readonly channels: 1 | 2;
  readonly backend: "wasm64" | "wasm32" | "js";
  readonly accelerated: boolean;
}

let registeredWasm64FoleyAccelerator: StudioFoleyFrictionWasm64Accelerator | null = null;
let foleyWarmupPromise: Promise<StudioFoleyFrictionWasm64Accelerator | null> | null = null;

/** 실물 컴파일 Rust WASM64 Foley 마찰 DSP 가속기를 등록하거나 해제(`null`)한다. */
export function registerStudioFoleyWasm64Accelerator(
  accelerator: StudioFoleyFrictionWasm64Accelerator | null,
): void {
  registeredWasm64FoleyAccelerator = accelerator;
  if (!accelerator) foleyWarmupPromise = null;
}

/** 현재 등록된 Rust WASM64 Foley 마찰 DSP 가속기를 조회한다. */
export function getStudioFoleyWasm64Accelerator(): StudioFoleyFrictionWasm64Accelerator | null {
  return registeredWasm64FoleyAccelerator;
}

/** 순환 import 없이 Rust WASM64 Foley 마찰 DSP 가속기를 비차단 예열한다. */
export function ensureStudioFoleyWasm64AcceleratorReady(): Promise<StudioFoleyFrictionWasm64Accelerator | null> {
  if (registeredWasm64FoleyAccelerator && registeredWasm64FoleyAccelerator.backend !== "js") {
    return Promise.resolve(registeredWasm64FoleyAccelerator);
  }
  if (!foleyWarmupPromise) {
    foleyWarmupPromise = import("../wasm64/runtime-bridge/wasm64-extended-kernels-loader")
      .then((m) => m.warmExtendedKernelsRuntime())
      .then((rt) => (rt.backend === "js" ? null : rt))
      .catch(() => {
        foleyWarmupPromise = null;
        return null;
      });
  }
  return foleyWarmupPromise;
}

function triggerFoleyBrowserWarmup(): void {
  if (registeredWasm64FoleyAccelerator || foleyWarmupPromise) return;
  const hasHttp =
    typeof fetch === "function" &&
    typeof location !== "undefined" &&
    (location.protocol === "http:" || location.protocol === "https:");
  if (hasHttp) void ensureStudioFoleyWasm64AcceleratorReady();
}

/**
 * 라이브 포인터 샘플(속도·필압·기울기·기판 거칠기)을 실시간 Foley PCM 블록으로 합성한다.
 * 등록된 Rust WASM64 가속기가 있으면 8-float 상태 연속성으로 클릭 없이 직결 실행한다.
 */
export function synthesizeLiveStrokeFoleyPcmBlock(
  input: StudioLiveStrokeSampleInput,
  sampleCount = 128,
  options: StudioLiveFoleyPcmBlockOptions = {},
): StudioLiveFoleyPcmBlockResult {
  const frames = Math.max(1, Math.min(4096, Math.trunc(sampleCount)));
  const channels: 1 | 2 = options.channels === 2 ? 2 : 1;
  const sampleRate = Math.max(8000, Math.min(192000, finiteOr(options.sampleRate, 48000)));
  const speed = Math.max(0, finiteOr(options.speedPxPerMs, 0.85));
  const pressure = applyStudioPressureCurve(clamp01(input.pressure, 0.52));
  const tiltRad = clamp01(computeTilt01(input.tiltX, input.tiltY), 0.15) * (Math.PI / 2);
  const roughness = input.surfaceSubstrate
    ? (PCM_SUBSTRATE_ROUGHNESS[input.surfaceSubstrate] ?? 0.42)
    : 0.42;
  const state = options.state && options.state.length === 8 ? options.state : new Float32Array(8);
  const pcm = new Float32Array(frames * channels);
  const accel =
    options.accelerator !== undefined ? options.accelerator : registeredWasm64FoleyAccelerator;
  if (options.accelerator === undefined && !accel) {
    triggerFoleyBrowserWarmup();
  }

  if (accel) {
    const renderedFrames = accel.foleyBiquadFrictionBlock(
      pcm,
      state,
      frames,
      channels,
      speed,
      pressure,
      tiltRad,
      roughness,
      sampleRate,
    );
    return {
      pcm,
      state,
      renderedFrames,
      channels,
      backend: accel.backend,
      accelerated: accel.backend !== "js",
    };
  }

  let seed = (((Math.trunc(state[7] ?? 0) & 0xffff) << 16) | (Math.trunc(state[6] ?? 0) & 0xffff)) >>> 0;
  if (seed === 0) seed = 0x6d2b_79f5;
  const gain = clamp01(
    pressure * (0.15 + 0.85 * (speed / (1 + speed))) * (0.45 + 0.55 * roughness),
    0,
  );
  let lp = Number.isFinite(state[0]) ? (state[0] ?? 0) : 0;
  for (let i = 0; i < frames; i += 1) {
    seed = (seed ^ (seed << 13)) >>> 0;
    seed = (seed ^ (seed >>> 17)) >>> 0;
    seed = (seed ^ (seed << 5)) >>> 0;
    const white = ((seed >>> 8) / 8388608 - 1) * gain;
    lp = lp * 0.65 + white * 0.35;
    const outSample = Math.max(-1, Math.min(1, lp));
    if (channels === 1) {
      pcm[i] = outSample;
    } else {
      pcm[i * 2] = outSample;
      pcm[i * 2 + 1] = outSample;
    }
  }
  state[0] = lp;
  state[6] = seed & 0xffff;
  state[7] = (seed >>> 16) & 0xffff;
  return { pcm, state, renderedFrames: frames, channels, backend: "js", accelerated: false };
}
