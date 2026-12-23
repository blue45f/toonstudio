/**
 * `.clip` 레이어 효과 '수채 경계'를 Studio로 옮긴다.
 *
 * CSP는 수채 경계를 건 레이어의 그림을, 둘레에 물감이 고인 그림으로 바꿔 얹는다. 그리는 식은
 * `packages/studio-format-gateway/src/chunked-sqlite-water-edge-paint.ts`에 있다. Studio에는 같은 효과가 없어 그림에 합쳐 옮긴다. 채움과 벡터 레이어에는 저장된 그림이
 * 없어, 먼저 원본 해상도로 칠한다(`clip-painted-layer.ts`).
 *
 * 글자와 폴더에는 수채 경계를 걸지 않는다.
 */
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerWaterEdge, paintClipWaterEdge, type ClipWaterEdge } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-water-edge-paint";
import { isClipMaskedBeforeEffects } from "./clip-edge-convert";
import { clipShownPixels } from "./clip-layer-color";
import type { ClipLayerPicture } from "./clip-layer-picture";
import { hasClipPixels, type ClipCanvas } from "./clip-painted-layer";

export const CLIP_WATER_EDGE_NOTE = "수채 경계 효과는 그림에 합쳐 가져왔어요. Studio에서는 끄거나 세기를 바꿀 수 없어요.";

/** 레이어에 걸 수채 경계. 꺼져 있거나 옮기지 않으면 null이다. */
export function clipShownWaterEdge(layers: readonly ClipLayer[], layer: ClipLayer, canvas: ClipCanvas): ClipWaterEdge | null {
  return hasClipPixels(layers, layer, canvas) ? clipLayerWaterEdge(layer) : null;
}

/**
 * 수채 경계를 걸려고 채움을 칠할 캔버스의 칸. 캔버스를 빈틈없이 덮은 그림에는 물감이 고일 둘레가 없으므로 null이다. 둘레는 마스크로 먼저 잘랐거나 색에 투명한
 * 곳이 있을 때 생긴다. `colors`는 채움에 쓰는 색들(RGBA8)이다.
 */
export function clipRimmedFillArea(layer: ClipLayer, colors: Uint8Array, canvas: ClipCanvas): ClipExtent | null {
  const { mask, maskTransform } = layer;
  const whole = { x: 0, y: 0, width: canvas.width, height: canvas.height };
  if (mask === null || !isClipMaskedBeforeEffects(layer, true)) return colors.some((value, index) => index % 4 === 3 && value < 255) ? whole : null;
  if (mask.defaultValue > 0 || maskTransform !== null) return whole;
  const [x, y] = [Math.max(0, mask.extent.x), Math.max(0, mask.extent.y)];
  const [width, height] = [Math.min(canvas.width, mask.extent.x + mask.extent.width) - x, Math.min(canvas.height, mask.extent.y + mask.extent.height) - y];
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** 캔버스 1px이 그림에서 차지하는 화소 수. 그림이 넓이를 잃는 변환이면 0이다. */
function pixelsPerCanvas(transforms: ClipLayerPicture["transforms"]): number {
  const area = transforms.reduce((product, { scaleX, scaleY }) => product * Math.abs(scaleX * scaleY), 1);
  return area > 0 && Number.isFinite(area) ? 1 / Math.sqrt(area) : 0;
}

/**
 * 그림에 수채 경계를 건다. 레이어 컬러는 아직 걸지 않은 그림이어야 한다. 변환이 걸리는 그림에서는 캔버스의 가장자리가 어디인지 따지지 않는다.
 */
export async function paintClipPictureWaterEdge(
  edge: ClipWaterEdge,
  layer: Pick<ClipLayer, "previewColor" | "opacity">,
  { extent, data, transforms }: Pick<ClipLayerPicture, "extent" | "data" | "transforms">,
  canvas: ClipCanvas,
  pace: () => Promise<void>,
): Promise<Pick<ClipLayerPicture, "extent" | "data">> {
  const { previewColor } = layer;
  // 흑백으로 가르기 전의 회색 그림에 건다. 가르는 것은 수채 경계를 건 다음이다.
  const source = edge.followsPreviewColor && previewColor !== null ? clipShownPixels({ ...layer, previewColor: { ...previewColor, mode: "gray" } }, data) : data;
  const { x, y, ...painted } = await paintClipWaterEdge(
    { width: extent.width, height: extent.height, data: source },
    edge,
    { scale: pixelsPerCanvas(transforms), canvas: transforms.length > 0 ? null : { x: -extent.x, y: -extent.y, width: canvas.width, height: canvas.height } },
    pace,
  );
  return { extent: { x: extent.x + x, y: extent.y + y, width: painted.width, height: painted.height }, data: painted.data };
}
