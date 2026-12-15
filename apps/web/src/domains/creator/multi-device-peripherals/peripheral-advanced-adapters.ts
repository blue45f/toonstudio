/**
 * 고급 주변기기 어댑터 모듈:
 * - 게임패드(Joy-Con · DualSense) 원형 데드존 필터링 · 적응형 트리거 서술자(`[0, 1]`)
 * - WebMIDI CC(0..127) 노브 보간 매퍼 (데드밴드 해소 · bus delta와 mappedValue 완전 동기화)
 * - 스마트워치 BLE 브리지 (실험적, 비유한 입력 조기 차단, 비생체·비의료 마감 타이머 햅틱)
 * - E-Ink 15 KB/s 이하 초저대역 교정 보드 (실제 단조 시계 토큰 버킷 · 끝점 보존 차분 간소화 · O(n) 바이트 계수)
 */

import type { StudioHardwareCommand } from "../hardware-command-bus";

import { clampFinite, roundFinite, sanitizeTrustedStudioOrigin } from "./peripheral-url-and-qr";

// === 3. 게임패드(Joy-Con · DualSense) & WebMIDI 다이얼 ===

export interface GamepadStickSample {
  readonly axisX: number;
  readonly axisY: number;
  readonly deadzone?: number;
  readonly maxRotateDegPerTick?: number;
  readonly maxPanPxPerTick?: number;
}

export interface GamepadStickOutput {
  readonly magnitude: number;
  readonly inDeadzone: boolean;
  readonly panX: number;
  readonly panY: number;
  readonly rotateDeg: number;
  readonly busCommand: StudioHardwareCommand | null;
}

/** 게임패드 아날로그 스틱 입력에 원형 데드존 필터를 적용해 360° 캔버스 회전과 팬 명령을 산출한다. */
export function processGamepadAnalogStick(sample: GamepadStickSample): GamepadStickOutput {
  const deadzone = clampFinite(sample.deadzone ?? 0.16, 0.05, 0.45, 0.16);
  const maxRotate = clampFinite(sample.maxRotateDegPerTick ?? 18, 1, 90, 18);
  const maxPan = clampFinite(sample.maxPanPxPerTick ?? 40, 1, 200, 40);

  const rawX = clampFinite(sample.axisX, -1, 1, 0);
  const rawY = clampFinite(sample.axisY, -1, 1, 0);
  const rawMag = Math.hypot(rawX, rawY);

  if (rawMag <= deadzone) {
    return Object.freeze({
      magnitude: 0,
      inDeadzone: true,
      panX: 0,
      panY: 0,
      rotateDeg: 0,
      busCommand: null,
    });
  }

  const clampedMag = Math.min(1, rawMag);
  const rescaledMag = (clampedMag - deadzone) / (1 - deadzone);
  const dirX = rawX / rawMag;
  const dirY = rawY / rawMag;
  const panX = roundFinite(dirX * rescaledMag * maxPan, 1);
  const panY = roundFinite(dirY * rescaledMag * maxPan, 1);
  const rotateDeg = roundFinite(dirX * rescaledMag * maxRotate, 1);
  const roundedDeg = Math.round(rotateDeg);

  return Object.freeze({
    magnitude: roundFinite(rescaledMag, 3),
    inDeadzone: false,
    panX,
    panY,
    rotateDeg,
    busCommand: roundedDeg !== 0
      ? Object.freeze({ kind: "canvas-rotate-delta", deltaDeg: roundedDeg, source: "companion-bridge" })
      : null,
  });
}

export type MidiDialTargetParameter = "brush-opacity" | "layer-opacity" | "brush-size";

export interface WebMidiDialResult {
  readonly ccValue: number;
  readonly normalized: number;
  readonly target: MidiDialTargetParameter;
  readonly mappedValue: number;
  readonly delta: number;
  readonly busCommand: StudioHardwareCommand | null;
  readonly summaryKo: string;
}

/**
 * WebMIDI CC(0..127) 노브 입력을 부드럽게 보간해 브러시·레이어 불투명도(%) 또는 크기(px) 커맨드로 변환한다.
 * - 비유한 입력(`NaN`/`Infinity`)은 즉시 차단(`busCommand: null`)한다.
 * - `mappedValue`를 항상 `prev + clampedDelta`로 확정해 앱 상태와 버스 델타의 영구 괴리를 막는다.
 * - `alpha`가 작아 반올림 정체(deadband)가 생겨도 목표와 1 이상 차이나면 최소 1단위 전진한다.
 * - 참고: `StudioHardwareCommandBus` 에디터 브리지는 `layer-opacity-delta`를 선택 레이어 없으면 브러시 불투명도로 적용한다.
 */
