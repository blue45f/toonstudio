import { normalizeCalligraphyStylusInput } from "../brush/brush";
import { studioInkFallbackPressure } from "../brush/studio-ink-pressure-model";
import { resolveShiftFreehandTransition } from "../brush/studio-stroke-constrain";
import { applyStudioStylusTiltHandedness } from "../brush/studio-stylus-tilt-mouse-policy";
import { normalizeStudioPersistedPointerChannels } from "../workspace/persisted-pointer-channels";

import type { DrawEl } from "../studio-element-model";

import { isStudioInkInputContractV2 } from "@/shared/lib/studio-ink-input-contract";

export function appendMutableChannel(
  values: number[] | undefined,
  value: number,
  prevCount: number,
  fallback = 0,
): number[] {
  const aligned = values ?? [];
  if (aligned.length > prevCount) aligned.length = prevCount;
  while (aligned.length < prevCount) aligned.push(fallback);
  aligned.push(value);
  return aligned;
}

export function appendDraftChannel(
  values: number[] | undefined,
  value: number,
  prevCount: number,
  owns: boolean,
  fallback = 0,
): number[] {
  if (owns && values) return appendMutableChannel(values, value, prevCount, fallback);
  const aligned = new Array<number>(prevCount + 1);
  for (let i = 0; i < prevCount; i += 1) aligned[i] = values?.[i] ?? fallback;
  aligned[prevCount] = value;
  return aligned;
}

export function buildShiftConstrainedFreehandStroke(input: {
  readonly current: DrawEl;
  readonly pointerSample: PointerEvent;
  readonly timeOriginMilliseconds: number | null;
  readonly targetX: number;
  readonly targetY: number;
  readonly pressure: number;
  readonly speed: number;
}): {
  readonly nextShift: DrawEl;
  readonly stabilizerState: ReturnType<typeof resolveShiftFreehandTransition>["stabilizerState"];
} {
  const { current, pointerSample, timeOriginMilliseconds, targetX, targetY, pressure, speed } = input;
  const transition = resolveShiftFreehandTransition({
    currentPoints: current.points,
    currentPressures: current.pressures,
    endX: targetX,
    endY: targetY,
    pressure,
  });
  const shiftPersistsExtendedChannels = isStudioInkInputContractV2(
    current.inkInput,
  );
  const shiftPointerChannels = normalizeStudioPersistedPointerChannels(
    pointerSample,
    {
      timeOriginMilliseconds: timeOriginMilliseconds ?? pointerSample.timeStamp,
      previousTimeOffsetMilliseconds: current.sampleTimeOffsets?.[0] ?? 0,
      sourceTimeMilliseconds: pointerSample.timeStamp,
    },
  );
  const shiftStylus = shiftPersistsExtendedChannels
    ? applyStudioStylusTiltHandedness(normalizeCalligraphyStylusInput(pointerSample))
    : null;
  const shiftTangentialPressure =
    Number.isFinite(pointerSample.tangentialPressure)
      ? Math.min(1, Math.max(-1, pointerSample.tangentialPressure))
      : 0;
  const nextShift: DrawEl = {
    ...current,
    points: transition.points,
    pressures: transition.pressures,
    // A v2 retained-input stroke remains exactly aligned even while Shift replaces its whole
    // path with a two-point segment. Legacy contracts keep their historical omitted arrays.
    tiltXs: shiftStylus
      ? [current.tiltXs?.[0] ?? 0, shiftStylus.tiltX]
      : undefined,
    tiltYs: shiftStylus
      ? [current.tiltYs?.[0] ?? 0, shiftStylus.tiltY]
      : undefined,
    twists: shiftStylus
      ? [current.twists?.[0] ?? 0, shiftStylus.twist]
      : undefined,
    speeds: shiftPersistsExtendedChannels
      ? [current.speeds?.[0] ?? 0, speed]
      : undefined,
    tangentialPressures: shiftPersistsExtendedChannels
      ? [
          current.tangentialPressures?.[0] ?? 0,
          shiftTangentialPressure,
        ]
      : undefined,
    altitudeAngles: shiftPersistsExtendedChannels
      ? [
          current.altitudeAngles?.[0] ?? Math.PI / 2,
          shiftPointerChannels.altitudeAngle,
        ]
      : undefined,
    azimuthAngles: shiftPersistsExtendedChannels
      ? [
          current.azimuthAngles?.[0] ?? 0,
          shiftPointerChannels.azimuthAngle,
        ]
      : undefined,
    contactWidths: shiftPersistsExtendedChannels
      ? [
          current.contactWidths?.[0] ?? 1,
          shiftPointerChannels.contactWidth,
        ]
      : undefined,
    contactHeights: shiftPersistsExtendedChannels
      ? [
          current.contactHeights?.[0] ?? 1,
          shiftPointerChannels.contactHeight,
        ]
      : undefined,
    sampleTimeOffsets: shiftPersistsExtendedChannels
      ? [
          current.sampleTimeOffsets?.[0] ?? 0,
          shiftPointerChannels.timeOffsetMilliseconds,
        ]
      : undefined,
  };
  return { nextShift, stabilizerState: transition.stabilizerState };
}

