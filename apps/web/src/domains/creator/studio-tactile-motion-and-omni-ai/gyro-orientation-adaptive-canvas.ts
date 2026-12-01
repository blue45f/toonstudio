/**
 * 자이로·화면 회전 어댑티브 캔버스 엔진.
 *
 * - 세로(Portrait) ↔ 가로(Landscape) ±12° 히스테리시스 상태 머신으로 경계 흔들림 없이
 *   `세로 스크롤(vertical-scroll)` ↔ `와이드 양면 클라이맥스 스프레드(wide-climax-spread)`를 자동 전환한다.
 * - 자이로 Pitch/Roll/Yaw 단위 쿼터니언으로 2.5D 깊이 레이어 시차(Parallax), 3D 배경 가상 광원 방향 벡터,
 *   물리 물감·잉크 중력 흐름 벡터 및 WebRTC 공간 리모컨 동기화용 16바이트 바이너리 패킷을 연산한다.
 * - `prefers-reduced-motion` 활성화 시 모든 2.5D 패럴랙스와 카메라 쉐이크를 즉시 0으로 감쇠한다.
 */

export const DEFAULT_ORIENTATION_HYSTERESIS_DEG = 12 as const;
export const ORIENTATION_BOUNDARY_DEG = 45 as const;
export const SPATIAL_LIGHT_PACKET_BYTES = 16 as const;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const GRAVITY_M_PER_SEC2 = 9.81;

export type AdaptiveCanvasOrientation = "portrait" | "landscape";
export type AdaptiveCanvasLayoutMode = "vertical-scroll" | "wide-climax-spread";
export type AdaptiveCanvasOverrideMode = "auto" | AdaptiveCanvasLayoutMode;

export interface OrientationSensorSample {
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  /** 기기 회전 기울기 각도(deg, 0°=정세로, ±90°=가로). 생략 시 뷰포트 종횡비로 추정한다. */
  readonly tiltAngleDeg?: number;
  readonly userOverride?: AdaptiveCanvasOverrideMode;
  readonly hysteresisDeg?: number;
}

export interface OrientationAdaptiveCanvasState {
  readonly orientation: AdaptiveCanvasOrientation;
  readonly layoutMode: AdaptiveCanvasLayoutMode;
  readonly effectiveAngleDeg: number;
  readonly aspectRatio: number;
  readonly hysteresisBandDeg: readonly [number, number];
  readonly transitionCount: number;
  readonly lockedByOverride: boolean;
  readonly columnCount: 1 | 2;
  readonly spreadGutterPx: number;
  readonly statusLabelKo: string;
}

export interface GyroEulerDeg {
  readonly pitchDeg: number;
  readonly rollDeg: number;
  readonly yawDeg: number;
}

export interface UnitQuaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DepthParallaxLayerInput {
  readonly layerId: string;
  /** 깊이 좌표(`-1`: 원경 배경, `0`: 기준 컷 평면, `+1`: 근경 말풍선·전경). */
  readonly depthZ: number;
  readonly maxOffsetPx?: number;
}

export interface DepthParallaxLayerOffset {
  readonly layerId: string;
  readonly depthZ: number;
  readonly offsetXpx: number;
  readonly offsetYpx: number;
  readonly tiltSkewDeg: number;
}

export interface GyroDepthParallaxFrame {
  readonly reducedMotionApplied: boolean;
  readonly shakePx: number;
  readonly layers: readonly DepthParallaxLayerOffset[];
}

export interface VirtualLightSolution {
  readonly direction: Vec3;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly intensity01: number;
}

export interface GravityPigmentFlowInput {
  readonly pitchDeg: number;
  readonly rollDeg: number;
  readonly viscosity01: number;
  readonly paperAbsorbency01: number;
}

export interface GravityPigmentFlowVector {
  readonly flowXmmPerSec: number;
  readonly flowYmmPerSec: number;
  readonly speedMmPerSec: number;
  readonly flowAngleDeg: number;
  readonly dripRisk01: number;
}

