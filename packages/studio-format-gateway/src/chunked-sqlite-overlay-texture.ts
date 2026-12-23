/**
 * @file chunked-sqlite-overlay-texture.ts
 * @description 레이어 효과 '오버레이 텍스처'를 CLIP STUDIO PAINT 5.1.5(macOS)가 거는 식을 옮긴다(34차 개정, 설계 문서 3.23절).
 *
 * 텍스처를 켠 레이어의 그림은 보이지 않는다. CSP는 그림의 짙은 정도가 평균에서 벗어난 만큼, 아래에 이미 그린 색을 밝게 하거나 어둡게 한다. 종이 결을 그린
 * 이미지 소재를 맨 위에 두고 켜면 아래 그림 전체에 결이 비친다. 아래가 비어 있는 곳에는 아무것도 그리지 않는다.
 *
 * 식은 R1에서만 읽었다. R0에는 텍스처를 켠 레이어가 없다. 디컴파일한 코드는 옮기지 않았다.
 */
import { clipLayerEdge } from "./chunked-sqlite-edge-paint";

import type { ClipLayer } from "./chunked-sqlite-document-types";

/** 아래 그림에 거는 결. */
export interface ClipOverlayTexture {
  /** 짙은 정도(0~255)마다 아래 색의 세 채널에 더하는 값(−255~255). */
  readonly shifts: Int16Array;
}

/**
 * 레이어의 그림을 결로 쓰는 설정. 꺼져 있으면 null이다. 톤을 켠 레이어는 톤을 건 그림이 결이 된다. 톤이 없으면, 선 추출이나 수채 경계나 불투명도를 따르는 테두리를 켠
 * 레이어에는 CSP가 텍스처를 걸지 않는다.
 */
export function clipLayerOverlayTexture(layer: Pick<ClipLayer, "effects" | "expressionColor" | "previewColor">): ClipOverlayTexture | null {
  const { effects } = layer;
  const settings = effects?.textureMap ?? null;
  if (effects === null || settings === null || settings.effectRate === null || settings.averageDensity === null || !effects.enabled.includes("texture-map")) return null;
  const isReplaced = effects.enabled.includes("line") || effects.enabled.includes("water-edge") || clipLayerEdge(layer)?.followsOpacity === true;
  if (isReplaced && !effects.enabled.includes("tone")) return null;
  const strength = Math.round((settings.effectRate / 100) * 256);
  const average = settings.averageDensity;
  return { shifts: Int16Array.from({ length: 256 }, (_value, density) => Math.min(255, Math.max(-255, Math.floor(((density - average) * strength) / 256)))) };
}

/** 화소의 짙은 정도(0~255). 투명한 만큼 옅다. */
export const clipTextureDensity = (r: number, g: number, b: number, alpha: number): number => Math.floor(((255 - Math.floor((r + g + b) / 3)) * alpha) / 255);
