/**
 * 선택적 Rust WASM64(`memory64`/`wasm32`) 커널 가속기 등록 슬롯.
 *
 * `wasm64/runtime-bridge` 로더가 상위 `creator/*` 도메인(`workspace`, `lt-convert`,
 * `studio-cuttoon-editor`, `webgpu-xpbd-lighting`)을 역참조하지 않도록 순수 인터페이스와
 * 런타임 슬롯을 리프 레이어에 둔다.
 */

/** 선택적 Rust WASM64(`memory64`/`wasm32`) RGBA8 À-Trous 가속 커널 어댑터 인터페이스. */
export interface StudioDenoiseAtrousRgbaAccelerator {
  readonly backend: "wasm64" | "wasm32" | "js";
  readonly atrousDenoiseStepRgba: (
    srcRgba: Uint8Array,
    dstRgba: Uint8Array,
    width: number,
    height: number,
    stepSize: number,
    sigmaColor: number,
    sigmaSpatial: number,
  ) => number;
}

/** 선택적 Rust WASM64(`memory64`/`wasm32`) 사진 스케치 그림자 제거·선화 추출 가속기 인터페이스. */
export interface StudioPhotoSketchWasm64Accelerator {
  readonly backend: "wasm64" | "wasm32" | "js";
  readonly photoSketchExtractLines: (
    srcRgba: Uint8Array,
    dstRgba: Uint8Array,
    width: number,
    height: number,
    radius: number,
    sensitivity: number,
    blackPoint: number,
  ) => number;
}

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

/** 선택적 Rust WASM64(`memory64`/`wasm32`) XPBD 의상·헤어 거리 제약 가속기 인터페이스. */
export interface StudioXpbdDistanceWasm64Accelerator {
  readonly backend: "wasm64" | "wasm32" | "js";
  readonly xpbdClothDistanceStep: (
    positions: Float32Array,
    invMass: Float32Array,
    edges: Uint32Array,
    restLengths: Float32Array,
    vertexCount: number,
    edgeCount: number,
    iterations: number,
    compliance: number,
    dt: number,
  ) => number;
}

let registeredWasm64AtrousAccelerator: StudioDenoiseAtrousRgbaAccelerator | null = null;
let registeredWasm64PhotoSketchAccelerator: StudioPhotoSketchWasm64Accelerator | null = null;
let registeredWasm64FoleyAccelerator: StudioFoleyFrictionWasm64Accelerator | null = null;
let registeredWasm64XpbdAccelerator: StudioXpbdDistanceWasm64Accelerator | null = null;
let foleyResetEpoch = 0;
let xpbdResetEpoch = 0;

/** 실물 컴파일 Rust WASM64 À-Trous RGBA 가속기를 등록하거나 해제(`null`)한다. */
export function registerStudioDenoiseWasm64Accelerator(
  accelerator: StudioDenoiseAtrousRgbaAccelerator | null,
): void {
  registeredWasm64AtrousAccelerator = accelerator;
}

/** 현재 등록된 Rust WASM64 À-Trous RGBA 가속기를 조회한다. */
export function getStudioDenoiseWasm64Accelerator(): StudioDenoiseAtrousRgbaAccelerator | null {
  return registeredWasm64AtrousAccelerator;
}

/** 실물 컴파일 Rust WASM64 사진 스케치 선화 추출 가속기를 등록하거나 해제(`null`)한다. */
export function registerStudioPhotoSketchWasm64Accelerator(
  accelerator: StudioPhotoSketchWasm64Accelerator | null,
): void {
  registeredWasm64PhotoSketchAccelerator = accelerator;
}

/** 현재 등록된 Rust WASM64 사진 스케치 선화 추출 가속기를 조회한다. */
export function getStudioPhotoSketchWasm64Accelerator(): StudioPhotoSketchWasm64Accelerator | null {
  return registeredWasm64PhotoSketchAccelerator;
}

/** 실물 컴파일 Rust WASM64 Foley 마찰 DSP 가속기를 등록하거나 해제(`null`)한다. */
export function registerStudioFoleyWasm64Accelerator(
  accelerator: StudioFoleyFrictionWasm64Accelerator | null,
): void {
  registeredWasm64FoleyAccelerator = accelerator;
  if (!accelerator) foleyResetEpoch += 1;
}

/** 현재 등록된 Rust WASM64 Foley 마찰 DSP 가속기를 조회한다. */
export function getStudioFoleyWasm64Accelerator(): StudioFoleyFrictionWasm64Accelerator | null {
  return registeredWasm64FoleyAccelerator;
}

/** 해제 시점마다 증가해 도메인 측 예열 프로미스를 안전하게 비우게 한다. */
export function getStudioFoleyWasm64ResetEpoch(): number {
  return foleyResetEpoch;
}

/** 실물 컴파일 Rust WASM64 XPBD 거리 제약 가속기를 등록하거나 해제(`null`)한다. */
export function registerStudioXpbdWasm64Accelerator(
  accelerator: StudioXpbdDistanceWasm64Accelerator | null,
): void {
  registeredWasm64XpbdAccelerator = accelerator;
  if (!accelerator) xpbdResetEpoch += 1;
}

/** 현재 등록된 Rust WASM64 XPBD 거리 제약 가속기를 조회한다. */
export function getStudioXpbdWasm64Accelerator(): StudioXpbdDistanceWasm64Accelerator | null {
  return registeredWasm64XpbdAccelerator;
}

/** 해제 시점마다 증가해 도메인 측 예열 프로미스를 안전하게 비우게 한다. */
export function getStudioXpbdWasm64ResetEpoch(): number {
  return xpbdResetEpoch;
}