export interface SpatialLightPacketPayload {
  readonly quaternion: UnitQuaternion;
  readonly lightDirection: Vec3;
  readonly lightIntensity01: number;
  readonly reducedMotion: boolean;
  readonly wideSpreadActive: boolean;
}

export interface DecodeSpatialLightPacketOptions {
  /** 수신 측 로컬 모션 감소 선호. true이면 원격 패킷의 false로 해제할 수 없다. */
  readonly localReducedMotion?: boolean;
}

export type SpatialLightPacketDecodeResult =
  | { readonly ok: true; readonly payload: SpatialLightPacketPayload; readonly crc8: number }
  | { readonly ok: false; readonly errorKo: string };

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;

const finiteOrZero = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

const clampSymmetric = (v: unknown, maxAbs: number): number => {
  const safe = finiteOrZero(v);
  return safe < -maxAbs ? -maxAbs : safe > maxAbs ? maxAbs : safe;
};

/** 로컬·원격 모션 감소 플래그를 보수적 논리합으로 결합해 감속 해제를 차단한다. */
export function resolveEffectiveReducedMotion(localReducedMotion: boolean, remoteReducedMotion: boolean): boolean {
  return Boolean(localReducedMotion) || Boolean(remoteReducedMotion);
}

function normalizeZero(v: number): number {
  return Object.is(v, -0) ? 0 : v;
}

/** 임의의 각도를 0°(정세로) ~ 90°(정가로) 범위로 대칭 접기한다. */
export function foldOrientationAngleToQuarterTurn(angleDeg: number): number {
  if (!Number.isFinite(angleDeg)) return 0;
  const mod180 = Math.abs(angleDeg) % 180;
  return Number((mod180 > 90 ? 180 - mod180 : mod180).toFixed(2));
}

function buildLayoutSnapshot(
  orientation: AdaptiveCanvasOrientation,
  effectiveAngleDeg: number,
  aspectRatio: number,
  hysteresisDeg: number,
  transitionCount: number,
  lockedByOverride: boolean,
): OrientationAdaptiveCanvasState {
  const layoutMode: AdaptiveCanvasLayoutMode = orientation === "landscape" ? "wide-climax-spread" : "vertical-scroll";
  const lower = Number(clamp(ORIENTATION_BOUNDARY_DEG - hysteresisDeg, 5, 44).toFixed(1));
  const upper = Number(clamp(ORIENTATION_BOUNDARY_DEG + hysteresisDeg, 46, 85).toFixed(1));
  return Object.freeze({
    orientation,
    layoutMode,
    effectiveAngleDeg: Number(effectiveAngleDeg.toFixed(2)),
    aspectRatio: Number(aspectRatio.toFixed(3)),
    hysteresisBandDeg: Object.freeze([lower, upper] as const),
    transitionCount,
    lockedByOverride,
    columnCount: layoutMode === "wide-climax-spread" ? 2 : 1,
    spreadGutterPx: layoutMode === "wide-climax-spread" ? 24 : 0,
    statusLabelKo: layoutMode === "wide-climax-spread"
      ? "가로 양면 클라이맥스 스프레드"
      : "세로 스크롤 컷 편집",
  });
}

/** 세로/가로 어댑티브 캔버스 상태 머신의 초기 상태를 생성한다. */
export function createOrientationAdaptiveCanvasState(
  initial: Partial<OrientationSensorSample> = {},
): OrientationAdaptiveCanvasState {
  const w = Math.max(1, Number.isFinite(initial.viewportWidthPx) ? (initial.viewportWidthPx ?? 390) : 390);
  const h = Math.max(1, Number.isFinite(initial.viewportHeightPx) ? (initial.viewportHeightPx ?? 844) : 844);
  const hysteresis = clamp(initial.hysteresisDeg ?? DEFAULT_ORIENTATION_HYSTERESIS_DEG, 2, 30);
  const aspectRatio = w / h;
  const inferredAngle = Math.atan2(w, h) * RAD_TO_DEG;
  const effectiveAngleDeg = initial.tiltAngleDeg !== undefined
    ? foldOrientationAngleToQuarterTurn(initial.tiltAngleDeg)
    : Number(inferredAngle.toFixed(2));
  const override = initial.userOverride ?? "auto";
  const orientation: AdaptiveCanvasOrientation = override === "wide-climax-spread"
    ? "landscape"
    : override === "vertical-scroll"
      ? "portrait"
      : effectiveAngleDeg >= ORIENTATION_BOUNDARY_DEG ? "landscape" : "portrait";
  return buildLayoutSnapshot(orientation, effectiveAngleDeg, aspectRatio, hysteresis, 0, override !== "auto");
}

