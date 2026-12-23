/**
 * `.clip` 레이어 효과 '오버레이 텍스처'를 Studio로 옮긴다.
 *
 * CSP는 텍스처를 켠 레이어의 그림을 그리지 않고, 그 결만큼 아래에 있는 색을 밝게 하거나 어둡게 한다. 식은
 * `packages/studio-format-gateway/src/chunked-sqlite-overlay-texture.ts`에 있다. Studio에는 같은 효과가 없어, 더하고 뺄 값을 이미지 둘로 나눠 얹는다.
 *
 * - 어두운 결: 뺄 만큼 어두운 회색을 리니어 번으로 얹는다. 아래의 색에서 그만큼 빠진다.
 * - 밝은 결: 더할 만큼의 알파를 가진 흰색을 더하기(발광)로 얹는다. 아래의 색에 그만큼 더해진다.
 *
 * 둘을 합친 것은 리니어 라이트와 같다. 나눠 얹으면 용지 없이 지금 페이지에 얹어도 바탕이 빈 곳에 회색이 남지 않는다. 밝은 결은 불투명한 바탕에서만 원본과
 * 같으므로, 용지가 흰색이어도 같은 색의 사각형을 맨 아래에 놓게 한다(`clip-paper-convert.ts`).
 */
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipDrawnLimits } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { clipLayerOverlayTexture, clipTextureDensity, type ClipOverlayTexture } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-overlay-texture";
import { paintClipTone } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-tone-paint";
import { hasClipOwnMode } from "./clip-composite";
import { clipEnclosingFolders } from "./clip-folder-groups";
import { clipLayerImage, type ClipImageContext, type ClipLayerImage } from "./clip-image-convert";
import type { ClipLayerPicture } from "./clip-layer-picture";
import { clipShownArea, hasClipPixels, type ClipCanvas, type ClipPaintedLayer } from "./clip-painted-layer";
import type { ClipCover } from "./clip-plane";

export interface ClipTextures {
  /** 문서의 레이어. 결로 쓰는 레이어는 아래와 섞이는 합성 모드로 바꾸고, 결로 옮기지 못하는 그림은 아래를 가리지 않게 숨긴 것이다. */
  readonly layers: readonly ClipLayer[];
  /** 레이어를 결로 쓰는 설정. 텍스처가 없거나 옮기지 못하면 null이다. */
  readonly textureOf: (layer: ClipLayer) => ClipOverlayTexture | null;
  /** 결을 옮긴 방법을 알릴 말. 텍스처가 없으면 비어 있다. */
  readonly notesOf: (layer: ClipLayer) => readonly string[];
}

/** 결의 한쪽 면. */
type ClipTextureSide = "dark" | "bright";

export interface ClipTextureImage extends ClipLayerImage {
  /** 레이어 이름 뒤에 붙일 말. */
  readonly label: string;
}

/** 얹는 차례대로 온다. `mode`는 Studio 합성 모드다. */
const SIDES = [
  { side: "dark", mode: "linear-burn", label: "어두운 결" },
  { side: "bright", mode: "lighter", label: "밝은 결" },
] as const;

/** 결을 칠할 수 있는 캔버스의 최대 화소 수(B4 600dpi가 들어간다). */
const MAX_TEXTURE_PIXELS = 1 << 26;
/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;

/** 결로 쓰는 레이어를 용지와 폴더의 규칙이 볼 때의 CSP 합성 모드. */
const OVERLAY_MODE = "linear-light";

const NOTE_SPLIT = "오버레이 텍스처 효과는 어두운 결과 밝은 결의 이미지로 나눠 가져왔어요. 두 이미지의 불투명도로 세기를 바꿀 수 있어요.";
const NOTE_MODE = "오버레이 텍스처와 함께 건 합성 모드는 적용하지 못해, 일반 합성일 때의 결로 가져왔어요.";
export const CLIP_TEXTURE_BLANK_NOTE = "오버레이 텍스처에 아래를 밝게 하거나 어둡게 할 결이 없어 가져오지 않았어요.";
const NOTE_HIDDEN = "오버레이 텍스처 효과를 옮기지 못했어요. 원본에서는 보이지 않는 그림이라 아래를 가리지 않게 숨겨 두었어요.";

