/**
 * `.clip` 레이어 효과 '선 추출'을 Studio로 옮긴다.
 *
 * CSP는 선 추출을 켠 레이어의 그림 대신, 흰 바탕에 찾은 선을 그린 그림을 얹는다. 찾는 식은
 * `packages/studio-format-gateway/src/chunked-sqlite-line-paint.ts`에 있다. Studio에는 같은 효과가 없어 그림을 바꿔 옮긴다. 벡터 레이어에는 저장된 그림이 없어, 먼저
 * 원본 해상도로 칠한다(`clip-painted-layer.ts`).
 *
 * 이미지 소재는 CSP가 둘을 달리한다. 그림의 네 변을 따라 선을 지워 사진의 테두리가 선으로 남지 않게 하고, 두 배 넘게 키운 그림은 키우기 전의 크기에서 선을
 * 찾은 다음 키운다.
 *
 * 글자와 폴더에는 선 추출을 걸지 않는다. 채움에는 CSP도 걸 수 없다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipDrawnLimits } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { clearClipLineFrame, clipLayerLine, paintClipLine, type ClipLineExtraction, type ClipLineSite } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-line-paint";
import { paintClipMaterial } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-material-paint";
import { halveClipPicture, type ClipPicture } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-picture";
import type { ClipLayerPicture } from "./clip-layer-picture";
import { hasClipPixels, type ClipCanvas } from "./clip-painted-layer";

const NOTE_DRAWN = "선 추출 효과는 찾은 선을 그린 이미지로 가져왔어요. Studio에서는 끄거나 세기를 바꿀 수 없어요.";
const NOTE_ROUGH = "선 추출의 다듬기는 옮기지 못해, 선의 가장자리가 원본보다 거칠 수 있어요.";

/** 레이어에 걸 선 추출. 꺼져 있거나 옮기지 않으면 null이다. */
export function clipShownLine(layers: readonly ClipLayer[], layer: ClipLayer, canvas: ClipCanvas): ClipLineExtraction | null {
  return layer.kind !== "fill" && hasClipPixels(layers, layer, canvas) ? clipLayerLine(layer) : null;
}

/** 선 추출을 옮긴 방법을 알릴 말. */
export function clipLineNotes({ effects }: Pick<ClipLayer, "effects">): readonly string[] {
  const line = effects?.line ?? null;
  return line !== null && line.smooths && line.algorithm !== 0 ? [NOTE_DRAWN, NOTE_ROUGH] : [NOTE_DRAWN];
}

/** 줄인 그림을 `width` × `height`px로 키운다. 뽑는 법은 CSP의 자동이다. */
function enlarge(picture: ClipPicture, scale: number, { width, height }: Pick<ClipPicture, "width" | "height">, pace: () => Promise<void>): Promise<Uint8Array> {
  const origin = { x: 0, y: 0 };
  const transform = { center: origin, position: origin, scaleX: scale, scaleY: scale, rotationDegrees: 0 };
  return paintClipMaterial({ picture, layout: { transform, corners: null }, tile: null, qualityCode: 0, reducesPerspective: false, area: { ...origin, width, height } }, pace);
}

/** 그림에서 찾은 선으로 새 그림을 그린다. 레이어 컬러와 표현색 미리보기는 아직 걸지 않은 그림이어야 한다. `isBare`면 흰 바탕을 그리지 않는다. */
export async function paintClipPictureLine(
  line: ClipLineExtraction,
  layer: Pick<ClipLayer, "expressionColor">,
  { extent: { width, height }, data, frame }: Pick<ClipLayerPicture, "extent" | "data" | "frame">,
  isBare: boolean,
  pace: () => Promise<void>,
): Promise<Uint8Array> {
  const halvings = frame === undefined ? 0 : Math.max(0, Math.floor(Math.log2(frame.enlargement)));
  let source: ClipPicture = { width, height, data };
  for (let step = 0; step < halvings; step += 1) source = halveClipPicture(source);
  const coverage: ClipLineSite["coverage"] = !clipDrawnLimits(layer).isCoverageOnly ? null : layer.expressionColor?.white === true ? 255 : 0;
  const drawn = { ...source, data: await paintClipLine(source, line, { coverage, isBare, halvings }, pace) };
  if (frame !== undefined) clearClipLineFrame(drawn, frame.corners, halvings);
  return halvings === 0 ? drawn.data : enlarge(drawn, 2 ** halvings, { width, height }, pace);
}