/** ±12° 히스테리시스 데드밴드로 세로 스크롤 ↔ 와이드 양면 스프레드 전환을 깜빡임 없이 갱신한다. */
export function stepOrientationAdaptiveCanvas(
  prev: OrientationAdaptiveCanvasState,
  sample: OrientationSensorSample,
): OrientationAdaptiveCanvasState {
  const w = Math.max(1, Number.isFinite(sample.viewportWidthPx) ? sample.viewportWidthPx : 390);
  const h = Math.max(1, Number.isFinite(sample.viewportHeightPx) ? sample.viewportHeightPx : 844);
  const aspectRatio = w / h;
  const hysteresis = clamp(sample.hysteresisDeg ?? DEFAULT_ORIENTATION_HYSTERESIS_DEG, 2, 30);
  const effectiveAngleDeg = sample.tiltAngleDeg !== undefined
    ? foldOrientationAngleToQuarterTurn(sample.tiltAngleDeg)
    : Number((Math.atan2(w, h) * RAD_TO_DEG).toFixed(2));

  const override = sample.userOverride ?? "auto";
  if (override !== "auto") {
    const forced: AdaptiveCanvasOrientation = override === "wide-climax-spread" ? "landscape" : "portrait";
    const changed = forced !== prev.orientation;
    return buildLayoutSnapshot(forced, effectiveAngleDeg, aspectRatio, hysteresis, prev.transitionCount + (changed ? 1 : 0), true);
  }

  const enterLandscapeDeg = ORIENTATION_BOUNDARY_DEG + hysteresis;
  const enterPortraitDeg = ORIENTATION_BOUNDARY_DEG - hysteresis;
  let nextOrientation: AdaptiveCanvasOrientation = prev.orientation;
  if (prev.orientation === "portrait" && effectiveAngleDeg >= enterLandscapeDeg) {
    nextOrientation = "landscape";
  } else if (prev.orientation === "landscape" && effectiveAngleDeg <= enterPortraitDeg) {
    nextOrientation = "portrait";
  }
  const changed = nextOrientation !== prev.orientation;
  return buildLayoutSnapshot(nextOrientation, effectiveAngleDeg, aspectRatio, hysteresis, prev.transitionCount + (changed ? 1 : 0), false);
}

/** 단위 쿼터니언으로 정규화한다(영벡터 입력 시 항등 쿼터니언 반환). */
export function normalizeQuaternion(q: UnitQuaternion): UnitQuaternion {
  const x = Number.isFinite(q.x) ? q.x : 0;
  const y = Number.isFinite(q.y) ? q.y : 0;
  const z = Number.isFinite(q.z) ? q.z : 0;
  const w = Number.isFinite(q.w) ? q.w : 1;
  const norm = Math.hypot(x, y, z, w);
  if (norm < 1e-8) return Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
  return Object.freeze({
    x: normalizeZero(x / norm),
    y: normalizeZero(y / norm),
    z: normalizeZero(z / norm),
    w: normalizeZero(w / norm),
  });
}

