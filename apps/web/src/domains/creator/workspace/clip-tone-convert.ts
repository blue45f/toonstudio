/**
 * `.clip` 레이어 효과 '톤'을 Studio로 옮긴다.
 *
 * CSP는 톤을 건 레이어의 그림을 망점으로 바꿔 얹는다. 찍는 식은 `packages/studio-format-gateway/src/chunked-sqlite-tone-paint.ts`에 있다. Studio의 무늬 채우기는
 * 선 수와 각도와 농도를 정할 수 없으므로, 원본 해상도로 찍은 이미지로 옮긴다. 채움과 벡터 레이어에는 저장된 그림이 없어, 먼저 원본 해상도로 칠한다
 * (`clip-painted-layer.ts`).
 *
 * 글자와 폴더에는 톤을 걸지 않는다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerTone, type ClipTone } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-tone-paint";
import { hasClipPixels, type ClipCanvas } from "./clip-painted-layer";

export interface ClipTones {
  /** 문서의 레이어. 불투명도를 톤의 농도에 넣는 레이어는 불투명하게 바꾼 것이다. */
  readonly layers: readonly ClipLayer[];
  /** 레이어에 찍을 톤. 톤이 없거나 옮기지 않으면 null이다. */
  readonly toneOf: (layer: ClipLayer) => ClipTone | null;
}

const NOTE_PAINTED = "톤 효과는 망점을 찍은 이미지로 가져왔어요. Studio에서는 농도나 선 수, 각도를 바꿀 수 없어요.";
const NOTE_SUBSTITUTED = "꽃이나 하트처럼 그림으로 된 망점은 옮기지 못해 둥근 점으로 찍었어요.";

/** 레이어마다 찍을 톤을 정한다. */
export function createClipTones(layers: readonly ClipLayer[], canvas: ClipCanvas): ClipTones {
  const tones = new Map<number, ClipTone>();
  for (const layer of layers) {
    const tone = hasClipPixels(layers, layer, canvas) ? clipLayerTone(layer) : null;
    if (tone !== null) tones.set(layer.index, tone);
  }
  const toneOf: ClipTones["toneOf"] = ({ index }) => tones.get(index) ?? null;
  return { layers: layers.map((layer) => ((toneOf(layer)?.opacity ?? 1) < 1 ? { ...layer, opacity: 1 } : layer)), toneOf };
}

/** 톤을 옮긴 방법을 알릴 말. */
export function clipToneNotes({ screen }: ClipTone): readonly string[] {
  return screen.isSubstituted ? [NOTE_PAINTED, NOTE_SUBSTITUTED] : [NOTE_PAINTED];
}