export function appendDirectFreehandSample(input: {
  readonly current: DrawEl;
  readonly targetX: number;
  readonly targetY: number;
  readonly pressure: number;
  readonly previousPointCount: number;
  readonly stylus: ReturnType<typeof applyStudioStylusTiltHandedness> | null;
  readonly captureMotionChannels: boolean;
  readonly speed: number;
  readonly tangentialPressure: number;
  readonly captureExtendedInkSensorChannels: boolean;
  readonly persistedPointerChannels: ReturnType<typeof normalizeStudioPersistedPointerChannels> | null;
}): void {
  const {
    current,
    targetX,
    targetY,
    pressure,
    previousPointCount,
    stylus,
    captureMotionChannels,
    speed,
    tangentialPressure,
    captureExtendedInkSensorChannels,
    persistedPointerChannels,
  } = input;
  current.points.push(targetX, targetY);
  if (!current.pressures) {
    const fallback = studioInkFallbackPressure(current.pressureModel);
    current.pressures = Array.from({ length: previousPointCount }, () => fallback);
  }
  current.pressures.push(pressure);
  if (stylus) {
    current.tiltXs = appendMutableChannel(current.tiltXs, stylus.tiltX, previousPointCount);
    current.tiltYs = appendMutableChannel(current.tiltYs, stylus.tiltY, previousPointCount);
    current.twists = appendMutableChannel(current.twists, stylus.twist, previousPointCount);
  }
  if (captureMotionChannels) {
    current.speeds = appendMutableChannel(current.speeds, speed, previousPointCount);
    current.tangentialPressures = appendMutableChannel(current.tangentialPressures, tangentialPressure, previousPointCount);
  }
  if (captureExtendedInkSensorChannels && persistedPointerChannels) {
    current.altitudeAngles = appendMutableChannel(current.altitudeAngles, persistedPointerChannels.altitudeAngle, previousPointCount);
    current.azimuthAngles = appendMutableChannel(current.azimuthAngles, persistedPointerChannels.azimuthAngle, previousPointCount);
    current.contactWidths = appendMutableChannel(current.contactWidths, persistedPointerChannels.contactWidth, previousPointCount);
    current.contactHeights = appendMutableChannel(current.contactHeights, persistedPointerChannels.contactHeight, previousPointCount);
    current.sampleTimeOffsets = appendMutableChannel(current.sampleTimeOffsets, persistedPointerChannels.timeOffsetMilliseconds, previousPointCount);
  }
}

export function buildNextFreehandDrawEl(input: {
  readonly current: DrawEl;
  readonly targetX: number;
  readonly targetY: number;
  readonly pressure: number;
  readonly previousPointCount: number;
  readonly ownsDraftArrays: boolean;
  readonly stylus: ReturnType<typeof applyStudioStylusTiltHandedness> | null;
  readonly captureMotionChannels: boolean;
  readonly speed: number;
  readonly tangentialPressure: number;
  readonly persistedPointerChannels: ReturnType<typeof normalizeStudioPersistedPointerChannels> | null;
}): { readonly next: DrawEl; readonly nextPoints: number[] } {
  const {
    current,
    targetX,
    targetY,
    pressure,
    previousPointCount,
    ownsDraftArrays,
    stylus,
    captureMotionChannels,
    speed,
    tangentialPressure,
    persistedPointerChannels,
  } = input;
  const nextPoints = ownsDraftArrays
    ? (current.points.push(targetX, targetY), current.points)
    : [...current.points, targetX, targetY];
  const nextPressures = current.pressures
    ? appendDraftChannel(current.pressures, pressure, previousPointCount, ownsDraftArrays, studioInkFallbackPressure(current.pressureModel))
    : [pressure];
  const next: DrawEl = {
    ...current,
    points: nextPoints,
    pressures: nextPressures,
    tiltXs: stylus ? appendDraftChannel(current.tiltXs, stylus.tiltX, previousPointCount, ownsDraftArrays) : current.tiltXs,
    tiltYs: stylus ? appendDraftChannel(current.tiltYs, stylus.tiltY, previousPointCount, ownsDraftArrays) : current.tiltYs,
    twists: stylus ? appendDraftChannel(current.twists, stylus.twist, previousPointCount, ownsDraftArrays) : current.twists,
    speeds: captureMotionChannels ? appendDraftChannel(current.speeds, speed, previousPointCount, ownsDraftArrays) : current.speeds,
    tangentialPressures: captureMotionChannels ? appendDraftChannel(current.tangentialPressures, tangentialPressure, previousPointCount, ownsDraftArrays) : current.tangentialPressures,
    altitudeAngles: persistedPointerChannels ? appendDraftChannel(current.altitudeAngles, persistedPointerChannels.altitudeAngle, previousPointCount, ownsDraftArrays) : current.altitudeAngles,
    azimuthAngles: persistedPointerChannels ? appendDraftChannel(current.azimuthAngles, persistedPointerChannels.azimuthAngle, previousPointCount, ownsDraftArrays) : current.azimuthAngles,
    contactWidths: persistedPointerChannels ? appendDraftChannel(current.contactWidths, persistedPointerChannels.contactWidth, previousPointCount, ownsDraftArrays) : current.contactWidths,
    contactHeights: persistedPointerChannels ? appendDraftChannel(current.contactHeights, persistedPointerChannels.contactHeight, previousPointCount, ownsDraftArrays) : current.contactHeights,
    sampleTimeOffsets: persistedPointerChannels ? appendDraftChannel(current.sampleTimeOffsets, persistedPointerChannels.timeOffsetMilliseconds, previousPointCount, ownsDraftArrays) : current.sampleTimeOffsets,
  };
  return { next, nextPoints };
}