/** 자이로 Pitch(X)/Roll(Z)/Yaw(Y) 오일러 각도(deg)를 단위 쿼터니언으로 변환한다(결측/NaN은 0° 폴백). */
export function eulerDegToUnitQuaternion(euler: GyroEulerDeg): UnitQuaternion {
  const halfPitch = clampSymmetric(euler?.pitchDeg, 180) * DEG_TO_RAD * 0.5;
  const halfYaw = clampSymmetric(euler?.yawDeg, 180) * DEG_TO_RAD * 0.5;
  const halfRoll = clampSymmetric(euler?.rollDeg, 180) * DEG_TO_RAD * 0.5;
  const cp = Math.cos(halfPitch);
  const sp = Math.sin(halfPitch);
  const cy = Math.cos(halfYaw);
  const sy = Math.sin(halfYaw);
  const cr = Math.cos(halfRoll);
  const sr = Math.sin(halfRoll);
  // YXZ 회전 합성(기기 자이로 표준: Yaw -> Pitch -> Roll)
  return normalizeQuaternion({
    x: cy * sp * cr + sy * cp * sr,
    y: sy * cp * cr - cy * sp * sr,
    z: cy * cp * sr - sy * sp * cr,
    w: cy * cp * cr + sy * sp * sr,
  });
}

/** 3D 벡터를 단위 벡터로 정규화한다. */
export function normalizeVec3(v: Vec3): Vec3 {
  const x = Number.isFinite(v.x) ? v.x : 0;
  const y = Number.isFinite(v.y) ? v.y : 1;
  const z = Number.isFinite(v.z) ? v.z : 0;
  const len = Math.hypot(x, y, z);
  if (len < 1e-8) return Object.freeze({ x: 0, y: 0, z: 1 });
  return Object.freeze({ x: normalizeZero(x / len), y: normalizeZero(y / len), z: normalizeZero(z / len) });
}

/** 단위 쿼터니언으로 3D 벡터를 회전한다(`q * v * q^-1`). */
export function rotateVec3ByQuaternion(v: Vec3, rawQ: UnitQuaternion): Vec3 {
  const q = normalizeQuaternion(rawQ);
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return Object.freeze({
    x: normalizeZero(v.x + q.w * tx + (q.y * tz - q.z * ty)),
    y: normalizeZero(v.y + q.w * ty + (q.z * tx - q.x * tz)),
    z: normalizeZero(v.z + q.w * tz + (q.x * ty - q.y * tx)),
  });
}

/** 자이로 기울기를 2.5D 깊이 레이어별 시차(px)로 변환한다(`prefersReducedMotion` 시 즉시 0 감쇠, 결측 각도는 0° 폴백). */
export function computeGyroDepthParallaxLayers(
  euler: GyroEulerDeg,
  layers: readonly DepthParallaxLayerInput[],
  options: { readonly prefersReducedMotion?: boolean; readonly defaultMaxOffsetPx?: number; readonly impactShakePx?: number } = {},
): GyroDepthParallaxFrame {
  const reduced = options.prefersReducedMotion ?? false;
  if (reduced) {
    return Object.freeze({
      reducedMotionApplied: true,
      shakePx: 0,
      layers: Object.freeze(layers.map((layer) => Object.freeze({
        layerId: layer.layerId,
        depthZ: clampSymmetric(layer.depthZ, 1),
        offsetXpx: 0,
        offsetYpx: 0,
        tiltSkewDeg: 0,
      }))),
    });
  }
  const normRoll = clampSymmetric(finiteOrZero(euler?.rollDeg) / 35, 1);
  const normPitch = clampSymmetric(finiteOrZero(euler?.pitchDeg) / 35, 1);
  const fallbackMax = clamp(options.defaultMaxOffsetPx ?? 22, 2, 64);
  const shakePx = Number(clamp(options.impactShakePx ?? 0, 0, 18).toFixed(2));
  return Object.freeze({
    reducedMotionApplied: false,
    shakePx,
    layers: Object.freeze(layers.map((layer) => {
      const z = clampSymmetric(layer.depthZ, 1);
      const maxPx = clamp(layer.maxOffsetPx ?? fallbackMax, 1, 80);
      return Object.freeze({
        layerId: layer.layerId,
        depthZ: z,
        offsetXpx: Number(normalizeZero(normRoll * z * maxPx).toFixed(2)),
        offsetYpx: Number(normalizeZero(normPitch * z * maxPx).toFixed(2)),
        tiltSkewDeg: Number(normalizeZero(normRoll * z * 4.5).toFixed(2)),
      });
    })),
  });
}

