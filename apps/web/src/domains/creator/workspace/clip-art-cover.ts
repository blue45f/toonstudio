/**
 * 벡터 레이어의 도형과 선을 레이어를 가리는 모양에 맞춰 자른다.
 *
 * 선은 가려진 곳을 잘라 낸 선으로 남긴다(`clip-ink-cover.ts`). 도형은 자른 둘레를 벡터로 되찾기 어렵다. 그래서 일부가 가려진 도형만 한 가지 색으로 칠한
 * 이미지에 모양을 마스크로 붙여 옮긴다. 마스크로 가린 채움 레이어도 같은 이미지가 된다.
 */
import type { El } from "../studio-element-model";
import { withClipOpacity } from "./clip-element-meta";
import type { StudioClipRgbaEncoder } from "./clip-image-convert";
import type { ClipEraseBudget } from "./clip-ink-erase";
import { createClipInkCutter } from "./clip-ink-cover";
import { multiplyClipPlanes, paintClipRings, type ClipCover } from "./clip-plane";
import type { ClipArtPiece, ClipElementFactory } from "./clip-vector-convert";

/** 한 가지 색으로 칠한 이미지. 색은 마스크의 알파로만 드러난다. */
export interface ClipColorPatch {
  readonly color: { readonly r: number; readonly g: number; readonly b: number };
  readonly opacity: number;
  /** 칸마다 하나씩 적은 알파. */
  readonly alpha: Uint8Array;
  /** 이미지의 자리와 크기(칸). */
  readonly column: number;
  readonly row: number;
  readonly width: number;
  readonly height: number;
  /** 페이지 1px에 드는 칸 수. */
  readonly density: number;
}

export interface ClipCoveredArt {
  readonly pieces: readonly (ClipArtPiece | { readonly kind: "patch"; readonly patch: ClipColorPatch })[];
  readonly notes: readonly string[];
}

const NOTE_LIMIT = "가리는 모양이 복잡해 일부 획은 자르지 못하고 그대로 가져왔어요.";

/** 모양이 있는 곳만 오려 낸다. 아무 데도 없으면 null이다. */
export function clipColorPatch({ grid, plane }: ClipCover, color: ClipColorPatch["color"], opacity: number): ClipColorPatch | null {
  let [left, top, right, bottom] = [grid.width, grid.height, -1, -1];
  for (let row = 0; row < grid.height; row += 1) {
    const cells = plane.subarray(row * grid.width, (row + 1) * grid.width);
    const first = cells.findIndex((value) => value > 0);
    if (first < 0) continue;
    left = Math.min(left, first);
    right = Math.max(right, cells.findLastIndex((value) => value > 0));
    top = Math.min(top, row);
    bottom = row;
  }
  if (right < 0) return null;
  const width = right - left + 1;
  const height = bottom - top + 1;
  const alpha = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const from = (top + row) * grid.width + left;
    alpha.set(plane.subarray(from, from + width), row * width);
  }
  return { color, opacity, alpha, column: left, row: top, width, height, density: grid.density };
}

export async function clipColorPatchElement(patch: ClipColorPatch, { createId, meta }: ClipElementFactory, encodeRgba: StudioClipRgbaEncoder): Promise<El> {
  const { color, alpha, width, height, density } = patch;
  const mask = new Uint8Array(alpha.length * 4).fill(255);
  alpha.forEach((value, index) => { mask[index * 4 + 3] = value; });
  return {
    id: createId(),
    type: "image",
    src: await encodeRgba(Uint8Array.of(color.r, color.g, color.b, 255), 1, 1),
    maskSrc: await encodeRgba(mask, width, height),
    x: patch.column / density,
    y: patch.row / density,
    width: width / density,
    height: height / density,
    rotation: 0,
    ...withClipOpacity(meta, patch.opacity),
  } as El;
}

/** 도형과 선에서 가려진 곳을 뺀다. 차례는 그대로다. */
export async function coverClipArt(pieces: readonly ClipArtPiece[], cover: ClipCover, budget: ClipEraseBudget, pace: () => Promise<void>): Promise<ClipCoveredArt> {
  const cut = createClipInkCutter(cover, budget);
  const covered: ClipCoveredArt["pieces"][number][] = [];
  const notes = new Set<string>();
  for (const piece of pieces) {
    await pace();
    if (piece.kind === "ink") {
      const rest = cut(piece.ink);
      if (rest === null) notes.add(NOTE_LIMIT);
      covered.push(...(rest === null ? [piece] : rest.inks.map((ink): ClipArtPiece => ({ ...piece, ink, opacity: piece.opacity * rest.opacity }))));
      continue;
    }
    const { points, color, opacity } = piece.shape;
    const drawn = new Uint8Array(cover.plane.length);
    paintClipRings(drawn, cover.grid, [points], "evenodd", 1);
    const shown = multiplyClipPlanes(drawn, cover.plane) ?? drawn;
    if (shown.every((value, index) => value === drawn[index])) {
      covered.push(piece);
      continue;
    }
    const channel = (at: number): number => Number.parseInt(color.slice(at, at + 2), 16);
    const patch = clipColorPatch({ grid: cover.grid, plane: shown }, { r: channel(1), g: channel(3), b: channel(5) }, opacity);
    if (patch !== null) covered.push({ kind: "patch", patch });
  }
  return { pieces: covered, notes: [...notes] };
}
