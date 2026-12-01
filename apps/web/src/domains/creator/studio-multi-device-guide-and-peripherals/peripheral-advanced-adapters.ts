/**
 * 고급 주변기기 어댑터 모듈:
 * - 게임패드(Joy-Con · DualSense) 원형 데드존 필터링 · 적응형 트리거 서술자(`[0, 1]`)
 * - WebMIDI CC(0..127) 노브 보간 매퍼
 * - 스마트워치 BLE 브리지 (실험적, 크라운 틱 -> 브러시 단계, 비생체·비의료 마감 타이머 햅틱)
 * - E-Ink 15 KB/s 이하 초저대역 무애니메이션 흑백 교정 보드 URL · 스트로크 델타 압축기
 */

import type { StudioHardwareCommand } from "../hardware-command-bus";

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const roundTo = (value: number, digits = 2): number => {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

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
  const deadzone = clamp(sample.deadzone ?? 0.16, 0.05, 0.45);
  const maxRotate = clamp(sample.maxRotateDegPerTick ?? 18, 1, 90);
  const maxPan = clamp(sample.maxPanPxPerTick ?? 40, 1, 200);

  const rawX = Number.isFinite(sample.axisX) ? clamp(sample.axisX, -1, 1) : 0;
  const rawY = Number.isFinite(sample.axisY) ? clamp(sample.axisY, -1, 1) : 0;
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
  const panX = roundTo(dirX * rescaledMag * maxPan, 1);
  const panY = roundTo(dirY * rescaledMag * maxPan, 1);
  const rotateDeg = roundTo(dirX * rescaledMag * maxRotate, 1);
  const roundedDeg = Math.round(rotateDeg);

  return Object.freeze({
    magnitude: roundTo(rescaledMag, 3),
    inDeadzone: false,
    panX,
    panY,
    rotateDeg,
    busCommand: roundedDeg !== 0
      ? Object.freeze({ kind: "canvas-rotate-delta", deltaDeg: roundedDeg, source: "companion-bridge" })
      : null,
  });
}

export type MidiDialTargetParameter = "brush-opacity" | "brush-size";

export interface WebMidiDialResult {
  readonly ccValue: number;
  readonly normalized: number;
  readonly target: MidiDialTargetParameter;
  readonly mappedValue: number;
  readonly delta: number;
  readonly busCommand: StudioHardwareCommand | null;
  readonly summaryKo: string;
}