/** 자이로 쿼터니언을 3D 배경 가상 키 라이트 방향 벡터로 변환한다. */
export function computeVirtualLightDirection(
  quaternion: UnitQuaternion,
  options: { readonly baseLightDir?: Vec3; readonly intensity01?: number } = {},
): VirtualLightSolution {
  const base = normalizeVec3(options.baseLightDir ?? { x: 0.34, y: 0.72, z: 0.6 });
  const direction = normalizeVec3(rotateVec3ByQuaternion(base, quaternion));
  const azimuthDeg = Number((Math.atan2(direction.x, direction.z) * RAD_TO_DEG).toFixed(2));
  const elevationDeg = Number((Math.asin(clampSymmetric(direction.y, 1)) * RAD_TO_DEG).toFixed(2));
  return Object.freeze({
    direction,
    azimuthDeg,
    elevationDeg,
    intensity01: Number(clamp(options.intensity01 ?? 0.85, 0, 1).toFixed(3)),
  });
}

/** 기기 기울기(Pitch/Roll)에 따른 수채·먹물·유화 물감의 물리 중력 흐름 벡터를 산출한다(결측/NaN 각도는 0° 폴백). */
export function computeGravityPigmentFlow(input: GravityPigmentFlowInput): GravityPigmentFlowVector {
  const pitchRad = clampSymmetric(input?.pitchDeg, 85) * DEG_TO_RAD;
  const rollRad = clampSymmetric(input?.rollDeg, 85) * DEG_TO_RAD;
  const viscosity = clamp(input?.viscosity01 ?? 0, 0, 1);
  const absorbency = clamp(input?.paperAbsorbency01 ?? 0, 0, 1);
  // 점성과 종이 흡수율이 높을수록 중력 흘러내림이 억제된다.
  const mobility = (1 - viscosity * 0.86) * (1 - absorbency * 0.52);
  const gx = Math.sin(rollRad) * GRAVITY_M_PER_SEC2;
  const gy = Math.sin(pitchRad) * GRAVITY_M_PER_SEC2;
  const flowXmmPerSec = Number(normalizeZero(gx * mobility * 2.4).toFixed(3));
  const flowYmmPerSec = Number(normalizeZero(gy * mobility * 2.4).toFixed(3));
  const speedMmPerSec = Number(Math.hypot(flowXmmPerSec, flowYmmPerSec).toFixed(3));
  const flowAngleDeg = speedMmPerSec > 0.001 ? Number((Math.atan2(flowYmmPerSec, flowXmmPerSec) * RAD_TO_DEG).toFixed(2)) : 0;
  const dripRisk01 = Number(clamp(speedMmPerSec / 14, 0, 1).toFixed(3));
  return Object.freeze({ flowXmmPerSec, flowYmmPerSec, speedMmPerSec, flowAngleDeg, dripRisk01 });
}