export function mapWebMidiCcToStudioParameter(params: {
  readonly rawCcValue: number;
  readonly target: MidiDialTargetParameter;
  readonly previousValue?: number;
  readonly smoothingAlpha?: number;
}): WebMidiDialResult {
  const isSize = params.target === "brush-size";
  const minVal = isSize ? 1 : 5;
  const maxVal = isSize ? 200 : 100;
  const defaultVal = isSize ? 12 : 100;

  if (!Number.isFinite(params.rawCcValue)) {
    const safePrev = Number.isFinite(params.previousValue)
      ? Math.round(clampFinite(params.previousValue!, minVal, maxVal, defaultVal))
      : defaultVal;
    return Object.freeze({
      ccValue: 0,
      normalized: 0,
      target: params.target,
      mappedValue: safePrev,
      delta: 0,
      busCommand: null,
      summaryKo: "유효하지 않은 MIDI 노브 입력이 무시되었습니다.",
    });
  }

  const ccValue = Math.round(clampFinite(params.rawCcValue, 0, 127, 0));
  const normalized = roundFinite(ccValue / 127, 4);
  const alpha = clampFinite(params.smoothingAlpha ?? 0.65, 0.1, 1, 0.65);

  const rawTarget = minVal + normalized * (maxVal - minVal);
  const prev = Number.isFinite(params.previousValue)
    ? Math.round(clampFinite(params.previousValue!, minVal, maxVal, Math.round(rawTarget)))
    : Math.round(rawTarget);

  let smoothed = Math.round(prev + (rawTarget - prev) * alpha);
  if (smoothed === prev && Math.abs(rawTarget - prev) >= 1) {
    smoothed = prev + Math.sign(rawTarget - prev);
  }
  smoothed = Math.round(clampFinite(smoothed, minVal, maxVal, prev));

  const delta = Math.round(clampFinite(smoothed - prev, -100, 100, 0));
  const mappedValue = prev + delta;

  if (isSize) {
    return Object.freeze({
      ccValue,
      normalized,
      target: "brush-size",
      mappedValue,
      delta,
      busCommand: delta !== 0
        ? Object.freeze({ kind: "brush-size-delta", deltaPx: delta, source: "webhid-left-hand" })
        : null,
      summaryKo: `MIDI 노브 브러시 크기 ${mappedValue}px`,
    });
  }

  return Object.freeze({
    ccValue,
    normalized,
    target: params.target,
    mappedValue,
    delta,
    busCommand: delta !== 0
      ? Object.freeze({ kind: "layer-opacity-delta", deltaPercent: delta, source: "webhid-left-hand" })
      : null,
    summaryKo: `MIDI 노브 불투명도 ${mappedValue}%`,
  });
}

export type AdaptiveTriggerMode = "off" | "brush-resistance" | "snap-detent";

export interface AdaptiveTriggerDescriptor {
  readonly mode: AdaptiveTriggerMode;
  readonly tension: number;
  readonly startPosition: number;
  readonly finite: true;
  readonly summaryKo: string;
}

/** DualSense 적응형 트리거 저항 서술자를 생성한다. 모든 수치는 유한하며 `[0, 1]` 범위로 고정한다. */
export function createAdaptiveTriggerDescriptor(
  mode: AdaptiveTriggerMode,
  rawTension: number,
  rawStartPosition = 0.2,
): AdaptiveTriggerDescriptor {
  const tension = mode === "off" ? 0 : roundFinite(clampFinite(rawTension, 0, 1, 0), 3);
  const startPosition = mode === "off" ? 0 : roundFinite(clampFinite(rawStartPosition, 0, 1, 0.2), 3);
  const summaryKo = mode === "off"
    ? "트리거 저항 끔"
    : mode === "brush-resistance"
      ? `펜 필압 저항 ${Math.round(tension * 100)}% (시작점 ${Math.round(startPosition * 100)}%)`
      : `단계 걸림 저항 ${Math.round(tension * 100)}%`;

  return Object.freeze({
    mode,
    tension,
    startPosition,
    finite: true,
    summaryKo,
  });
}

// === 4. 스마트워치 BLE 브리지 (실험적 · 비생체/비의료 마감 알림) ===

export interface SmartwatchCrownResult {
  readonly experimental: true;
  readonly deltaTicks: number;
  readonly deltaPx: number;
  readonly busCommand: StudioHardwareCommand | null;
  readonly summaryKo: string;
}

