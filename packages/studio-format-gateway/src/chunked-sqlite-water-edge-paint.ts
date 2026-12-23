/**
 * @file chunked-sqlite-water-edge-paint.ts
 * @description 레이어 효과 '경계 효과'의 수채 경계를 CLIP STUDIO PAINT 5.1.5(macOS)가 그리는 식대로 그림에 건다(33차 개정, 설계 문서 3.22절).
 *
 * 수채 경계는 물감이 가장자리에 고인 것처럼 그림의 둘레를 진하게 한다. CSP는 레이어의 그림 대신 이것을 얹는다. 레이어 컬러와 표현색 미리보기, 불투명도와
 * 합성 모드는 수채 경계를 건 그림에 걸린다. 그리는 법은 둘이고, 화면의 이름은 '표준'과 '비비드'다.
 *
 * - 표준(`chunked-sqlite-water-edge-standard.ts`): 투명한 곳에서 떨어진 거리에 따라 알파를 더하고 색을 어둡게 한다. 더한 것만 따로 흐릴 수 있다.
 * - 비비드(`chunked-sqlite-water-edge-vivid.ts`): 둘레보다 진한 곳에 물감을 1.5배로 겹친다. 색이 탁해지지 않는다.
 *
 * 식은 R1에서만 읽었다. R0에는 수채 경계를 켠 레이어가 없다. 디컴파일한 코드는 옮기지 않았다.
 */
import { paintStandardWaterEdge } from "./chunked-sqlite-water-edge-standard";
import { paintVividWaterEdge } from "./chunked-sqlite-water-edge-vivid";

import type { ClipLayer } from "./chunked-sqlite-document-types";

/** 레이어에 걸 수채 경계. 길이는 캔버스 px이고 나머지는 0~1이다. */
export type ClipWaterEdge = {
  /** 투명한 곳에서 경계가 닿는 거리. */
  readonly radius: number;
  /** 표현색 미리보기를 건 그림에 거는지. 아니면 걸기 전의 그림에 건다. */
  readonly followsPreviewColor: boolean;
} & (
  | { readonly style: "standard"; readonly opacity: number; readonly darkness: number; readonly blurWidth: number }
  | { readonly style: "vivid"; readonly strength: number; readonly vividness: number }
);

/** 색이 있는 그림(RGBA8, 직선 알파, 가로 우선). */
export interface ClipColorPicture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** 수채 경계를 건 그림. `x`와 `y`는 받은 그림의 왼쪽 위에서 잰 자리다. 흐린 경계가 그림 밖으로 번진 만큼 넓어진다. */
export interface ClipWaterEdgePicture extends ClipColorPicture {
  readonly x: number;
  readonly y: number;
}

/** 그림에서 캔버스 안에 있는 네모. */
export interface ClipWaterEdgeArea {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** 네모의 왼쪽 위가 놓이는 캔버스의 자리. */
  readonly origin: { readonly x: number; readonly y: number };
  /** 네모의 네 변 밖으로 남은 캔버스의 칸 수. 남은 곳은 투명하고, 캔버스의 밖은 없는 것으로 친다. */
  readonly room: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

export interface ClipWaterEdgeSite {
  /** 캔버스 1px이 그림에서 차지하는 화소 수. */
  readonly scale: number;
  /** 그림의 왼쪽 위에서 잰 캔버스의 네모(화소, 정수). 캔버스를 알 수 없으면 null이고, 그림의 밖을 모두 투명한 곳으로 본다. */
  readonly canvas: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
}

/** 이보다 먼 거리는 이 거리로 줄인다(캔버스 px). CSP도 흐림 폭을 500에서 자른다. */
export const CLIP_WATER_EDGE_MAX_REACH = 500;

const share = (percent: number): number => Math.min(1, Math.max(0, percent / 100));
const distance = (value: number): number => Math.min(CLIP_WATER_EDGE_MAX_REACH, Math.max(0, value));

/** 레이어에 걸 수채 경계. 꺼져 있으면 null이다. CSP는 톤을 켠 레이어에는 수채 경계를 걸지 않는다. */
export function clipLayerWaterEdge({ effects, previewColor }: Pick<ClipLayer, "effects" | "previewColor">): ClipWaterEdge | null {
  const settings = effects?.waterEdge ?? null;
  if (effects === null || settings === null || !effects.enabled.includes("water-edge") || effects.enabled.includes("tone")) return null;
  const common = { radius: distance(settings.radius), followsPreviewColor: effects.edge?.followsPreviewColor === true && previewColor !== null };
  // 새 칸이 없는 파일은 표준이다. 비비드의 값은 CSP가 채우는 값이다.
  return settings.style === 1
    ? { ...common, style: "vivid", strength: share(settings.strength ?? 100), vividness: share(settings.vividness ?? 50) }
    : { ...common, style: "standard", opacity: share(settings.opacity), darkness: share(settings.darkness), blurWidth: distance(settings.blurWidth) };
}

/** 그림과 캔버스가 겹치는 네모. 겹치지 않으면 null이다. */
function sharedArea({ width, height }: ClipColorPicture, canvas: ClipWaterEdgeSite["canvas"]): ClipWaterEdgeArea | null {
  if (canvas === null) return { left: 0, top: 0, width, height, origin: { x: 0, y: 0 }, room: { left: Infinity, top: Infinity, right: Infinity, bottom: Infinity } };
  const [left, top] = [Math.max(0, canvas.x), Math.max(0, canvas.y)];
  const [endX, endY] = [canvas.x + canvas.width, canvas.y + canvas.height];
  const [right, bottom] = [Math.min(width, endX), Math.min(height, endY)];
  if (left >= right || top >= bottom) return null;
  const origin = { x: left - canvas.x, y: top - canvas.y };
  return { left, top, width: right - left, height: bottom - top, origin, room: { left: origin.x, top: origin.y, right: endX - right, bottom: endY - bottom } };
}

/** 그림에 수채 경계를 건 새 그림. 걸 것이 없으면 받은 그림과 같은 그림이다. */
export async function paintClipWaterEdge(picture: ClipColorPicture, edge: ClipWaterEdge, { scale, canvas }: ClipWaterEdgeSite, pace: () => Promise<void>): Promise<ClipWaterEdgePicture> {
  const area = sharedArea(picture, canvas);
  const plain = { ...picture, x: 0, y: 0 };
  if (area === null || !(edge.radius * scale > 0)) return plain;
  if (edge.style === "vivid") return { ...plain, data: await paintVividWaterEdge(picture, area, { ...edge, radius: edge.radius * scale }, pace) };
  return paintStandardWaterEdge(picture, area, { ...edge, radius: edge.radius * scale, blurWidth: edge.blurWidth * scale }, pace);
}