/** 레이어마다 결로 쓸지 정한다. */
export function createClipTextures(layers: readonly ClipLayer[], canvas: ClipCanvas): ClipTextures {
  const textures = new Map<number, ClipOverlayTexture>();
  const notes = new Map<number, readonly string[]>();
  const prepared = layers.map((layer): ClipLayer => {
    const texture = hasClipPixels(layers, layer, canvas) ? clipLayerOverlayTexture(layer) : null;
    if (texture === null) return layer;
    if (canvas.width * canvas.height > MAX_TEXTURE_PIXELS || [layer, ...clipEnclosingFolders(layers, layer)].some(({ transform }) => transform !== null)) {
      notes.set(layer.index, [NOTE_HIDDEN]);
      return { ...layer, visible: false, effectiveVisible: false };
    }
    textures.set(layer.index, texture);
    notes.set(layer.index, hasClipOwnMode(layer) ? [NOTE_SPLIT, NOTE_MODE] : [NOTE_SPLIT]);
    return { ...layer, compositeMode: OVERLAY_MODE };
  });
  return { layers: prepared, textureOf: ({ index }) => textures.get(index) ?? null, notesOf: ({ index }) => notes.get(index) ?? [] };
}

/** 결의 한쪽 면을 `area`에 칠한다. 그림의 밖은 투명한 화소와 같다. 칠할 것이 없으면 null이다. `isCoverageOnly`면 그림에 색이 없고 덮은 정도만 있다. */
export async function paintClipTextureSheet(
  { shifts }: ClipOverlayTexture,
  side: ClipTextureSide,
  { extent, data }: ClipPaintedLayer,
  area: ClipExtent,
  isCoverageOnly: boolean,
  pace: () => Promise<void>,
): Promise<Uint8Array | null> {
  const sheet = new Uint8Array(area.width * area.height * 4);
  const outside = shifts[isCoverageOnly ? 255 : 0]!;
  let isBlank = true;
  for (let row = 0, to = 0; row < area.height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    const y = area.y + row - extent.y;
    const isInside = y >= 0 && y < extent.height;
    for (let column = 0; column < area.width; column += 1, to += 4) {
      const x = area.x + column - extent.x;
      let shift = outside;
      if (isInside && x >= 0 && x < extent.width) {
        const at = (y * extent.width + x) * 4;
        const alpha = data[at + 3]!;
        shift = shifts[isCoverageOnly ? 255 - alpha : clipTextureDensity(data[at]!, data[at + 1]!, data[at + 2]!, alpha)]!;
      }
      if (side === "dark" ? shift >= 0 : shift <= 0) continue;
      const level = side === "dark" ? 255 + shift : 255;
      sheet[to] = level;
      sheet[to + 1] = level;
      sheet[to + 2] = level;
      sheet[to + 3] = side === "dark" ? 255 : shift;
      isBlank = false;
    }
  }
  return isBlank ? null : sheet;
}

/** 레이어의 그림을 결로 바꾼 이미지들. 톤을 켠 레이어는 톤을 건 그림이 결이 된다. 얹는 차례대로 온다. `cover`는 결이 닿는 곳이고, 모든 곳이면 null이다. 캔버스에 그리지 못한 그림이면 비어 있다. */
export async function clipTextureImages(
  texture: ClipOverlayTexture,
  layer: ClipLayer,
  picture: Pick<ClipLayerPicture, "extent" | "data" | "transforms">,
  context: ClipImageContext,
  cover: ClipCover | null,
): Promise<readonly ClipTextureImage[]> {
  const area = clipShownArea(cover, context.canvas, context.scale);
  if (area === null || picture.transforms.length > 0) return [];
  // 결에는 레이어의 색도 효과도 다시 걸지 않는다. 톤은 레이어의 설정이 아니라 `context`에서 온다.
  const bare: ClipLayer = { ...layer, effects: null, drawColorEnabled: false, previewColor: null, expressionColor: null };
  const plain: ClipImageContext = { ...context, toneOf: () => null };
  const tone = context.toneOf(layer);
  const grain = tone === null ? picture : { ...picture, data: await paintClipTone(tone, picture, context.pace) };
  // 그림의 색을 쓰지 않는 톤은 검은 점만 찍는다.
  const isCoverageOnly = clipDrawnLimits(layer).isCoverageOnly || (tone !== null && tone.density !== "color");
  const images: ClipTextureImage[] = [];
  for (const { side, mode, label } of SIDES) {
    const sheet = await paintClipTextureSheet(texture, side, grain, area, isCoverageOnly, context.pace);
    const image = sheet === null ? null : await clipLayerImage(bare, plain, new Set(), {
      painted: { extent: area, data: sheet },
      coverOf: async () => cover,
      blend: { mode, isBaked: false, note: null },
      groundOf: async () => null,
    });
    if (image !== null) images.push({ ...image, label });
  }
  return images;
}