export interface SmartwatchDeadlineHapticTick {
  readonly experimental: true;
  /** 비생체·비의료 마감 타이머 전용 햅틱임을 명시한다. */
  readonly isBiometricOrMedical: false;
  readonly category: "deadline-timer-reminder";
  readonly minutesRemaining: number;
  readonly pulsePatternMs: readonly number[];
  readonly labelKo: string;
}

/** 스마트워치 크라운 회전 틱을 브러시 크기 단계 커맨드로 변환한다(실험적). 비유한 입력은 즉시 무시한다. */
export function mapSmartwatchCrownTicks(rawDeltaTicks: number, pxPerTick = 2): SmartwatchCrownResult {
  if (!Number.isFinite(rawDeltaTicks) || !Number.isFinite(pxPerTick)) {
    return Object.freeze({
      experimental: true,
      deltaTicks: 0,
      deltaPx: 0,
      busCommand: null,
      summaryKo: "유효하지 않은 워치 크라운 입력 무시 (실험적)",
    });
  }
  const deltaTicks = Math.round(clampFinite(rawDeltaTicks, -24, 24, 0));
  const safePxPerTick = Math.round(clampFinite(pxPerTick, 1, 10, 2));
  const deltaPx = Math.round(clampFinite(deltaTicks * safePxPerTick, -100, 100, 0));

  return Object.freeze({
    experimental: true,
    deltaTicks,
    deltaPx,
    busCommand: deltaPx !== 0
      ? Object.freeze({ kind: "brush-size-delta", deltaPx, source: "watch-ble" })
      : null,
    summaryKo: deltaPx === 0
      ? "워치 크라운 대기"
      : `워치 크라운 브러시 ${deltaPx > 0 ? `+${deltaPx}` : deltaPx}px (실험적)`,
  });
}

/** 마감 일정 기준의 비생체·비의료 단순 진동 알림 패킷을 만든다(실험적). 비유한/음수 분은 `null`로 거부한다. */
export function createSmartwatchDeadlineHapticTick(
  minutesRemaining: number,
  milestoneLabel = "원고 마감",
): SmartwatchDeadlineHapticTick | null {
  if (!Number.isFinite(minutesRemaining) || minutesRemaining < 0) {
    return null;
  }
  const safeMinutes = Math.round(clampFinite(minutesRemaining, 0, 1440, 0));
  const cleanLabel = (typeof milestoneLabel === "string" ? milestoneLabel.trim().slice(0, 32) : "") || "원고 마감";
  const pulsePatternMs = safeMinutes <= 10 ? Object.freeze([60, 40, 60]) : Object.freeze([45]);
  return Object.freeze({
    experimental: true,
    isBiometricOrMedical: false,
    category: "deadline-timer-reminder",
    minutesRemaining: safeMinutes,
    pulsePatternMs,
    labelKo: `${cleanLabel} ${safeMinutes}분 전 알림 진동 (타이머 전용 · 비의료)`,
  });
}

// === 5. E-Ink 15 KB/s 이하 초저대역 교정 보드 (실제 토큰 버킷 + 끝점 보존 압축) ===

/** 15 KiB/s (`15,360 B/s`) 상한. */
export const EINK_MAX_BYTES_PER_SECOND = 15 * 1024;
const EINK_WRAPPER_OVERHEAD_BYTES = 26; // '{"v":1,"m":"mono","k":[]}'

export interface EinkStrokePoint {
  readonly x: number;
  readonly y: number;
}

export interface EinkRedlineStroke {
  readonly id: string;
  readonly points: readonly EinkStrokePoint[];
}

export interface EinkBandwidthConsumeResult {
  readonly allowed: boolean;
  readonly remainingBytes: number;
  readonly retryAfterMs: number;
}

export interface EinkBandwidthTokenBucket {
  readonly capacityBytes: number;
  readonly refillBytesPerSecond: number;
  availableBytes: (nowMs?: number) => number;
  consume: (byteLength: number, nowMs?: number) => EinkBandwidthConsumeResult;
  reset: (nowMs?: number) => void;
}

export interface EinkStrokeDeltaPacket {
  readonly payloadJson: string;
  readonly byteLength: number;
  readonly windowSeconds: number;
  readonly bytesPerSecond: number;
  readonly kilobytesPerSecond: number;
  readonly withinBandwidthGuard: boolean;
  readonly encodedStrokeCount: number;
  readonly droppedPointCount: number;
  readonly truncated: boolean;
}

function defaultMonotonicMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

