/**
 * `.clip` 레이어에 걸리는 레이어 컬러와 표현색을 모은다.
 *
 * 레이어 자신의 색이 먼저 걸리고, 바깥 폴더의 레이어 컬러가 안쪽 폴더의 것부터 이어서 걸린다. CSP는 폴더를 합친 그림에 색을 거는데, 색은 밝기에
 * 비례하므로 일반 합성으로 겹친 레이어들은 하나씩 걸어도 결과가 같다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import {
  clipDrawnColorMap,
  clipStoredColorMap,
  convertClipPreviewPixels,
  recolorClipPixels,
  type ClipColorMap,
  type ClipRgb,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { clipEnclosingFolders } from "./clip-folder-groups";

/** 색을 거는 대상: 저장된 그림의 화소이거나, 획·도형·글자처럼 그릴 때 정하는 색이다. */
export type ClipColorTarget = "stored" | "drawn";

/** 레이어에 차례로 걸 색. 용지의 색은 레이어 컬러 자리에 적혀 있을 뿐이라 빼고, 컷 틀의 테두리에는 폴더 자신의 색을 걸지 않는다. */
export function clipLayerColors(layers: readonly ClipLayer[], layer: ClipLayer, target: ClipColorTarget): readonly ClipColorMap[] {
  const isPlain = layer.kind === "paper" || layer.kind === "frame-folder";
  const own = isPlain ? null : target === "stored" ? clipStoredColorMap(layer) : clipDrawnColorMap(layer);
  return [...(own === null ? [] : [own]), ...clipOuterColors(layers, layer)];
}

/** 톤이나 수채 경계를 걸기 전의 그림에 걸 색. 표현색만 바꿔 두고, 레이어 컬러와 표현색 미리보기는 효과를 건 그림에 건다. */
export function clipEffectSourceColors(layer: ClipLayer): readonly ClipColorMap[] {
  const expression = clipDrawnColorMap({ ...layer, drawColorEnabled: false, previewColor: null });
  return expression === null ? [] : [expression];
}

/** 용지의 색. 적히지 않았으면 흰색이다. */
export function clipPaperColor({ drawColor }: Pick<ClipLayer, "drawColor">): ClipRgb {
  return drawColor ?? { r: 255, g: 255, b: 255 };
}

/** 바깥 폴더들의 레이어 컬러. 안쪽 폴더의 것부터 온다. */
export function clipOuterColors(layers: readonly ClipLayer[], layer: ClipLayer): readonly ClipColorMap[] {
  return clipEnclosingFolders(layers, layer).flatMap((folder) => clipStoredColorMap(folder) ?? []);
}

/** 레이어를 얹을 때 쓰는 자신의 불투명도(0~1). 표현색 미리보기가 흑백을 가르는 데 이미 쓴 레이어는 불투명하게 얹는다. */
export function clipOwnOpacity({ previewColor, opacity }: Pick<ClipLayer, "previewColor" | "opacity">): number {
  return previewColor !== null && previewColor.mode === "monochrome" && previewColor.applyOpacity ? 1 : opacity;
}

/** 화면에 보이는 색으로 바꾼 그림. 바꿀 것이 없으면 받은 버퍼를 그대로 돌려준다. */
export function clipShownPixels(layer: Pick<ClipLayer, "previewColor" | "opacity">, rgba: Uint8Array, colors: readonly ClipColorMap[] = []): Uint8Array {
  if (layer.previewColor === null && colors.length === 0) return rgba;
  const shown = rgba.slice();
  if (layer.previewColor !== null) convertClipPreviewPixels(shown, layer.previewColor, Math.round(layer.opacity * 256));
  recolorClipPixels(shown, colors);
  return shown;
}