/** 초기값 0xff·최종 XOR 0xff CRC-8로 all-zero 미초기화 버퍼 통과를 차단한다. */
function computeCrc8(bytes: Uint8Array, length: number): number {
  let crc = 0xff;
  for (let i = 0; i < length; i += 1) {
    crc ^= bytes[i] ?? 0;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return (crc ^ 0xff) & 0xff;
}

function quantizeUnitToInt16(value: number): number {
  return Math.round(clampSymmetric(value, 1) * 32767);
}

/** WebRTC 공간 리모컨 동기화용 16바이트 고정 패킷(`qx,qy,qz,qw,lx,ly,lz,flags,crc8`)을 인코딩한다. */
export function encodeSpatialLightPacket16B(payload: SpatialLightPacketPayload): Uint8Array {
  const q = normalizeQuaternion(payload.quaternion);
  const light = normalizeVec3(payload.lightDirection);
  const bytes = new Uint8Array(SPATIAL_LIGHT_PACKET_BYTES);
  const view = new DataView(bytes.buffer);
  view.setInt16(0, quantizeUnitToInt16(q.x), true);
  view.setInt16(2, quantizeUnitToInt16(q.y), true);
  view.setInt16(4, quantizeUnitToInt16(q.z), true);
  view.setInt16(6, quantizeUnitToInt16(q.w), true);
  view.setInt16(8, quantizeUnitToInt16(light.x), true);
  view.setInt16(10, quantizeUnitToInt16(light.y), true);
  view.setInt16(12, quantizeUnitToInt16(light.z), true);
  const intensity6Bit = Math.round(clamp(payload.lightIntensity01, 0, 1) * 63) & 0x3f;
  const flags = (payload.reducedMotion ? 1 : 0) | (payload.wideSpreadActive ? 2 : 0) | (intensity6Bit << 2);
  bytes[14] = flags & 0xff;
  bytes[15] = computeCrc8(bytes, 15);
  return bytes;
}

/** 16바이트 공간 광원·자이로 패킷을 CRC-8 및 단위 벡터 노름(`[0.9, 1.1]`) 검증 후 디코딩한다. */
export function decodeSpatialLightPacket16B(
  bytes: Uint8Array,
  options: DecodeSpatialLightPacketOptions = {},
): SpatialLightPacketDecodeResult {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== SPATIAL_LIGHT_PACKET_BYTES) {
    return { ok: false, errorKo: `공간 광원 패킷은 정확히 ${SPATIAL_LIGHT_PACKET_BYTES}바이트여야 합니다.` };
  }
  const expectedCrc = computeCrc8(bytes, 15);
  const actualCrc = bytes[15] ?? -1;
  if (expectedCrc !== actualCrc) {
    return { ok: false, errorKo: `공간 광원 패킷 CRC-8 검증에 실패했습니다(기대 ${expectedCrc}, 수신 ${actualCrc}).` };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rawQ = {
    x: view.getInt16(0, true) / 32767,
    y: view.getInt16(2, true) / 32767,
    z: view.getInt16(4, true) / 32767,
    w: view.getInt16(6, true) / 32767,
  };
  const qNorm = Math.hypot(rawQ.x, rawQ.y, rawQ.z, rawQ.w);
  if (!Number.isFinite(qNorm) || qNorm < 0.9 || qNorm > 1.1) {
    return { ok: false, errorKo: `공간 광원 패킷 쿼터니언 노름(${qNorm.toFixed(3)})이 허용 범위([0.9, 1.1])를 벗어났습니다.` };
  }
  const rawLight = {
    x: view.getInt16(8, true) / 32767,
    y: view.getInt16(10, true) / 32767,
    z: view.getInt16(12, true) / 32767,
  };
  const lightNorm = Math.hypot(rawLight.x, rawLight.y, rawLight.z);
  if (!Number.isFinite(lightNorm) || lightNorm < 0.9 || lightNorm > 1.1) {
    return { ok: false, errorKo: `공간 광원 패킷 광원 벡터 노름(${lightNorm.toFixed(3)})이 허용 범위([0.9, 1.1])를 벗어났습니다.` };
  }
  const flags = bytes[14] ?? 0;
  const remoteReducedMotion = (flags & 1) !== 0;
  return {
    ok: true,
    crc8: actualCrc,
    payload: Object.freeze({
      quaternion: normalizeQuaternion(rawQ),
      lightDirection: normalizeVec3(rawLight),
      reducedMotion: resolveEffectiveReducedMotion(options.localReducedMotion ?? false, remoteReducedMotion),
      wideSpreadActive: (flags & 2) !== 0,
      lightIntensity01: Number((((flags >>> 2) & 0x3f) / 63).toFixed(3)),
    }),
  };
}