/** 단조 시계(`performance.now`) 기반 실제 15 KB/s E-Ink 대역폭 토큰 버킷을 생성한다. */
export function createEinkBandwidthTokenBucket(options?: {
  readonly capacityBytes?: number;
  readonly refillBytesPerSecond?: number;
  readonly initialNowMs?: number;
}): EinkBandwidthTokenBucket {
  const capacityBytes = Math.round(clampFinite(options?.capacityBytes ?? EINK_MAX_BYTES_PER_SECOND, 256, EINK_MAX_BYTES_PER_SECOND, EINK_MAX_BYTES_PER_SECOND));
  const refillBytesPerSecond = Math.round(clampFinite(options?.refillBytesPerSecond ?? EINK_MAX_BYTES_PER_SECOND, 256, EINK_MAX_BYTES_PER_SECOND, EINK_MAX_BYTES_PER_SECOND));
  let tokens = capacityBytes;
  let lastRefillMs = Number.isFinite(options?.initialNowMs) ? options!.initialNowMs! : defaultMonotonicMs();

  const refill = (nowMs: number): void => {
    const safeNow = Number.isFinite(nowMs) ? nowMs : lastRefillMs;
    const elapsedSec = Math.max(0, (safeNow - lastRefillMs) / 1000);
    if (elapsedSec > 0) {
      tokens = Math.min(capacityBytes, tokens + elapsedSec * refillBytesPerSecond);
      lastRefillMs = safeNow;
    }
  };

  return {
    capacityBytes,
    refillBytesPerSecond,
    availableBytes(nowMs = defaultMonotonicMs()): number {
      refill(nowMs);
      return Math.floor(tokens);
    },
    consume(byteLength: number, nowMs = defaultMonotonicMs()): EinkBandwidthConsumeResult {
      refill(nowMs);
      const safeBytes = Number.isFinite(byteLength) && byteLength > 0 ? Math.ceil(byteLength) : 0;
      if (safeBytes <= tokens) {
        tokens -= safeBytes;
        return Object.freeze({ allowed: true, remainingBytes: Math.floor(tokens), retryAfterMs: 0 });
      }
      const deficit = safeBytes - tokens;
      const retryAfterMs = Math.ceil((deficit / refillBytesPerSecond) * 1000);
      return Object.freeze({ allowed: false, remainingBytes: Math.floor(tokens), retryAfterMs });
    },
    reset(nowMs = defaultMonotonicMs()): void {
      tokens = capacityBytes;
      lastRefillMs = Number.isFinite(nowMs) ? nowMs : defaultMonotonicMs();
    },
  };
}

/** 애니메이션 없는 흑백 고대비 E-Ink 교정 보드 전용 URL을 생성한다(엄격한 신뢰 출처 검증). */
export function buildEinkRedlineViewUrl(params: {
  readonly origin?: string;
  readonly episodeId: string;
  readonly pageNumber: number;
  readonly allowDevLocalhost?: boolean;
}): string {
  const safeOrigin = sanitizeTrustedStudioOrigin(params.origin, {
    allowDevLocalhost: params.allowDevLocalhost,
  });
  const cleanEpisode = params.episodeId.replace(/[^a-zA-Z0-9_-]/gu, "").slice(0, 48) || "ep-01";
  const safePage = Math.max(1, Math.min(999, Math.round(clampFinite(params.pageNumber, 1, 999, 1))));
  return `${safeOrigin}/studio/companion/review?view=eink-redline&contrast=mono&motion=none&episode=${encodeURIComponent(cleanEpisode)}&page=${safePage}`;
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length;
}

/** 스킵된 차분 쌍을 누적 합산해 스트로크 시작점과 끝점 기하를 보존한 채 포인트를 절반으로 줄인다. */
function decimateDeltasPreservingGeometry(deltas: readonly number[]): number[] {
  const pairCount = Math.floor(deltas.length / 2);
  if (pairCount <= 2) return [...deltas];
  const result: number[] = [deltas[0]!, deltas[1]!];
  for (let pairIdx = 2; pairIdx < pairCount; pairIdx += 2) {
    const prevX = deltas[(pairIdx - 1) * 2]!;
    const prevY = deltas[(pairIdx - 1) * 2 + 1]!;
    const curX = deltas[pairIdx * 2]!;
    const curY = deltas[pairIdx * 2 + 1]!;
    result.push(prevX + curX, prevY + curY);
  }
  if (pairCount % 2 === 0) {
    result.push(deltas[(pairCount - 1) * 2]!, deltas[(pairCount - 1) * 2 + 1]!);
  }
  return result;
}

function shortStableStrokeId(rawId: string, index: number): string {
  const clean = rawId.replace(/[^a-zA-Z0-9_-]/gu, "").slice(0, 6) || "r";
  return `${clean}_${index.toString(36)}`;
}

