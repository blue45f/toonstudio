/**
 * @file chunked-sqlite-stroke-outline.ts
 * @description 가장자리를 옅게 하지 않는 굳은 둥근 펜의 획을, 찍지 않고 지나간 자리를 채워 그린다(36차 개정, 설계 문서 3.25절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 외곽선으로 그릴 획을 가리는 조건과 다각형을 채우는 규칙을 정적 분석해(R1) 알아냈다. 디컴파일한 코드는
 * 옮기지 않았고 식만 자체 표현으로 적었다.
 * - 화소의 (0.501, 0.501) 자리가 외곽선 안에 있으면 다 덮고, 아니면 덮지 않는다.
 * - 이 저장소의 어림: CSP는 획의 양옆과 끝을 다각형으로 잇고 여기서는 폭 있는 선을 채운다. 펜이 납작하면 찍어서 그린다. R0에 저장된 렌더에서 이런 획은
 *   찍어서 그릴 때보다 채워서 그릴 때 더 가깝다.
 */

import { CLIP_BRUSH_EFFECTOR_FLAG } from "./chunked-sqlite-brush";
import { CLIP_BRUSH_TEXTURE_FLAG } from "./chunked-sqlite-brush-texture";
import { CLIP_VECTOR_POINT_FLAG } from "./chunked-sqlite-vector-types";

import type { ClipBrushEffector, ClipBrushStyle } from "./chunked-sqlite-brush-types";
import type { ClipStampClip } from "./chunked-sqlite-stamp-round";
import type { ClipPenPath } from "./chunked-sqlite-vector-pen";
import type { ClipVectorStrokeLine } from "./chunked-sqlite-vector-stroke";

/** `StyleFlag`의 비트. 외곽선을 쓰는 설정(0x4000)과, 외곽선으로 그릴 수 없는 것(끝 모양 그림 0x10, 구간마다 찍기 0x2, 작은 찍기를 옅게 하기 0x4). */
const OUTLINE_BIT = 0x4000;
const STAMPED_BITS = 0x12;
const FADING_BIT = 0x4;
/** 1과 같다고 보는 여유. */
const FULL = 0.99999999;
/** 채울지 보는 자리(화소의 왼쪽 위에서). */
const PIXEL_POINT = 0.501;

/** 효과가 기준값을 바꾸지 않는지: 꺼져 있거나, 켜져 있어도 입력을 쓰지 않는다. */
const isSteady = (effector: ClipBrushEffector | null): boolean =>
  effector !== null && ((effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.enabled) === 0 || effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled);

const usesRandom = (effector: ClipBrushEffector | null): boolean => effector === null || (effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.random) !== 0;

/**
 * 찍지 않고 외곽선으로 채우는 획인지(R1). 처음이나 끝이 뾰족한 획은 찍어서 그린다. `isAliased`는 흑백으로만 칠하는 레이어인지다. 납작한 펜은 여기서
 * 거짓이다.
 */
export function isClipOutlinedStroke({ points: { count, flags } }: ClipPenPath, { integers, values, effectors, dualStyle }: ClipBrushStyle, isAliased: boolean): boolean {
  if (count === 0 || (flags[0]! & CLIP_VECTOR_POINT_FLAG.sharpStart) !== 0 || (flags[count - 1]! & CLIP_VECTOR_POINT_FLAG.sharpEnd) !== 0) return false;
  const { StyleFlag, AntiAlias, AutoIntervalType, RotationEffector, TextureFlag, SprayFlag } = integers;
  if ((StyleFlag & (OUTLINE_BIT | STAMPED_BITS)) !== OUTLINE_BIT || dualStyle !== null) return false;
  if (!isAliased && ((StyleFlag & FADING_BIT) !== 0 || AntiAlias !== 0)) return false;
  if (AutoIntervalType === 0 || (TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.enabled) !== 0 || (SprayFlag & 1) !== 0) return false;
  if (values.FlowBase < FULL || values.Hardness < FULL || !isSteady(effectors.OpacityEffector) || !isSteady(effectors.FlowEffector)) return false;
  if (usesRandom(effectors.SizeEffector) || (RotationEffector & CLIP_BRUSH_EFFECTOR_FLAG.random) !== 0) return false;
  const thickness = effectors.ThicknessEffector;
  return thickness !== null && ((thickness.flags & CLIP_BRUSH_EFFECTOR_FLAG.enabled) === 0 || (isSteady(thickness) && values.ThicknessBase >= FULL && values.ThicknessBase <= 2 - FULL));
}

/** 폭 있는 선이 덮는 화소를 줄마다 `row`에 넘긴다. 같은 화소를 여러 번 넘길 수 있다. `from`과 `to`는 둘 다 포함한다. */
export function layClipOutline({ x, y, radius }: Pick<ClipVectorStrokeLine, "x" | "y" | "radius">, clip: ClipStampClip, row: (from: number, to: number, y: number) => void): void {
  for (let index = 0; index < Math.max(1, x.length - 1) && x.length > 0; index += 1) {
    const next = Math.min(x.length - 1, index + 1);
    const [startX, startY, startRadius, endX, endY, endRadius] = [x[index]!, y[index]!, radius[index]!, x[next]!, y[next]!, radius[next]!];
    const [dx, dy] = [endX - startX, endY - startY];
    const length = Math.hypot(dx, dy);
    const [acrossX, acrossY] = length > 0 ? [-dy / length, dx / length] : [0, 0];
    // 두 끝의 원과, 양옆을 잇는 사각형.
    const corners = [
      [startX + acrossX * startRadius, startY + acrossY * startRadius],
      [endX + acrossX * endRadius, endY + acrossY * endRadius],
      [endX - acrossX * endRadius, endY - acrossY * endRadius],
      [startX - acrossX * startRadius, startY - acrossY * startRadius],
    ] as const;
    const top = Math.min(startY - startRadius, endY - endRadius);
    const bottom = Math.max(startY + startRadius, endY + endRadius);
    for (let line = Math.max(clip.top, Math.ceil(top - PIXEL_POINT)); line < clip.bottom && line + PIXEL_POINT <= bottom; line += 1) {
      const middle = line + PIXEL_POINT;
      let [left, right] = [Infinity, -Infinity];
      const reach = (at: number): void => {
        left = Math.min(left, at);
        right = Math.max(right, at);
      };
      const cross = (centerX: number, centerY: number, size: number): void => {
        const room = size * size - (middle - centerY) ** 2;
        if (room < 0) return;
        reach(centerX - Math.sqrt(room));
        reach(centerX + Math.sqrt(room));
      };
      cross(startX, startY, startRadius);
      cross(endX, endY, endRadius);
      for (let side = 0; side < 4; side += 1) {
        const [fromX, fromY] = corners[side]!;
        const [toX, toY] = corners[(side + 1) % 4]!;
        if (fromY > middle === toY > middle) continue;
        reach(fromX + ((middle - fromY) / (toY - fromY)) * (toX - fromX));
      }
      const from = Math.max(clip.left, Math.ceil(left - PIXEL_POINT));
      const to = Math.min(clip.right - 1, Math.floor(right - PIXEL_POINT));
      if (from <= to) row(from, to, line);
    }
  }
}
