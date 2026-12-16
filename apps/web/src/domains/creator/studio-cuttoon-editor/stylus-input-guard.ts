/**
 * Stylus Coalesced Telemetry, Hover Discrimination & Broad Palm Touch Rejection Guard.
 * Strictly preserves actual `pressure === 0` hover/release samples without synthesizing fake pressure.
 */

import type { StudioPointerEventLike, StudioStrokePointerSession } from "../canvas/studio-pointer-input";
import type { DrawEl } from "../studio-element-model";
import { isStudioPalmTouchDuringActivePenStroke } from "./studio-cuttoon-stroke-interruption-guard";

export const PALM_CONTACT_SIZE_THRESHOLD_PX = 28 as const;
export const PEN_PALM_COOLDOWN_MS = 500 as const;

export interface StylusSamplePoint {
  readonly clientX: number;
  readonly clientY: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly timeStamp: number;
  readonly pointerType: "pen" | "touch" | "mouse" | "unknown";
  readonly pointerId: number;
  readonly buttons: number;
  readonly width: number;
  readonly height: number;
  readonly isHoverOnly: boolean;
}

function normalizePtrType(value: unknown): "pen" | "touch" | "mouse" | "unknown" {
  if (typeof value !== "string") return "unknown";
  const low = value.toLowerCase();
  if (low === "pen" || low === "touch" || low === "mouse") return low;
  return "unknown";
}

function readNum(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function toSamplePoint(ev: StudioPointerEventLike, fallbackPtrId: number): StylusSamplePoint | null {
  const clientX = readNum(ev.clientX, Number.NaN);
  const clientY = readNum(ev.clientY, Number.NaN);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;

  const pointerType = normalizePtrType(ev.pointerType);
  // Preserve genuine `pressure === 0`! Only clamp valid numeric values into [0, 1].
  const rawPressure = readNum(ev.pressure, 0);
  const pressure = Math.min(1, Math.max(0, rawPressure));
  const buttons = readNum(ev.buttons, 0);
  const isHoverOnly = pointerType === "pen" && buttons === 0 && pressure === 0;

  return {
    clientX,
    clientY,
    pressure,
    tiltX: readNum(ev.tiltX, 0),
    tiltY: readNum(ev.tiltY, 0),
    twist: readNum(ev.twist, 0),
    timeStamp: readNum(ev.timeStamp, 0),
    pointerType,
    pointerId: readNum(ev.pointerId, fallbackPtrId),
    buttons,
    width: Math.max(0, readNum(ev.width, 1)),
    height: Math.max(0, readNum(ev.height, 1)),
    isHoverOnly,
  };
}

export function collectStylusActualSamples(event: StudioPointerEventLike): StylusSamplePoint[] {
  const fallbackPtrId = readNum(event.pointerId, 1);
  if (typeof event.getCoalescedEvents === "function") {
    try {
      const coalesced = event.getCoalescedEvents() as readonly StudioPointerEventLike[] | undefined;
      if (Array.isArray(coalesced) && coalesced.length > 0) {
        const mapped = coalesced
          .map((item) => toSamplePoint(item, fallbackPtrId))
          .filter((item): item is StylusSamplePoint => item !== null);
        if (mapped.length > 0) return mapped;
      }
    } catch {
      // Fallback to root event when synthetic DOM events throw inside getCoalescedEvents.
    }
  }
  const single = toSamplePoint(event, fallbackPtrId);
  return single ? [single] : [];
}

export function shouldRejectStylusTouchOrHover(params: {
  readonly activeSession: StudioStrokePointerSession | null | undefined;
  readonly activeDrawing: DrawEl | null | undefined;
  readonly event: StudioPointerEventLike | null | undefined;
  readonly lastPenActivityTimestampMs?: number | null;
}): { readonly reject: boolean; readonly reason: "active-pen-palm" | "broad-palm-contact" | "pen-hover" | "none" } {
  const { activeSession, activeDrawing, event, lastPenActivityTimestampMs } = params;
  if (!event) return { reject: false, reason: "none" };

  if (isStudioPalmTouchDuringActivePenStroke(activeSession, activeDrawing, event)) {
    return { reject: true, reason: "active-pen-palm" };
  }

  const ptrType = normalizePtrType(event.pointerType);
  const w = Math.max(0, readNum(event.width, 1));
  const h = Math.max(0, readNum(event.height, 1));
  const ts = readNum(event.timeStamp, 0);
  const recentPenActive = typeof lastPenActivityTimestampMs === "number"
    && Number.isFinite(lastPenActivityTimestampMs)
    && ts >= lastPenActivityTimestampMs
    && (ts - lastPenActivityTimestampMs) <= PEN_PALM_COOLDOWN_MS;

  if (
    ptrType === "touch"
    && (w > PALM_CONTACT_SIZE_THRESHOLD_PX || h > PALM_CONTACT_SIZE_THRESHOLD_PX)
    && (activeSession?.pointerType === "pen" || recentPenActive)
  ) {
    return { reject: true, reason: "broad-palm-contact" };
  }

  const buttons = readNum(event.buttons, 0);
  const pressure = readNum(event.pressure, 0);
  if (ptrType === "pen" && buttons === 0 && pressure === 0) {
    return { reject: true, reason: "pen-hover" };
  }

  return { reject: false, reason: "none" };
}
