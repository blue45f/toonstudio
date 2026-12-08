import {
  DEFAULT_CHARACTER_PALETTES,
  UNDERPAINTING_CHARACTER_LABELS,
  type UnderpaintingCharacterLabel,
  type UnderpaintingCharacterPalette,
  type UnderpaintingImageLike,
  type UnderpaintingMarkingStroke,
} from "./studio-underpainting-three-layer-engine";
import type { StudioAutoColorHintSeed } from "../studio-auto-color-hints";

export const STUDIO_UNDERPAINTING_OPEN_EVENT = "studio:underpainting-open-request";

export interface UnderpaintingOpenRequestPayload {
  readonly cutId: string;
  readonly sourceLineartLayerId?: string;
  readonly sourceHintsSeedCount?: number;
  readonly image?: UnderpaintingImageLike | null;
  readonly imageSrc?: string | null;
  readonly markingStrokes?: readonly UnderpaintingMarkingStroke[];
  readonly characterPalettes?: Partial<
    Record<UnderpaintingCharacterLabel, UnderpaintingCharacterPalette>
  >;
  readonly requestedAt: number;
}

let pendingSyncRequest: UnderpaintingOpenRequestPayload | null = null;

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

function buildDerivedPalette(
  label: UnderpaintingCharacterLabel,
  rgb: readonly [number, number, number],
): UnderpaintingCharacterPalette {
  const [r, g, b] = rgb;
  return {
    label,
    name: DEFAULT_CHARACTER_PALETTES[label].name,
    baseRgb: [clampByte(r), clampByte(g), clampByte(b)],
    shadowRgb: [
      clampByte(r * 0.68),
      clampByte(g * 0.66),
      clampByte(b * 0.78),
    ],
    highlightRgb: [
      clampByte(r + (255 - r) * 0.55),
      clampByte(g + (255 - g) * 0.55),
      clampByte(b + (255 - b) * 0.45),
    ],
  };
}

/** AutoColorHints 스크리블 시드를 A~F 캐릭터 마킹 좌표와 팔레트로 변환한다. */
export function convertAutoColorSeedsToUnderpaintingPins(
  seeds: readonly StudioAutoColorHintSeed[],
  width: number,
  height: number,
  cutId = "CUT-01",
): {
  readonly markingStrokes: readonly UnderpaintingMarkingStroke[];
  readonly characterPalettes: Partial<
    Record<UnderpaintingCharacterLabel, UnderpaintingCharacterPalette>
  >;
} {
  const maxX = Math.max(1, width - 1);
  const maxY = Math.max(1, height - 1);
  const colorToLabel = new Map<string, UnderpaintingCharacterLabel>();
  const characterPalettes: Partial<
    Record<UnderpaintingCharacterLabel, UnderpaintingCharacterPalette>
  > = {};
  const markingStrokes: UnderpaintingMarkingStroke[] = [];

  for (const seed of seeds) {
    const rgb: readonly [number, number, number] = [
      clampByte(seed.color[0]),
      clampByte(seed.color[1]),
      clampByte(seed.color[2]),
    ];
    const colorKey = `${rgb[0]},${rgb[1]},${rgb[2]}`;
    let label = colorToLabel.get(colorKey);
    if (!label) {
      const nextIndex = colorToLabel.size;
      if (nextIndex >= UNDERPAINTING_CHARACTER_LABELS.length) {
        label = UNDERPAINTING_CHARACTER_LABELS[UNDERPAINTING_CHARACTER_LABELS.length - 1];
      } else {
        label = UNDERPAINTING_CHARACTER_LABELS[nextIndex] ?? "A";
        colorToLabel.set(colorKey, label);
        characterPalettes[label] = buildDerivedPalette(label, rgb);
      }
    }
    markingStrokes.push({
      cutId,
      label,
      normalizedXY: [clampUnit(seed.x / maxX), clampUnit(seed.y / maxY)],
    });
  }

  return { markingStrokes, characterPalettes };
}

export function requestStudioUnderpaintingOpen(
  payload: Omit<UnderpaintingOpenRequestPayload, "requestedAt"> & {
    readonly requestedAt?: number;
  },
): UnderpaintingOpenRequestPayload {
  const normalized: UnderpaintingOpenRequestPayload = {
    ...payload,
    requestedAt: payload.requestedAt ?? Date.now(),
  };
  pendingSyncRequest = normalized;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<UnderpaintingOpenRequestPayload>(
        STUDIO_UNDERPAINTING_OPEN_EVENT,
        { detail: normalized },
      ),
    );
  }
  return normalized;
}

export function consumeStudioUnderpaintingSyncRequest(): UnderpaintingOpenRequestPayload | null {
  const next = pendingSyncRequest;
  pendingSyncRequest = null;
  return next;
}

export function subscribeStudioUnderpaintingSyncRequest(
  handler: (payload: UnderpaintingOpenRequestPayload) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const custom = event as CustomEvent<UnderpaintingOpenRequestPayload>;
    if (!custom.detail) return;
    pendingSyncRequest = null;
    handler(custom.detail);
  };
  window.addEventListener(STUDIO_UNDERPAINTING_OPEN_EVENT, listener);
  return () => {
    window.removeEventListener(STUDIO_UNDERPAINTING_OPEN_EVENT, listener);
  };
}