/** WebMIDI CC(0..127) 노브 입력을 부드럽게 보간해 브러시 불투명도(%) 또는 크기(px) 커맨드로 변환한다. */
export function mapWebMidiCcToStudioParameter(params: {
  readonly rawCcValue: number;
  readonly target: MidiDialTargetParameter;
  readonly previousValue?: number;
  readonly smoothingAlpha?: number;
}): WebMidiDialResult {
  const ccValue = Math.round(clamp(params.rawCcValue, 0, 127));
  const normalized = roundTo(ccValue / 127, 4);
  const alpha = clamp(params.smoothingAlpha ?? 0.65, 0.1, 1);

  if (params.target === "brush-opacity") {
    const rawTargetPercent = 5 + normalized * 95;
    const prev = Number.isFinite(params.previousValue) ? clamp(params.previousValue!, 5, 100) : rawTargetPercent;
    const smoothed = Math.round(prev + (rawTargetPercent - prev) * alpha);
    const delta = Math.round(clamp(smoothed - prev, -100, 100));
    return Object.freeze({
      ccValue,
      normalized,
      target: "brush-opacity",
      mappedValue: smoothed,
      delta,
      busCommand: delta !== 0
        ? Object.freeze({ kind: "layer-opacity-delta", deltaPercent: delta, source: "webhid-left-hand" })
        : null,
      summaryKo: `MIDI 노브 불투명도 ${smoothed}%`,
    });
  }

  const rawTargetPx = 1 + normalized * 199;
  const prevPx = Number.isFinite(params.previousValue) ? clamp(params.previousValue!, 1, 200) : rawTargetPx;
  const smoothedPx = Math.round(prevPx + (rawTargetPx - prevPx) * alpha);
  const deltaPx = Math.round(clamp(smoothedPx - prevPx, -100, 100));
  return Object.freeze({
    ccValue,
    normalized,
    target: "brush-size",
    mappedValue: smoothedPx,
    delta: deltaPx,
    busCommand: deltaPx !== 0
      ? Object.freeze({ kind: "brush-size-delta", deltaPx, source: "webhid-left-hand" })
      : null,
    summaryKo: `MIDI 노브 브러시 크기 ${smoothedPx}px`,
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
  const tension = mode === "off" ? 0 : roundTo(clamp(rawTension, 0, 1), 3);
  const startPosition = mode === "off" ? 0 : roundTo(clamp(rawStartPosition, 0, 1), 3);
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

/** 스마트워치 크라운 회전 틱을 브러시 크기 단계 커맨드로 변환한다(실험적). */
export function mapSmartwatchCrownTicks(rawDeltaTicks: number, pxPerTick = 2): SmartwatchCrownResult {
  const deltaTicks = Math.round(clamp(rawDeltaTicks, -24, 24));
  const safePxPerTick = Math.round(clamp(pxPerTick, 1, 10));
  const deltaPx = Math.round(clamp(deltaTicks * safePxPerTick, -100, 100));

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

/** 마감 일정 기준의 비생체·비의료 단순 진동 알림 패킷을 만든다(실험적). */
export function createSmartwatchDeadlineHapticTick(
  minutesRemaining: number,
  milestoneLabel = "원고 마감",
): SmartwatchDeadlineHapticTick {
  const safeMinutes = Math.max(0, Math.round(clamp(minutesRemaining, 0, 1440)));
  const cleanLabel = milestoneLabel.trim() || "원고 마감";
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

// === 5. E-Ink 15 KB/s 이하 초저대역 교정 보드 ===

export const EINK_MAX_BYTES_PER_SECOND = 15 * 1024; // 15,360 B/s

export interface EinkStrokePoint {
  readonly x: number;
  readonly y: number;
}

export interface EinkRedlineStroke {
  readonly id: string;
  readonly points: readonly EinkStrokePoint[];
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

/** 애니메이션 없는 흑백 고대비 E-Ink 교정 보드 전용 URL을 생성한다. */
export function buildEinkRedlineViewUrl(params: {
  readonly origin?: string;
  readonly episodeId: string;
  readonly pageNumber: number;
}): string {
  const safeOrigin = params.origin && /^https?:\/\//i.test(params.origin)
    ? params.origin.replace(/\/+$/u, "")
    : "https://www.toonstudio.cloud";
  const cleanEpisode = params.episodeId.replace(/[^a-zA-Z0-9_-]/gu, "").slice(0, 48) || "ep-01";
  const safePage = Math.max(1, Math.min(999, Math.round(clamp(params.pageNumber, 1, 999))));
  return `${safeOrigin}/studio/companion/review?view=eink-redline&contrast=mono&motion=none&episode=${encodeURIComponent(cleanEpisode)}&page=${safePage}`;
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length;
}

/**
 * 교정 레드라인 스트로크를 정수 차분(delta)으로 압축하고 `<= 15 KB/s` 대역폭 가드를 강제한다.
 */
export function encodeEinkStrokeDeltaPacket(
  strokes: readonly EinkRedlineStroke[],
  windowSeconds = 1,
): EinkStrokeDeltaPacket {
  const safeWindowSec = clamp(windowSeconds, 0.25, 60);
  const maxBytesBudget = Math.floor(EINK_MAX_BYTES_PER_SECOND * safeWindowSec);

  const compactStrokes: { readonly s: string; readonly d: number[] }[] = [];
  let droppedPointCount = 0;
  let truncated = false;

  for (const stroke of strokes) {
    const cleanId = stroke.id.replace(/[^a-zA-Z0-9_-]/gu, "").slice(0, 12) || "r";
    const deltas: number[] = [];
    let prevX = 0;
    let prevY = 0;
    for (let i = 0; i < stroke.points.length; i += 1) {
      const pt = stroke.points[i];
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        droppedPointCount += 1;
        continue;
      }
      const qx = Math.round(clamp(pt.x, -4096, 4096));
      const qy = Math.round(clamp(pt.y, -4096, 4096));
      const dx = i === 0 ? qx : qx - prevX;
      const dy = i === 0 ? qy : qy - prevY;
      if (i > 0 && Math.abs(dx) < 2 && Math.abs(dy) < 2) {
        droppedPointCount += 1;
        continue;
      }
      deltas.push(dx, dy);
      prevX = qx;
      prevY = qy;
    }

    if (deltas.length === 0) continue;

    const candidate = [...compactStrokes, { s: cleanId, d: deltas }];
    const candidateJson = JSON.stringify({ v: 1, m: "mono", k: candidate });
    if (utf8ByteLength(candidateJson) <= maxBytesBudget) {
      compactStrokes.push({ s: cleanId, d: deltas });
      continue;
    }

    truncated = true;
    const decimated: number[] = [];
    for (let idx = 0; idx < deltas.length; idx += 4) {
      decimated.push(deltas[idx]!, deltas[idx + 1]!);
    }
    const reducedDeltaPoints = Math.max(0, (deltas.length - decimated.length) / 2);
    droppedPointCount += reducedDeltaPoints;
    const decimatedCandidate = [...compactStrokes, { s: cleanId, d: decimated }];
    if (decimated.length >= 2 && utf8ByteLength(JSON.stringify({ v: 1, m: "mono", k: decimatedCandidate })) <= maxBytesBudget) {
      compactStrokes.push({ s: cleanId, d: decimated });
    } else {
      droppedPointCount += decimated.length / 2;
      break;
    }
  }

  const payloadJson = JSON.stringify({ v: 1, m: "mono", k: compactStrokes });
  const byteLength = utf8ByteLength(payloadJson);
  const bytesPerSecond = roundTo(byteLength / safeWindowSec, 1);
  const kilobytesPerSecond = roundTo(bytesPerSecond / 1024, 2);

  return Object.freeze({
    payloadJson,
    byteLength,
    windowSeconds: safeWindowSec,
    bytesPerSecond,
    kilobytesPerSecond,
    withinBandwidthGuard: bytesPerSecond <= EINK_MAX_BYTES_PER_SECOND,
    encodedStrokeCount: compactStrokes.length,
    droppedPointCount,
    truncated,
  });
}