/**
 * 교정 레드라인 스트로크를 정수 차분(delta)으로 O(n) 압축하고 `<= 15 KB/s` 대역폭 가드를 강제한다.
 * - `windowSeconds`는 최대 `1.0`초로 상한을 걸어 버스트 자기 인증을 원천 차단한다.
 * - `tokenBucket` 전달 시 단조 시계 토큰 버킷 잔여 예산을 실제 차감한다.
 */
export function encodeEinkStrokeDeltaPacket(
  strokes: readonly EinkRedlineStroke[],
  windowSeconds = 1,
  options?: { readonly tokenBucket?: EinkBandwidthTokenBucket; readonly nowMs?: number },
): EinkStrokeDeltaPacket {
  const safeWindowSec = clampFinite(windowSeconds, 0.1, 1, 1);
  let maxBytesBudget = Math.floor(EINK_MAX_BYTES_PER_SECOND * safeWindowSec);
  if (options?.tokenBucket) {
    maxBytesBudget = Math.min(maxBytesBudget, options.tokenBucket.availableBytes(options.nowMs));
  }

  const encodedEntries: string[] = [];
  let runningBytes = EINK_WRAPPER_OVERHEAD_BYTES;
  let droppedPointCount = 0;
  let truncated = false;

  for (let strokeIndex = 0; strokeIndex < strokes.length; strokeIndex += 1) {
    const stroke = strokes[strokeIndex];
    if (!stroke) continue;
    const strokeId = shortStableStrokeId(stroke.id, strokeIndex);
    const deltas: number[] = [];
    let prevX = 0;
    let prevY = 0;

    for (let i = 0; i < stroke.points.length; i += 1) {
      const pt = stroke.points[i];
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        droppedPointCount += 1;
        continue;
      }
      const qx = Math.round(clampFinite(pt.x, -4096, 4096, 0));
      const qy = Math.round(clampFinite(pt.y, -4096, 4096, 0));
      const isFirstValidPoint = deltas.length === 0;
      const dx = isFirstValidPoint ? qx : qx - prevX;
      const dy = isFirstValidPoint ? qy : qy - prevY;
      if (!isFirstValidPoint && Math.abs(dx) < 2 && Math.abs(dy) < 2) {
        droppedPointCount += 1;
        continue;
      }
      deltas.push(dx, dy);
      prevX = qx;
      prevY = qy;
    }

    if (deltas.length === 0) continue;

    const commaCost = encodedEntries.length > 0 ? 1 : 0;
    const fullEntry = JSON.stringify({ s: strokeId, d: deltas });
    const fullBytes = utf8ByteLength(fullEntry) + commaCost;
    if (runningBytes + fullBytes <= maxBytesBudget) {
      encodedEntries.push(fullEntry);
      runningBytes += fullBytes;
      continue;
    }

    truncated = true;
    const decimated = decimateDeltasPreservingGeometry(deltas);
    const reducedPairs = Math.max(0, (deltas.length - decimated.length) / 2);
    droppedPointCount += reducedPairs;
    const decimatedEntry = JSON.stringify({ s: strokeId, d: decimated });
    const decimatedBytes = utf8ByteLength(decimatedEntry) + commaCost;
    if (decimated.length >= 2 && runningBytes + decimatedBytes <= maxBytesBudget) {
      encodedEntries.push(decimatedEntry);
      runningBytes += decimatedBytes;
      continue;
    }

    // 이번 스트로크가 예산에 안 들어가더라도 더 작은 후속 스트로크를 담을 수 있도록 continue한다.
    droppedPointCount += decimated.length / 2;
  }

  const payloadJson = `{"v":1,"m":"mono","k":[${encodedEntries.join(",")}]}`;
  const byteLength = utf8ByteLength(payloadJson);
  let bucketAllowed = true;
  if (options?.tokenBucket) {
    const consumed = options.tokenBucket.consume(byteLength, options.nowMs);
    bucketAllowed = consumed.allowed;
  }
  const bytesPerSecond = roundFinite(byteLength / safeWindowSec, 1);
  const kilobytesPerSecond = roundFinite(bytesPerSecond / 1024, 2);

  return Object.freeze({
    payloadJson,
    byteLength,
    windowSeconds: safeWindowSec,
    bytesPerSecond,
    kilobytesPerSecond,
    withinBandwidthGuard: bucketAllowed && bytesPerSecond <= EINK_MAX_BYTES_PER_SECOND,
    encodedStrokeCount: encodedEntries.length,
    droppedPointCount,
    truncated,
  });
}
