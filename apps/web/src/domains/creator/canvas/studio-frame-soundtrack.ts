import { frameDurationsMs, frameIndexAtElapsed } from "../studio-frame-animation-timing";

import type { StudioAnimFrame } from "../timeline/frame-animation";

/** 문서에 인라인으로 넣는 소리의 상한. PNG 셀과 같이 커지면 저장이 무거워진다. */
export const FRAME_SOUNDTRACK_MAX_BYTES = 1_500_000;
export const FRAME_SOUNDTRACK_MAX_DURATION_MS = 10 * 60 * 1000;
const LABEL_MAX = 40;

const AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/ogg",
  "audio/webm",
  "audio/mp4",
  "audio/aac",
]);

export interface StudioFrameSoundtrack {
  readonly label: string;
  readonly mimeType: string;
  readonly durationMs: number;
  readonly dataUrl: string;
  readonly muted: boolean;
}

export type FrameSoundtrackRejection = "mime" | "payload" | "duration" | "label";

export function soundtrackLabel(raw: string): string {
  const cleaned = Array.from(raw, (char) => (char.charCodeAt(0) < 32 ? " " : char)).join("").replace(/\s+/gu, " ").trim();
  const base = cleaned.length > 0 ? cleaned : "소리";
  return base.length > LABEL_MAX ? base.slice(0, LABEL_MAX) : base;
}

function dataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return Number.POSITIVE_INFINITY;
  const payload = dataUrl.slice(comma + 1).replace(/\s/gu, "");
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  return Math.floor((payload.length * 3) / 4) - padding;
}

export function createFrameSoundtrack(input: {
  readonly label: string;
  readonly mimeType: string;
  readonly durationMs: number;
  readonly dataUrl: string;
}): { ok: true; soundtrack: StudioFrameSoundtrack } | { ok: false; reason: FrameSoundtrackRejection } {
  const mimeType = input.mimeType.trim().toLowerCase();
  if (!AUDIO_MIME_TYPES.has(mimeType)) return { ok: false, reason: "mime" };
  if (!input.dataUrl.startsWith(`data:${mimeType}`)) return { ok: false, reason: "payload" };
  if (dataUrlByteLength(input.dataUrl) > FRAME_SOUNDTRACK_MAX_BYTES) return { ok: false, reason: "payload" };
  if (!Number.isFinite(input.durationMs) || input.durationMs < 1 || input.durationMs > FRAME_SOUNDTRACK_MAX_DURATION_MS) {
    return { ok: false, reason: "duration" };
  }
  const label = soundtrackLabel(input.label);
  if (label.length === 0) return { ok: false, reason: "label" };
  return {
    ok: true,
    soundtrack: {
      label,
      mimeType,
      durationMs: Math.round(input.durationMs),
      dataUrl: input.dataUrl,
      muted: false,
    },
  };
}

export function readFrameSoundtrack(raw: unknown): StudioFrameSoundtrack | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<StudioFrameSoundtrack>;
  if (typeof value.label !== "string" || typeof value.mimeType !== "string" || typeof value.dataUrl !== "string") return null;
  if (typeof value.durationMs !== "number") return null;
  const created = createFrameSoundtrack({
    label: value.label,
    mimeType: value.mimeType,
    durationMs: value.durationMs,
    dataUrl: value.dataUrl,
  });
  if (!created.ok) return null;
  return { ...created.soundtrack, muted: value.muted === true };
}

/** 소리 재생 시각(ms)에 해당하는 셀 인덱스. 소리가 없으면 null. */
export function frameIndexForSoundtrackTime(
  frames: readonly StudioAnimFrame[],
  fps: number | undefined,
  loop: boolean,
  soundtrack: StudioFrameSoundtrack | null | undefined,
  elapsedMs: number,
): number | null {
  if (!soundtrack || soundtrack.muted || frames.length === 0) return null;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  return frameIndexAtElapsed(frameDurationsMs([...frames], fps ?? 12), elapsedMs, loop);
}
