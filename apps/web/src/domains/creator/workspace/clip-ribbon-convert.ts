/**
 * `.clip` 리본 브러시의 획을 그림으로 옮긴다.
 *
 * 리본 브러시는 끝 모양 그림을 획을 따라 이어 붙인다(털 장식, 돌담, 갈라진 금 따위). Studio의 펜에는 그런 획이 없고 폭 있는 선으로 옮기면 그림의 폭만큼 굵은
 * 선이 되므로, CSP가 그리는 식대로 칠한 그림을 놓는다. 식은 `packages/studio-format-gateway/src/chunked-sqlite-ribbon.ts`에 있다.
 */
import type { ClipBrushTips } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-types";
import type { ClipDrawnLimits } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { clipRibbon, isClipRibbonStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-ribbon";
import { paintClipRibbon } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-ribbon-paint";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { ClipPagePlacement } from "./clip-ink";
import type { ClipPagePicture } from "./clip-page-picture";

export interface ClipRibbonContext extends ClipPagePlacement, ClipDrawnLimits {
  /** 브러시 설정의 `PatternStyle`이 가리키는 끝 모양 묶음. 읽지 않았으면 null이다. */
  readonly brushTips: ReadonlyMap<number, ClipBrushTips> | null;
  /** 칠한 그림의 색을 레이어에 보이는 색으로 바꾼다. */
  readonly recolor: (pixels: Uint8Array) => void;
  /** 문서 하나에서 더 칠할 수 있는 화소 수. 다 쓰면 리본 획도 선으로 옮긴다. */
  readonly budget: { pixels: number };
  readonly pace: () => Promise<void>;
}

/**
 * 획을 칠한 그림. 획에 그려지는 것이 없으면 `"empty"`다. 리본 브러시가 아니거나 끝 모양 그림을 찾지 못해 칠할 수 없으면 null이고, 그런 획은 선으로 옮긴다.
 */
export async function clipRibbonPicture(object: ClipVectorObject, style: ClipBrushStyle | null, context: ClipRibbonContext): Promise<ClipPagePicture | "empty" | null> {
  const { brushTips, isAliased, isCoverageOnly, budget, scale, offsetX, offsetY } = context;
  if (style === null || !isClipRibbonStyle(style)) return null;
  const tips = brushTips?.get(style.integers.PatternStyle);
  if (tips === undefined || tips.images.every((image) => image === null) || budget.pixels <= 0) return null;
  const ribbon = clipRibbon(object, style, tips, { size: object.brushSize ?? 0, seed: object.seed ?? 0, isAliased });
  if (ribbon === null) return null;
  const picture = await paintClipRibbon(ribbon, { main: object.mainColor, sub: object.subColor, isCoverageOnly }, context.pace);
  if (picture === null) return "empty";
  const { width, height, data } = picture;
  budget.pixels -= width * height;
  context.recolor(data);
  return { width, height, data, x: (picture.x + offsetX) * scale, y: (picture.y + offsetY) * scale, pixel: scale / picture.scale };
}
